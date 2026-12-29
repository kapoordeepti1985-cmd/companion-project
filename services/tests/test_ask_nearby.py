"""A normal booking goes to every suitable helper nearby at the same time, and the first to accept gets it."""
import datetime as dt
import threading
import uuid

import pytest
from fastapi import HTTPException

from booking_service import tasks as T
from common.config import settings
from common.store import get_store
from tests.conftest import H
from tests.test_marketplace import ORDER, _customer, _id, _task, sent  # noqa: F401  (sent: a fixture)
from tests.test_tasks import _admin, _helper

pytestmark = pytest.mark.default_features

PIN = {"errands": "700001", "tech_setup": "781001", "gift_wrapping": "751001"}   # places no other test uses


@pytest.fixture(autouse=True)
def _off_the_front_page(clients):
    """The well rated helpers made here must not push other tests' helpers off the front page."""
    yield
    for h in get_store().scan("helper_profiles", limit=20000):
        if h.get("pincode") in PIN.values():
            get_store().update("helper_profiles", {"user_id": h["user_id"]}, {"rating_count": 0, "rating_sum": 0})


def _near(clients, tag, admin, slug, n):
    out = [_helper(clients, f"{tag}{i}@test.in", [slug], admin) for i in range(n)]
    for i, h in enumerate(out):   # the first is the best rated
        get_store().update("helper_profiles", {"user_id": uuid.UUID(_id(h))},
                           {"pincode": PIN[slug], "city": None, "rating_count": 100, "rating_sum": 500 - 10 * i})
    return out


def _book(clients, cust, slug, **more):
    return clients["booking_service"].post("/tasks", headers=H(cust), json={**ORDER, "service_slug": slug, "hours": 1, "pincode": PIN[slug], **more})


def _jobs(clients, h):
    return {j["task_id"]: j for j in clients["booking_service"].get("/tasks/jobs/open", headers=H(h)).json()["jobs"]}


def _count(clients, h):
    return clients["booking_service"].get("/tasks/jobs/waiting", headers=H(h)).json()["requests"]


def _set(tid, **values):
    get_store().update("tasks", {"task_id": uuid.UUID(tid)}, values)


def test_first_to_accept_gets_it_and_it_disappears_for_the_others(clients, sent):  # noqa: F811
    b, a = clients["booking_service"], _admin(clients)
    c = _customer(clients, "an-c1@test.in")
    near = f"/helpers/near/errands?pincode={PIN['errands']}&day={ORDER['day']}&start={ORDER['start']}&hours=1"
    assert b.get(near).json() == {"helpers": 0}
    r = _book(clients, c, "errands")
    assert r.status_code == 409 and "No helper near you" in r.json()["detail"]   # said before anything is booked or paid
    assert b.get("/tasks/mine", headers=H(c)).json() == []

    one, two, three = _near(clients, "an-e", a, "errands", 3)
    assert b.get(near).json() == {"helpers": 3}
    t = _book(clients, c, "errands").json()
    tid = t["task_id"]
    assert t["asked_count"] == 3 and t["respond_by"] and "asked" not in t   # how many, never who
    assert {u for u, k in sent if k == "task_open"} == {_id(one), _id(two), _id(three)}
    assert all(_jobs(clients, h)[tid]["asked_me"] and _count(clients, h) == 1 for h in (one, two, three))

    assert b.post(f"/tasks/{tid}/decline", headers=H(three)).status_code == 200   # gone for this one only
    assert tid not in _jobs(clients, three) and _count(clients, three) == 0
    assert _task(tid)["status"] == "open" and tid in _jobs(clients, one)

    assert b.post(f"/tasks/{tid}/take", headers=H(two)).status_code == 200
    r = b.post(f"/tasks/{tid}/take", headers=H(one))
    assert r.status_code == 409 and "faster" in r.json()["detail"]
    assert tid not in _jobs(clients, one) and _count(clients, one) == 0
    seen = b.get(f"/tasks/{tid}", headers=H(c)).json()
    assert seen["status"] == "assigned" and [h["helper_id"] for h in seen["helpers"]] == [_id(two)]
    assert (_id(c), "task_assigned") in sent
    assert b.get(near).json() == {"helpers": 2}   # the one with the job isn't free then

    # the helper steps back: the others are asked again, with a new time limit
    sent.clear()
    assert b.post(f"/tasks/{tid}/leave", headers=H(two), json={}).status_code == 200
    assert {u for u, k in sent if k == "task_open"} == {_id(one)}   # not the one who left, nor the one who said no
    assert _task(tid)["status"] == "open" and _task(tid)["respond_by"] > T.now()


def test_nobody_accepts(clients, sent):  # noqa: F811
    b, a = clients["booking_service"], _admin(clients)
    c = _customer(clients, "an-c2@test.in")
    h = _near(clients, "an-t", a, "tech_setup", 1)[0]
    tid = _book(clients, c, "tech_setup").json()["task_id"]
    attention = lambda: next((t for t in b.get("/admin/tasks?status=attention", headers=H(a)).json() if t["task_id"] == tid), None)  # noqa: E731
    assert attention() is None
    _set(tid, created_at=T.now() - dt.timedelta(minutes=20), respond_by=T.now() + dt.timedelta(minutes=10))
    assert attention()["behind"] == "no_answer" and attention()["asked"][0]["helper_id"] == _id(h)   # our team can phone them
    _set(tid, respond_by=T.now() - dt.timedelta(seconds=1))
    assert _count(clients, h) == 0 and tid not in _jobs(clients, h)
    assert b.post(f"/tasks/{tid}/take", headers=H(h)).status_code == 409
    T.sweep()
    assert _task(tid)["status"] == "expired" and (_id(c), "task_expired") in sent


