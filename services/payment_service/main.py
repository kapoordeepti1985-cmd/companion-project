"""Payment service (companion app): booking payments, holding money until the booking ends,
companion payouts and refunds. Port 8006.

With the manual UPI provider every money movement is done by a person on the admin screen:
confirming a payment, paying a companion, sending a refund. This service keeps the record."""
from __future__ import annotations

import datetime as dt
import hashlib
import logging
import re
import uuid

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from common import audit, internal, kyc
from common.config import settings
from common.security import CurrentUser, current_user, require_admin, require_internal
from common.store import get_store
from common.web import create_app, jsonable, new_id, now

from common.crypto import decrypt, encrypt

from . import razorpay

log = logging.getLogger("payments")

app = create_app("payment-service")

from .membership import pay_settings, razorpay_live, router as membership_router, test_payments_on  # noqa: E402

app.include_router(membership_router)
from .wallet import router as wallet_router  # noqa: E402

app.include_router(wallet_router)
OPEN = ("created", "submitted", "captured")


def _latest(booking_id) -> dict | None:
    rows = get_store().select("booking_payments", {"booking_id": booking_id})
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    return rows[0] if rows else None


def _set_status(p: dict, status: str, extra: dict | None = None, reference: str | None = None):
    s = get_store()
    s.update("booking_payments", {"booking_id": p["booking_id"], "payment_id": p["payment_id"]}, {"status": status, **(extra or {})})
    s.delete("payments_by_status", {"status": p["status"], "created_at": p["created_at"], "booking_id": p["booking_id"]})
    s.insert("payments_by_status", {"status": status, "created_at": p["created_at"], "booking_id": p["booking_id"],
                                    "payment_id": p["payment_id"], "amount_paise": p["amount_paise"],
                                    "reference": reference if reference is not None else p.get("provider_payment_id")})


def booking_method() -> tuple[str, str]:
    """How bookings are paid now: Razorpay (automatic), a test card while testing, or 'none' when neither is on.
    Manual UPI (people typing a UTR that an admin checks by hand) is no longer offered."""
    on, mode = razorpay_live()
    if on:
        return "razorpay", mode
    if test_payments_on():
        return "test_card", "test"
    return "none", mode


def _method_of(p: dict) -> str:
    if p.get("method"):
        return p["method"]
    return "razorpay" if (p.get("provider_order_id") or "").startswith("order_") else "old"   # very old rows only


def _payment_out(p: dict | None, include_instructions: bool) -> dict | None:
    if not p:
        return None
    out = jsonable(p)
    method = _method_of(p)
    out["method"] = out["provider"] = method
    if include_instructions and p["status"] == "created":
        if method == "razorpay":
            on, mode = razorpay_live()
            kid, _ = razorpay.keys(mode)
            out["instructions"] = {"method": "razorpay", "key": kid, "order_id": p["provider_order_id"],
                                   "amount_paise": p["amount_paise"], "currency": "INR"}
        elif method == "test_card":
            out["instructions"] = {"method": "test_card", "amount_paise": p["amount_paise"]}
        else:
            out["instructions"] = {"method": "none"}
    return out


def _booking(booking_id) -> dict:
    return internal.get(settings.booking_url, f"/internal/bookings/{booking_id}")


def _notify(user_id, kind, payload):
    try:
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(user_id), "kind": kind, "payload": payload})
    except HTTPException:
        pass


# ---------------- internal ----------------

class CreateIn(BaseModel):
    booking_id: uuid.UUID
    seeker_id: uuid.UUID
    companion_id: uuid.UUID
    amount_paise: int = Field(gt=0)
    commission_paise: int = 0


@app.post("/internal/payments", dependencies=[Depends(require_internal)])
def create_payment(body: CreateIn):
    s = get_store()
    p = _latest(body.booking_id)
    if p and p["status"] in OPEN:
        return _payment_out(p, False)
    return _payment_out(_new_payment(body.booking_id, body.amount_paise), False)


def _new_payment(booking_id: uuid.UUID, amount_paise: int) -> dict:
    s, pid, t = get_store(), new_id(), now()
    method, mode = booking_method()
    if method == "razorpay":
        rz = razorpay.create_order(mode, amount_paise, f"bk_{booking_id.hex[:20]}", {"booking_id": str(booking_id)})
        order_id = rz["id"]
    else:
        order_id = f"{method}_{pid.hex}"
    row = {"booking_id": booking_id, "payment_id": pid, "provider_order_id": order_id, "amount_paise": amount_paise,
           "fee_paise": 0, "status": "created", "created_at": t, "method": method}
    s.insert("booking_payments", row)
    s.insert("payments_by_provider_order", {"provider_order_id": order_id, "booking_id": booking_id, "payment_id": pid})
    s.insert("payments_by_status", {"status": "created", "created_at": t, "booking_id": booking_id,
                                    "payment_id": pid, "amount_paise": amount_paise})
    return row


