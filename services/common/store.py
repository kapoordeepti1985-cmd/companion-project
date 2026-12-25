"""Table store used by every service: PostgreSQL only.

Tables are described once in db/schema.cql (columns, primary keys, sort order, expiry).
pg_schema.py turns that into real PostgreSQL tables with foreign keys and checks,
and pg_store.py runs the queries. The services never write SQL themselves.

API (all keys are column names from the schema):
    insert(table, row, if_not_exists=False, ttl=None) -> bool (applied)
    get(table, key) -> dict | None                     full primary key
    select(table, where, ranges=None, limit=None, reverse=False) -> list[dict]
                                                       where = full partition key (+ clustering prefix)
    update(table, key, values, if_=None, ttl=None) -> bool
    delete(table, key, if_=None) -> bool
    insert_all_if_not_exists(table, rows) -> bool      one partition, all or nothing
    scan(table, limit) -> list[dict]                   admin screens only
"""
from __future__ import annotations

import os
import re
import threading
from dataclasses import dataclass, field

# ----------------------------------------------------------------------------
# Schema parsing
# ----------------------------------------------------------------------------


@dataclass
class TableDef:
    name: str
    columns: dict[str, str]
    partition: list[str]
    clustering: list[str]
    desc: set[str] = field(default_factory=set)
    ttl: int | None = None

    @property
    def key(self) -> list[str]:
        return self.partition + self.clustering


_CREATE = re.compile(
    r"CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\((.*?)\)\s*(WITH[^;]*)?;", re.S | re.I
)


def _strip_comments(text: str) -> str:
    return re.sub(r"--[^\n]*", "", text)


def parse_schema(text: str) -> dict[str, TableDef]:
    text = _strip_comments(text)
    tables: dict[str, TableDef] = {}
    for m in _CREATE.finditer(text):
        name, body, with_ = m.group(1), m.group(2), m.group(3) or ""
        # body may contain nested parens in PRIMARY KEY; split on commas at depth 0
        parts, depth, cur = [], 0, ""
        for ch in body:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            if ch == "," and depth == 0:
                parts.append(cur.strip())
                cur = ""
            else:
                cur += ch
        if cur.strip():
            parts.append(cur.strip())
        columns: dict[str, str] = {}
        partition: list[str] = []
        clustering: list[str] = []
        for p in parts:
            if p.upper().startswith("PRIMARY KEY"):
                inner = p[p.index("(") + 1 : p.rindex(")")].strip()
                if inner.startswith("("):
                    pk = inner[1 : inner.index(")")]
                    partition = [c.strip() for c in pk.split(",")]
                    rest = inner[inner.index(")") + 1 :]
                    clustering = [c.strip() for c in rest.split(",") if c.strip()]
                else:
                    cols = [c.strip() for c in inner.split(",")]
                    partition, clustering = cols[:1], cols[1:]
                continue
            bits = p.split()
            col, typ = bits[0], " ".join(bits[1:])
            if typ.upper().endswith("PRIMARY KEY"):
                typ = typ[: -len("PRIMARY KEY")].strip()
                partition = [col]
            columns[col] = typ.lower()
        desc = set(re.findall(r"(\w+)\s+DESC", with_, re.I))
        ttl_m = re.search(r"default_time_to_live\s*=\s*(\d+)", with_)
        tables[name] = TableDef(
            name, columns, partition, clustering, desc, int(ttl_m.group(1)) if ttl_m else None
        )
    return tables


def load_schema(path: str | None = None) -> dict[str, TableDef]:
    if path is None:
        here = os.path.dirname(os.path.abspath(__file__))
        path = os.path.join(here, "..", "..", "db", "schema.cql")
    with open(path, encoding="utf-8") as f:
        return parse_schema(f.read())


class StoreError(Exception):
    pass


class BaseStore:
    def __init__(self, schema: dict[str, TableDef]):
        self.schema = schema

    def t(self, table: str) -> TableDef:
        try:
            return self.schema[table]
        except KeyError:
            raise StoreError(f"unknown table {table}") from None

    def _check_cols(self, td: TableDef, cols):
        for c in cols:
            if c not in td.columns:
                raise StoreError(f"{td.name} has no column {c}")

    def get(self, table: str, key: dict) -> dict | None:
        td = self.t(table)
        missing = [k for k in td.key if k not in key]
        if missing:
            raise StoreError(f"get on {table} needs {missing}")
        rows = self.select(table, {k: key[k] for k in td.key}, limit=1)
        return rows[0] if rows else None


# ----------------------------------------------------------------------------
# The one store
# ----------------------------------------------------------------------------

_store: BaseStore | None = None
_store_lock = threading.Lock()
_site_stores: dict = {}


def main_store() -> BaseStore:
    """The main website's database (it also holds the list of websites)."""
    global _store
    if _store is not None:
        return _store
    with _store_lock:  # many requests arrive at once on start-up: make exactly one pool
        if _store is not None:
            return _store
        from .config import settings
        from .pg_store import PostgresStore

        if not settings.database_url:
            raise StoreError("Set DATABASE_URL (or POSTGRES_PASSWORD with POSTGRES_HOST) in .env")
        _store = PostgresStore(load_schema(), settings.database_url, max_size=settings.db_pool_max)
    return _store


def get_store() -> BaseStore:
    """The data of the business this request is for (Admin → Websites): its own schema (a.table_name) in the
    main database, or its own database."""
    from .request_context import site
    key = site.get()
    if key == "main":
        return main_store()
    st = _site_stores.get(key)
    if st is not None:
        return st
    with _store_lock:
        st = _site_stores.get(key)
        if st is not None:
            return st
        from psycopg.conninfo import make_conninfo

        from . import sites
        from .config import settings
        from .pg_store import PostgresStore
        row = sites.get(key) or sites.rows(fresh=True).get(key)
        if not row or not (row.get("schema_name") or row.get("db_name")):
            raise StoreError(f"website {key} has no schema or database")
        if row.get("db_name"):   # a business with its own database
            dsn = make_conninfo(main_store().pool.conninfo, dbname=row["db_name"])
            st = PostgresStore(load_schema(), dsn, max_size=settings.site_db_pool_max)   # makes the tables
        else:                    # the usual way: its own schema in the main database, sharing the connections
            st = main_store().for_schema(row["schema_name"])
        _site_stores[key] = st
    return st


def set_store(store: BaseStore) -> None:
    """Used by tests to swap in a store on a throwaway database."""
    global _store
    _store = store
    for st in _site_stores.values():
        try:
            st.close()
        except Exception:
            pass
    _site_stores.clear()
