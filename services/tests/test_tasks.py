"""Helper marketplace: feature switches, services and the platform margin, booking with the wallet hold, helpers
taking tasks, the start code, finishing, paying out, cancelling, shifts for businesses."""
import datetime as dt
import uuid

import pytest

from common.store import get_store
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


def _background_checks(clients, h, admin, until=None):
    until = until or (dt.date.today() + dt.timedelta(days=365)).isoformat()
    for kind in ("id", "police"):
        r = clients["booking_service"].put(f"/admin/helpers/{h['user']['user_id']}/checks/{kind}", headers=H(admin),
                                           json={"status": "passed", "valid_until": until, "note": "seen on a call"})
        assert r.status_code == 200, r.text


def _helper(clients, email, skills, admin, badges=()):
    b = clients["booking_service"]
    h = sign_up(clients, "companion", email, "companion", email.split("@")[0].title())
    r = b.put("/helpers/me", headers=H(h), json={"skills": skills, "pincode": "201301", "college": "Amity University"})
    assert r.status_code == 200, r.text
    assert r.json()["profile"]["status"] == "pending"
    assert b.get("/tasks/jobs/open", headers=H(h)).json()["approved"] is False
    if badges:
        _background_checks(clients, h, admin)
    get_store().update("profiles", {"user_id": uuid.UUID(h["user"]["user_id"])}, {"is_verified": True})   # the selfie check passed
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
    rows = clients["admin_service"].get("/admin/features", headers=H(a)).json()
    assert {r["group"] for r in rows} == {"old", "new", "core"}
    assert clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "wallet", "enabled": False}).status_code == 400
    seeker = sign_up(clients, "companion", "tk-flags@test.in", "seeker", "Flags")
    assert clients["admin_service"].put("/admin/features", headers=H(seeker), json={"key": "paid_chat", "enabled": True}).status_code == 403
    # an old part stays reachable only when switched on again; nothing was deleted
    assert clients["booking_service"].post("/bookings", headers=H(seeker), json={}).status_code == 404
    risky = clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "companion_booking", "enabled": True})
    assert risky.status_code == 409 and "legal risk" in risky.json()["detail"]
    assert next(r for r in rows if r["key"] == "companion_booking")["risk"]
    on = clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "companion_booking", "enabled": True, "confirm_risk": True}).json()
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
    hp = _helper(clients, "tk-ravi@test.in", ["errands"], a)   # with nobody free nearby a booking is refused
    order = {"service_slug": "errands", "details": "Pharmacy and groceries, list on WhatsApp 9876543210", "day": DAY,
             "start": "10:30", "hours": 2, "address": "B-12, Sector 50, Noida", "pincode": "201301"}
    r = b.post("/tasks", headers=H(cust), json=order)
    assert r.status_code == 402 and "398" in r.json()["detail"]          # 2 hours x Rs 199, wallet empty
    _money(clients, cust, 500)
    t = b.post("/tasks", headers=H(cust), json=order).json()
    assert t["amount_paise"] == 39800 and t["fee_paise"] == 9950 and t["status"] == "open"
    assert "9876543210" not in (t["details"] or "")                       # phone numbers are masked
    assert _wallet(clients, cust)["held_paise"] == 39800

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
    assert _wallet(clients, hp)["balance_paise"] == 0                       # paid only with the customer's happy code
    assert b.post(f"/tasks/{t['task_id']}/confirm", headers=H(hp)).status_code == 403
    happy = b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["helpers"][0]["finish_otp"]
    assert b.post(f"/tasks/{t['task_id']}/finish-code", headers=H(hp), json={"otp": happy}).json()["status"] == "completed"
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
    pet = _helper(clients, "tk-petpro@test.in", ["dog_walk"], a, badges=["dog_walk"])
    t = b.post("/tasks", headers=H(cust), json={"service_slug": "dog_walk", "day": DAY, "start": "07:00",
                                                "address": "Tower 4, Supertech, Noida", "pincode": "201301"}).json()
    assert t["amount_paise"] == 14900                                       # a fixed price
    no_badge = _helper(clients, "tk-nobadge@test.in", ["dog_walk"], a)
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(no_badge)).status_code == 403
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