@app.get("/internal/payments/{booking_id}", dependencies=[Depends(require_internal)])
def internal_payment(booking_id: uuid.UUID):
    p = _latest(booking_id)
    if not p:
        raise HTTPException(404, "No payment")
    return _payment_out(p, False)


class ScheduleIn(BaseModel):
    booking_id: uuid.UUID
    companion_id: uuid.UUID
    amount_paise: int = Field(ge=0)
    release_after: dt.datetime


@app.post("/internal/payouts/schedule", dependencies=[Depends(require_internal)])
def schedule_payout(body: ScheduleIn):
    s = get_store()
    if s.get("payouts", {"booking_id": body.booking_id}):
        return {"ok": True, "existing": True}
    s.insert("payouts", {"booking_id": body.booking_id, "companion_id": body.companion_id, "amount_paise": body.amount_paise,
                         "on_hold": False, "release_after": body.release_after, "status": "held"})
    s.insert("payouts_due", {"due_day": body.release_after.date(), "release_after": body.release_after,
                             "booking_id": body.booking_id, "companion_id": body.companion_id, "amount_paise": body.amount_paise})
    s.insert("payouts_by_status", {"status": "held", "booking_id": body.booking_id, "companion_id": body.companion_id,
                                   "amount_paise": body.amount_paise, "release_after": body.release_after})
    return {"ok": True}


class BookingRef(BaseModel):
    booking_id: uuid.UUID


@app.post("/internal/payouts/hold", dependencies=[Depends(require_internal)])
def hold_payout(body: BookingRef):
    s = get_store()
    if s.get("payouts", {"booking_id": body.booking_id}):
        s.update("payouts", {"booking_id": body.booking_id}, {"on_hold": True})
    return {"ok": True}


def _refund(booking_id: uuid.UUID, amount_paise: int, reason: str):
    s = get_store()
    p = _latest(booking_id)
    if not p or p["status"] != "captured" or amount_paise <= 0:
        return None
    rid = new_id()
    to_wallet = _method_of(p) == "wallet"   # paid from the wallet: the refund goes straight back to it
    status = "sent" if to_wallet else "pending"
    s.insert("refunds_by_payment", {"payment_id": p["payment_id"], "refund_id": rid, "amount_paise": amount_paise,
                                    "reason": reason, "status": status, "created_at": now(),
                                    "provider_refund_id": "wallet" if to_wallet else None})
    s.insert("refunds_by_status", {"status": status, "refund_id": rid, "payment_id": p["payment_id"],
                                   "booking_id": booking_id, "amount_paise": amount_paise, "reason": reason})
    if to_wallet:
        from .wallet import credit
        b = _booking(booking_id)
        credit(uuid.UUID(b["seeker_id"]), amount_paise, "refund", str(booking_id), f"Refund: {reason}")
    else:
        try:
            _send_refund(rid)   # through the gateway straight away; if that fails it waits in Admin → Refunds to retry
        except HTTPException:
            pass
    return rid


def _mark_refund_sent(refund_id: uuid.UUID, reference: str) -> dict:
    s = get_store()
    r = s.get("refunds_by_status", {"status": "pending", "refund_id": refund_id})
    if not r:
        raise HTTPException(404, "No pending refund")
    s.update("refunds_by_payment", {"payment_id": r["payment_id"], "refund_id": refund_id},
             {"status": "sent", "provider_refund_id": reference})
    s.delete("refunds_by_status", {"status": "pending", "refund_id": refund_id})
    s.insert("refunds_by_status", {**r, "status": "sent"})
    b = _booking(r["booking_id"])
    _notify(b["seeker_id"], "refund_sent", {"booking_id": str(r["booking_id"]), "amount_paise": r["amount_paise"]})
    return {"status": "sent"}