def test_more_helpers_are_asked_in_groups(clients, sent, monkeypatch):  # noqa: F811
    b, a = clients["booking_service"], _admin(clients)
    monkeypatch.setattr(settings, "helpers_asked_at_once", 2)
    c = _customer(clients, "an-c3@test.in")
    team = _near(clients, "an-g", a, "gift_wrapping", 5)
    told = lambda: [u for u, k in sent if k == "task_open"]  # noqa: E731
    tid = _book(clients, c, "gift_wrapping").json()["task_id"]
    assert told() == [_id(team[0]), _id(team[1])]   # the best rated first
    T.sweep()
    assert len(told()) == 2   # not before their time is over
    _set(tid, ask_next_at=T.now() - dt.timedelta(seconds=1))
    T.sweep()
    T.sweep()
    assert told()[2:] == [_id(team[2]), _id(team[3])]
    for h in team[:4]:   # all of them say no: the last one is asked straight away
        assert b.post(f"/tasks/{tid}/decline", headers=H(h)).status_code == 200
    T.sweep()
    assert told()[4:] == [_id(team[4])] and _task(tid)["status"] == "open"
    assert _count(clients, team[4]) == 1


@pytest.mark.parametrize("places", [1, 3])
def test_many_accept_at_the_same_moment(clients, places):
    """Exactly as many as there are places get in, never more and never nobody."""
    task_id, s = uuid.uuid4(), get_store()
    cust, *team = [uuid.UUID(_id(_customer(clients, f"an-m{places}-{i}@test.in"))) for i in range(9)]
    row = {"task_id": task_id, "customer_id": cust, "kind": "shift" if places > 1 else "task", "service_slug": "errands", "service_name": "Errands",
           "helpers_needed": places, "amount_paise": 30000, "fee_paise": 0, "status": "open", "starts_at": T.now() + dt.timedelta(days=2),
           "created_at": T.now(), "updated_at": T.now()}
    s.insert("tasks", row)
    ready, got = threading.Barrier(8), []

    def accept(helper):
        ready.wait()
        try:
            T._assign(row, helper)
            got.append(helper)
        except HTTPException as e:
            assert e.status_code == 409
    threads = [threading.Thread(target=accept, args=(h,)) for h in team]
    [x.start() for x in threads]
    [x.join() for x in threads]
    assert len(got) == places and {x["helper_id"] for x in T._assignments(task_id)} == set(got)
    assert s.get("tasks", {"task_id": task_id})["status"] == "assigned"
    s.update("tasks", {"task_id": task_id}, {"status": "cancelled"})   # this bare row must not reach other tests' job boards


def test_a_cancelled_booking_cannot_be_taken_at_the_last_moment(clients):
    task_id, s = uuid.uuid4(), get_store()
    cust, helper = (uuid.UUID(_id(_customer(clients, f"an-x{i}@test.in"))) for i in (1, 2))
    row = {"task_id": task_id, "customer_id": cust, "kind": "task", "service_slug": "errands", "service_name": "Errands", "helpers_needed": 1,
           "amount_paise": 30000, "fee_paise": 0, "status": "open", "starts_at": T.now() + dt.timedelta(days=2), "created_at": T.now(), "updated_at": T.now()}
    s.insert("tasks", {**row, "status": "cancelled"})   # it was still open when the helper pressed "Accept"
    with pytest.raises(HTTPException):
        T._assign(row, helper)
    assert T._assignments(task_id) == []


def test_time_to_accept():
    def at(day, h, m=0):
        return dt.datetime(2027, 1, day, h, m, tzinfo=T.TZ)
    assert T._accept_by(at(4, 10), at(4, 18)) == (at(4, 10, 30), at(4, 10, 10))    # today: 30 minutes, the next group after 10
    assert T._accept_by(at(4, 10), at(5, 18)) == (at(4, 12), at(4, 10, 30))        # tomorrow: 2 hours, after 30 minutes
    assert T._accept_by(at(4, 10), at(9, 9)) == (at(5, 10), at(4, 12))             # later: 24 hours, after 2
    assert T._accept_by(at(4, 21), at(5, 18))[0] == at(5, 9)                       # the night doesn't count
    assert T._accept_by(at(4, 23), at(5, 18))[0] == at(5, 10)
    assert T._accept_by(at(4, 21, 30), at(5, 9))[0] == at(5, 7)                    # the next morning: open overnight, closes 2 hours before
    assert T._accept_by(at(4, 6), at(4, 18))[0] == at(4, 8, 30)
    assert T._accept_by(at(4, 10), at(4, 10, 40))[0] == at(4, 10, 20)              # very soon: halfway
