"""Job queue and overload protection."""
import asyncio
import json

from common import jobs
from common.store import get_store
from tests.conftest import sign_up


def test_sign_in_email_goes_through_the_job_queue(clients, monkeypatch):
    sent = []
    monkeypatch.setitem(jobs.HANDLERS, "email.code", lambda p: sent.append(p))
    a = clients["auth_service"]
    a.post("/auth/otp/request", json={"app": "companion", "email": "queue@test.in"})
    with get_store().pool.connection() as c:
        row = c.execute("SELECT payload, status FROM jobs WHERE kind = 'email.code' ORDER BY created_at DESC LIMIT 1").fetchone()
    assert row["status"] == "queued" and "queue@test.in" not in row["payload"]      # encrypted while waiting
    taken = 0
    while (n := jobs.process_batch()):  # earlier tests queued emails too; run the whole queue
        taken += n
    assert taken >= 1
    assert any(p["email"] == "queue@test.in" for p in sent)
    with get_store().pool.connection() as c:
        done = c.execute("SELECT payload, status FROM jobs WHERE kind = 'email.code' ORDER BY created_at DESC LIMIT 1").fetchone()
    assert done["status"] == "done" and done["payload"] is None                     # code not kept


def test_failed_jobs_retry_then_give_up(clients, monkeypatch):
    calls = []

    def boom(p):
        calls.append(p)
        raise RuntimeError("smtp down")
    monkeypatch.setitem(jobs.HANDLERS, "test.boom", boom)
    jid = jobs.enqueue("test.boom", {"x": 1})
    s = get_store()
    for _ in range(jobs.MAX_ATTEMPTS):
        s.update("jobs", {"job_id": jid}, {"run_after": s.get("jobs", {"job_id": jid})["created_at"]})  # skip back-off
        while jobs.process_batch():
            pass
    j = s.get("jobs", {"job_id": jid})
    assert len(calls) == jobs.MAX_ATTEMPTS and j["status"] == "failed" and "smtp down" in j["last_error"]


def test_gate_queues_then_turns_away():
    from common.web import _Gate

    async def run():
        g = _Gate(limit=2, queue=3, wait=0.2)
        assert await g.enter() and await g.enter()           # two run
        waiting = asyncio.create_task(g.enter())              # third waits in line...
        await asyncio.sleep(0.05)
        g.leave()                                             # ...and gets in when one finishes
        assert await waiting
        assert not await g.enter()                            # full and nobody leaves: turned away after the wait
    asyncio.run(run())


def test_busy_answer_is_polite_and_retryable(clients, monkeypatch):
    from common import web
    p = clients["profile_service"]

    async def no(self):
        return False
    monkeypatch.setattr(web._Gate, "enter", no)
    r = p.get("/cities")
    assert r.status_code == 503 and r.headers["retry-after"] == "2" and r.headers["x-not-processed"] == "1"
    assert p.get("/health").status_code == 200                # health checks never queue


def test_sample_companions_can_be_booked_and_messaged(clients):
    """The website's sample people are real (test) accounts, so the whole flow can be tried."""
    from common import sample_data
    from tests.conftest import H
    assert sample_data.seed(limit=3) == 3
    assert sample_data.seed(limit=3) == 0                                 # safe to run again
    first = sample_data._load()[0]
    uid = first["uid"]
    s = get_store()
    import uuid as _u
    u = s.get("users", {"user_id": _u.UUID(uid)})
    assert u["is_fake"] is True and u["role"] == "companion" and u["email"] == f"{first['id']}@sample.saathi.test"
    b, chat, pay = clients["booking_service"], clients["chat_service"], clients["payment_service"]
    seeker = sign_up(clients, "companion", "tryit@test.in", "seeker", "Try")
    plan = pay.get("/membership-plans").json()["plans"][0]["plan_id"]
    pay.post("/memberships/checkout", json={"plan_id": plan, "billing_name": "Try", "pincode": "201301"}, headers=H(seeker))
    d = b.get(f"/companions/{uid}", headers=H(seeker)).json()
    assert d["profile"]["display_name"] == first["name"] and d["services"] and d["profile"]["cover_photo"].startswith("https://")
    import datetime as _dt
    day = (_dt.date.today() + _dt.timedelta(days=3)).isoformat()
    r = b.post("/bookings", headers=H(seeker), json={"companion_id": uid, "day": day, "start": "11:00", "hours": 1,
                                                       "activity_slug": d["services"][0]["slug"], "public_place_confirmed": True,
                                                       "place_name": "Cafe at Sector 18 market"})
    assert r.status_code == 200, r.text
    assert chat.post("/conversations/direct", json={"user_id": uid}, headers=H(seeker)).status_code == 200



def test_two_clicks_at_once_spend_one_credit(clients):
    """Message clicked twice quickly (or two tabs): one chat, one credit."""
    from concurrent.futures import ThreadPoolExecutor

    from common import sample_data
    from tests.conftest import H
    sample_data.seed(limit=5)
    uid = sample_data._load()[4]["uid"]
    chat, pay = clients["chat_service"], clients["payment_service"]
    u = sign_up(clients, "companion", "doubleclick@test.in", "seeker", "Double")
    plan = pay.get("/membership-plans").json()["plans"][0]["plan_id"]
    co = pay.post("/memberships/checkout", json={"plan_id": plan, "billing_name": "Double", "pincode": "201301"}, headers=H(u))
    assert co.status_code == 200, co.text
    before = pay.get("/memberships/me", headers=H(u)).json()["credits"]
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda _: chat.post("/conversations/direct", json={"user_id": uid}, headers=H(u)), range(6)))
    assert all(r.status_code == 200 for r in rs), [(r.status_code, r.text[:120]) for r in rs]
    assert len({r.json()["conversation_id"] for r in rs}) == 1
    assert pay.get("/memberships/me", headers=H(u)).json()["credits"] == before - 1



def test_two_clicks_without_a_plan_never_return_a_missing_chat(clients):
    from concurrent.futures import ThreadPoolExecutor

    from common import sample_data
    from tests.conftest import H
    sample_data.seed(limit=6)
    uid = sample_data._load()[5]["uid"]
    u = sign_up(clients, "companion", "noplan2@test.in", "seeker", "NoPlan")
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda _: clients["chat_service"].post("/conversations/direct", json={"user_id": uid}, headers=H(u)), range(6)))
    assert all(r.status_code in (402, 409) for r in rs), [r.status_code for r in rs]
