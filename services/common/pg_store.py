"""PostgresStore: the store API (see store.py) on real PostgreSQL tables.

Every table has its own typed columns, primary key, foreign keys and checks (pg_schema.py).
Behaviour the services rely on:
* insert() is an upsert that keeps columns it does not write
* if_not_exists / if_ are atomic (ON CONFLICT DO NOTHING, UPDATE ... WHERE)
* ttl hides and later deletes rows (_expires_at)
* timeuuid columns sort by time (hidden <col>__t column)
"""
from __future__ import annotations

import datetime as dt
import hashlib
import logging
from contextlib import contextmanager
import threading
import time
import uuid

from psycopg import errors, sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .pg_schema import EXPIRES, schema_sql, time_col
from .store import BaseStore, StoreError, TableDef

_OPS = {">", ">=", "<", "<="}


class ConstraintError(StoreError):
    """A foreign key, check or unique rule in the database refused the write."""


class _SchemaPool:
    """The connection pool as one business (Admin → Websites) sees it: every connection taken from it is first
    pointed at that business's schema (SET search_path), and only that schema, so a query can never fall through
    to another business's tables. Several businesses share one real pool (one set of database connections)."""

    def __init__(self, pool: ConnectionPool, schema_name: str):
        self._pool, self.schema_name = pool, schema_name
        self._set = sql.SQL("SET search_path TO {}").format(sql.Identifier(schema_name))

    @contextmanager
    def connection(self, *a, **kw):
        with self._pool.connection(*a, **kw) as c:
            c.execute(self._set)
            yield c

    def __getattr__(self, name):   # conninfo, stats, wait…
        return getattr(self._pool, name)


