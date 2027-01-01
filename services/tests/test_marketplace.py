"""Launching the marketplace: helpers hear about open jobs, bookings only where we work, late and unfinished jobs."""
import datetime as dt
import uuid

import pytest

from booking_service import tasks as T
from common import features
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_direct_booking import DAY, _customer
from tests.test_tasks import _admin, _helper

pytestmark = pytest.mark.default_features
ORDER = {"day": DAY, "start": "10:30", "address": "B-12, Sector 50, Noida", "pincode": "201301"}


@pytest.fixture()
def sent(monkeypatch):
    out, real = [], T._notify
    monkeypatch.setattr(T, "_notify", lambda u, k, p: (out.append((str(u), k)), real(u, k, p)))
    return out


def _id(who):
    return who["user"]["user_id"]


def _starts(task_id, **ago):
    get_store().update("tasks", {"task_id": uuid.UUID(task_id)}, {"starts_at": T.now() - dt.timedelta(**ago)})


def _task(task_id):
    return get_store().get("tasks", {"task_id": uuid.UUID(task_id)})


def _booked(clients, tag, admin, slug="errands", **more):
    """A customer, a helper and a booking the helper accepted."""
    b = clients["booking_service"]
    c, h = _customer(clients, f"{tag}-c@test.in"), _helper(clients, f"{tag}-h@test.in", [slug], admin)
    r = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": slug, "hours": 1, "helper_id": _id(h), **more})
    assert r.status_code == 200, r.text
    t = r.json()
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(h)).status_code == 200
    return c, h, t["task_id"]


def test_open_jobs_reach_every_free_suitable_helper(clients, sent):
    b, a = clients["booking_service"], _admin(clients)
    c = _customer(clients, "mk-shop@test.in")
    one, two = (_helper(clients, f"mk-w{i}@test.in", ["biz_warehouse"], a) for i in (1, 2))
    other = _helper(clients, "mk-w3@test.in", ["research_typing"], a)
    order = {**ORDER, "service_slug": "biz_warehouse", "hours": 4, "helpers": 1, "company_name": "Acme"}
    sent.clear()
    t = b.post("/tasks", headers=H(c), json=order).json()
    told = {u for u, k in sent if k == "task_open"}
    assert {_id(one), _id(two)} <= told and not told & {_id(other), _id(c)}

    # the one who took it is busy then, so a second job at that time goes only to the other
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(one)).status_code == 200
    sent.clear()
    assert b.post("/tasks", headers=H(c), json=order).status_code == 200
    told = {u for u, k in sent if k == "task_open"}
    assert _id(two) in told and _id(one) not in told

    # stepping back opens the place again, and tells the others, not the one who left
    sent.clear()
    assert b.post(f"/tasks/{t['task_id']}/leave", headers=H(one)).status_code == 200
    told = {u for u, k in sent if k == "task_open"}
    assert _id(two) in told and _id(one) not in told


def test_bookings_only_where_we_work(clients, sent):
    b, a = clients["booking_service"], _admin(clients)
    c = _customer(clients, "mk-area@test.in")
    order = {**ORDER, "service_slug": "errands", "hours": 1}
    assert b.get("/service-area?pincode=682001").json()["served"] is True            # no list: everywhere
    assert b.put("/admin/service-area", headers=H(c), json={"pincodes": "2013"}).status_code == 403
    assert b.put("/admin/service-area", headers=H(a), json={"pincodes": "2013, abc"}).status_code == 400
    margin = b.get("/admin/task-settings", headers=H(a)).json()
    try:
        assert b.put("/admin/service-area", headers=H(a), json={"pincodes": "2013, 110001"}).json()["pincodes"] == ["110001", "2013"]
        assert b.get("/admin/task-settings", headers=H(a)).json() == margin           # the margin is untouched
        assert b.get("/service-area?pincode=201301").json()["served"] is True
        assert b.get("/service-area?pincode=682001").json()["served"] is False
        r = b.post("/tasks", headers=H(c), json={**order, "pincode": "682001"})
        assert r.status_code == 409 and "don't work at this pincode" in r.json()["detail"]
        assert b.post("/tasks", headers=H(c), json=order).status_code == 200

        for _ in range(2):   # asking twice counts once
            assert b.post("/service-area/requests", headers=H(c), json={"pincode": "682001", "service_slug": "errands"}).status_code == 200
        row = next(w for w in b.get("/admin/service-area", headers=H(a)).json()["waiting"] if w["pincode"] == "682001")
        assert row["people"] == 1 and row["served"] is False
        sent.clear()
        assert b.put("/admin/service-area", headers=H(a), json={"pincodes": "2013 682"}).json()["waiting"] == []
        assert (_id(c), "area_open") in sent
    finally:
        b.put("/admin/service-area", headers=H(a), json={"pincodes": ""})


def test_nobody_came(clients, sent):
    b, a = clients["booking_service"], _admin(clients)
    c, h, tid = _booked(clients, "mk-ns", a)
    say = {"helper_id": _id(h)}
    assert b.post(f"/tasks/{tid}/no-show", headers=H(c), json=say).status_code == 400   # it hasn't started yet
    _starts(tid, minutes=40)
    sent.clear()
    T.sweep()
    T.sweep()   # told once, not every minute
    assert sent.count((_id(c), "task_late")) == 1 and sent.count((_id(h), "task_late_helper")) == 1
    row = next(t for t in b.get("/admin/tasks?status=attention", headers=H(a)).json() if t["task_id"] == tid)
    assert row["behind"] == "late"
    assert b.post(f"/tasks/{tid}/no-show", headers=H(h), json=say).status_code == 403
    r = b.post(f"/tasks/{tid}/no-show", headers=H(c), json=say)
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    assert (_id(h), "task_no_show") in sent
    assert next(x for x in b.get("/admin/helpers?status=approved", headers=H(a)).json() if x["user_id"] == _id(h))["no_shows"] == 1


