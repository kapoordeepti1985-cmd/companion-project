"""Customers sign up and book while online payment is off (the default): they pay the helper after the job, can book
for a parent, and phones, addresses and health notes stay private until a helper has taken the job."""
import datetime as dt
import uuid

import pytest

from common.store import get_store
from tests.conftest import H, phone_of, sign_up
from tests.test_tasks import _admin, _helper, _wallet

pytestmark = pytest.mark.default_features   # the real switches: online payment off, companion listing off
DAY = (dt.date.today() + dt.timedelta(days=3)).isoformat()
ORDER = {"service_slug": "elder_company", "day": DAY, "start": "10:30", "hours": 2, "address": "B-12, Sector 50, Noida",
         "landmark": "Opposite the park", "pincode": "201301"}
PAPA = {"name": "Ramesh", "relation": "Father", "phone": "98100 12345", "language": "Hindi", "notes": "Uses a walking stick",
        "emergency_name": "Dr Rao", "emergency_phone": "+1 415 555 0100", "address": "B-12, Sector 50, Noida", "pincode": "201301"}


def _customer(clients, email, phone=True):
    c = sign_up(clients, "companion", email, "seeker", email.split("@")[0].title())
    if phone:
        assert clients["auth_service"].put("/auth/me/phone", headers=H(c), json={"phone": phone_of(email)}).json()["phone"] == phone_of(email)
    return c


def _care_helper(clients, email, admin):
    h = _helper(clients, email, ["elder_company"], admin, badges=["elder_company"])
    clients["auth_service"].put("/auth/me/phone", headers=H(h), json={"phone": phone_of(email)})
    return h


def _start_now(task_id):
    get_store().update("tasks", {"task_id": uuid.UUID(task_id)}, {"starts_at": dt.datetime.now(dt.timezone.utc) + dt.timedelta(minutes=10)})


def _happy_code(b, cust, hp, task_id):
    """The customer reads out the code on their booking and the helper enters it."""
    code = b.get(f"/tasks/{task_id}", headers=H(cust)).json()["helpers"][0]["finish_otp"]
    return b.post(f"/tasks/{task_id}/finish-code", headers=H(hp), json={"otp": code})


def test_sign_up_asks_for_a_phone_and_not_who_you_want_to_spend_time_with(clients):
    a = clients["auth_service"]

    def token(email):
        code = a.post("/auth/otp/request", json={"app": "companion", "email": email}).json()["dev_code"]
        return a.post("/auth/otp/verify", json={"app": "companion", "email": email, "code": code}).json()["signup_token"]
    base = {"date_of_birth": "1985-05-05", "gender": "woman", "role": "seeker", "display_name": "Anita", "pincode": "201301"}
    assert a.post("/auth/signup", json={**base, "signup_token": token("db-new@test.in"), "phone": "12345"}).status_code == 400
    r = a.post("/auth/signup", json={**base, "signup_token": token("db-new@test.in"), "phone": "098765 43210"})
    assert r.status_code == 200 and r.json()["user"]["phone"] == "+919876543210"
    row = get_store().get("users", {"user_id": uuid.UUID(r.json()["user"]["user_id"])})
    assert row["phone"].startswith("enc:") and row["prefers"] is None


def _token(a, email):
    code = a.post("/auth/otp/request", json={"app": "companion", "email": email}).json()["dev_code"]
    return a.post("/auth/otp/verify", json={"app": "companion", "email": email, "code": code}).json()["signup_token"]


