"""When a helper can work: days and hours, dates off, extra dates, and what that does to bookings."""
import datetime as dt
import uuid

import pytest

from booking_service import hours as W
from booking_service import tasks as T
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_marketplace import _customer, _id, sent  # noqa: F401  (sent: a fixture)
from tests.test_tasks import _admin, _helper

pytestmark = pytest.mark.default_features

PIN = "560001"   # a place no other test uses
DAY = W.today() + dt.timedelta(days=4)
WD = DAY.weekday()
ALL = {"weekly": [], "dates": []}


def _put(clients, h, code=200, **body):
    r = clients["booking_service"].put("/helpers/me/availability", headers=H(h), json={**ALL, **body})
    assert r.status_code == code, r.text
    return r.json()


def _near(clients, start="10:30", hours=2, day=DAY):
    return clients["booking_service"].get(f"/helpers/near/errands?pincode={PIN}&day={day}&start={start}&hours={hours}").json()["helpers"]


def _book(clients, c, start="10:30", **more):
    return clients["booking_service"].post("/tasks", headers=H(c), json={
        "service_slug": "errands", "day": DAY.isoformat(), "start": start, "hours": 2, "address": "12 MG Road", "pincode": PIN, **more})


@pytest.fixture()
def helper(clients):
    """One approved helper in a place of their own; gone from there afterwards."""
    h = _helper(clients, f"hr-{uuid.uuid4().hex[:8]}@test.in", ["errands"], _admin(clients))
    key = {"user_id": uuid.UUID(_id(h))}
    get_store().update("helper_profiles", key, {"pincode": PIN, "city": None})
    yield h
    get_store().update("helper_profiles", key, {"status": "paused"})


def test_nothing_said_means_any_time(clients, helper):
    d = clients["booking_service"].get("/helpers/me/availability", headers=H(helper)).json()
    assert d == {**ALL, "jobs_outside": []}
    assert _near(clients) == 1 and _near(clients, "00:00", 12) == 1


def test_weekly_hours_decide_who_is_asked(clients, helper):
    d = _put(clients, helper, weekly=[{"weekday": WD, "start": "09:00", "end": "13:00"}, {"weekday": WD, "start": "13:00", "end": "18:00"}])
    assert [w["start"] for w in d["weekly"]] == ["09:00", "13:00"]
    assert _near(clients) == 1
    assert _near(clients, "12:00", 3) == 1         # over the two parts, which touch
    assert _near(clients, "16:00", 2) == 1         # until the last minute
    assert _near(clients, "17:00", 2) == 0         # the job would end too late
    assert _near(clients, "08:00", 2) == 0
    assert _near(clients, day=DAY + dt.timedelta(days=1)) == 0
    assert clients["booking_service"].get("/helpers/me", headers=H(helper)).json()["availability"]["weekly"] == d["weekly"]
    _put(clients, helper)                          # back to any time
    assert _near(clients, "17:00", 2) == 1


def test_past_midnight(clients, helper):
    nxt = (WD + 1) % 7
    _put(clients, helper, weekly=[{"weekday": WD, "start": "20:00", "end": "24:00"}])
    assert _near(clients, "21:00", 3) == 1 and _near(clients, "22:00", 4) == 0
    _put(clients, helper, weekly=[{"weekday": WD, "start": "20:00", "end": "24:00"}, {"weekday": nxt, "start": "00:00", "end": "06:00"}])
    assert _near(clients, "22:00", 4) == 1


def test_dates_off_and_extra_dates(clients, helper):
    off = {"first": DAY.isoformat(), "last": (DAY + dt.timedelta(days=2)).isoformat(), "start": "00:00", "end": "24:00", "available": False}
    assert _put(clients, helper, dates=[off])["dates"] == [off]   # three days are one line again
    assert _near(clients) == 0 and _near(clients, day=DAY + dt.timedelta(days=2)) == 0
    assert _near(clients, day=DAY + dt.timedelta(days=3)) == 1

    part = {**off, "last": off["first"], "start": "12:00", "end": "15:00"}
    assert _put(clients, helper, dates=[part])["dates"] == [part]
    assert _near(clients, "10:00", 2) == 1 and _near(clients, "11:00", 2) == 0 and _near(clients, "15:00", 2) == 1

    other_day = {"weekday": (WD + 1) % 7, "start": "09:00", "end": "18:00"}
    extra = {**part, "start": "10:00", "end": "16:00", "available": True}
    _put(clients, helper, weekly=[other_day], dates=[extra])
    assert _near(clients) == 1 and _near(clients, "15:00", 2) == 0
    _put(clients, helper, weekly=[other_day], dates=[extra, part])   # both: not free wins
    assert _near(clients, "10:00", 2) == 1 and _near(clients, "11:00", 2) == 0

    past = {**off, "first": (W.today() - dt.timedelta(days=5)).isoformat(), "last": W.today().isoformat()}
    assert _put(clients, helper, dates=[past])["dates"][0]["first"] == W.today().isoformat()
    assert _put(clients, helper, dates=[{**past, "last": past["first"]}])["dates"] == []


