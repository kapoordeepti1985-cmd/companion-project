import datetime as dt

import booking_service.main as bk
from common.config import settings
from tests.conftest import H, PNG, sign_up

DAY1 = (dt.date.today() + dt.timedelta(days=2)).isoformat()
DAY2 = (dt.date.today() + dt.timedelta(days=4)).isoformat()
DAY3 = (dt.date.today() + dt.timedelta(days=5)).isoformat()


def test_companion_booking_end_to_end(clients, monkeypatch):
    p, b, pay = clients["profile_service"], clients["booking_service"], clients["payment_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    comp = sign_up(clients, "companion", "meera@test.in", "companion", "Meera")
    seeker = sign_up(clients, "companion", "arjun@test.in", "seeker", "Arjun", gender="male")
    other = sign_up(clients, "companion", "dev@test.in", "seeker", "Dev", gender="male")

    # companion profile, photo, selfie verification approved by admin
    p.put("/profiles/me", headers=H(comp), json={"city_id": 2, "bio": "Coffee and long talks"})
    p.post("/profiles/me/photos", headers=H(comp), data={"position": "0"}, files={"file": ("a.png", PNG, "image/png")})
    ch = p.get("/verification/challenge", headers=H(comp)).json()["challenge"]
    assert p.post("/verification/selfie", headers=H(comp), data={"challenge": ch},
                  files={"file": ("s.png", PNG, "image/png")}).json() == {"status": "pending"}
    q = p.get("/admin/verifications", headers=H(admin)).json()
    v = [x for x in q if x["user_id"] == comp["user"]["user_id"]][0]
    assert p.post(f"/admin/verifications/{v['user_id']}/{v['verification_id']}", headers=H(admin), json={"approve": True}).status_code == 200

    # services, payout UPI, weekly availability
    assert len(b.get("/services", headers=H(seeker)).json()) == 24
    r = b.put("/companions/me", headers=H(comp), json={
        "hourly_rate_paise": 50000, "min_hours": 1, "max_hours": 4, "accepting": True, "city_id": 2,
        "activity_slugs": ["coffee_conversation", "clubbing_nightlife", "elder_care", "reels_youtube_costar"]})
    assert r.status_code == 200, r.text
    assert r.json()["service_approvals"] == {"elder_care": "pending"}
    bank = {"holder_name": "Meera Iyer", "account_number": "1234 5678 9012", "ifsc": "hdfc0001234"}
    assert pay.put("/payments/payout-account", headers=H(comp), json={**bank, "ifsc": "BAD"}).status_code == 400
    r = pay.put("/payments/payout-account", headers=H(comp), json=bank).json()
    assert r == {"bank_added": True, "holder_name": "Meera Iyer", "account_last4": "9012", "ifsc": "HDFC0001234", "updated_at": r["updated_at"]}
    from common.store import get_store
    import uuid as _u
    stored = get_store().get("payout_accounts", {"companion_id": _u.UUID(comp["user"]["user_id"])})
    assert stored["account_number"].startswith("enc:v1:") and "123456789012" not in stored["account_number"]   # encrypted
    b.put("/companions/me/availability", headers=H(comp),
          json={"rules": [{"weekday": d, "start": "10:00", "end": "24:00"} for d in range(7)]})

    # not listed until KYC is approved
    assert b.get("/companions?city_id=2", headers=H(seeker)).json() == []
    assert b.post(f"/admin/companions/{comp['user']['user_id']}/kyc", headers=H(admin), json={"approve": True}).json() == {"kyc_status": "approved"}
    listed = b.get("/companions?city_id=2", headers=H(seeker)).json()
    assert len(listed) == 1 and "elder_care" not in listed[0]["services"]
    b.post(f"/admin/companions/{comp['user']['user_id']}/services/elder_care", headers=H(admin), json={"approve": True})
    assert "elder_care" in b.get("/companions?city_id=2&activity=elder_care", headers=H(seeker)).json()[0]["services"]

    cid = comp["user"]["user_id"]
    slots = b.get(f"/companions/{cid}/slots?day={DAY1}", headers=H(seeker)).json()
    assert "10:00" in slots["free_starts"] and "23:30" in slots["free_starts"]

    base = {"companion_id": cid, "day": DAY1, "public_place_confirmed": True, "place_name": "Cafe at Sector 18 market", "place_address": "Shop 12, Ground Floor, Great India Place", "place_area": "Sector 18", "place_city": "Noida", "place_pincode": "201301"}

    # booking needs a plan: without one the request is refused (402), then both seekers buy one (mock payments)
    assert b.post("/bookings", headers=H(seeker), json={**base, "activity_slug": "coffee_conversation", "start": "12:00", "hours": 2}).status_code == 402
    plan_id = pay.get("/membership-plans").json()["plans"][1]["plan_id"]
    for who in (seeker, other):
        r = pay.post("/memberships/checkout", headers=H(who), json={"plan_id": plan_id, "billing_name": "Test", "pincode": "201301"})
        assert r.status_code == 200 and r.json()["active"], r.text
    # service rules
    assert b.post("/bookings", headers=H(seeker), json={**base, "activity_slug": "clubbing_nightlife", "start": "21:30", "hours": 2}).status_code == 400
    assert b.post("/bookings", headers=H(seeker), json={**base, "activity_slug": "reels_youtube_costar", "start": "15:00", "hours": 1}).status_code == 400
    assert b.post("/bookings", headers=H(seeker), json={**base, "activity_slug": "coffee_conversation", "start": "12:00", "hours": 2, "public_place_confirmed": False}).status_code == 400

    r = b.post("/bookings", headers=H(seeker), json={**base, "activity_slug": "coffee_conversation", "start": "12:00", "hours": 2})
    assert r.status_code == 200, r.text
    bk1 = r.json()
    assert bk1["status"] == "requested" and bk1["amount_paise"] == 100000 and bk1["commission_paise"] == 20000
    # no double booking
    r = b.post("/bookings", headers=H(other), json={**base, "activity_slug": "coffee_conversation", "start": "13:00", "hours": 1})
    assert r.status_code == 409
    assert "12:30" not in b.get(f"/companions/{cid}/slots?day={DAY1}", headers=H(other)).json()["free_starts"]

    # accepting charges the amount held in the wallet: the booking is paid at once
    r = b.post(f"/bookings/{bk1['booking_id']}/accept", headers=H(comp), json={})
    assert r.json()["status"] == "paid", r.text
    assert pay.get(f"/payments/booking/{bk1['booking_id']}", headers=H(seeker)).json()["payment"]["method"] == "wallet"
    # manual UPI (typing a UTR that an admin checks) is gone
    assert pay.post(f"/payments/booking/{bk1['booking_id']}/reference", headers=H(seeker), json={"reference": "123456789012"}).status_code == 410

    starts = dt.datetime.fromisoformat(bk1["starts_at"])
    monkeypatch.setattr(bk, "now", lambda: starts - dt.timedelta(minutes=10))
    assert b.post(f"/bookings/{bk1['booking_id']}/checkin", headers=H(seeker), json={"kind": "start"}).json()["status"] == "in_progress"
    monkeypatch.setattr(bk, "now", lambda: starts + dt.timedelta(hours=2))
    assert b.post(f"/bookings/{bk1['booking_id']}/checkin", headers=H(comp), json={"kind": "end"}).json()["status"] == "completed"
    assert "Meera" in b.get(f"/bookings/{bk1['booking_id']}/share-text", headers=H(seeker)).json()["text"]
    monkeypatch.undo()

    payouts = pay.get("/admin/payouts", headers=H(admin)).json()
    po = [x for x in payouts if x["booking_id"] == bk1["booking_id"]][0]
    assert po["amount_paise"] == 80000 and po["bank"]["account_last4"] == "9012"   # ₹1,000 booking − 20% platform fee
    r = pay.post(f"/admin/payouts/{bk1['booking_id']}/send", headers=H(admin)).json()   # test payments: simulated
    assert r["status"] == "released" and r["payout_id"].startswith("test_pout_")

    # reviews once per side, rating updated
    assert b.post(f"/bookings/{bk1['booking_id']}/review", headers=H(seeker), json={"rating": 5, "body": "Lovely chat"}).status_code == 200
    assert b.post(f"/bookings/{bk1['booking_id']}/review", headers=H(seeker), json={"rating": 1}).status_code == 409
    d = b.get(f"/companions/{cid}", headers=H(other)).json()
    assert d["rating_avg"] == 5 and d["reviews"][0]["body"] == "Lovely chat"

    # paid online, then the seeker cancels early and gets a full refund
    bk2 = b.post("/bookings", headers=H(other), json={**base, "day": DAY2, "activity_slug": "coffee_conversation", "start": "16:00", "hours": 1}).json()
    assert b.post(f"/bookings/{bk2['booking_id']}/accept", headers=H(comp), json={}).json()["status"] == "paid"
    r = b.post(f"/bookings/{bk2['booking_id']}/cancel", headers=H(other), json={"reason": "plans changed"}).json()
    assert r["status"] == "cancelled" and r["refund_paise"] == 50000
    # paid from the wallet, so the refund went straight back to the wallet (nothing for an admin to send)
    assert not [x for x in pay.get("/admin/refunds", headers=H(admin)).json() if x["booking_id"] == bk2["booking_id"]]
    assert pay.get("/wallet/me", headers=H(other)).json()["ledger"][0]["kind"] == "refund"
    assert "16:00" in b.get(f"/companions/{cid}/slots?day={DAY2}", headers=H(other)).json()["free_starts"]  # slot freed

    # transaction history: what each person paid, got back and earned
    hist = pay.get("/payments/history", headers=H(other)).json()
    kinds = {(i["kind"], i["status"]) for i in hist["items"]}
    assert ("booking", "paid") in kinds and ("refund", "refunded") in kinds and ("membership", "paid") in kinds
    assert any(i["method"] == "Wallet" for i in hist["items"])
    assert hist["totals"]["refunded_paise"] == 50000
    earn = pay.get("/payments/history", headers=H(comp)).json()
    assert any(i["kind"] == "payout" and i["status"] == "paid to you" and i["amount_paise"] == 80000 for i in earn["items"])

    # no-show dispute settled half and half
    pay.post("/wallet/recharge", json={"amount_paise": 100000, "test_card_last4": "4242"}, headers=H(seeker))
    bk3 = b.post("/bookings", headers=H(seeker), json={**base, "day": DAY3, "activity_slug": "coffee_conversation", "start": "11:00", "hours": 2}).json()
    assert b.post(f"/bookings/{bk3['booking_id']}/accept", headers=H(comp), json={}).json()["status"] == "paid"
    starts = dt.datetime.fromisoformat(bk3["starts_at"])
    monkeypatch.setattr(bk, "now", lambda: starts + dt.timedelta(minutes=45))
    assert b.post(f"/bookings/{bk3['booking_id']}/dispute", headers=H(seeker), json={"reason": "companion did not come"}).json()["status"] == "disputed"
    assert any(x["booking_id"] == bk3["booking_id"] for x in b.get("/admin/disputes", headers=H(admin)).json())
    r = b.post(f"/admin/disputes/{bk3['booking_id']}/resolve", headers=H(admin), json={"refund_percent": 50}).json()
    assert r == {"refund_paise": 50000, "payout_paise": 40000}

    # SOS creates an urgent report
    r = b.post(f"/bookings/{bk1['booking_id']}/checkin", headers=H(seeker), json={"kind": "sos", "note": "test"})
    assert "112" in r.json()["call"]
    assert any(x["reason"] == "sos" for x in clients["admin_service"].get("/admin/reports", headers=H(admin)).json())

    # admin sees every booking and every payment, also per person
    allb = b.post("/admin/bookings/search", json={}, headers=H(admin)).json()
    assert {bk1["booking_id"], bk2["booking_id"], bk3["booking_id"]} <= {x["booking_id"] for x in allb["bookings"]}
    assert allb["bookings"][0]["seeker"]["display_name"]
    mine = b.post("/admin/bookings/search", json={"user_id": other["user"]["user_id"]}, headers=H(admin)).json()
    assert {x["booking_id"] for x in mine["bookings"]} == {bk2["booking_id"]}
    assert b.post("/admin/bookings/search", json={"q": "dev@test"}, headers=H(admin)).json()["total"] == 1
    one = b.get(f"/admin/bookings/{bk2['booking_id']}", headers=H(admin)).json()
    assert one["status"] == "cancelled" and one["history"] and one["seeker"]["email"] == "dev@test.in"
    assert b.post("/admin/bookings/search", json={}, headers=H(seeker)).status_code == 403
    pays = pay.post("/admin/payments-all", json={}, headers=H(admin)).json()
    assert pays["total"] >= 2
    p2 = [x for x in pays["payments"] if x["booking_id"] == bk2["booking_id"]][0]
    assert p2["paid_by"]["email"] == "dev@test.in" and p2["refunded_paise"] == 50000
    assert pay.post("/admin/payments-all", json={"user_id": other["user"]["user_id"]}, headers=H(admin)).json()["total"] == 1
    assert pay.post("/admin/payments-all", json={}, headers=H(seeker)).status_code == 403


def test_booking_chat_exists_and_masks_numbers(clients, monkeypatch):
    seeker = sign_up(clients, "companion", "arjun@test.in", "seeker", "Arjun")
    bookings = clients["booking_service"].get("/bookings", headers=H(seeker)).json()
    conv = bookings[0]["conversation_id"]
    chat = clients["chat_service"]
    if not chat.get(f"/conversations/{conv}/session", headers=H(seeker)).json()["free"]:   # the booking is over: chat is paid
        from chat_service import main as cm
        from common.store import get_store
        import uuid as _u
        monkeypatch.setattr(cm, "is_connected", lambda uid: True)
        comp_id = _u.UUID(bookings[0]["companion_id"])
        get_store().insert("chat_availability", {"user_id": comp_id, "online": True, "missed": 0})
        r = chat.post(f"/conversations/{conv}/session/start", headers=H(seeker))
        assert r.status_code == 200, r.text
        sid = _u.UUID(r.json()["session_id"])
        get_store().update("chat_sessions", {"session_id": sid}, {"status": "active", "started_at": cm.now(), "minutes_billed": 1})
    r = chat.post(f"/conversations/{conv}/messages", headers=H(seeker), json={"body": "whatsapp me @arjun_99"})
    assert "[hidden]" in r.json()["body"]