def test_short_sign_up_is_for_customers_only(clients):
    a, b = clients["auth_service"], clients["booking_service"]
    base = {"signup_token": _token(a, "quick@test.in"), "role": "seeker", "display_name": "Quick", "phone": phone_of("quick@test.in")}
    assert a.post("/auth/signup", json=base).status_code == 400                                             # 18+ not confirmed
    assert a.post("/auth/signup", json={**base, "adult": True, "phone": ""}).status_code == 400
    assert a.post("/auth/signup", json={**base, "adult": True, "role": "companion"}).status_code == 400      # helpers: every field
    assert a.post("/auth/signup", json={**base, "adult": True, "date_of_birth": "2015-01-01"}).status_code == 400
    assert a.post("/auth/signup", json={**base, "adult": True, "password": "short"}).status_code == 422
    r = a.post("/auth/signup", json={**base, "adult": True})
    assert r.status_code == 200 and r.json()["user"]["has_password"] is False
    assert clients["profile_service"].get("/profiles/me", headers=H(r.json())).json()["age"] is None
    assert b.post("/tasks", headers=H(r.json()), json=ORDER).status_code == 200


def test_password_sign_in(clients, monkeypatch):
    a = clients["auth_service"]

    def login(email, password):
        return a.post("/auth/password/login", json={"app": "companion", "email": email, "password": password})
    r = a.post("/auth/signup", json={"signup_token": _token(a, "pw@test.in"), "role": "seeker", "display_name": "Pw", "phone": phone_of("pw@test.in"),
                                     "adult": True, "password": "mango tree 9"})
    assert r.json()["user"]["has_password"] is True and "password_hash" not in r.text
    assert login("PW@test.in", "mango tree 9").status_code == 200
    none = login("nobody@test.in", "mango tree 9")
    wrong = login("pw@test.in", "mango tree 8")
    assert wrong.status_code == none.status_code == 400 and wrong.json() == none.json()

    # a new password needs a fresh code, and signs out the other devices
    old = r.json()
    assert a.put("/auth/me/password", headers=H(old), json={"code": "000000", "password": "banana leaf 7"}).status_code == 400
    code = a.post("/auth/otp/request", json={"app": "companion", "email": "pw@test.in"}).json()["dev_code"]
    assert a.put("/auth/me/password", headers=H(old), json={"code": code, "password": "banana leaf 7"}).status_code == 200
    a.cookies.clear()
    assert a.post("/auth/refresh", json={"refresh_token": old["refresh_token"]}).status_code == 401
    assert login("pw@test.in", "mango tree 9").status_code == 400 and login("pw@test.in", "banana leaf 7").status_code == 200

    # too many wrong passwords lock the password, not the emailed codes
    from common.config import settings
    monkeypatch.setattr(settings, "login_fail_limit", 4)
    for _ in range(4):
        login("pw@test.in", "guess")
    assert login("pw@test.in", "banana leaf 7").status_code == 429
    assert a.post("/auth/otp/request", json={"app": "companion", "email": "pw@test.in"}).status_code == 200
    a.cookies.clear()


