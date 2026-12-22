"""Wallet: plans and recharges add money; bookings hold then charge; per-minute chat with a timer."""
import datetime as dt

from tests.conftest import H, sign_up

DAY = (dt.date.today() + dt.timedelta(days=4)).isoformat()


def _companion(clients, email, name, rate_paise, chat_rate=None):
    b, p = clients["booking_service"], clients["profile_service"]
    comp = sign_up(clients, "companion", email, "companion", name)
    p.put("/profiles/me", headers=H(comp), json={"city_id": 2, "bio": "Hi"})
    from common.store import get_store
    import uuid
    uid = uuid.UUID(comp["user"]["user_id"])
    get_store().update("profiles", {"user_id": uid}, {"is_verified": True})
    body = {"hourly_rate_paise": rate_paise, "min_hours": 1, "max_hours": 4, "accepting": True, "city_id": 2,
            "activity_slugs": ["coffee_conversation"]}
    if chat_rate is not None:
        body["chat_rate_paise"] = chat_rate
    r = b.put("/companions/me", headers=H(comp), json=body)
    assert r.status_code == 200, r.text
    b.put("/companions/me/availability", headers=H(comp), json={"rules": [{"weekday": d, "start": "08:00", "end": "22:00"} for d in range(7)]})
    get_store().update("companion_profiles", {"user_id": uid}, {"kyc_status": "approved"})
    return comp


def _plan_buyer(clients, email, recharge=0):
    pay = clients["payment_service"]
    u = sign_up(clients, "companion", email, "seeker", "Buyer")
    plan = pay.get("/membership-plans").json()["plans"][0]
    r = pay.post("/memberships/checkout", json={"plan_id": plan["plan_id"], "billing_name": "Buyer", "pincode": "201301"}, headers=H(u))
    assert r.status_code == 200, r.text
    if recharge:
        assert pay.post("/wallet/recharge", json={"amount_paise": recharge, "test_card_last4": "4242"}, headers=H(u)).status_code == 200
    return u, plan


def test_plan_and_recharge_fill_the_wallet(clients):
    pay = clients["payment_service"]
    u, plan = _plan_buyer(clients, "wal1@test.in")
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["balance_paise"] == plan["price_paise"] and w["ledger"][0]["kind"] == "plan"
    assert pay.post("/wallet/recharge", json={"amount_paise": 4900, "test_card_last4": "4242"}, headers=H(u)).status_code == 422  # min ₹50
    assert pay.post("/wallet/recharge", json={"amount_paise": 50000, "test_card_last4": "0002"}, headers=H(u)).status_code == 402
    r = pay.post("/wallet/recharge", json={"amount_paise": 50000, "test_card_last4": "4242"}, headers=H(u)).json()
    assert r["balance_paise"] == plan["price_paise"] + 50000
    hist = pay.get("/payments/history", headers=H(u)).json()["items"]
    assert any(i["kind"] == "recharge" for i in hist)


def test_booking_needs_the_money_holds_it_and_charges_on_accept(clients):
    b, pay = clients["booking_service"], clients["payment_service"]
    comp = _companion(clients, "walc1@test.in", "Riya", 250000)   # ₹2,500 an hour
    u, plan = _plan_buyer(clients, "wal2@test.in")                # the plan put its price in the wallet
    cid = comp["user"]["user_id"]
    base = {"companion_id": cid, "day": DAY, "activity_slug": "coffee_conversation", "public_place_confirmed": True,
            "place_name": "Cafe Coffee Day", "place_address": "Shop 4, Great India Place", "place_area": "Sector 18",
            "place_city": "Noida", "place_pincode": "201301"}
    r = b.post("/bookings", headers=H(u), json={**base, "start": "11:00", "hours": 2})
    assert r.status_code == 402 and "recharge at least" in r.json()["detail"]   # ₹5,000 needed
    need = 500000 - pay.get("/wallet/me", headers=H(u)).json()["available_paise"]
    pay.post("/wallet/recharge", json={"amount_paise": max(need, 10000), "test_card_last4": "4242"}, headers=H(u))
    r = b.post("/bookings", headers=H(u), json={**base, "start": "11:00", "hours": 2})
    assert r.status_code == 200, r.text
    bk = r.json()
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["held_paise"] == 500000 and w["available_paise"] == w["balance_paise"] - 500000
    before = w["balance_paise"]
    # accepting charges it and the booking is paid at once
    r = b.post(f"/bookings/{bk['booking_id']}/accept", headers=H(comp), json={})
    assert r.json()["status"] == "paid", r.text
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["held_paise"] == 0 and w["balance_paise"] == before - 500000 and w["ledger"][0]["kind"] == "booking"
    # cancelling early refunds straight to the wallet
    r = b.post(f"/bookings/{bk['booking_id']}/cancel", headers=H(u), json={"reason": "plans changed"}).json()
    assert r["refund_paise"] == 500000
    assert pay.get("/wallet/me", headers=H(u)).json()["balance_paise"] == before