def test_one_of_a_team_did_not_come(clients):
    b, a = clients["booking_service"], _admin(clients)
    c = _customer(clients, "mk-team@test.in")
    came, absent = (_helper(clients, f"mk-t{i}@test.in", ["biz_office"], a) for i in (1, 2))
    t = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "biz_office", "hours": 4, "helpers": 2, "company_name": "Acme"}).json()
    tid = t["task_id"]
    for h in (came, absent):
        assert b.post(f"/tasks/{tid}/take", headers=H(h)).status_code == 200
    _starts(tid, minutes=20)
    code = next(h["start_otp"] for h in b.get(f"/tasks/{tid}", headers=H(c)).json()["helpers"] if h["helper_id"] == _id(came))
    assert b.post(f"/tasks/{tid}/start", headers=H(came), json={"otp": code}).status_code == 200
    assert b.post(f"/tasks/{tid}/no-show", headers=H(c), json={"helper_id": _id(came)}).status_code == 409   # they are working
    assert b.post(f"/tasks/{tid}/finish", headers=H(came), json={"note": "All packed"}).status_code == 200
    assert _task(tid)["status"] == "in_progress"
    assert b.post(f"/tasks/{tid}/no-show", headers=H(c), json={"helper_id": _id(absent)}).json()["status"] == "done"


def test_late_and_unfinished_jobs_close_after_a_day(clients, sent):
    b, a = clients["booking_service"], _admin(clients)
    _, _, never = _booked(clients, "mk-nev", a)
    c, h, forgot = _booked(clients, "mk-for", a)
    _starts(forgot, minutes=5)
    code = b.get(f"/tasks/{forgot}", headers=H(c)).json()["helpers"][0]["start_otp"]
    assert b.post(f"/tasks/{forgot}/start", headers=H(h), json={"otp": code}).status_code == 200
    _starts(forgot, hours=5)
    get_store().update("task_assignments", {"task_id": uuid.UUID(forgot), "helper_id": uuid.UUID(_id(h))}, {"started_at": T.now() - dt.timedelta(hours=5)})
    _starts(never, hours=5)
    sent.clear()
    T.sweep()
    assert (_id(c), "task_overdue") in sent and (_id(h), "task_overdue_helper") in sent
    assert _task(never)["status"] == "assigned" and _task(forgot)["status"] == "in_progress"
    day = T.now() - dt.timedelta(hours=25)
    get_store().update("tasks", {"task_id": uuid.UUID(never)}, {"late_alert_at": day})
    get_store().update("tasks", {"task_id": uuid.UUID(forgot)}, {"overdue_alert_at": day})
    T.sweep()
    assert _task(never)["status"] == "cancelled" and _task(forgot)["status"] == "done"   # then the customer confirms or reports


def test_time_to_answer_is_24_hours_or_until_shortly_before_the_start():
    def at(day, h, m=0):
        return dt.datetime(2027, 1, day, h, m, tzinfo=T.TZ)
    far = at(9, 9)
    assert T._answer_by(at(4, 10), far) == at(5, 10)
    assert T._answer_by(at(4, 23, 30), far) == at(5, 23, 30)   # the night counts too
    assert T._answer_by(at(4, 20), at(5, 10)) == at(5, 8)      # sooner: 2 hours before the start
    assert T._answer_by(at(4, 10), at(4, 12)) == at(4, 11)     # very soon: halfway


def test_no_approval_without_a_selfie(clients, monkeypatch):
    """While Admin → Features → "Checks before approving a helper" is on (test_kyc.py covers it switched off)."""
    monkeypatch.setattr(features, "DEFAULT", {**features.DEFAULT, "approval_checks": True})
    features.clear_cache()
    b, a = clients["booking_service"], _admin(clients)
    h = sign_up(clients, "companion", "mk-noselfie@test.in", "companion", "Noselfie")
    assert b.put("/helpers/me", headers=H(h), json={"skills": ["errands"], "pincode": "201301"}).status_code == 200
    r = b.post(f"/admin/helpers/{_id(h)}/decide", headers=H(a), json={"status": "approved", "badges": []})
    assert r.status_code == 409 and "selfie" in r.json()["detail"]
    assert b.post(f"/admin/helpers/{_id(h)}/decide", headers=H(a), json={"status": "rejected", "badges": []}).status_code == 200


@pytest.mark.parametrize("pay", ["direct", "wallet"])
def test_the_new_notices_have_words(clients, pay):
    from common import notices
    c = _customer(clients, "mk-words@test.in")
    u = get_store().get("users", {"user_id": uuid.UUID(_id(c))})
    p = {"title": "Errands", "task_id": str(uuid.uuid4()), "amount_paise": 19900, "pay": pay, "pincode": "201301", "by": "Mon 04 Jan, 02:00 PM"}
    for kind in ("task_open", "task_late", "task_late_helper", "task_overdue", "task_overdue_helper", "task_no_show", "area_open"):
        assert notices.render(kind, p, u), kind
    for kind in ("task_requested", "task_request"):
        assert "02:00 PM" in notices.render(kind, p, u)[1]