def test_book_for_a_parent_and_pay_the_helper_after_the_visit(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust, hp = _customer(clients, "db-priya@test.in"), _care_helper(clients, "db-sunil@test.in", a)
    assert b.get("/service-catalogue").json()["online_payment"] is False
    papa = b.post("/tasks/people", headers=H(cust), json=PAPA).json()
    assert papa["phone"] == "+919810012345" and papa["emergency_phone"] == "+14155550100"

    # nothing in the wallet, and the booking still goes through
    r = b.post("/tasks", headers=H(cust), json={**ORDER, "person_id": papa["person_id"], "helper_id": hp["user"]["user_id"]})
    assert r.status_code == 200, r.text
    t = r.json()
    assert t["pay_mode"] == "direct" and t["amount_paise"] == 49800 and t["fee_paise"] == 0 and t["visit_for"]["name"] == "Ramesh"
    row = get_store().get("tasks", {"task_id": uuid.UUID(t["task_id"])})
    assert all(row[k].startswith("enc:") for k in ("address", "landmark", "visit_for"))

    # before accepting, the helper sees the area and the pay, and nothing personal
    job = b.get("/tasks/jobs/open", headers=H(hp)).json()["jobs"][0]
    assert job["my_share_paise"] == 49800 and job["address"] is None and job["visit_for"] is None and "customer_phone" not in job
    took = b.post(f"/tasks/{t['task_id']}/take", headers=H(hp)).json()
    assert took["address"] == "B-12, Sector 50, Noida" and took["landmark"] == "Opposite the park"
    assert took["visit_for"]["notes"] == "Uses a walking stick" and took["customer_phone"] == phone_of("db-priya@test.in")

    mine = b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()
    assert mine["helpers"][0]["phone"] == phone_of("db-sunil@test.in")
    _start_now(t["task_id"])
    assert b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": mine["helpers"][0]["start_otp"]}).status_code == 200
    b.post(f"/tasks/{t['task_id']}/finish", headers=H(hp), json={"note": "A walk and the newspaper."})
    end = _happy_code(b, cust, hp, t["task_id"]).json()
    assert end["status"] == "completed" and not b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["refund_paise"]
    assert _wallet(clients, hp)["balance_paise"] == 0 and _wallet(clients, cust)["balance_paise"] == 0   # no money moved here
    after = b.get(f"/tasks/{t['task_id']}", headers=H(hp)).json()
    assert after["visit_for"] is None and "customer_phone" not in after   # the job is over
    assert b.post(f"/tasks/{t['task_id']}/review", headers=H(cust), json={"helper_id": hp["user"]["user_id"], "rating": 5}).status_code == 200
    assert b.get("/helpers/me", headers=H(hp)).json()["trust"]["tasks_done"] == 1


def test_only_the_happy_code_completes_a_job_paid_directly(clients, monkeypatch):
    from booking_service import tasks as bt
    from common import notices
    b, a = clients["booking_service"], _admin(clients)
    sent, real = [], bt._notify
    monkeypatch.setattr(bt, "_notify", lambda u, k, p: (sent.append((str(u), k, p)), real(u, k, p)))
    cust, hp = _customer(clients, "db-code@test.in"), _care_helper(clients, "db-codeh@test.in", a)
    uid, hid = cust["user"]["user_id"], hp["user"]["user_id"]
    see = lambda i: b.get(f"/tasks/{i}", headers=H(cust)).json()   # noqa: E731

    def finished():
        t = b.post("/tasks", headers=H(cust), json={**ORDER, "helper_id": hid}).json()["task_id"]
        assert b.post(f"/tasks/{t}/take", headers=H(hp)).status_code == 200
        _start_now(t)
        assert b.post(f"/tasks/{t}/start", headers=H(hp), json={"otp": see(t)["helpers"][0]["start_otp"]}).status_code == 200
        assert "finish_otp" not in see(t)["helpers"][0]
        shown = b.post(f"/tasks/{t}/finish", headers=H(hp), json={"note": "All done."})
        assert shown.json()["status"] == "done" and "finish_otp" not in shown.text
        return t

    t = finished()
    code = see(t)["helpers"][0]["finish_otp"]
    mail = next(p for u, k, p in sent if u == uid and k == "task_done")
    _, text, _ = notices.render("task_done", {**mail, "pay": "direct"}, get_store().get("users", {"user_id": uuid.UUID(uid)}))
    assert code in text and "498" in text and "by itself" not in text       # the amount to pay and the code

    # no button and no timer completes it: one reminder each, and our team sees it
    assert b.post(f"/tasks/{t}/confirm", headers=H(cust)).status_code == 409
    get_store().update("tasks", {"task_id": uuid.UUID(t)}, {"done_at": dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=3)})
    bt.sweep()
    bt.sweep()
    assert see(t)["status"] == "done" and see(t)["helpers"][0]["finish_otp"] == code
    assert [(u, k) for u, k, _ in sent if k.startswith("task_code_wanted")] == [(uid, "task_code_wanted"), (hid, "task_code_wanted_helper")]
    assert t in {x["task_id"] for x in b.get("/admin/tasks?status=attention", headers=H(a)).json()}
    assert bt.open_tasks_for(uuid.UUID(uid)) == 0                             # a missing code doesn't keep the account open

    wrong = f"{(int(code) + 1) % 10000:04d}"
    assert b.post(f"/tasks/{t}/finish-code", headers=H(hp), json={"otp": wrong}).status_code == 400
    assert b.post(f"/tasks/{t}/finish-code", headers=H(hp), json={"otp": code}).json()["status"] == "completed"

    # the customer can't be reached: our team completes it
    t = finished()
    r = b.post(f"/admin/tasks/{t}/resolve", headers=H(a), json={"outcome": "pay_helpers"})
    assert r.status_code == 200 and see(t)["status"] == "completed"
    assert _wallet(clients, hp)["balance_paise"] == 0


