"""Ratings both ways after a completed job: the customer rates the helper (public), the helper rates the customer
(private: helpers see the average, admins see everything, the customer never sees it)."""
import uuid

from booking_service import tasks as T
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_happy_code import _ago, _enter, _finish, _id, _see, _start, _taken
from tests.test_tasks import _admin, _helper


def _private(text):
    return [k for k in ("customer_score", "customer_rated", "rated_customer", "Shouted") if k in text]


def test_both_sides_rate_each_other_and_the_customer_never_sees_theirs(clients):
    b, a = clients["booking_service"], _admin(clients)
    c, h, tid = _taken(clients, "cr-main", _ago(minutes=1))
    rate = lambda who, stars, note="": b.post(f"/tasks/{tid}/rate-customer", headers=H(who), json={"rating": stars, "body": note})   # noqa: E731
    page = lambda: b.get("/tasks/jobs/ratings", headers=H(h)).json()   # noqa: E731
    assert rate(h, 4).status_code == 404                      # not started yet
    _start(clients, c, h, tid)
    assert rate(h, 4).status_code == 400                      # not completed yet
    _finish(clients, h, tid)
    assert page() == {"rating": None, "ratings": 0, "jobs": []}
    assert _enter(clients, h, tid, _see(clients, c, tid)["helpers"][0]["finish_otp"]).json()["status"] == "completed"
    assert page()["jobs"][0]["gave_rating"] is None and page()["jobs"][0]["customer_name"] == "Asha"

    other = _helper(clients, "cr-other@test.in", ["errands"], a)
    assert rate(other, 1).status_code == 404 and rate(c, 5).status_code == 403
    assert rate(h, 6).status_code == 422
    assert rate(h, 2, "Shouted. Call 9876543210").status_code == 200
    assert rate(h, 5).status_code == 409                      # once for each job
    assert b.post(f"/tasks/{tid}/review", headers=H(c), json={"helper_id": _id(h), "rating": 5, "body": "Very kind"}).status_code == 200
    got = page()
    assert (got["rating"], got["ratings"]) == (5, 1)
    job = got["jobs"][0]
    assert (job["rating"], job["review"], job["gave_rating"]) == (5, "Very kind", 2)
    assert "9876543210" not in job["gave_note"]

    seen = _see(clients, c, tid)                              # the customer: their own rating, nothing about them
    assert seen["helpers"][0]["my_rating"] == 5 and seen["helpers"][0]["my_review"] == "Very kind"
    assert not _private(str(seen)) and not _private(b.get("/tasks/mine", headers=H(c)).text)
    assert b.get("/tasks/jobs/ratings", headers=H(c)).status_code == 403

    mine = _see(clients, h, tid)                              # helpers: the average, never another helper's words
    assert mine["customer_score"] == {"rating": 2, "ratings": 1} and mine["customer_rated"] == 2
    assert "Shouted" not in str(mine)
    row = next(t for t in b.get("/admin/tasks?status=completed", headers=H(a)).json() if t["task_id"] == tid)
    assert row["customer_score"]["ratings"] == 1 and row["helpers"][0]["rated_customer"] == 2 and "Shouted" in row["helpers"][0]["rated_customer_note"]

    T.erase_people(uuid.UUID(_id(c)))                         # the account is deleted for good
    assert get_store().select("customer_ratings", {"customer_id": uuid.UUID(_id(c))}) == []


def test_a_helper_who_left_or_a_cancelled_job_cannot_rate(clients):
    b = clients["booking_service"]
    c, h, tid = _taken(clients, "cr-left")
    assert b.post(f"/tasks/{tid}/cancel", headers=H(c), json={}).status_code == 200
    assert b.post(f"/tasks/{tid}/rate-customer", headers=H(h), json={"rating": 1}).status_code in (400, 404)
    assert b.get("/tasks/jobs/ratings", headers=H(h)).json()["jobs"] == []
    assert sign_up(clients, "companion", "cr-left-c@test.in", "seeker", "Asha")["user"]["user_id"] == _id(c)