ORDER = {"day": DAY, "start": "11:00", "hours": 2, "address": "C-7, Sector 50, Noida", "pincode": "201301"}


def test_helper_sets_a_price_within_the_limits_and_the_customer_picks_them(clients):
    b, a = clients["booking_service"], _admin(clients)
    b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 10})
    cust = sign_up(clients, "companion", "tk-pick@test.in", "seeker", "Neha")
    _money(clients, cust, 1000)
    one = _helper(clients, "tk-one@test.in", ["shopping_helper", "biz_sales"], a)
    two = _helper(clients, "tk-two@test.in", ["shopping_helper"], a)
    prof = {"skills": ["shopping_helper", "biz_sales"], "pincode": "201301"}
    admin_put = lambda who=a, **change: b.put("/admin/service-catalogue", headers=H(who), json=change)
    mine = lambda paise, slug="shopping_helper": b.put("/helpers/me", headers=H(one), json={**prof, "prices": {slug: paise}})
    item = next(s for s in b.get("/helpers/me", headers=H(one)).json()["services"] if s["slug"] == "shopping_helper")
    assert (item["min_price_paise"], item["max_price_paise"], item["limits_set"]) == (7500, 29800, False)   # half and double of Rs 149
    assert mine(7400).status_code == 400 and mine(29900).status_code == 400 and "₹75" in mine(7400).json()["detail"]
    me = mine(25000).json()
    assert me["prices"]["shopping_helper"] == 25000 and me["profile"]["status"] == "approved"   # a new price needs no new approval
    assert mine(90000, "biz_sales").json()["prices"]["biz_sales"] == 25000   # business shifts pay everyone the same
    assert mine(25000).status_code == 200
    assert b.put("/helpers/me", headers=H(one), json=prof).json()["prices"]["shopping_helper"] == 25000   # no prices sent: unchanged
    for who in (one, cust):
        assert admin_put(who, prices={"shopping_helper": 20000}).status_code == 403
    assert admin_put(prices={"shopping_helper": 500}).status_code == 400 and admin_put(prices={"nosuch": 20000}).status_code == 400
    assert admin_put(price_limits={"shopping_helper": [15000, 30000]}).status_code == 400    # above the standard price
    assert admin_put(price_limits={"nosuch": [1000, 2000]}).status_code == 400
    ids = {who: x["user"]["user_id"] for who, x in (("one", one), ("two", two))}
    near = {h["helper_id"]: h for h in b.get("/helpers/for/shopping_helper?pincode=201301", headers=H(cust)).json()}
    assert near[ids["one"]]["price_paise"] == 25000 and near[ids["two"]]["price_paise"] == 14900   # own / standard
    assert b.get("/helpers/for/shopping_helper?pincode=110001", headers=H(cust)).json() == []
    seen = {h["helper_id"]: h for h in b.get("/helpers/for/shopping_helper?pincode=201301").json()}   # a visitor can choose too
    assert set(near) <= set(seen) and all(h["photo"] is None and h["college"] is None for h in seen.values())

    order = {**ORDER, "service_slug": "shopping_helper", "helper_id": ids["one"]}
    assert b.post("/tasks", headers=H(cust), json={**order, "unit_price_paise": 14900}).status_code == 409   # price moved
    t = b.post("/tasks", headers=H(cust), json={**order, "unit_price_paise": 25000}).json()
    assert t["amount_paise"] == 50000 and t["fee_paise"] == 5000 and t["chosen_name"] == "Tk-One"
    # a later price change doesn't touch this booking
    assert mine(20000).status_code == 200
    # only the picked helper can see, accept or decline it
    assert not any(j["task_id"] == t["task_id"] for j in b.get("/tasks/jobs/open", headers=H(two)).json()["jobs"])
    assert b.get(f"/tasks/{t['task_id']}", headers=H(two)).status_code == 404
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(two)).status_code == 403
    assert b.post(f"/tasks/{t['task_id']}/decline", headers=H(two)).status_code == 404
    job = next(j for j in b.get("/tasks/jobs/open", headers=H(one)).json()["jobs"] if j["task_id"] == t["task_id"])
    assert job["for_me"] and job["my_share_paise"] == 45000 and job["address"] is None
    assert b.post(f"/tasks/{t['task_id']}/take", headers=H(one)).json()["my_share_paise"] == 45000
    # the picked helper can't make it: all the money comes back, nobody else gets it
    assert b.post(f"/tasks/{t['task_id']}/leave", headers=H(one)).json() == {"ok": True}
    assert b.get(f"/tasks/{t['task_id']}", headers=H(cust)).json()["status"] == "cancelled"
    assert _wallet(clients, cust)["available_paise"] == 100000

    t2 = b.post("/tasks", headers=H(cust), json={**order, "helper_id": ids["two"]}).json()
    assert t2["amount_paise"] == 29800
    assert b.post(f"/tasks/{t2['task_id']}/decline", headers=H(two)).json() == {"ok": True}
    assert b.post(f"/tasks/{t2['task_id']}/take", headers=H(two)).status_code == 409
    assert _wallet(clients, cust)["available_paise"] == 100000

    # no answer in time: the sweep returns the money
    from booking_service import tasks
    waiting = lambda: b.get("/tasks/jobs/waiting", headers=H(two)).json()["requests"]
    assert waiting() == 0
    t3 = b.post("/tasks", headers=H(cust), json={**order, "helper_id": ids["two"]}).json()
    assert waiting() == 1
    get_store().update("tasks", {"task_id": uuid.UUID(t3["task_id"])}, {"respond_by": dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)})
    assert b.post(f"/tasks/{t3['task_id']}/take", headers=H(two)).status_code == 409
    tasks.sweep()
    assert b.get(f"/tasks/{t3['task_id']}", headers=H(cust)).json()["status"] == "expired"
    assert not any(j["task_id"] == t3["task_id"] for j in b.get("/tasks/jobs/open", headers=H(two)).json()["jobs"])
    told = [n for n in clients["chat_service"].get("/notifications", headers=H(cust)).json() if n["kind"] == "task_declined"]
    assert any(n["payload"].get("no_answer") for n in told)
    assert waiting() == 0
    assert _wallet(clients, cust)["available_paise"] == 100000 and _wallet(clients, cust)["held_paise"] == 0
    # tighter limits from Admin hold at once, also for a price set before; the standard price must stay inside them
    price_of = lambda: b.get("/helpers/me", headers=H(one)).json()["prices"]["shopping_helper"]
    assert admin_put(price_limits={"shopping_helper": [12000, 18000]}).status_code == 200 and price_of() == 18000
    assert admin_put(prices={"shopping_helper": 19000}).status_code == 400
    d = admin_put(prices={"shopping_helper": 16000}, price_limits={"shopping_helper": [12000, 19000]}).json()
    assert next(s for s in d["services"] if s["slug"] == "shopping_helper")["max_price_paise"] == 19000 and price_of() == 19000
    # back to the standard price: from then on it follows the admin's
    assert mine(16000).status_code == 200 and admin_put(prices={"shopping_helper": 14900}).status_code == 200 and price_of() == 14900
    get_store().update("service_items", {"slug": "shopping_helper"}, {"min_price_paise": None, "max_price_paise": None})
    # someone who doesn't offer the service, or is far away, can't be picked
    assert b.post("/tasks", headers=H(cust), json={**order, "service_slug": "errands"}).status_code == 409
    assert b.post("/tasks", headers=H(cust), json={**order, "pincode": "560001"}).status_code == 409
    b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 20})


