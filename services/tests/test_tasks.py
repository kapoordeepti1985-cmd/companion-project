"""Helper marketplace: feature switches, services and the platform margin, booking with the wallet hold, helpers
taking tasks, the start code, finishing, paying out, cancelling, shifts for businesses."""
import datetime as dt

import pytest

from tests.conftest import H, sign_up

DAY = (dt.date.today() + dt.timedelta(days=3)).isoformat()


def _admin(clients):
    return sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")


def _money(clients, who, rupees):
    pay = clients["payment_service"]
    assert pay.post("/wallet/recharge", json={"amount_paise": rupees * 100, "test_card_last4": "4242"},
                    headers=H(who)).status_code == 200


def _wallet(clients, who):
    return clients["payment_service"].get("/wallet/me", headers=H(who)).json()


def _helper(clients, email, skills, admin, badges=()):
    b = clients["booking_service"]
    h = sign_up(clients, "companion", email, "companion", email.split("@")[0].title())
    r = b.put("/helpers/me", headers=H(h), json={"skills": skills, "pincode": "201301", "college": "Amity University"})
    assert r.status_code == 200, r.text
    assert r.json()["profile"]["status"] == "pending"
    assert b.get("/tasks/jobs/open", headers=H(h)).json()["approved"] is False
    r = b.post(f"/admin/helpers/{h['user']['user_id']}/decide", headers=H(admin),
               json={"status": "approved", "badges": list(badges)})
    assert r.status_code == 200, r.text
    return h


@pytest.mark.default_features
def test_old_site_is_off_and_new_one_on_by_default(clients):
    p, a = clients["profile_service"], _admin(clients)
    f = p.get("/site/settings?app=companion").json()["features"]
    assert f["companion_booking"] is False and f["paid_chat"] is False and f["ai_saathi"] is False
    assert f["task_booking"] is True and f["helper_jobs"] is True and f["wallet"] is True
    rows = p.get("/admin/features", headers=H(a)).json()
    assert {r["group"] for r in rows} == {"old", "new", "core"}
    assert p.put("/admin/features", headers=H(a), json={"key": "wallet", "enabled": False}).status_code == 400
    seeker = sign_up(clients, "companion", "tk-flags@test.in", "seeker", "Flags")
    assert p.put("/admin/features", headers=H(seeker), json={"key": "paid_chat", "enabled": True}).status_code == 403
    # an old part stays reachable only when switched on again; nothing was deleted
    assert clients["booking_service"].post("/bookings", headers=H(seeker), json={}).status_code == 404
    risky = p.put("/admin/features", headers=H(a), json={"key": "companion_booking", "enabled": True})
    assert risky.status_code == 409 and "legal risk" in risky.json()["detail"]
    assert next(r for r in rows if r["key"] == "companion_booking")["risk"]
    on = p.put("/admin/features", headers=H(a), json={"key": "companion_booking", "enabled": True, "confirm_risk": True}).json()
    assert next(r for r in on if r["key"] == "companion_booking")["enabled"] is True
    from common import features
    from common.store import get_store
    get_store().delete("feature_flags", {"app": "companion", "key": "companion_booking"})   # back to the default
    features.clear_cache()


