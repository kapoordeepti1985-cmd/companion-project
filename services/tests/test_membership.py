import hashlib
import hmac
import json

import httpx

from common.config import settings
from payment_service import razorpay
from tests.conftest import H, sign_up


def _fake_razorpay(calls):
    def handler(req: httpx.Request):
        calls.append((req.method, req.url.path, json.loads(req.content or b"{}")))
        if req.url.path.endswith("/orders"):
            return httpx.Response(200, json={"id": f"order_T{len(calls)}", "amount": json.loads(req.content)["amount"]})
        if req.url.path.endswith("/refund"):
            return httpx.Response(200, json={"id": "rfnd_T1"})
        return httpx.Response(404, json={"error": {"description": "nope"}})
    return httpx.MockTransport(handler)


def _sig(secret, text):
    return hmac.new(secret.encode(), text.encode() if isinstance(text, str) else text, hashlib.sha256).hexdigest()


def test_plans_credits_and_limits(clients):
    pay, chat = clients["payment_service"], clients["chat_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    seeker = sign_up(clients, "companion", "neha@test.in", "seeker", "Neha")
    comp = sign_up(clients, "companion", "kabir@test.in", "companion", "Kabir")
    comp2 = sign_up(clients, "companion", "isha@test.in", "companion", "Isha")
    cid, cid2 = comp["user"]["user_id"], comp2["user"]["user_id"]

    plans = pay.get("/membership-plans").json()
    assert len(plans["plans"]) == 3 and plans["credits_per_chat"] == 1

    # sign-up is free: no plan needed to open a chat (talking is paid per minute from the wallet)
    assert chat.post("/conversations/direct", json={"user_id": cid}, headers=H(seeker)).status_code == 200

    # admin makes a tiny plan: 1 credit, 1 request a day
    r = pay.post("/admin/plans", json={"name": "Trial", "price_paise": 9900, "days": 7, "credits": 1, "requests_per_day": 1,
                                       "features": ["1 chat"]}, headers=H(admin))
    trial = [p for p in r.json() if p["name"] == "Trial"][0]
    assert pay.post("/admin/plans", json={"name": "x", "price_paise": 1, "days": 1, "credits": 0, "requests_per_day": 0},
                    headers=H(seeker)).status_code == 403
    r = pay.post("/memberships/checkout", json={"plan_id": trial["plan_id"], "billing_name": "Neha", "pincode": "400001"}, headers=H(seeker))
    assert r.status_code == 200 and r.json()["credits"] == 1

    # opening chats is free (talking is paid per minute from the wallet, see test_wallet); the chat opened before is reused
    r = chat.post("/conversations/direct", json={"user_id": cid}, headers=H(seeker)).json()
    assert r["spent"] == 0
    again = chat.post("/conversations/direct", json={"user_id": cid}, headers=H(seeker)).json()
    assert again["conversation_id"] == r["conversation_id"]
    assert chat.post(f"/conversations/{r['conversation_id']}/messages", json={"body": "Hi!"}, headers=H(seeker)).status_code == 402
    assert chat.post(f"/conversations/{r['conversation_id']}/messages", json={"body": "Hello"}, headers=H(comp)).status_code == 200
    assert chat.post("/conversations/direct", json={"user_id": cid2}, headers=H(seeker)).status_code == 200
    # companions can't start paid chats, and can't be messaged as a "seeker"
    assert chat.post("/conversations/direct", json={"user_id": seeker["user"]["user_id"]}, headers=H(comp)).status_code == 403

    # admin gives credits, then sees the ledger
    sid = seeker["user"]["user_id"]
    r = pay.post(f"/admin/members/{sid}/credits", json={"delta": 5, "note": "goodwill"}, headers=H(admin)).json()
    assert r["credits"] == 6 and r["ledger"][0]["delta"] == 5   # old chat credits (chat is now paid from the wallet)
    assert pay.post(f"/admin/members/{sid}/credits", json={"delta": -50}, headers=H(admin)).json()["credits"] == 0

    # admin changes the cost of a chat
    st = pay.get("/admin/payment-settings", headers=H(admin)).json()
    assert st["keys"]["test"]["configured"] is False
    r = pay.put("/admin/payment-settings", json={"razorpay_enabled": False, "razorpay_mode": "test",
                                                 "booking_method": "manual_upi", "credits_per_chat": 3}, headers=H(admin))
    assert r.status_code == 200 and r.json()["credits_per_chat"] == 3
    # can't switch on Razorpay without keys
    assert pay.put("/admin/payment-settings", json={"razorpay_enabled": True, "razorpay_mode": "live",
                                                    "booking_method": "manual_upi", "credits_per_chat": 3}, headers=H(admin)).status_code == 400

    # daily request limit
    from payment_service import membership
    assert pay.post(f"/internal/membership/{sid}/use-request", headers={"X-Internal-Token": settings.internal_token}).status_code == 200
    assert pay.post(f"/internal/membership/{sid}/use-request", headers={"X-Internal-Token": settings.internal_token}).status_code == 429

    # end membership: messaging stops
    pay.delete(f"/admin/members/{sid}/membership", headers=H(admin))
    assert chat.post(f"/conversations/{again['conversation_id']}/messages", json={"body": "?"}, headers=H(seeker)).status_code == 402
    me = pay.get("/memberships/me", headers=H(seeker)).json()
    assert me["active"] is False and len(me["orders"]) == 1


def test_razorpay_checkout(clients, monkeypatch):
    pay = clients["payment_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    buyer = sign_up(clients, "companion", "aman@test.in", "seeker", "Aman")
    monkeypatch.setattr(settings, "razorpay_test_key_id", "rzp_test_ABCDEFGHIJKLMN")
    monkeypatch.setattr(settings, "razorpay_test_key_secret", "secret123")
    monkeypatch.setattr(settings, "razorpay_webhook_secret", "whsec")
    calls = []
    monkeypatch.setattr(razorpay, "transport", _fake_razorpay(calls))
    r = pay.put("/admin/payment-settings", json={"razorpay_enabled": True, "razorpay_mode": "test",
                                                 "booking_method": "razorpay", "credits_per_chat": 1}, headers=H(admin))
    assert r.status_code == 200, r.text
    plan = pay.get("/membership-plans").json()["plans"][0]

    r = pay.post("/memberships/checkout", json={"plan_id": plan["plan_id"], "billing_name": "Aman", "pincode": "560001",
                                                "address_line": "MG Road"}, headers=H(buyer)).json()
    rz = r["razorpay"]
    assert r["status"] == "created" and rz["key"] == "rzp_test_ABCDEFGHIJKLMN" and rz["amount"] == plan["price_paise"]
    assert calls[0][2]["amount"] == plan["price_paise"]

    bad = {"order_id": r["order_id"], "razorpay_payment_id": "pay_1", "razorpay_order_id": rz["order_id"], "razorpay_signature": "x"}
    assert pay.post("/memberships/verify", json=bad, headers=H(buyer)).status_code == 400
    good = {**bad, "razorpay_signature": _sig("secret123", f"{rz['order_id']}|pay_1")}
    r2 = pay.post("/memberships/verify", json=good, headers=H(buyer)).json()
    assert r2["active"] and r2["credits"] == plan["credits"]
    # the webhook arriving later doesn't add credits twice
    body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": {"id": "pay_1", "order_id": rz["order_id"]}}}}).encode()
    assert pay.post("/payments/razorpay/webhook", content=body, headers={"x-razorpay-signature": "nope"}).status_code == 400
    assert pay.post("/payments/razorpay/webhook", content=body, headers={"x-razorpay-signature": _sig("whsec", body)}).status_code == 200
    assert pay.get("/memberships/me", headers=H(buyer)).json()["credits"] == plan["credits"]

    # admin sees the order with the billing state from the pincode, and refunds it through Razorpay
    orders = pay.post("/admin/membership-orders/search", json={}, headers=H(admin)).json()
    o = orders["orders"][0]
    assert o["status"] == "paid" and o["state"] == "Karnataka" and o["email"] == "aman@test.in"
    r = pay.post(f"/admin/membership-orders/{o['order_id']}/refund", json={"end_membership": True}, headers=H(admin)).json()
    assert r == {"status": "refunded", "refund_id": "rfnd_T1"}
    assert pay.get("/memberships/me", headers=H(buyer)).json()["active"] is False

    # a webhook alone (page closed early) also activates a plan
    r = pay.post("/memberships/checkout", json={"plan_id": plan["plan_id"], "billing_name": "Aman", "pincode": "560001"}, headers=H(buyer)).json()
    body = json.dumps({"event": "order.paid", "payload": {"payment": {"entity": {"id": "pay_2", "order_id": r["razorpay"]["order_id"]}}}}).encode()
    pay.post("/payments/razorpay/webhook", content=body, headers={"x-razorpay-signature": _sig("whsec", body)})
    assert pay.get("/memberships/me", headers=H(buyer)).json()["active"] is True


def test_test_payments_switch(clients, monkeypatch):
    pay = clients["payment_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    buyer = sign_up(clients, "companion", "tina@test.in", "seeker", "Tina")
    monkeypatch.setattr(settings, "payment_provider", "manual_upi")  # like a real .env
    cfg = {"razorpay_enabled": False, "razorpay_mode": "test", "booking_method": "manual_upi", "credits_per_chat": 1}
    pay.put("/admin/payment-settings", json={**cfg, "test_payments": True}, headers=H(admin))
    plan = pay.get("/membership-plans").json()
    assert plan["test_payments"] is True
    pid = plan["plans"][0]["plan_id"]
    body = {"plan_id": pid, "billing_name": "Tina", "pincode": "201301"}
    r = pay.post("/memberships/checkout", json=body, headers=H(buyer)).json()
    assert r["status"] == "paid" and r["test_mode"]
    pay.put("/admin/payment-settings", json={**cfg, "test_payments": False}, headers=H(admin))
    assert pay.get("/membership-plans").json()["online_payments"] is False
    assert pay.post("/memberships/checkout", json=body, headers=H(buyer)).status_code == 503
    pay.put("/admin/payment-settings", json={**cfg, "test_payments": True}, headers=H(admin))
    assert pay.post("/memberships/checkout", json=body, headers=H(buyer)).json()["status"] == "paid"

    # test card: paid and saved against the buyer's email, only the last 4 digits kept
    r = pay.post("/memberships/checkout", json={**body, "test_card_last4": "4242"}, headers=H(buyer)).json()
    assert r["status"] == "paid" and r["email"] == "tina@test.in" and r["payment_id"].startswith("test_pay_")
    assert pay.post("/memberships/checkout", json={**body, "test_card_last4": "0002"}, headers=H(buyer)).status_code == 402
    orders = pay.post("/admin/membership-orders/search", json={"user_id": buyer["user"]["user_id"]}, headers=H(admin)).json()["orders"]
    card = [o for o in orders if o["provider"] == "test_card"]
    assert {o["status"] for o in card} == {"paid", "failed"} and card[0]["card_last4"] in ("4242", "0002")
    assert pay.post("/memberships/checkout", json={**body, "test_card_last4": "4111111111111111"}, headers=H(buyer)).status_code == 422