def test_paid_into_the_wallet_then_withdrawn_and_rated(clients, monkeypatch):
    b, pay, a = clients["booking_service"], clients["payment_service"], _admin(clients)
    from booking_service import tasks
    from common.store import get_store
    import uuid
    b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 10})
    hp = _helper(clients, "tk-star@test.in", ["tech_setup"], a)
    hid = hp["user"]["user_id"]
    b.put("/helpers/me", headers=H(hp), json={"skills": ["tech_setup"], "pincode": "201301"})
    b.put("/admin/service-catalogue", headers=H(a), json={"prices": {"tech_setup": 50000}})
    for i in range(3):
        tasks._top_cache.clear()
        assert not any(x["helper_id"] == hid for x in b.get("/helpers/top").json())     # three ratings are needed
        cust = sign_up(clients, "companion", f"tk-fan{i}@test.in", "seeker", "Fan")
        _money(clients, cust, 500)
        t = b.post("/tasks", headers=H(cust), json={**ORDER, "service_slug": "tech_setup", "helper_id": hid}).json()
        url = f"/tasks/{t['task_id']}"
        b.post(f"{url}/take", headers=H(hp))
        get_store().update("tasks", {"task_id": uuid.UUID(t["task_id"])}, {"starts_at": dt.datetime.now(dt.timezone.utc)})
        otp = b.get(url, headers=H(cust)).json()["helpers"][0]["start_otp"]
        b.post(f"{url}/start", headers=H(hp), json={"otp": otp})
        b.post(f"{url}/finish", headers=H(hp), json={"note": "All set up"})
        assert _wallet(clients, hp)["balance_paise"] == 45000 * i                       # locked until the happy code
        happy = b.get(url, headers=H(cust)).json()["helpers"][0]["finish_otp"]
        b.post(f"{url}/finish-code", headers=H(hp), json={"otp": happy})
        done = b.get(url, headers=H(cust)).json()
        assert done["helpers"][0]["my_rating"] is None                                  # so the page asks for a rating
        b.post(f"{url}/review", headers=H(cust), json={"helper_id": hid, "rating": 5, "body": "Great"})
        assert b.get(url, headers=H(cust)).json()["helpers"][0]["my_rating"] == 5
        assert _wallet(clients, hp)["balance_paise"] == 45000 * (i + 1)                 # Rs 500 less 10%
    tasks._top_cache.clear()
    top = next(x for x in b.get("/helpers/top").json() if x["helper_id"] == hid)        # public
    assert top["rating"] == 5.0 and top["tasks_done"] == 3 and top["name"] == "Tk-Star"
    assert "photo" not in top and "about" not in top
    monkeypatch.setattr(tasks.settings, "production", True)                             # live website: no test accounts
    tasks._top_cache.clear()
    assert not any(x["helper_id"] == hid for x in b.get("/helpers/top").json())
    monkeypatch.setattr(tasks.settings, "production", False)
    tasks._top_cache.clear()

    w = lambda who, amt: pay.post("/wallet/withdraw", headers=H(who), json={"amount_paise": amt})
    assert w(cust, 10000).status_code == 403
    assert w(hp, 50000).status_code == 409                                              # no bank account yet
    pay.put("/payments/payout-account", headers=H(hp), json={"holder_name": "Star Helper", "account_number": "000123456789", "ifsc": "ICIC0000001"})
    assert w(hp, 5000).status_code == 400 and w(hp, 200000).status_code == 402          # under Rs 100; more than there is
    assert w(hp, 50000).json()["balance_paise"] == 85000

    # Razorpay refuses: the money is put back. No clear answer: it is not (it may have been sent).
    from fastapi import HTTPException
    import payment_service.main as pm
    from payment_service import razorpay
    def fail(exc):
        def f(*a, **k): raise exc
        monkeypatch.setattr(pm, "send_to_bank", f)
    fail(HTTPException(502, "Razorpay: bad account"))
    assert w(hp, 20000).status_code == 502 and _wallet(clients, hp)["balance_paise"] == 85000
    fail(razorpay.PayoutUnclear(503, "?"))
    assert w(hp, 20000).json()["razorpay_status"] == "checking" and _wallet(clients, hp)["balance_paise"] == 65000
    ref = next(e["ref"] for e in _wallet(clients, hp)["ledger"] if e["kind"] == "payout")
    assert pm.payout_failed(ref, "pout_x", "Account closed") and _wallet(clients, hp)["balance_paise"] == 85000
    b.put("/admin/task-settings", headers=H(a), json={"margin_percent": 20})
    b.put("/admin/service-catalogue", headers=H(a), json={"prices": {"tech_setup": 34900}})