def _send_refund(refund_id: uuid.UUID) -> dict:
    """Refunds only through the payment gateway: Razorpay for Razorpay payments, nothing to send for test-card ones."""
    s = get_store()
    r = s.get("refunds_by_status", {"status": "pending", "refund_id": refund_id})
    if not r:
        raise HTTPException(404, "No pending refund")
    pay = next((x for x in s.select("booking_payments", {"booking_id": r["booking_id"]})
                if x["payment_id"] == r["payment_id"]), None)
    method = _method_of(pay) if pay else None
    if method == "test_card":
        return _mark_refund_sent(refund_id, "test")   # test mode: no real money moved
    if not pay or not (pay.get("provider_payment_id") or "").startswith("pay_"):
        raise HTTPException(400, "This payment was not made through the payment gateway, so it can't be refunded here.")
    try:
        _, mode = razorpay_live()
        rz = razorpay.refund(mode, pay["provider_payment_id"], r["amount_paise"], r.get("reason") or "")
    except HTTPException:
        log.exception("Razorpay refund %s failed; it stays pending for a retry", refund_id)
        raise
    return _mark_refund_sent(refund_id, rz["id"])


class RefundIn(BaseModel):
    booking_id: uuid.UUID
    amount_paise: int = Field(ge=0)
    reason: str


@app.post("/internal/refunds", dependencies=[Depends(require_internal)])
def internal_refund(body: RefundIn):
    rid = _refund(body.booking_id, body.amount_paise, body.reason)
    return {"refund_id": rid and str(rid)}


class SettleIn(BaseModel):
    booking_id: uuid.UUID
    companion_id: uuid.UUID
    payout_paise: int = Field(ge=0)
    refund_paise: int = Field(ge=0)
    reason: str


@app.post("/internal/payouts/settle", dependencies=[Depends(require_internal)])
def settle(body: SettleIn):
    """Dispute outcome: refund part, pay the companion the rest."""
    s = get_store()
    existing = s.get("payouts", {"booking_id": body.booking_id})
    if existing and existing["status"] == "held":
        s.delete("payouts_by_status", {"status": "held", "booking_id": body.booking_id})
        s.delete("payouts", {"booking_id": body.booking_id})
    if body.payout_paise > 0:
        schedule_payout(ScheduleIn(booking_id=body.booking_id, companion_id=body.companion_id,
                                   amount_paise=body.payout_paise, release_after=now()))
    if body.refund_paise > 0:
        _refund(body.booking_id, body.refund_paise, body.reason)
    return {"ok": True}


class WalletPayIn(BaseModel):
    booking_id: uuid.UUID
    amount_paise: int = Field(gt=0)


@app.post("/internal/payments/wallet", dependencies=[Depends(require_internal)])
def pay_from_wallet(body: WalletPayIn):
    """The companion accepted a request whose amount was held in the wallet: charge it and confirm the booking."""
    from .wallet import charge_hold, RefIn
    s = get_store()
    p = _latest(body.booking_id)
    if p and p["status"] == "captured":
        return {"status": "captured", "booking_status": "paid"}
    charge_hold(RefIn(ref=f"booking:{body.booking_id}", note=f"Booking {str(body.booking_id)[:8]} confirmed"))
    pid, t = new_id(), now()
    order_id = f"wallet_{pid.hex}"
    row = {"booking_id": body.booking_id, "payment_id": pid, "provider_order_id": order_id, "amount_paise": body.amount_paise,
           "fee_paise": 0, "status": "submitted", "created_at": t, "method": "wallet", "provider_payment_id": f"wallet_{body.booking_id.hex[:14]}"}
    s.insert("booking_payments", row)
    s.insert("payments_by_provider_order", {"provider_order_id": order_id, "booking_id": body.booking_id, "payment_id": pid})
    s.insert("payments_by_status", {"status": "submitted", "created_at": t, "booking_id": body.booking_id,
                                    "payment_id": pid, "amount_paise": body.amount_paise})
    return confirm_payment(body.booking_id, None)


# ---------------- seeker and companion ----------------

