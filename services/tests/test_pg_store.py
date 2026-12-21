"""Store checks on PostgreSQL: keys, constraints, expiry, ordering, all-or-nothing batches."""
import datetime as dt
import os
import time
import uuid

import pytest

from common.store import load_schema
from common.web import time_id



@pytest.fixture(scope="module")
def pg():
    from tests.conftest import server_url
    URL = server_url()
    import psycopg
    from psycopg.conninfo import make_conninfo

    from common.pg_store import PostgresStore
    name = f"pgstore_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(URL, autocommit=True) as c:
        c.execute(f"CREATE DATABASE {name}")
    s = PostgresStore(load_schema(), make_conninfo(URL, dbname=name))
    yield s
    s.close()
    with psycopg.connect(URL, autocommit=True) as c:
        c.execute(f"DROP DATABASE {name} WITH (FORCE)")


def _user(pg, app="companion"):
    uid = uuid.uuid4()
    pg.insert("users", {"user_id": uid, "app": app, "role": "seeker", "email": f"{uid.hex[:6]}@x.in",
                        "status": "active", "created_at": dt.datetime.now(dt.timezone.utc)})
    return uid


def test_real_tables_keys_and_constraints(pg):
    with pg.pool.connection() as c:
        n_tables = c.execute("select count(*) n from information_schema.tables where table_schema='public'").fetchone()["n"]
        kinds = {r["contype"]: r["n"] for r in c.execute(
            "select contype, count(*) n from pg_constraint join pg_namespace s on s.oid = connamespace "
            "where nspname='public' group by contype").fetchall()}
    assert n_tables == len(load_schema()) + 3  # + _schema_version + profile_clicks + site_visits (plain SQL)
    assert kinds["p"] >= n_tables and kinds["f"] >= 80 and kinds["c"] >= 20


def test_foreign_key_and_checks_refuse_bad_rows(pg):
    from common.pg_store import ConstraintError
    with pytest.raises(ConstraintError):   # no such user
        pg.insert("credit_balances", {"user_id": uuid.uuid4(), "balance": 5})
    uid = _user(pg)
    with pytest.raises(ConstraintError):   # balance can't go below zero
        pg.insert("credit_balances", {"user_id": uid, "balance": -1})
    with pytest.raises(ConstraintError):   # unknown status
        pg.update("users", {"user_id": uid}, {"status": "weird"})
    pg.insert("credit_balances", {"user_id": uid, "balance": 5})
    assert pg.update("credit_balances", {"user_id": uid}, {"balance": 4}, if_={"balance": 5})
    assert not pg.update("credit_balances", {"user_id": uid}, {"balance": 3}, if_={"balance": 5})
    assert pg.get("credit_balances", {"user_id": uid})["balance"] == 4


def test_upsert_keeps_other_columns_and_if_not_exists(pg):
    uid = _user(pg)
    pg.insert("users", {"user_id": uid, "gender": "man"})
    u = pg.get("users", {"user_id": uid})
    assert u["gender"] == "man" and u["role"] == "seeker"
    assert pg.insert("users_by_email", {"app": "companion", "email": "z@x.in", "user_id": uid}, if_not_exists=True)
    assert not pg.insert("users_by_email", {"app": "companion", "email": "z@x.in", "user_id": uid}, if_not_exists=True)


def test_ttl_hides_rows(pg):
    uid = _user(pg)
    pg.insert("request_counts", {"user_id": uid, "day": dt.date(2027, 1, 1), "count": 1}, ttl=1)
    assert pg.get("request_counts", {"user_id": uid, "day": dt.date(2027, 1, 1)})
    time.sleep(1.2)
    assert pg.get("request_counts", {"user_id": uid, "day": dt.date(2027, 1, 1)}) is None
    assert pg.insert("request_counts", {"user_id": uid, "day": dt.date(2027, 1, 1), "count": 1}, if_not_exists=True)


def test_timeuuid_order_and_ranges(pg):
    uid = _user(pg)
    ids = []
    for i in range(5):
        e = time_id()
        ids.append(e)
        pg.insert("credit_ledger", {"user_id": uid, "entry_id": e, "delta": i, "reason": "t"})
    rows = pg.select("credit_ledger", {"user_id": uid})
    assert [r["entry_id"] for r in rows] == list(reversed(ids))          # newest first (DESC)
    older = pg.select("credit_ledger", {"user_id": uid}, ranges=[("entry_id", "<", ids[2])])
    assert [r["delta"] for r in older] == [1, 0]


def test_batch_all_or_nothing_and_sets(pg):
    cid = _user(pg)
    day = dt.date(2027, 1, 1)
    rows = lambda b, ts: [{"companion_id": cid, "day": day, "slot_start": dt.time(*t), "booking_id": b} for t in ts]
    assert pg.insert_all_if_not_exists("slot_locks", rows(uuid.uuid4(), [(10, 0), (10, 30)]))
    assert not pg.insert_all_if_not_exists("slot_locks", rows(uuid.uuid4(), [(10, 30), (11, 0)]))
    assert pg.get("slot_locks", {"companion_id": cid, "day": day, "slot_start": dt.time(11, 0)}) is None
    pg.insert("profiles", {"user_id": cid, "app": "companion", "display_name": "A", "languages": {"Hindi", "English"}})
    assert pg.get("profiles", {"user_id": cid})["languages"] == {"Hindi", "English"}