def test_a_payout_is_retried_with_the_same_key(monkeypatch):
    import httpx
    from payment_service import razorpay
    monkeypatch.setattr(razorpay.settings, "razorpay_test_key_id", "rzp_test_x")
    monkeypatch.setattr(razorpay.settings, "razorpay_test_key_secret", "s")
    keys, answers = [], []
    def handler(req):
        keys.append(req.headers["X-Payout-Idempotency"])
        r = answers.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(razorpay, "transport", httpx.MockTransport(handler))
    go = lambda: razorpay.create_payout("test", "1", "fa", 100, "w:1", "x", "key-1")
    answers[:] = [httpx.ReadTimeout("slow"), httpx.Response(200, json={"id": "pout_1"})]
    assert go()["id"] == "pout_1" and keys == ["key-1", "key-1"]
    answers[:] = [httpx.ReadTimeout("slow"), httpx.Response(500)]
    with pytest.raises(razorpay.PayoutUnclear):
        go()


def test_admin_orders_and_hides_categories_and_services(clients):
    b, p, a = clients["booking_service"], clients["profile_service"], _admin(clients)
    save = lambda **change: b.put("/admin/service-catalogue", headers=H(a), json=change)
    site = lambda: b.get("/service-catalogue").json()
    slugs = lambda cat, d: [s["slug"] for s in d["services"] if s["category"] == cat]
    before = b.get("/admin/service-catalogue", headers=H(a)).json()
    cats, pets, home = list(before["categories"]), slugs("pets", before), slugs("home", before)
    margin = before["margin_percent"]
    assert cats[0] == "home" and before["hidden_categories"] == [] and len(pets) == 2

    helper = _helper(clients, "tk-hidden@test.in", ["errands", "tech_setup"], a)
    try:
        # the order: categories, and the services of one category; everything else stays as it is
        new = ["pets", *[c for c in cats if c != "pets"]]
        d = save(category_order=new, service_order=pets[::-1]).json()
        assert list(d["categories"]) == new and slugs("pets", d) == pets[::-1] and slugs("home", d) == home
        assert list(site()["categories"]) == new and slugs("pets", site()) == pets[::-1]
        assert d["margin_percent"] == margin

        # one service hidden: gone from the website, not bookable, still in Admin
        d = save(show_services={"tech_setup": False}).json()
        assert next(s for s in d["services"] if s["slug"] == "tech_setup")["active"] is False
        assert "tech_setup" not in slugs("tech", site()) and slugs("tech", site())
        # a whole category hidden, its services keep their own switch
        d = save(show_categories={"home": False}).json()
        assert d["hidden_categories"] == ["home"] and list(d["categories"]) == new
        assert all(s["active"] for s in d["services"] if s["category"] == "home")
        assert "home" not in site()["categories"] and not slugs("home", site())
        cust = sign_up(clients, "companion", "tk-hiddencust@test.in", "seeker", "Isha")
        assert b.get("/helpers/for/errands?pincode=201301", headers=H(cust)).status_code == 400
        assert b.put("/admin/task-settings", headers=H(a), json={"margin_percent": margin}).status_code == 200
        assert "home" not in site()["categories"]                    # saving the margin leaves it alone

        # a helper who saves their profile meanwhile keeps the hidden services
        r = b.put("/helpers/me", headers=H(helper), json={"skills": ["errands", "tech_setup"], "pincode": "201301"})
        assert r.status_code == 200 and set(r.json()["profile"]["skills"]) == {"errands", "tech_setup"}

        # the "Hire staff" links on the website follow its category
        hire = lambda: p.get("/site/settings?app=companion").json()["hire_staff"]
        assert hire() is True and save(show_categories={"business": False}).status_code == 200 and hire() is False

        assert save(category_order=["pets", "nosuch"]).status_code == 400
        assert save(show_services={"nosuch": False}).status_code == 400
        assert save(service_order=["errands", "errands"]).status_code == 400
        assert b.put("/admin/service-catalogue", headers=H(cust), json={"category_order": cats}).status_code == 403
    finally:
        d = save(category_order=cats, service_order=pets, show_services={"tech_setup": True}, show_categories={"home": True, "business": True}).json()
    assert d["hidden_categories"] == [] and list(d["categories"]) == cats and slugs("pets", d) == pets
    assert [s["slug"] for s in site()["services"]] == [s["slug"] for s in before["services"]]