def test_declined_expired_cancelled_and_closed_bookings_touch_no_money(clients):
    from booking_service import tasks as bt
    b, a = clients["booking_service"], _admin(clients)
    cust, hp = _customer(clients, "db-neha@test.in"), _care_helper(clients, "db-hari@test.in", a)
    pick = {**ORDER, "helper_id": hp["user"]["user_id"]}
    book = lambda: b.post("/tasks", headers=H(cust), json=pick).json()["task_id"]   # noqa: E731
    status = lambda i: b.get(f"/tasks/{i}", headers=H(cust)).json()                 # noqa: E731

    t = book()
    b.post(f"/tasks/{t}/decline", headers=H(hp))
    assert status(t)["status"] == "cancelled" and not status(t)["refund_paise"]

    t = book()
    get_store().update("tasks", {"task_id": uuid.UUID(t)}, {"respond_by": dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)})
    bt.sweep()
    assert status(t)["status"] == "expired"

    # the helper took it and never came: the customer can still cancel, and owes nothing
    t = book()
    b.post(f"/tasks/{t}/take", headers=H(hp))
    get_store().update("tasks", {"task_id": uuid.UUID(t)}, {"starts_at": dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=3)})
    assert b.post(f"/tasks/{t}/cancel", headers=H(cust), json={"reason": "Nobody came"}).json()["status"] == "cancelled"
    assert not status(t)["refund_paise"]

    t = book()
    b.post(f"/tasks/{t}/take", headers=H(hp))
    b.post(f"/tasks/{t}/dispute", headers=H(cust), json={"reason": "Wrong address"})
    r = b.post(f"/admin/tasks/{t}/resolve", headers=H(a), json={"outcome": "refund_customer"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled" and r.json()["customer_phone"] == phone_of("db-neha@test.in")
    assert _wallet(clients, hp)["balance_paise"] == 0


def test_a_phone_is_needed_and_unpaid_bookings_are_limited(clients):
    b = clients["booking_service"]
    no_phone = _customer(clients, "db-nophone@test.in", phone=None)
    r = b.post("/tasks", headers=H(no_phone), json=ORDER)
    assert r.status_code == 400 and "phone" in r.json()["detail"]
    cust = _customer(clients, "db-many@test.in")
    for _ in range(5):
        assert b.post("/tasks", headers=H(cust), json=ORDER).status_code == 200
    assert b.post("/tasks", headers=H(cust), json=ORDER).status_code == 409


def test_people_are_private_and_erased_with_the_account(clients):
    a, b, admin = clients["auth_service"], clients["booking_service"], _admin(clients)
    cust, other = _customer(clients, "db-own@test.in"), _customer(clients, "db-other@test.in")
    pid = b.post("/tasks/people", headers=H(cust), json=PAPA).json()["person_id"]
    assert b.get("/tasks/people", headers=H(other)).json() == []
    assert b.put(f"/tasks/people/{pid}", headers=H(other), json=PAPA).status_code == 404
    assert b.delete(f"/tasks/people/{pid}", headers=H(other)).status_code == 404
    assert b.post("/tasks", headers=H(other), json={**ORDER, "person_id": pid}).status_code == 404
    assert b.put(f"/tasks/people/{pid}", headers=H(cust), json={**PAPA, "language": "Punjabi"}).json()["language"] == "Punjabi"

    t = b.post("/tasks", headers=H(cust), json={**ORDER, "person_id": pid}).json()["task_id"]
    b.post(f"/tasks/{t}/cancel", headers=H(cust))
    uid = uuid.UUID(cust["user"]["user_id"])
    assert a.delete(f"/admin/users/{uid}", headers=H(admin)).json() == {"deleted": True}
    assert get_store().select("care_people", {"customer_id": uid}) == []
    assert get_store().get("tasks", {"task_id": uuid.UUID(t)})["visit_for"] is None
    assert get_store().get("users", {"user_id": uid})["phone"] is None


def test_a_booking_keeps_the_way_it_was_paid_when_the_switch_changes(clients):
    from common import features
    b, a, p = clients["booking_service"], _admin(clients), clients["profile_service"]
    cust, hp = _customer(clients, "db-switch@test.in"), _care_helper(clients, "db-kiran@test.in", a)
    t = b.post("/tasks", headers=H(cust), json={**ORDER, "helper_id": hp["user"]["user_id"]}).json()["task_id"]
    try:
        assert clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "online_payment", "enabled": True}).status_code == 200
        assert b.post("/tasks", headers=H(cust), json=ORDER).status_code == 402   # now the wallet is needed
        assert b.post(f"/tasks/{t}/take", headers=H(hp)).json()["my_share_paise"] == 49800
        assert b.post(f"/tasks/{t}/cancel", headers=H(cust)).json()["status"] == "cancelled"   # no wallet hold to release
    finally:
        get_store().delete("feature_flags", {"app": "companion", "key": "online_payment"})
        features.clear_cache()