@app.get("/payments/booking/{booking_id}")
def payment_for_booking(booking_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    b = _booking(booking_id)
    if str(user.user_id) not in (b["seeker_id"], b["companion_id"]):
        raise HTTPException(404, "Not found")
    p = _latest(booking_id)
    is_seeker = str(user.user_id) == b["seeker_id"]
    if is_seeker and b["status"] == "accepted" and p and p["status"] == "created" and _method_of(p) != booking_method()[0]:
        _set_status(p, "replaced")   # payment settings changed since: start a payment the current way
        p = _new_payment(booking_id, p["amount_paise"])
    out = _payment_out(p, include_instructions=is_seeker and b["status"] == "accepted")
    payout = get_store().get("payouts", {"booking_id": booking_id})
    return {"payment": out, "payout": jsonable(payout) if str(user.user_id) == b["companion_id"] else None,
            "booking_status": b["status"], "pay_by": b.get("pay_by")}


class TestCardIn(BaseModel):
    card_last4: str = Field(pattern=r"^\d{4}$")   # the full number never leaves the browser


@app.post("/payments/booking/{booking_id}/test-card")
def pay_with_test_card(booking_id: uuid.UUID, body: TestCardIn, user: CurrentUser = Depends(current_user)):
    """Test mode only (no money moves). A test card ending 0002 is declined."""
    b = _booking(booking_id)
    if str(user.user_id) != b["seeker_id"]:
        raise HTTPException(403, "Only the person who booked can pay")
    if b["status"] != "accepted":
        raise HTTPException(409, f"This booking is {b['status']}, so it can't be paid now")
    if booking_method()[0] != "test_card":
        raise HTTPException(400, "Test payments are switched off")
    p = _latest(booking_id)
    if not p or p["status"] != "created" or _method_of(p) != "test_card":
        raise HTTPException(409, "There is no payment waiting for this booking. Refresh the page.")
    if body.card_last4 == "0002":
        raise HTTPException(402, "Card declined (test card ending 0002). Try any other number.")
    ref = f"test_pay_{p['payment_id'].hex[:14]}"
    _set_status(p, "submitted", {"provider_payment_id": ref, "card_last4": body.card_last4}, reference=ref)
    return confirm_payment(booking_id, None)


@app.post("/payments/booking/{booking_id}/reference")
def submit_reference(booking_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    raise HTTPException(410, "Paying by UPI reference is no longer used. Pay online on the booking page.")


class RazorpayDoneIn(BaseModel):
    razorpay_payment_id: str
    razorpay_order_id: str
    razorpay_signature: str


def razorpay_booking_paid(rz_order_id: str, rz_payment_id: str | None):
    """A Razorpay payment for a booking went through (from the page or the webhook). Safe to call twice."""
    s = get_store()
    link = s.get("payments_by_provider_order", {"provider_order_id": rz_order_id})
    if not link:
        return None
    p = _latest(link["booking_id"])
    if not p or p["provider_order_id"] != rz_order_id or p["status"] == "captured":
        return {"status": p and p["status"]}
    if p["status"] == "created":
        _set_status(p, "submitted", {"provider_payment_id": rz_payment_id}, reference=rz_payment_id)
    return confirm_payment(link["booking_id"], None)


@app.post("/payments/booking/{booking_id}/razorpay")
def razorpay_done(booking_id: uuid.UUID, body: RazorpayDoneIn, user: CurrentUser = Depends(current_user)):
    """Called by the page after Razorpay Checkout succeeds for a booking."""
    b = _booking(booking_id)
    if str(user.user_id) != b["seeker_id"]:
        raise HTTPException(403, "Only the person who booked can pay")
    p = _latest(booking_id)
    if not p or p.get("provider_order_id") != body.razorpay_order_id:
        raise HTTPException(400, "Order does not match")
    _, mode = razorpay_live()
    if not razorpay.signature_ok(mode, body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature):
        raise HTTPException(400, "Payment could not be verified")
    return razorpay_booking_paid(body.razorpay_order_id, body.razorpay_payment_id)


# ---------------- a person's transaction history ----------------

def _method_label(method: str | None, last4: str | None = None, mode: str | None = None) -> str:
    if method == "razorpay":
        return "Razorpay" + (" (test)" if mode == "test" else "")
    if method in ("test_card",):
        return f"Test card •••• {last4}" if last4 else "Test card"
    if method == "test":
        return "Test payment"
    if method == "old":
        return "Online"
    if method == "wallet":
        return "Wallet"
    return method or ""


@app.get("/payments/history")
def history(user: CurrentUser = Depends(current_user)):
    """Everything this person paid, got back or earned: plans, bookings, refunds, payouts. Newest first."""
    s, items = get_store(), []
    for r in s.select("membership_orders_by_user", {"user_id": user.user_id}, limit=200):
        o = s.get("membership_orders", {"order_id": r["order_id"]})
        if not o or o["status"] == "created":
            continue
        items.append({"kind": "membership", "title": f"{o['plan_name']} plan", "amount_paise": o["amount_paise"],
                      "status": {"paid": "paid", "failed": "failed", "refunded": "refunded"}.get(o["status"], o["status"]),
                      "at": (o.get("paid_at") or o["created_at"]).isoformat(), "reference": o.get("provider_payment_id"),
                      "method": _method_label("test_card" if o.get("provider") == "test_card" else o.get("provider"), o.get("card_last4"), o.get("mode")),
                      "direction": "out", "order_id": str(o["order_id"])})
    for e in s.select("wallet_ledger", {"user_id": user.user_id}, limit=500):
        if e["kind"] != "recharge" or not e.get("ref"):
            continue
        o = s.get("wallet_recharges", {"order_id": uuid.UUID(e["ref"])}) or {}
        items.append({"kind": "recharge", "title": "Wallet recharge", "amount_paise": e["amount_paise"], "status": "paid",
                      "at": (o.get("paid_at") or e["created_at"]).isoformat(), "reference": o.get("provider_payment_id"),
                      "method": _method_label(o.get("provider"), o.get("card_last4"), o.get("mode")), "direction": "out"})
    role = "companion" if user.role == "companion" else "seeker"
    for b in internal.get(settings.booking_url, f"/internal/bookings/by-user/{user.user_id}", params={"role": role}):
        bid = uuid.UUID(b["booking_id"])
        title = f"{b['activity_name']} with {b['other_name'] or 'a companion'}"
        if role == "seeker":
            for p in s.select("booking_payments", {"booking_id": bid}):
                if p["status"] not in ("captured", "submitted", "refunded"):
                    continue
                items.append({"kind": "booking", "title": title, "amount_paise": p["amount_paise"],
                              "status": "paid" if p["status"] == "captured" else p["status"],
                              "at": (p.get("captured_at") or p["created_at"]).isoformat(), "reference": p.get("provider_payment_id"),
                              "method": _method_label(_method_of(p), p.get("card_last4")), "direction": "out",
                              "booking_id": b["booking_id"], "booking_at": b["starts_at"]})
                for rf in s.select("refunds_by_payment", {"payment_id": p["payment_id"]}):
                    items.append({"kind": "refund", "title": f"Refund: {title}", "amount_paise": rf["amount_paise"],
                                  "status": "refunded" if rf["status"] == "sent" else "refund pending",
                                  "at": rf["created_at"].isoformat(), "reference": rf.get("provider_refund_id"),
                                  "method": rf.get("reason") or "", "direction": "in", "booking_id": b["booking_id"]})
        else:
            po = s.get("payouts", {"booking_id": bid})
            if po:
                items.append({"kind": "payout", "title": f"Earning: {title}", "amount_paise": po["amount_paise"],
                              "status": {"released": "paid to you", "held": "scheduled", "pending": "scheduled"}.get(po["status"], po["status"]) if not po.get("on_hold") else "on hold",
                              "at": (po.get("release_after") or now()).isoformat(), "reference": po.get("provider_transfer_id"),
                              "method": "Bank transfer (Razorpay)", "direction": "in", "booking_id": b["booking_id"], "booking_at": b["starts_at"]})
    items.sort(key=lambda x: x["at"], reverse=True)
    paid = sum(i["amount_paise"] for i in items if i["direction"] == "out" and i["status"] == "paid")
    back = sum(i["amount_paise"] for i in items if i["kind"] == "refund" and i["status"] == "refunded")
    earned = sum(i["amount_paise"] for i in items if i["kind"] == "payout" and i["status"] == "paid to you")
    return {"items": items, "totals": {"paid_paise": paid, "refunded_paise": back, "earned_paise": earned}}


# ---------------- companion bank account and payouts (Razorpay) ----------------
# The platform keeps COMMISSION_PERCENT of each booking and chat minute; the rest is sent by Razorpay
# (RazorpayX payouts) straight to the companion's bank account. No money is sent by hand.

IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")


class PayoutAccountIn(BaseModel):
    holder_name: str = Field(min_length=3, max_length=120)
    account_number: str = Field(min_length=1, max_length=30)   # checked below, with a clear message
    ifsc: str = Field(min_length=1, max_length=20)


def _account_out(r: dict | None) -> dict:
    if not r or not r.get("account_number"):
        return {"bank_added": False}
    return {"bank_added": True, "holder_name": r.get("holder_name"), "account_last4": r.get("account_last4"),
            "ifsc": r.get("ifsc"), "updated_at": r.get("updated_at") and r["updated_at"].isoformat()}


@app.put("/payments/payout-account")
def set_payout_account(body: PayoutAccountIn, user: CurrentUser = Depends(current_user)):
    """The companion's bank account. Stored encrypted; only the last 4 digits are ever shown."""
    if user.role != "companion":
        raise HTTPException(403, "Companions only")
    number = re.sub(r"[\s-]", "", body.account_number)
    ifsc = body.ifsc.strip().upper()
    holder = " ".join(body.holder_name.split())
    if not re.fullmatch(r"\d{9,18}", number):
        raise HTTPException(400, "The account number should be 9 to 18 digits")
    if not IFSC_RE.match(ifsc):
        raise HTTPException(400, "That doesn't look like an IFSC code (for example HDFC0001234)")
    kyc.check_bank_name(user.user_id, holder)
    row = {"companion_id": user.user_id, "holder_name": holder, "account_number": encrypt(number),
           "account_last4": number[-4:], "ifsc": ifsc, "updated_at": now(),
           "rzp_mode": None, "rzp_contact_id": None, "rzp_fund_account_id": None}   # a new account is registered with Razorpay again
    kyc.bank_changed(user.user_id)
    get_store().insert("payout_accounts", row)
    kyc.bank_changed(user.user_id)
    log.info("companion %s saved a bank account ending %s", user.user_id, number[-4:])
    return _account_out(row)


@app.get("/payments/payout-account")
def get_payout_account(user: CurrentUser = Depends(current_user)):
    return _account_out(get_store().get("payout_accounts", {"companion_id": user.user_id}))


def _payout_mode() -> tuple[str, str | None]:
    """('test'|'live', RazorpayX account number) when Razorpay is on; ('simulate', None) in test payments mode."""
    on, mode = razorpay_live()
    if on:
        acct = (pay_settings().get(f"razorpayx_account_{mode}") or "").strip()
        if not acct:
            raise HTTPException(400, f"Add your RazorpayX account number ({mode} mode) in Admin → Payments to send payouts")
        return mode, acct
    if test_payments_on():
        return "simulate", None   # nothing real is sent
    raise HTTPException(503, "Switch on Razorpay in Admin → Payments to send payouts")


def send_to_bank(companion_id, amount_paise: int, reference_id: str, narration: str, idempotency_key: str) -> dict:
    """Sends money to the companion's bank account through Razorpay. Returns the Razorpay payout ({id, status})."""
    s = get_store()
    kyc.require_approved(companion_id)
    a = s.get("payout_accounts", {"companion_id": companion_id})
    if not a or not a.get("account_number"):
        raise HTTPException(409, "This companion hasn't added a bank account yet")
    mode, acct = _payout_mode()
    if mode == "simulate":
        return {"id": "test_pout_" + hashlib.sha1(idempotency_key.encode()).hexdigest()[:14], "status": "processed"}
    fund = a.get("rzp_fund_account_id") if a.get("rzp_mode") == mode else None
    if not fund:   # first payout (or a new account / mode): register her with Razorpay
        c = razorpay.create_contact(mode, a["holder_name"], None, str(companion_id))
        f = razorpay.create_bank_fund_account(mode, c["id"], a["holder_name"], a["ifsc"], decrypt(a["account_number"]))
        fund = f["id"]
        s.update("payout_accounts", {"companion_id": companion_id},
                 {"rzp_mode": mode, "rzp_contact_id": c["id"], "rzp_fund_account_id": fund})
    po = razorpay.create_payout(mode, acct, fund, amount_paise, reference_id, narration, idempotency_key)
    log.info("payout %s of %s paise to companion %s (%s): %s", po.get("id"), amount_paise, companion_id, reference_id, po.get("status"))
    return po


# ---------------- admin ----------------

@app.get("/admin/payments")
def admin_payments(status: str = "submitted", admin: CurrentUser = Depends(require_admin)):
    rows = get_store().select("payments_by_status", {"status": status}, limit=200)
    return [jsonable(r) for r in rows]


def confirm_payment(booking_id: uuid.UUID, admin_id):
    p = _latest(booking_id)
    if not p or p["status"] != "submitted":
        raise HTTPException(409, "No submitted payment for this booking")
    _set_status(p, "captured", {"captured_at": now()})
    res = internal.post(settings.booking_url, f"/internal/bookings/{booking_id}/paid")
    if not res.get("ok"):
        # booking expired or was cancelled meanwhile: give the money back
        rid = _refund(booking_id, p["amount_paise"], f"booking was {res.get('status')} when the payment was confirmed")
        return {"status": "captured", "booking_status": res.get("status"), "refund_id": rid and str(rid),
                "message": "The booking was no longer waiting for payment, so a refund was added to the refunds list."}
    return {"status": "captured", "booking_status": "paid"}


@app.post("/admin/payments/{booking_id}/confirm")
def admin_confirm(booking_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "payment.confirm", "booking", booking_id)
    return confirm_payment(booking_id, admin.user_id)


class RejectIn(BaseModel):
    reason: str = "We couldn't find this payment"


@app.post("/admin/payments/{booking_id}/reject")
def admin_reject(booking_id: uuid.UUID, body: RejectIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "payment.reject", "booking", booking_id, body.model_dump())
    p = _latest(booking_id)
    if not p or p["status"] != "submitted":
        raise HTTPException(409, "No submitted payment for this booking")
    _set_status(p, "created", {"provider_payment_id": None}, reference="")
    b = _booking(booking_id)
    _notify(b["seeker_id"], "payment_not_found", {"booking_id": str(booking_id), "reason": body.reason})
    return {"status": "created"}


@app.get("/admin/payouts")
def admin_payouts(status: str = "held", admin: CurrentUser = Depends(require_admin)):
    s, out, t = get_store(), [], now()
    for r in s.select("payouts_by_status", {"status": status}):
        p = s.get("payouts", {"booking_id": r["booking_id"]}) or {}
        item = jsonable(r)
        item["on_hold"] = bool(p.get("on_hold"))
        item["due"] = status == "held" and not p.get("on_hold") and r["release_after"] <= t
        item["bank"] = _account_out(s.get("payout_accounts", {"companion_id": r["companion_id"]}))
        item["reference"] = p.get("provider_transfer_id")
        item["failure_reason"] = p.get("failure_reason")
        out.append(item)
    return out


class PaidIn(BaseModel):   # kept for older callers
    reference: str = Field(min_length=4, max_length=40)


def _release(booking_id: uuid.UUID) -> dict:
    s = get_store()
    p = s.get("payouts", {"booking_id": booking_id})
    if not p or p["status"] != "held":
        raise HTTPException(409, "No payout waiting for this booking")
    if p.get("on_hold"):
        raise HTTPException(409, "This payout is on hold because of a dispute")
    key = hashlib.sha1(f"booking:{booking_id}:{p.get('failure_reason') or ''}".encode()).hexdigest()[:32]
    po = send_to_bank(p["companion_id"], p["amount_paise"], f"b:{booking_id.hex}", "Saathi booking payout", key)   # Razorpay keeps 40 chars
    s.update("payouts", {"booking_id": booking_id},
             {"status": "released", "provider_transfer_id": po["id"], "sent_at": now(), "failure_reason": None})
    s.delete("payouts_by_status", {"status": "held", "booking_id": booking_id})
    s.insert("payouts_by_status", {"status": "released", "booking_id": booking_id, "companion_id": p["companion_id"],
                                   "amount_paise": p["amount_paise"], "release_after": p["release_after"]})
    _notify(p["companion_id"], "payout_sent", {"booking_id": str(booking_id), "amount_paise": p["amount_paise"]})
    return {"status": "released", "payout_id": po["id"], "razorpay_status": po.get("status")}


@app.post("/admin/payouts/{booking_id}/send")
def admin_payout_send(booking_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    """Sends the companion's share (the booking minus the platform fee) to her bank account through Razorpay."""
    audit.record(admin, "payout.send", "booking", booking_id)
    return _release(booking_id)


@app.post("/admin/payouts/send-due")
def admin_payouts_send_due(admin: CurrentUser = Depends(require_admin)):
    """Sends every payout that is due (hold period over, no dispute, bank account added)."""
    audit.record(admin, "payout.send_due", "payouts", None)
    sent, skipped = [], []
    for r in admin_payouts("held", admin):
        if not r["due"]:
            continue
        try:
            sent.append({**_release(uuid.UUID(r["booking_id"])), "booking_id": r["booking_id"]})
        except HTTPException as e:
            skipped.append({"booking_id": r["booking_id"], "reason": e.detail})
    return {"sent": sent, "skipped": skipped}


@app.get("/internal/account/{user_id}/money", dependencies=[Depends(require_internal)])
def internal_account_money(user_id: uuid.UUID):
    """Account deletion: money that still belongs to this person (wallet, held, earnings not yet paid out)."""
    from .wallet import balances
    s = get_store()
    w = balances(user_id)
    unpaid = sum(r["amount_paise"] for r in s.select("payouts_by_status", {"status": "held"}) if r["companion_id"] == user_id)
    return {"balance_paise": w["balance_paise"], "held_paise": w["held_paise"], "unpaid_payouts_paise": unpaid}


def payout_failed(reference_id: str, payout_id: str, reason: str) -> bool:
    """Razorpay couldn't send (or reversed) a payout: the money is the companion's again, waiting for a retry."""
    s = get_store()
    if reference_id.startswith("b:"):
        try:
            bid = uuid.UUID(reference_id[2:])
        except ValueError:
            return False
        p = s.get("payouts", {"booking_id": bid})
        if not p or p.get("provider_transfer_id") != payout_id:
            return False
        s.update("payouts", {"booking_id": bid}, {"status": "held", "provider_transfer_id": None, "failure_reason": reason[:200]})
        s.delete("payouts_by_status", {"status": "released", "booking_id": bid})
        s.insert("payouts_by_status", {"status": "held", "booking_id": bid, "companion_id": p["companion_id"],
                                       "amount_paise": p["amount_paise"], "release_after": p["release_after"]})
        log.warning("payout %s for booking %s failed: %s", payout_id, bid, reason)
        _notify(p["companion_id"], "payout_failed", {"booking_id": str(bid), "amount_paise": p["amount_paise"], "reason": reason[:200]})
        return True
    if reference_id.startswith("w:"):
        from .wallet import payout_reversed
        return payout_reversed(reference_id, payout_id, reason)
    return False


@app.get("/admin/refunds")
def admin_refunds(status: str = "pending", admin: CurrentUser = Depends(require_admin)):
    return [jsonable(r) for r in get_store().select("refunds_by_status", {"status": status})]


@app.post("/admin/refunds/{refund_id}/razorpay")
def admin_refund_razorpay(refund_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    """Retries a refund through Razorpay (refunds are sent automatically; this is for ones that failed)."""
    audit.record(admin, "refund.razorpay", "refund", refund_id)
    return _send_refund(refund_id)


# ---------------- admin: every payment ----------------

class PaymentSearch(BaseModel):
    status: str = ""
    user_id: uuid.UUID | None = None
    days: int = Field(0, ge=0, le=3650)
    limit: int = Field(500, ge=1, le=2000)


@app.post("/admin/payments-all")
def admin_all_payments(body: PaymentSearch, admin: CurrentUser = Depends(require_admin)):
    """Every payment ever made, newest first, with who paid, who was booked, and any refunds."""
    status, user_id, days, limit = body.status, body.user_id, body.days, body.limit
    s = get_store()
    if user_id:
        ids = {r["booking_id"] for t, col in (("bookings_by_seeker", "seeker_id"), ("bookings_by_companion", "companion_id"))
               for r in s.select(t, {col: user_id}, limit=2000)}
        rows = [p for bid in ids for p in s.select("booking_payments", {"booking_id": bid})]
    else:
        rows = s.scan("booking_payments", limit=50000)
    if status:
        rows = [p for p in rows if p.get("status") == status]
    if days:
        since = now() - dt.timedelta(days=days)
        rows = [p for p in rows if p.get("created_at") and p["created_at"] >= since]
    people = {}

    def person(uid):
        if uid and uid not in people:
            pr = s.get("profiles", {"user_id": uid}) or {}
            u = s.get("users", {"user_id": uid}) or {}
            people[uid] = {"user_id": str(uid), "display_name": pr.get("display_name") or "", "email": u.get("email") or ""}
        return people.get(uid)

    out = []
    for p in rows:
        b = s.get("bookings", {"booking_id": p["booking_id"]}) or {}
        refunds = [jsonable(r) for r in s.select("refunds_by_payment", {"payment_id": p["payment_id"]})]
        payout = s.get("payouts", {"booking_id": p["booking_id"]})
        out.append({**jsonable(p), "paid_by": person(b.get("seeker_id")), "companion": person(b.get("companion_id")),
                    "booking_status": b.get("status"), "activity_slug": b.get("activity_slug"),
                    "starts_at": b.get("starts_at") and b["starts_at"].isoformat(),
                    "commission_paise": b.get("commission_paise"),
                    "refunded_paise": sum(r.get("amount_paise") or 0 for r in refunds), "refunds": refunds,
                    "payout": jsonable(payout) if payout else None})
    out.sort(key=lambda r: r.get("created_at") or "", reverse=True)
    captured = [r for r in out if r.get("status") == "captured"]
    return {
        "total": len(out),
        "received_paise": sum(r.get("amount_paise") or 0 for r in captured),
        "refunded_paise": sum(r["refunded_paise"] for r in out),
        "commission_paise": sum(r.get("commission_paise") or 0 for r in captured),
        "payments": out[:max(1, min(limit, 2000))],
    }