def test_the_same_booking_sent_twice_is_made_once(clients, monkeypatch):
    """The page sends a booking again when the server was busy; that must never book twice or lose the helper's request."""
    import uuid
    from psycopg_pool import PoolTimeout
    from booking_service import tasks
    from common import features
    b = clients["booking_service"]
    monkeypatch.setattr(features, "DEFAULT", {**features.DEFAULT, "online_payment": False})
    cust = sign_up(clients, "companion", "tk-again@test.in", "seeker", "Rhea")
    other = sign_up(clients, "companion", "tk-again2@test.in", "seeker", "Uma")
    for who, phone in ((cust, "9876500111"), (other, "9876500112")):
        assert clients["auth_service"].put("/auth/me/phone", headers=H(who), json={"phone": phone}).status_code == 200
    order = {**ORDER, "service_slug": "errands", "request_id": str(uuid.uuid4())}
    told, real = [], tasks._notify
    monkeypatch.setattr(tasks, "_notify", lambda uid, kind, payload: (told.append(kind), real(uid, kind, payload)))

    # the database is too busy right after the booking is written: a polite 503, and the second try finishes it
    store, insert = type(tasks.get_store()), type(tasks.get_store()).insert

    def busy(self, table, *args, **kw):
        if table == "tasks_by_customer":
            raise PoolTimeout("busy")
        return insert(self, table, *args, **kw)
    monkeypatch.setattr(store, "insert", busy)
    assert b.post("/tasks", headers=H(cust), json=order).status_code == 503
    monkeypatch.setattr(store, "insert", insert)
    assert told == []
    one = b.post("/tasks", headers=H(cust), json=order)
    two = b.post("/tasks", headers=H(cust), json=order)
    assert one.status_code == two.status_code == 200, one.text
    assert one.json()["task_id"] == two.json()["task_id"]
    assert len(b.get("/tasks/mine", headers=H(cust)).json()) == 1
    assert told.count("task_booked") == 1
    # the number belongs to one customer: nobody can reach a booking with somebody else's
    theirs = b.post("/tasks", headers=H(other), json=order).json()
    assert theirs["task_id"] != one.json()["task_id"]