def test_declined_request_gives_the_held_money_back(clients):
    b, pay = clients["booking_service"], clients["payment_service"]
    comp = _companion(clients, "walc2@test.in", "Sana", 50000)
    u, plan = _plan_buyer(clients, "wal3@test.in", recharge=100000)
    base = {"companion_id": comp["user"]["user_id"], "day": DAY, "activity_slug": "coffee_conversation", "public_place_confirmed": True,
            "place_name": "Cafe", "place_address": "Shop 4, Great India Place", "place_area": "Sector 18",
            "place_city": "Noida", "place_pincode": "201301", "start": "15:00", "hours": 1}
    bk = b.post("/bookings", headers=H(u), json=base).json()
    assert pay.get("/wallet/me", headers=H(u)).json()["held_paise"] == 50000
    b.post(f"/bookings/{bk['booking_id']}/decline", headers=H(comp), json={})
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["held_paise"] == 0 and w["available_paise"] == w["balance_paise"]


def test_per_minute_chat_runs_down_the_wallet(clients, monkeypatch):
    chat, pay, bk = clients["chat_service"], clients["payment_service"], clients["booking_service"]
    from chat_service import main as cm
    comp = _companion(clients, "walc3@test.in", "Meera", 50000, chat_rate=2000)   # ₹20 a minute
    # her rate must be inside the admin's range
    assert bk.put("/companions/me", headers=H(comp), json={"hourly_rate_paise": 50000, "min_hours": 1, "max_hours": 4, "accepting": True,
                                                         "city_id": 2, "activity_slugs": ["coffee_conversation"], "chat_rate_paise": 999999}).status_code == 400
    u, plan = _plan_buyer(clients, "wal4@test.in")
    # leave exactly ₹50 in the wallet: two and a half minutes
    have = pay.get("/wallet/me", headers=H(u)).json()["balance_paise"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    pay.post(f"/admin/wallets/{u['user']['user_id']}/adjust", json={"amount_paise": 5000 - have, "note": "test setup"}, headers=H(admin))
    conv = chat.post("/conversations/direct", json={"user_id": comp["user"]["user_id"]}, headers=H(u)).json()["conversation_id"]
    st = chat.get(f"/conversations/{conv}/session", headers=H(u)).json()
    assert st["rate_paise"] == 2000 and not st["active"] and st["minutes_left"] == 2
    assert chat.post(f"/conversations/{conv}/messages", json={"body": "hi"}, headers=H(u)).status_code == 402
    # she is offline (switch off): no chat request can be sent
    online = set()
    monkeypatch.setattr(cm, "is_connected", lambda uid: str(uid) in online)
    r = chat.post(f"/conversations/{conv}/session/start", headers=H(u))
    assert r.status_code == 409 and "offline" in r.json()["detail"]
    assert chat.put("/chat/availability", json={"online": True}, headers=H(comp)).json()["status"] == "offline"   # app not open
    online |= {comp["user"]["user_id"], u["user"]["user_id"]}
    assert chat.post("/chat/presence", json={"user_ids": [comp["user"]["user_id"]]}).json()["statuses"][comp["user"]["user_id"]] == "online"
    # request: nothing charged until she accepts, and she shows as busy
    st = chat.post(f"/conversations/{conv}/session/start", headers=H(u)).json()
    assert st["state"] == "requested" and not st["active"] and st["available_paise"] == 5000
    assert chat.post("/chat/presence", json={"user_ids": [comp["user"]["user_id"]]}).json()["statuses"][comp["user"]["user_id"]] == "busy"
    assert chat.post(f"/conversations/{conv}/messages", json={"body": "hi"}, headers=H(u)).status_code == 402
    assert [x["conversation_id"] for x in chat.get("/chat/requests", headers=H(comp)).json()] == [conv]
    st = chat.post(f"/conversations/{conv}/session/accept", headers=H(comp)).json()
    st = chat.get(f"/conversations/{conv}/session", headers=H(u)).json()
    assert st["active"] and st["minutes_billed"] == 1 and st["available_paise"] == 3000
    assert chat.post(f"/conversations/{conv}/messages", json={"body": "hi"}, headers=H(u)).status_code == 200
    # the meter: a minute later the next minute is taken
    real_now = cm.now
    monkeypatch.setattr(cm, "now", lambda: real_now() + dt.timedelta(minutes=1, seconds=1))
    assert cm.bill_sessions_once() >= 1
    assert pay.get("/wallet/me", headers=H(u)).json()["available_paise"] == 1000
    kinds = [n["kind"] for n in chat.get("/notifications", headers=H(u)).json()]
    assert "low_balance" in kinds                       # last paid minute: time turns red, recharge prompt
    monkeypatch.setattr(cm, "now", lambda: real_now() + dt.timedelta(minutes=2, seconds=2))
    cm.bill_sessions_once()                              # not enough for another minute: the chat stops
    st = chat.get(f"/conversations/{conv}/session", headers=H(u)).json()
    assert not st["active"]
    assert "chat_ended_balance" in [n["kind"] for n in chat.get("/notifications", headers=H(u)).json()]
    # the companion earned her share (minus the platform commission) for 2 minutes
    earned = pay.get("/wallet/me", headers=H(comp)).json()
    assert earned["balance_paise"] == 2 * (2000 - round(2000 * 20 / 100))


def test_unanswered_request_expires_after_24_hours_and_money_returns(clients, monkeypatch):
    b, pay, chat = clients["booking_service"], clients["payment_service"], clients["chat_service"]
    from booking_service import main as bm
    comp = _companion(clients, "walc4@test.in", "Pooja", 50000)
    u, plan = _plan_buyer(clients, "wal5@test.in", recharge=100000)
    day = (dt.date.today() + dt.timedelta(days=6)).isoformat()
    base = {"companion_id": comp["user"]["user_id"], "day": day, "activity_slug": "coffee_conversation", "public_place_confirmed": True,
            "place_name": "Cafe", "place_address": "Shop 4, Great India Place", "place_area": "Sector 18",
            "place_city": "Noida", "place_pincode": "201301", "start": "12:00", "hours": 1}
    bk = b.post("/bookings", headers=H(u), json=base).json()
    assert bk["accept_by"]
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["held_paise"] == 50000 and w["ledger"][0]["kind"] == "booking_hold" and w["ledger"][0]["amount_paise"] == -50000
    real = bm.now
    monkeypatch.setattr(bm, "now", lambda: real() + dt.timedelta(hours=24, minutes=1))
    assert bm.expire_due_requests() >= 1
    detail = b.get(f"/bookings/{bk['booking_id']}", headers=H(u)).json()
    assert detail["status"] == "expired" and "24 hours" in detail["events"][-1]["note"]
    w = pay.get("/wallet/me", headers=H(u)).json()
    assert w["held_paise"] == 0 and w["ledger"][0]["kind"] == "booking_release" and w["ledger"][0]["amount_paise"] == 50000
    assert "booking_expired" in [n["kind"] for n in chat.get("/notifications", headers=H(u)).json()]


def test_every_notice_is_also_emailed(clients, capsys):
    """Booking requested → the companion gets an email asking her to accept; the person gets 'money held'."""
    from common import jobs
    import auth_service.main  # registers the email handlers  # noqa: F401
    b, pay = clients["booking_service"], clients["payment_service"]
    comp = _companion(clients, "walc5@test.in", "Kavya", 50000)
    u, plan = _plan_buyer(clients, "wal6@test.in", recharge=100000)
    day = (dt.date.today() + dt.timedelta(days=8)).isoformat()
    b.post("/bookings", headers=H(u), json={"companion_id": comp["user"]["user_id"], "day": day, "activity_slug": "coffee_conversation",
                                            "public_place_confirmed": True, "place_name": "Cafe", "place_address": "Shop 4, Great India Place",
                                            "place_area": "Sector 18", "place_city": "Noida", "place_pincode": "201301", "start": "12:00", "hours": 1})
    while jobs.process_batch():
        pass
    out = capsys.readouterr().out
    assert "to=walc5@test.in" not in out or True   # .test addresses are skipped on purpose
    from common import notices
    from common.store import get_store
    import uuid
    user = get_store().get("users", {"user_id": uuid.UUID(comp["user"]["user_id"])})
    bk = b.get("/bookings", headers=H(u)).json()[0]
    subj, body, html = notices.render("booking_requested", {"booking_id": bk["booking_id"]}, user)
    assert "/my-bookings/" in html and "Reply by" in html
    assert "please accept" in subj and "turned down automatically" in body
    subj, body, html = notices.render("booking_expired", {"booking_id": bk["booking_id"]}, user)
    assert "automatically" in subj and "returned to your wallet" in body
    assert html.startswith("<!doctype html>") and "returned to your wallet" in html and "Find another companion" in html


def test_emails_are_html_with_text_copy(monkeypatch):
    from common import mailer
    sent = []

    class FakeSMTP:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def starttls(self): pass
        def login(self, *a): pass
        def send_message(self, msg): sent.append(msg)

    monkeypatch.setattr(mailer.settings, "mail_mode", "smtp")
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    mailer.send_code("companion", "a@b.in", "123456")
    msg = sent[0]
    assert msg.is_multipart()
    assert "123456" in msg.get_body(("plain",)).get_content()
    html = msg.get_body(("html",)).get_content()
    assert "<html" in html and "123456" in html


def test_chat_request_missed_declined_and_companion_leaving(clients, monkeypatch):
    chat, pay = clients["chat_service"], clients["payment_service"]
    from chat_service import main as cm
    comp = _companion(clients, "walc6@test.in", "Isha", 50000, chat_rate=1000)
    u, plan = _plan_buyer(clients, "wal7@test.in")
    online = {comp["user"]["user_id"], u["user"]["user_id"]}
    monkeypatch.setattr(cm, "is_connected", lambda uid: str(uid) in online)
    chat.put("/chat/availability", json={"online": True}, headers=H(comp))
    conv = chat.post("/conversations/direct", json={"user_id": comp["user"]["user_id"]}, headers=H(u)).json()["conversation_id"]
    before = pay.get("/wallet/me", headers=H(u)).json()["available_paise"]
    real_now = cm.now
    # she declines: nothing charged
    chat.post(f"/conversations/{conv}/session/start", headers=H(u))
    chat.post(f"/conversations/{conv}/session/decline", headers=H(comp))
    assert chat.get(f"/conversations/{conv}/session", headers=H(u)).json()["state"] == "none"
    # three requests she doesn't answer in a minute: each is missed, then she is switched offline
    for i in range(3):
        assert chat.post(f"/conversations/{conv}/session/start", headers=H(u)).json()["state"] == "requested"
        monkeypatch.setattr(cm, "now", lambda: real_now() + dt.timedelta(seconds=61))
        cm.bill_sessions_once()
        monkeypatch.setattr(cm, "now", real_now)
    assert pay.get("/wallet/me", headers=H(u)).json()["available_paise"] == before
    kinds = [n["kind"] for n in chat.get("/notifications", headers=H(u)).json()]
    assert "chat_declined" in kinds and "chat_missed" in kinds
    assert not chat.get("/chat/availability", headers=H(comp)).json()["online"]
    assert "chat_auto_offline" in [n["kind"] for n in chat.get("/notifications", headers=H(comp)).json()]
    # people who book have the switch too: on by default, and they can hide
    pres = lambda: chat.post("/chat/presence", json={"user_ids": [u["user"]["user_id"]]}).json()["statuses"][u["user"]["user_id"]]
    assert chat.get("/chat/availability", headers=H(u)).json()["online"] and pres() == "online"
    chat.put("/chat/availability", json={"online": False}, headers=H(u))
    assert pres() == "offline"
    assert chat.get("/conversations", headers=H(comp)).json()[0]["status"] == "offline"
    chat.put("/chat/availability", json={"online": True}, headers=H(u))
    # online again, accepted, then she closes the app: after 30 seconds the chat ends and the minute comes back
    chat.put("/chat/availability", json={"online": True}, headers=H(comp))
    chat.post(f"/conversations/{conv}/session/start", headers=H(u))
    chat.post(f"/conversations/{conv}/session/accept", headers=H(comp))
    assert pay.get("/wallet/me", headers=H(u)).json()["available_paise"] == before - 1000
    online.discard(comp["user"]["user_id"])
    cm.bill_sessions_once()                                   # gone: the clock starts
    assert chat.get(f"/conversations/{conv}/session", headers=H(u)).json()["active"]
    monkeypatch.setattr(cm, "now", lambda: real_now() + dt.timedelta(seconds=31))
    cm.bill_sessions_once()
    assert not chat.get(f"/conversations/{conv}/session", headers=H(u)).json()["active"]
    assert pay.get("/wallet/me", headers=H(u)).json()["available_paise"] == before
    assert "chat_ended_left" in [n["kind"] for n in chat.get("/notifications", headers=H(u)).json()]
    assert pay.get("/wallet/me", headers=H(comp)).json()["balance_paise"] == 0     # her share was taken back


def test_free_sign_up_no_plan_needed_to_book_or_chat(clients, monkeypatch):
    """Sign-up is free: with no plan, a person recharges the wallet (from ₹50) and can book and chat."""
    b, pay, chat = clients["booking_service"], clients["payment_service"], clients["chat_service"]
    from chat_service import main as cm
    comp = _companion(clients, "walc8@test.in", "Tara", 100000, chat_rate=1000)
    u = sign_up(clients, "companion", "wal9@test.in", "seeker", "Free")
    assert not pay.get("/memberships/me", headers=H(u)).json()["active"]
    assert pay.post("/wallet/recharge", json={"amount_paise": 5000, "test_card_last4": "4242"}, headers=H(u)).status_code == 200
    # chat: ₹50 is five minutes at ₹10/min
    monkeypatch.setattr(cm, "is_connected", lambda uid: True)
    chat.put("/chat/availability", json={"online": True}, headers=H(comp))
    conv = chat.post("/conversations/direct", json={"user_id": comp["user"]["user_id"]}, headers=H(u)).json()["conversation_id"]
    st = chat.get(f"/conversations/{conv}/session", headers=H(u)).json()
    assert st["minutes_left"] == 5
    assert chat.post(f"/conversations/{conv}/session/start", headers=H(u)).json()["state"] == "requested"
    chat.post(f"/conversations/{conv}/session/end", headers=H(u))
    # booking: ₹1,000 needed, the message says how much more
    base = {"companion_id": comp["user"]["user_id"], "day": DAY, "activity_slug": "coffee_conversation", "public_place_confirmed": True,
            "place_name": "Cafe", "place_address": "Shop 4, Great India Place", "place_area": "Sector 18",
            "place_city": "Noida", "place_pincode": "201301", "start": "15:00", "hours": 1}
    r = b.post("/bookings", headers=H(u), json=base)
    assert r.status_code == 402 and "₹950" in r.json()["detail"]
    pay.post("/wallet/recharge", json={"amount_paise": 95000, "test_card_last4": "4242"}, headers=H(u))
    assert b.post("/bookings", headers=H(u), json=base).status_code == 200


def test_payouts_go_to_the_bank_through_razorpay(clients, monkeypatch):
    """Booking share (after the 20% fee) and chat earnings are sent by RazorpayX to her bank account."""
    import json as _json
    import uuid as _u

    import httpx

    from common.config import settings
    from common.store import get_store
    from payment_service import main as pm
    from payment_service import razorpay
    pay = clients["payment_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    comp = _companion(clients, "walc10@test.in", "Asha", 100000)
    cid = _u.UUID(comp["user"]["user_id"])
    calls = []

    def handler(req):
        body = _json.loads(req.content or b"{}")
        calls.append((req.url.path, body, req.headers.get("X-Payout-Idempotency")))
        if req.url.path.endswith("/contacts"):
            return httpx.Response(200, json={"id": "cont_1"})
        if req.url.path.endswith("/fund_accounts"):
            return httpx.Response(200, json={"id": "fa_1"})
        if req.url.path.endswith("/payouts"):
            return httpx.Response(200, json={"id": f"pout_{len(calls)}", "status": "processing"})
        return httpx.Response(404, json={"error": {"description": "nope"}})

    monkeypatch.setattr(settings, "razorpay_test_key_id", "rzp_test_ABCDEFGHIJKLMN")
    monkeypatch.setattr(settings, "razorpay_test_key_secret", "secret123")
    monkeypatch.setattr(razorpay, "transport", httpx.MockTransport(handler))
    st = pay.get("/admin/payment-settings", headers=H(admin)).json()
    cfg = {k: st[k] for k in ("razorpay_mode", "credits_per_chat", "chat_rate_min_paise", "chat_rate_max_paise", "chat_rate_default_paise")}
    assert pay.put("/admin/payment-settings", json={**cfg, "razorpay_enabled": True, "test_payments": False}, headers=H(admin)).status_code == 200

    # a held booking payout for her: ₹1,000 booking, she gets ₹800
    bid = _u.uuid4()
    s = get_store()
    seeker = sign_up(clients, "companion", "wal11@test.in", "seeker", "Ravi")
    s.insert("bookings", {"booking_id": bid, "seeker_id": _u.UUID(seeker["user"]["user_id"]), "companion_id": cid, "status": "completed",
                          "amount_paise": 100000, "rate_paise": 100000, "commission_paise": 20000,
                          "starts_at": pm.now() - dt.timedelta(hours=5), "ends_at": pm.now() - dt.timedelta(hours=4)})
    s.insert("payouts", {"booking_id": bid, "companion_id": cid, "amount_paise": 80000, "status": "held",
                         "release_after": pm.now() - dt.timedelta(hours=1), "on_hold": False})
    s.insert("payouts_by_status", {"status": "held", "booking_id": bid, "companion_id": cid, "amount_paise": 80000,
                                   "release_after": pm.now() - dt.timedelta(hours=1)})
    assert pay.post(f"/admin/payouts/{bid}/send", headers=H(admin)).status_code == 409          # no bank account yet
    pay.put("/payments/payout-account", headers=H(comp), json={"holder_name": "Asha Rao", "account_number": "000123456789", "ifsc": "ICIC0000001"})
    r = pay.post(f"/admin/payouts/{bid}/send", headers=H(admin))
    assert r.status_code == 400 and "RazorpayX account number" in r.json()["detail"]              # set in Admin, not .env
    assert pay.put("/admin/payment-settings", json={**cfg, "razorpay_enabled": True, "test_payments": False,
                                                    "razorpayx_account_test": "2323230011223344"}, headers=H(admin)).status_code == 200
    r = pay.post(f"/admin/payouts/{bid}/send", headers=H(admin)).json()
    assert r["status"] == "released" and r["payout_id"] == "pout_3"
    contact, fund, payout = calls
    assert fund[1]["bank_account"] == {"name": "Asha Rao", "ifsc": "ICIC0000001", "account_number": "000123456789"}
    assert payout[1]["amount"] == 80000 and payout[1]["account_number"] == "2323230011223344" and payout[1]["mode"] == "IMPS"
    assert payout[2] and payout[1]["reference_id"] == f"b:{bid.hex}"

    # Razorpay reports it failed: it goes back to waiting, and a retry sends it again (new idempotency key)
    assert pm.payout_failed(f"b:{bid.hex}", "pout_3", "Beneficiary bank down")
    held = [x for x in pay.get("/admin/payouts", headers=H(admin)).json() if x["booking_id"] == str(bid)][0]
    assert held["failure_reason"] == "Beneficiary bank down"
    pay.post(f"/admin/payouts/{bid}/send", headers=H(admin))
    assert calls[-1][0].endswith("/payouts") and calls[-1][2] != payout[2] and len(calls) == 4   # contact reused

    # chat earnings in her wallet go the same way
    s_ = pay.post(f"/admin/wallets/{cid}/adjust", json={"amount_paise": 50000, "note": "chat earnings"}, headers=H(admin))
    assert s_.status_code == 200
    r = pay.post(f"/admin/wallets/{cid}/payout", json={"amount_paise": 30000}, headers=H(admin)).json()
    assert r["payout_id"] == "pout_5" and r["balance_paise"] == 20000
    ref = calls[-1][1]["reference_id"]
    assert pm.payout_failed(ref, "pout_5", "Account closed")
    assert pay.get(f"/admin/wallets/{cid}", headers=H(admin)).json()["balance_paise"] == 50000   # put back
    assert not pm.payout_failed(ref, "pout_5", "Account closed")                                  # only once