def test_notices_never_mention_a_wallet_when_paying_directly(clients):
    from common import notices
    cust = _customer(clients, "db-mail@test.in")
    user = get_store().get("users", {"user_id": uuid.UUID(cust["user"]["user_id"])})
    kinds = ["task_booked", "task_requested", "task_request", "task_declined", "task_assigned", "task_helper_left", "task_started", "task_done",
             "task_completed", "task_cancelled", "task_expired", "task_code_reset", "task_code_wanted", "task_code_wanted_helper", "task_paid", "task_disputed", "task_cancelled_helper"]
    for k in kinds:
        subject, text, _ = notices.render(k, {"task_id": str(uuid.uuid4()), "title": "Errands", "amount_paise": 100, "pay": "direct"}, user)
        assert "wallet" not in (subject + text).lower() and "held" not in text.lower(), (k, text)


def test_hospital_visit_is_one_price_for_up_to_four_hours(clients):
    b, a = clients["booking_service"], _admin(clients)
    item = next(s for s in b.get("/service-catalogue").json()["services"] if s["slug"] == "hospital_visit")
    assert (item["price_type"], item["price_paise"], item["duration_minutes"], item["needs_badge"]) == ("fixed", 129900, 240, True)
    cust = _customer(clients, "db-hosp@test.in")
    order = {**ORDER, "service_slug": "hospital_visit"}
    plain = _helper(clients, "db-nocare@test.in", ["hospital_visit"], a)
    r = b.post("/tasks", headers=H(cust), json={**order, "helper_id": plain["user"]["user_id"]})
    assert r.status_code == 409   # not cleared for care work
    hp = _helper(clients, "db-hosphelper@test.in", ["hospital_visit"], a, badges=["hospital_visit"])
    t = b.post("/tasks", headers=H(cust), json={**order, "helper_id": hp["user"]["user_id"]}).json()
    assert t["amount_paise"] == 129900 and t["hours"] is None and t["duration_minutes"] == 240   # hours sent are ignored
    job = b.get("/tasks/jobs/open", headers=H(hp)).json()["jobs"][0]
    assert job["duration_minutes"] == 240 and job["my_share_paise"] == 129900 and job["address"] is None
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(hp)).status_code == 200
    _start_now(t["task_id"])
    otp = b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["helpers"][0]["start_otp"]
    assert b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": otp}).status_code == 200
    assert b.post(f"/tasks/{t['task_id']}/finish", headers=H(hp), json={"note": "Seen by the doctor, medicines bought."}).status_code == 200
    assert _happy_code(b, cust, hp, t["task_id"]).json()["status"] == "completed"
