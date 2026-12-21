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
    pay.post("/wallet/recharge", json={"amount_paise": 1000000, "test_card_last4": "4242"}, headers=H(seeker))
    d = b.get(f"/companions/{uid}", headers=H(seeker)).json()
    assert d["profile"]["display_name"] == first["name"] and d["services"] and d["profile"]["cover_photo"].startswith("https://")
    import datetime as _dt
    day = (_dt.date.today() + _dt.timedelta(days=3)).isoformat()
    r = b.post("/bookings", headers=H(seeker), json={"companion_id": uid, "day": day, "start": "11:00", "hours": 1,
                                                       "activity_slug": d["services"][0]["slug"], "public_place_confirmed": True,
                                                       "place_name": "Cafe at Sector 18 market", "place_address": "Shop 12, Ground Floor, Great India Place", "place_area": "Sector 18", "place_city": "Noida", "place_pincode": "201301"})
    assert r.status_code == 200, r.text
    bk = r.json()
    assert bk["place_state"] == "Uttar Pradesh" and bk["place_address"].startswith("Shop 12")   # state comes from the pincode
    # "Message" after a booking opens the same chat (one chat per pair), and costs no credit
    d2 = chat.post("/conversations/direct", json={"user_id": uid}, headers=H(seeker))
    assert d2.status_code == 200 and d2.json()["conversation_id"] == bk["conversation_id"] and d2.json()["spent"] == 0
    convs = [c for c in chat.get("/conversations", headers=H(seeker)).json() if c["other_user_id"] == uid]
    assert len(convs) == 1
    assert chat.get(f"/conversations/{bk['conversation_id']}", headers=H(seeker)).json()["booking_id"] == bk["booking_id"]
    # a bad pincode or a missing address is refused
    bad = {"companion_id": uid, "day": day, "start": "15:00", "hours": 1, "activity_slug": d["services"][0]["slug"],
           "public_place_confirmed": True, "place_name": "Cafe", "place_address": "Shop 12, Great India Place",
           "place_area": "Sector 18", "place_city": "Noida"}
    assert b.post("/bookings", headers=H(seeker), json={**bad, "place_pincode": "999999"}).status_code == 400
    assert b.post("/bookings", headers=H(seeker), json=bad).status_code == 422


def test_old_duplicate_chats_are_merged(clients):
    """Older versions opened a chat per booking next to the Message chat; the clean-up merges them."""
    import uuid as _u
    from chat_service.main import ConvIn, Member, create_conversation
    from chat_service.merge_pairs import merge_duplicate_pairs
    from tests.conftest import H
    a = sign_up(clients, "companion", "mergea@test.in", "seeker", "Amit")
    c = sign_up(clients, "companion", "mergec@test.in", "companion", "Chhaya")
    ua, uc = _u.UUID(a["user"]["user_id"]), _u.UUID(c["user"]["user_id"])
    mem = [Member(user_id=ua, name="Amit"), Member(user_id=uc, name="Chhaya")]
    from chat_service.main import pair_ref
    direct = create_conversation(ConvIn(app="companion", kind="direct", ref_id=pair_ref(ua, uc), members=mem))["conversation_id"]
    booking_ref = _u.uuid4()
    old = create_conversation(ConvIn(app="companion", kind="booking", ref_id=booking_ref, members=mem))["conversation_id"]
    chat = clients["chat_service"]
    assert chat.post(f"/conversations/{direct}/messages", json={"body": "hello from direct"}, headers=H(c)).status_code == 200
    assert chat.post(f"/conversations/{old}/messages", json={"body": "hello from booking chat"}, headers=H(c)).status_code == 200
    assert len(chat.get("/conversations", headers=H(a)).json()) == 2
    assert merge_duplicate_pairs() >= 1
    lst = chat.get("/conversations", headers=H(a)).json()
    assert len(lst) == 1 and lst[0]["conversation_id"] == direct and lst[0]["unread_count"] == 2
    bodies = [m["body"] for m in chat.get(f"/conversations/{direct}/messages", headers=H(c)).json()]
    assert set(bodies) == {"hello from direct", "hello from booking chat"}
    conv = chat.get(f"/conversations/{direct}", headers=H(c)).json()
    assert conv["booking_id"] == str(booking_ref)
    assert chat.get(f"/conversations/{old}", headers=H(a)).json() == {"moved_to": direct}   # old links lead to the merged chat
    assert merge_duplicate_pairs() == 0   # safe to run again



def test_two_clicks_at_once_open_one_chat(clients):
    """Message clicked twice quickly (or two tabs): one chat."""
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
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda _: chat.post("/conversations/direct", json={"user_id": uid}, headers=H(u)), range(6)))
    assert all(r.status_code == 200 for r in rs), [(r.status_code, r.text[:120]) for r in rs]
    assert len({r.json()["conversation_id"] for r in rs}) == 1



def test_two_clicks_without_a_plan_never_return_a_missing_chat(clients):
    from concurrent.futures import ThreadPoolExecutor

    from common import sample_data
    from tests.conftest import H
    sample_data.seed(limit=6)
    uid = sample_data._load()[5]["uid"]
    u = sign_up(clients, "companion", "noplan2@test.in", "seeker", "NoPlan")
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda _: clients["chat_service"].post("/conversations/direct", json={"user_id": uid}, headers=H(u)), range(6)))
    assert all(r.status_code in (200, 409) for r in rs), [r.status_code for r in rs]   # no plan needed now
    assert len({r.json()["conversation_id"] for r in rs if r.status_code == 200}) == 1