def test_the_best_rated_helper_comes_first_unless_they_just_said_no(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust = sign_up(clients, "companion", "tk-lata@test.in", "seeker", "Lata")
    _money(clients, cust, 2000)
    who = {n: _helper(clients, f"tk-{n}@test.in", ["gift_wrapping"], a) for n in ("fair", "best")}
    ids = {n: x["user"]["user_id"] for n, x in who.items()}
    for n, stars in (("fair", 3000), ("best", 5000)):   # 1,000 ratings each: 3.0 and 5.0, above any helper of the other tests
        get_store().update("helper_profiles", {"user_id": uuid.UUID(ids[n])}, {"rating_sum": stars, "rating_count": 1000})
    near = lambda head=None: [h["helper_id"] for h in b.get("/helpers/for/gift_wrapping?pincode=201301", headers=head).json()]
    assert near()[0] == near(H(cust))[0] == ids["best"]
    t = b.post("/tasks", headers=H(cust), json={**ORDER, "service_slug": "gift_wrapping", "helper_id": ids["best"]}).json()
    assert b.post(f"/tasks/{t['task_id']}/decline", headers=H(who["best"])).status_code == 200
    assert near(H(cust))[-1] == ids["best"] and near()[0] == ids["best"]   # last for this customer, first for everyone else