def test_book_take_start_finish_and_pay_with_the_margin(clients):
    b, a = clients["booking_service"], _admin(clients)
    cat = b.get("/service-catalogue").json()
    errands = next(s for s in cat["services"] if s["slug"] == "errands")
    assert errands["price_type"] == "hourly" and errands["price_paise"] == 19900
    assert b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 25}).json() == {"margin_percent": 25}
    assert b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 90}).status_code == 422

    cust = sign_up(clients, "companion", "tk-cust1@test.in", "seeker", "Meera")
    order = {"service_slug": "errands", "details": "Pharmacy and groceries, list on WhatsApp 9876543210", "day": DAY,
             "start": "10:30", "hours": 2, "address": "B-12, Sector 50, Noida", "pincode": "201301"}
    r = b.post("/tasks", headers=H(cust), json=order)
    assert r.status_code == 402 and "398" in r.json()["detail"]          # 2 hours x Rs 199, wallet empty
    _money(clients, cust, 500)
    t = b.post("/tasks", headers=H(cust), json=order).json()
    assert t["amount_paise"] == 39800 and t["fee_paise"] == 9950 and t["status"] == "open"
    assert "9876543210" not in (t["details"] or "")                       # phone numbers are masked
    assert _wallet(clients, cust)["held_paise"] == 39800

    hp = _helper(clients, "tk-ravi@test.in", ["errands"], a)
    other = _helper(clients, "tk-pets@test.in", ["dog_walk"], a, badges=["dog_walk"])
    jobs = b.get("/tasks/jobs/open", headers=H(hp)).json()["jobs"]
    job = next(j for j in jobs if j["task_id"] == t["task_id"])
    assert job["address"] is None and job["my_share_paise"] == 29850       # area only before taking; 75% is theirs
    assert "amount_paise" not in job and "fee_paise" not in job
    assert not any(j["task_id"] == t["task_id"] for j in b.get("/tasks/jobs/open", headers=H(other)).json()["jobs"])
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(other)).status_code == 403

    took = b.post(f"/tasks/{t['task_id']}/take", headers=H(hp)).json()
    assert took["address"] == "B-12, Sector 50, Noida" and took["status"] == "assigned"
    assert "start_otp" not in took["helpers"][0]                           # only the customer sees the code
    mine = b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()
    otp = mine["helpers"][0]["start_otp"]
    assert mine["helpers"][0]["name"] == "Tk-Ravi"

    assert b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": otp}).status_code == 400   # 3 days early
    # (starting opens an hour before the booked time; move the task closer for the test)
    from common.store import get_store
    import uuid
    get_store().update("tasks", {"task_id": uuid.UUID(t["task_id"])},
                       {"starts_at": dt.datetime.now(dt.timezone.utc) + dt.timedelta(minutes=10)})
    # starting: wrong codes are counted; five wrong ones make a new code
    for i in range(4):
        r = b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": "0000" if otp != "0000" else "1111"})
        assert r.status_code == 400
    r = b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": "0000" if otp != "0000" else "1111"})
    assert r.status_code == 429
    otp2 = b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["helpers"][0]["start_otp"]
    assert b.post(f"/tasks/{t['task_id']}/start", headers=H(hp), json={"otp": otp2}).json()["status"] == "in_progress"
    assert b.post(f"/tasks/{t['task_id']}/cancel", headers=H(cust)).status_code == 409   # too late to cancel now
    done = b.post(f"/tasks/{t['task_id']}/finish", headers=H(hp), json={"note": "Bought everything on the list, bill on the table."}).json()
    assert done["status"] == "done"
    assert _wallet(clients, hp)["balance_paise"] == 0                       # paid only once the customer confirms
    assert b.post(f"/tasks/{t['task_id']}/confirm", headers=H(hp)).status_code == 403
    end = b.post(f"/tasks/{t['task_id']}/confirm", headers=H(cust)).json()
    assert end["status"] == "completed"
    assert _wallet(clients, hp)["balance_paise"] == 29850                   # 75% of Rs 398
    w = _wallet(clients, cust)
    assert w["held_paise"] == 0 and w["balance_paise"] == 50000 - 39800
    assert b.post(f"/tasks/{t['task_id']}/review", headers=H(cust),
                  json={"helper_id": hp["user"]["user_id"], "rating": 5, "body": "Quick and careful"}).status_code == 200
    me = b.get("/helpers/me", headers=H(hp)).json()["trust"]
    assert me["tasks_done"] == 1 and me["rating"] == 5.0
    b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 20})


def test_cancel_early_is_free_and_badges_guard_care_tasks(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust = sign_up(clients, "companion", "tk-cust2@test.in", "seeker", "Kavya")
    _money(clients, cust, 300)
    t = b.post("/tasks", headers=H(cust), json={"service_slug": "dog_walk", "day": DAY, "start": "07:00",
                                                "address": "Tower 4, Supertech, Noida", "pincode": "201301"}).json()
    assert t["amount_paise"] == 14900                                       # a fixed price
    no_badge = _helper(clients, "tk-nobadge@test.in", ["dog_walk"], a)
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(no_badge)).status_code == 403
    pet = _helper(clients, "tk-petpro@test.in", ["dog_walk"], a, badges=["dog_walk"])
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(pet)).json()["status"] == "assigned"
    assert b.post(f"/tasks/{t['task_id']}/leave", headers=H(pet)).json() == {"ok": True}
    assert b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["status"] == "open"
    r = b.post(f"/tasks/{t['task_id']}/cancel", headers=H(cust), json={"reason": "Plans changed"}).json()
    assert r["status"] == "cancelled" and r["refund_paise"] == 14900
    w = _wallet(clients, cust)
    assert w["held_paise"] == 0 and w["balance_paise"] == 30000


def test_business_shift_with_several_helpers(clients):
    b, a = clients["booking_service"], _admin(clients)
    biz = sign_up(clients, "companion", "tk-hr@acme.test.in", "seeker", "Acme HR")
    order = {"service_slug": "biz_event_staff", "day": DAY, "start": "09:00", "hours": 4, "helpers": 3,
             "address": "Hall 5, India Expo Mart", "pincode": "201301"}
    assert b.post("/tasks", headers=H(biz), json=order).status_code == 400          # company name needed
    order["company_name"], order["gstin"] = "Acme Events Pvt Ltd", "07ABCDE1234F1Z5"
    _money(clients, biz, 3000)
    t = b.post("/tasks", headers=H(biz), json=order).json()
    assert t["kind"] == "shift" and t["amount_paise"] == 25000 * 4 * 3
    hs = [_helper(clients, f"tk-staff{i}@test.in", ["biz_event_staff"], a) for i in range(4)]
    for h in hs[:3]:
        assert b.post(f"/tasks/{t['task_id']}/take", headers=H(h)).status_code == 200
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(hs[3])).status_code == 409   # all three places taken
    assert b.get(f"/tasks/{t['task_id']}", headers=H(biz)).json()["status"] == "assigned"
    # household tasks are for one helper only
    assert b.post("/tasks", headers=H(biz), json={"service_slug": "errands", "day": DAY, "start": "09:00", "hours": 1,
                                                  "helpers": 2, "address": "Somewhere 12", "pincode": "201301"}).status_code == 400