def test_wrong_times_change_nothing(clients, helper):
    day = {"first": DAY.isoformat(), "last": DAY.isoformat()}
    before = _put(clients, helper, weekly=[{"weekday": WD}], dates=[day])
    assert "after the start" in _put(clients, helper, 400, weekly=[{"weekday": WD, "start": "18:00", "end": "09:00"}])["detail"]
    assert "last date" in _put(clients, helper, 400, dates=[{**day, "last": W.today().isoformat()}])["detail"]
    assert "12 months" in _put(clients, helper, 400, dates=[{**day, "last": (DAY + dt.timedelta(days=500)).isoformat()}])["detail"]
    _put(clients, helper, 422, weekly=[{"weekday": 7}])
    _put(clients, helper, 422, weekly=[{"weekday": WD, "start": "9am"}])
    b = clients["booking_service"]
    r = b.put("/helpers/me", headers=H(helper), json={"skills": ["tech_setup"], "pincode": PIN, "availability": {"weekly": [{"weekday": 1, "start": "18:00", "end": "09:00"}], "dates": []}})
    assert r.status_code == 400
    me = b.get("/helpers/me", headers=H(helper)).json()
    assert me["profile"]["skills"] == ["errands"] and me["availability"] == {k: before[k] for k in ALL}
    assert b.put("/helpers/me/availability", headers=H(_customer(clients, "hr-c0@test.in")), json=ALL).status_code == 403


def test_said_at_registration_and_kept_when_the_profile_is_saved(clients):
    b, week = clients["booking_service"], [{"weekday": 0, "start": "09:00", "end": "17:00"}]
    h = sign_up(clients, "companion", "hr-new@test.in", "companion", "New")
    body = {"skills": ["errands"], "pincode": "201301"}
    d = b.put("/helpers/me", headers=H(h), json={**body, "availability": {"weekly": week, "dates": []}}).json()
    assert d["profile"]["status"] == "pending" and d["availability"]["weekly"] == week
    assert b.put("/helpers/me", headers=H(h), json=body).json()["availability"]["weekly"] == week
    rows = b.get("/admin/helpers?status=pending", headers=H(_admin(clients))).json()
    assert next(r for r in rows if r["user_id"] == _id(h))["availability"]["weekly"] == week
    assert b.post(f"/internal/account/{_id(h)}/erase").status_code in (401, 403)
    W.clear(uuid.UUID(_id(h)))
    assert W.get(uuid.UUID(_id(h))) == ALL


def test_bookings_follow_it(clients, helper, sent):  # noqa: F811
    b, c = clients["booking_service"], _customer(clients, "hr-c1@test.in")
    _put(clients, helper, weekly=[{"weekday": WD, "start": "09:00", "end": "18:00"}])
    r = _book(clients, c, "19:00")
    assert r.status_code == 409 and "No helper near you" in r.json()["detail"]
    r = _book(clients, c, "19:00", helper_id=_id(helper))
    assert r.status_code == 409 and "from 9:00 AM to 6:00 PM" in r.json()["detail"]
    sent.clear()
    tid = _book(clients, c).json()["task_id"]
    assert (_id(helper), "task_open") in sent
    jobs = lambda: [j["task_id"] for j in b.get("/tasks/jobs/open", headers=H(helper)).json()["jobs"]]   # noqa: E731
    count = lambda: b.get("/tasks/jobs/waiting", headers=H(helper)).json()["requests"]   # noqa: E731
    assert tid in jobs() and count() == 1
    off = {"first": DAY.isoformat(), "last": DAY.isoformat()}
    assert _put(clients, helper, dates=[off])["jobs_outside"] == []   # only a request so far
    assert tid not in jobs() and count() == 0
    _put(clients, helper)
    assert tid in jobs() and count() == 1

    assert b.post(f"/tasks/{tid}/take", headers=H(helper)).status_code == 200
    d = _put(clients, helper, dates=[off])            # an accepted job stays, and they are told
    assert [j["task_id"] for j in d["jobs_outside"]] == [tid]
    assert get_store().get("tasks", {"task_id": uuid.UUID(tid)})["status"] == "assigned"
    assert b.post(f"/tasks/{tid}/cancel", headers=H(c), json={}).status_code == 200


def test_regular_visits(clients, helper):
    b, c = clients["booking_service"], _customer(clients, "hr-c2@test.in")
    _put(clients, helper, weekly=[{"weekday": WD, "start": "09:00", "end": "18:00"}],
         dates=[{"first": DAY.isoformat(), "last": DAY.isoformat()}])
    plan = {"service_slug": "errands", "helper_id": _id(helper), "weekdays": [WD], "start": "10:00", "hours": 2,
            "starts_on": W.today().isoformat(), "address": "12 MG Road", "pincode": PIN}
    r = b.post("/tasks/plans", headers=H(c), json={**plan, "weekdays": [(WD + 1) % 7]})
    assert r.status_code == 409 and "don't work on" in r.json()["detail"]
    r = b.post("/tasks/plans", headers=H(c), json=plan)
    assert r.status_code == 200, r.text
    pid = r.json()["plan_id"]
    assert b.post(f"/tasks/plans/{pid}/accept", headers=H(helper)).status_code == 200
    visits = {t["day"]: t["status"] for t in get_store().scan("tasks", limit=20000) if str(t.get("plan_id")) == pid}
    assert visits.pop(DAY) == "open"                  # their day off: they are asked about this one
    assert visits and set(visits.values()) == {"assigned"}
    assert b.post(f"/tasks/plans/{pid}/end", headers=H(c)).status_code == 200
    assert T._free(uuid.UUID(_id(helper)), T._local(DAY + dt.timedelta(days=7), "10:00"), 120)