class PostgresStore(BaseStore):
    def __init__(self, schema: dict[str, TableDef], dsn: str = "", min_size: int = 1, max_size: int = 10,
                 apply_schema: bool = True, schema_name: str = "public", shared_pool: ConnectionPool | None = None):
        super().__init__(schema)
        from .config import settings
        self._owns_pool = shared_pool is None
        raw = shared_pool or ConnectionPool(dsn, min_size=min_size, max_size=max_size, open=True,
                                            timeout=settings.db_pool_timeout,
                                            # no prepared statements: after an update adds a column, a running copy's prepared
                                            # "SELECT *" would fail ("cached plan must not change result type")
                                            kwargs={"autocommit": True, "row_factory": dict_row, "prepare_threshold": None},
                                            configure=lambda c: c.execute("SET TIME ZONE 'UTC'"))
        self.raw_pool = raw
        self.schema_name = schema_name
        self.pool = _SchemaPool(raw, schema_name)
        self._last_purge = 0.0
        self._purge_lock = threading.Lock()
        if apply_schema:
            self.apply_schema()

    def for_schema(self, schema_name: str) -> "PostgresStore":
        """The same database and connections, another business's schema (made with all tables if new)."""
        return PostgresStore(self.schema, schema_name=schema_name, shared_pool=self.raw_pool)

    def apply_schema(self):
        """Create or update the tables, once. Services that start later see the same version and skip it,
        so table locks never collide with live traffic. Each business's schema is versioned on its own."""
        ddl = schema_sql(self.schema)
        version = hashlib.sha256(ddl.encode()).hexdigest()
        with self.pool.connection() as c:
            c.execute("SELECT pg_advisory_lock(424242, hashtext(%s))", (self.schema_name,))  # one service at a time
            try:
                c.execute(sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(sql.Identifier(self.schema_name)))
                c.execute("CREATE TABLE IF NOT EXISTS _schema_version (id int PRIMARY KEY, version text, applied_at timestamptz)")
                row = c.execute("SELECT version FROM _schema_version WHERE id = 1").fetchone()
                if not row or row["version"] != version:
                    with c.transaction():
                        c.execute(ddl)
                        c.execute("INSERT INTO _schema_version VALUES (1, %s, now()) "
                                  "ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, applied_at = now()", (version,))
            finally:
                c.execute("SELECT pg_advisory_unlock(424242, hashtext(%s))", (self.schema_name,))

    def close(self):
        if self._owns_pool:
            self.raw_pool.close()

    # ---------- value conversion ----------

    def _to_db(self, td: TableDef, col: str, v):
        typ = td.columns[col]
        if v is None:
            return None
        if typ.startswith("set<"):
            return sorted(v, key=lambda x: str(x))
        if typ == "timestamp" and isinstance(v, dt.datetime) and v.tzinfo is None:
            return v.replace(tzinfo=dt.timezone.utc)
        return v

    def _row_values(self, td: TableDef, row: dict) -> dict:
        out = {}
        for c, v in row.items():
            out[c] = self._to_db(td, c, v)
            if td.columns[c] == "timeuuid":
                out[time_col(c)] = v.time if v is not None else None
        return out

    def _from_db(self, td: TableDef, r: dict) -> dict:
        out = {}
        for c, typ in td.columns.items():
            v = r.get(c)
            if v is not None and typ.startswith("set<"):
                v = set(v)
            elif v is not None and typ.startswith("list<"):
                v = list(v)
            out[c] = v
        return out

    @staticmethod
    def _id(name):
        return sql.Identifier(name)

    def _key_where(self, td: TableDef, key: dict, cols: list[str] | None = None):
        cols = cols if cols is not None else td.key
        parts = [sql.SQL("{} = %s").format(self._id(c)) for c in cols]
        return parts, [self._to_db(td, c, key[c]) for c in cols]

    _ALIVE = sql.SQL("({e} IS NULL OR {e} > now())").format(e=sql.Identifier(EXPIRES))

    def _exec(self, c, query, params=()):
        try:
            return c.execute(query, params)
        except (errors.ForeignKeyViolation, errors.CheckViolation, errors.NotNullViolation,
                errors.UniqueViolation) as e:
            raise ConstraintError(str(e).splitlines()[0]) from None

    def _purge(self):
        """Delete expired rows now and then (they are already hidden from reads)."""
        if time.time() - self._last_purge < 600 or not self._purge_lock.acquire(blocking=False):
            return
        try:
            self._last_purge = time.time()
            with self.pool.connection() as c:
                for td in self.schema.values():
                    c.execute(sql.SQL("DELETE FROM {} WHERE {} < now()").format(self._id(td.name), self._id(EXPIRES)))
        except Exception:
            logging.getLogger("store").warning("clearing expired rows failed", exc_info=True)
        finally:
            self._purge_lock.release()

    def _expires(self, td: TableDef, ttl):
        ttl = ttl if ttl is not None else td.ttl
        return dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=ttl) if ttl else None

    # ---------- writes ----------

    def _upsert(self, c, td: TableDef, row: dict, ttl, do_nothing: bool) -> bool:
        vals = self._row_values(td, row)
        vals[EXPIRES] = self._expires(td, ttl)
        # an expired row with the same key counts as absent
        where, params = self._key_where(td, row)
        self._exec(c, sql.SQL("DELETE FROM {} WHERE {} AND {} < now()").format(
            self._id(td.name), sql.SQL(" AND ").join(where), self._id(EXPIRES)), params)
        cols = list(vals)
        q = sql.SQL("INSERT INTO {} ({}) VALUES ({}) ON CONFLICT ({}) ").format(
            self._id(td.name), sql.SQL(", ").join(map(self._id, cols)),
            sql.SQL(", ").join(sql.Placeholder() * len(cols)), sql.SQL(", ").join(map(self._id, td.key)))
        updates = [c_ for c_ in cols if c_ not in td.key]
        if do_nothing or not updates:
            q += sql.SQL("DO NOTHING")
        else:
            q += sql.SQL("DO UPDATE SET ") + sql.SQL(", ").join(
                sql.SQL("{0} = EXCLUDED.{0}").format(self._id(x)) for x in updates)
        cur = self._exec(c, q, [vals[x] for x in cols])
        return cur.rowcount == 1

    def insert(self, table, row, if_not_exists=False, ttl=None) -> bool:
        td = self.t(table)
        self._check_cols(td, row)
        for k in td.key:
            if row.get(k) is None:
                raise StoreError(f"insert into {table} needs {k}")
        if ttl or td.ttl:
            self._purge()
        with self.pool.connection() as c, c.transaction():
            return self._upsert(c, td, row, ttl, do_nothing=if_not_exists)

    def insert_if_room(self, table, row, most: int, not_counting: dict) -> bool:
        """Adds the row only while its partition holds fewer than `most` rows, leaving out those that match
        `not_counting`. Two at the same moment are handled one after the other, so exactly `most` get in."""
        td = self.t(table)
        self._check_cols(td, row)
        where, params = self._key_where(td, row, td.partition)
        lock = f"{self.schema_name}:{table}:{params}"
        for col, v in not_counting.items():
            where.append(sql.SQL("{} IS DISTINCT FROM %s").format(self._id(col)))
            params.append(self._to_db(td, col, v))
        q = sql.SQL("SELECT count(*) AS n FROM {} WHERE {} AND {}").format(self._id(td.name), sql.SQL(" AND ").join(where), self._ALIVE)
        with self.pool.connection() as c, c.transaction():
            c.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (lock,))
            if self._exec(c, q, params).fetchone()["n"] >= most:
                return False
            return self._upsert(c, td, row, None, do_nothing=True)

    def insert_all_if_not_exists(self, table, rows) -> bool:
        td = self.t(table)
        if not rows:
            return True
        with self.pool.connection() as c:
            try:
                with c.transaction():
                    for r in rows:
                        if not self._upsert(c, td, r, None, do_nothing=True):
                            raise _Abort()
                return True
            except _Abort:
                return False

    def update(self, table, key, values, if_=None, ttl=None) -> bool:
        td = self.t(table)
        self._check_cols(td, values)
        if if_ is None:  # CQL UPDATE is an upsert
            return self.insert(table, {**{k: key[k] for k in td.key}, **values}, ttl=ttl) or True
        vals = self._row_values(td, values)
        if ttl is not None:
            vals[EXPIRES] = self._expires(td, ttl)
        where, params = self._key_where(td, key)
        for col, want in if_.items():
            where.append(sql.SQL("{} IS NOT DISTINCT FROM %s").format(self._id(col)))
            params.append(self._to_db(td, col, want))
        q = sql.SQL("UPDATE {} SET {} WHERE {} AND {}").format(
            self._id(td.name), sql.SQL(", ").join(sql.SQL("{} = %s").format(self._id(x)) for x in vals),
            sql.SQL(" AND ").join(where), self._ALIVE)
        with self.pool.connection() as c:
            return self._exec(c, q, list(vals.values()) + params).rowcount > 0

    def delete(self, table, key, if_=None) -> bool:
        td = self.t(table)
        where, params = self._key_where(td, key, [k for k in td.key if k in key])
        if len(where) < len(td.partition):
            raise StoreError(f"delete on {table} needs the partition key")
        for col, want in (if_ or {}).items():
            where.append(sql.SQL("{} IS NOT DISTINCT FROM %s").format(self._id(col)))
            params.append(self._to_db(td, col, want))
        q = sql.SQL("DELETE FROM {} WHERE {}").format(self._id(td.name), sql.SQL(" AND ").join(where))
        with self.pool.connection() as c:
            n = self._exec(c, q, params).rowcount
        return True if if_ is None else n > 0

    # ---------- reads ----------

    def _order(self, td: TableDef, reverse: bool):
        parts = []
        for c in td.clustering:
            desc = (c in td.desc) != reverse
            d = sql.SQL(" DESC" if desc else " ASC")
            if td.columns[c] == "timeuuid":
                parts.append(self._id(time_col(c)) + d)
            parts.append(self._id(c) + d)
        return sql.SQL(" ORDER BY ") + sql.SQL(", ").join(parts) if parts else sql.SQL("")

    def select(self, table, where, ranges=None, limit=None, reverse=False):
        td = self.t(table)
        self._check_cols(td, where)
        for p in td.partition:
            if p not in where:
                raise StoreError(f"select on {table} needs partition column {p}")
        conds, params = self._key_where(td, where, list(where))
        for col, op, val in ranges or []:
            if op not in _OPS:
                raise StoreError(f"bad range operator {op}")
            if td.columns[col] == "timeuuid":
                conds.append(sql.SQL("({}, {}) " + op + " (%s, %s)").format(self._id(time_col(col)), self._id(col)))
                params += [val.time, val]
            else:
                conds.append(sql.SQL("{} " + op + " %s").format(self._id(col)))
                params.append(self._to_db(td, col, val))
        q = sql.SQL("SELECT * FROM {} WHERE {} AND {}").format(
            self._id(td.name), sql.SQL(" AND ").join(conds), self._ALIVE) + self._order(td, reverse)
        if limit:
            q += sql.SQL(" LIMIT {}").format(sql.Literal(int(limit)))
        with self.pool.connection() as c:
            return [self._from_db(td, r) for r in c.execute(q, params).fetchall()]

    def scan(self, table, limit=200):
        td = self.t(table)
        q = sql.SQL("SELECT * FROM {} WHERE {} LIMIT {}").format(self._id(td.name), self._ALIVE, sql.Literal(int(limit)))
        with self.pool.connection() as c:
            return [self._from_db(td, r) for r in c.execute(q).fetchall()]


class _Abort(Exception):
    pass
