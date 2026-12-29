"""Wallet (Saathi): money people keep with us, in paise.

* Plans and recharges add money. Per-minute chat and bookings take it.
* A booking request HOLDS its amount (still in the wallet, but not spendable); the companion accepting it
  CHARGES the hold; declining, expiry or cancelling a request RELEASES it.
* Helpers and companions earn into their own wallet (after the platform's commission) and withdraw it to their
  bank account when they like; admins can send it too.
* What a helper will earn from jobs that aren't completed yet is shown as locked. It is worked out from the jobs and is
  never part of the balance, so it can't be withdrawn by any path.
Every change is a compare-and-set on wallets.version, so two requests at once can never spend the same money.
"""
from __future__ import annotations

import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, kyc
from common.config import settings
from common.security import CurrentUser, current_user, require_admin, require_internal
from common.store import get_store
from common.web import jsonable, new_id, now, time_id

from . import razorpay

log = logging.getLogger("wallet")
router = APIRouter()
MIN_WITHDRAW = 10_000   # ₹100: Razorpay charges for each bank transfer
MIN_RECHARGE, MAX_RECHARGE = 5_000, 10_000_000       # ₹50 to ₹1,00,000
DEFAULT_RATES = {"chat_rate_min_paise": 500, "chat_rate_max_paise": 5000, "chat_rate_default_paise": 1000}


def rupees(paise: int) -> str:
    r = paise / 100
    return f"₹{r:,.0f}" if r == int(r) else f"₹{r:,.2f}"


class Insufficient(HTTPException):
    def __init__(self, available: int, needed: int, what: str):
        short = max(needed - available, 0)
        super().__init__(402, f"Your wallet has {rupees(available)} available. {what} needs {rupees(needed)}, "
                              f"so please recharge at least {rupees(short)}.")
        self.available, self.short = available, short


def _row(user_id) -> dict:
    s = get_store()
    w = s.get("wallets", {"user_id": user_id})
    if not w:
        s.insert("wallets", {"user_id": user_id, "balance_paise": 0, "held_paise": 0, "version": 0, "updated_at": now()},
                 if_not_exists=True)
        w = s.get("wallets", {"user_id": user_id})
    return w


def balances(user_id) -> dict:
    w = get_store().get("wallets", {"user_id": user_id}) or {}
    bal, held = w.get("balance_paise") or 0, w.get("held_paise") or 0
    return {"balance_paise": bal, "held_paise": held, "available_paise": bal - held}


def apply(user_id, d_balance: int, d_held: int, kind: str | None, ref: str | None = None, note: str | None = None,
          need: int | None = None, what: str = "This") -> dict:
    """Changes the balance and/or the held amount atomically, and writes a ledger line (unless kind is None)."""
    s = get_store()
    for _ in range(25):
        w = _row(user_id)
        bal, held, ver = w.get("balance_paise") or 0, w.get("held_paise") or 0, w.get("version") or 0
        if need is not None and bal - held < need:
            raise Insufficient(bal - held, need, what)
        nb, nh = bal + d_balance, held + d_held
        if nb < 0 or nh < 0 or nh > nb:
            raise Insufficient(bal - held, max(-d_balance, d_held), what)
        if s.update("wallets", {"user_id": user_id}, {"balance_paise": nb, "held_paise": nh, "version": ver + 1,
                                                       "updated_at": now()}, if_={"version": w.get("version")}):
            if kind:   # the ledger shows money you can use: in / out of "available", and what is left
                s.insert("wallet_ledger", {"user_id": user_id, "entry_id": time_id(), "kind": kind,
                                           "amount_paise": d_balance - d_held, "balance_after": nb - nh, "ref": ref,
                                           "note": (note or "")[:200], "created_at": now()})
            return {"balance_paise": nb, "held_paise": nh, "available_paise": nb - nh}
    raise HTTPException(503, "The wallet is busy. Please try again.")


def credit(user_id, amount: int, kind: str, ref: str | None = None, note: str | None = None) -> dict:
    return apply(user_id, amount, 0, kind, ref, note) if amount > 0 else balances(user_id)


def credit_once(user_id, amount: int, kind: str, ref: str, note: str | None = None) -> dict:
    """The same credit asked for twice (a retry after a failure) is added once."""
    with get_store().pool.connection() as c, c.transaction():
        c.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (f"{user_id}:{kind}:{ref}",))
        if any(r["ref"] == ref and r["kind"] == kind for r in get_store().select("wallet_ledger", {"user_id": user_id})):
            return balances(user_id)
        return credit(user_id, amount, kind, ref, note)


def locked_jobs(helper_id) -> list[dict]:
    """Jobs paid online that this helper took and that aren't completed: their share, not withdrawable yet."""
    s, out = get_store(), []
    for r in s.select("assignments_by_helper", {"helper_id": helper_id}, limit=500):
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": helper_id})
        t = s.get("tasks", {"task_id": r["task_id"]})
        if a and t and t.get("pay_mode") != "direct" and a["status"] in ("assigned", "started", "finished") and \
                t["status"] in ("open", "assigned", "in_progress", "done", "disputed", "completed"):
            out.append({"task_id": str(t["task_id"]), "title": t["service_name"], "starts_at": t["starts_at"].isoformat(),
                        "amount_paise": a["share_paise"], "status": t["status"]})
    return sorted(out, key=lambda j: j["starts_at"])


# ---------------- chat rates (admin settings) ----------------

def chat_rates() -> dict:
    from .membership import pay_settings
    st = pay_settings()
    return {k: int(st.get(k) or v) for k, v in DEFAULT_RATES.items()}


def companion_rate(companion_id) -> int:
    r = chat_rates()
    c = get_store().get("companion_profiles", {"user_id": companion_id}) or {}
    rate = c.get("chat_rate_paise") or r["chat_rate_default_paise"]
    return max(r["chat_rate_min_paise"], min(r["chat_rate_max_paise"], int(rate)))


# ---------------- the person's wallet ----------------

@router.get("/wallet/me")
def my_wallet(user: CurrentUser = Depends(current_user)):
    from .membership import razorpay_live, test_payments_on
    ledger = get_store().select("wallet_ledger", {"user_id": user.user_id}, limit=100)
    on, _ = razorpay_live()
    jobs = locked_jobs(user.user_id) if user.role == "companion" else []
    return {**balances(user.user_id), "locked": jobs, "locked_paise": sum(j["amount_paise"] for j in jobs), "ledger": [jsonable(r, drop=("user_id",)) for r in ledger], "rates": chat_rates(), "min_withdraw_paise": MIN_WITHDRAW,
            "razorpay": on, "test_payments": (not on) and test_payments_on()}


class RechargeIn(BaseModel):
    amount_paise: int = Field(ge=MIN_RECHARGE, le=MAX_RECHARGE)
    test_card_last4: str | None = Field(default=None, pattern=r"^\d{4}$")   # test mode only


@router.post("/wallet/recharge")
def recharge(body: RechargeIn, user: CurrentUser = Depends(current_user)):
    from .membership import razorpay_live, test_payments_on
    if user.app != "companion":
        raise HTTPException(404, "Not available")
    on, mode = razorpay_live()
    if not on and not test_payments_on():
        raise HTTPException(503, "Online payments are not switched on yet. Please try again later.")
    s, oid, t = get_store(), new_id(), now()
    row = {"order_id": oid, "user_id": user.user_id, "amount_paise": body.amount_paise, "status": "created",
           "provider": "razorpay" if on else "test_card", "mode": mode if on else "test", "created_at": t}
    if on:
        rz = razorpay.create_order(mode, body.amount_paise, f"wal_{oid.hex[:20]}", {"wallet_order": str(oid), "user_id": str(user.user_id)})
        row["provider_order_id"] = rz["id"]
        s.insert("wallet_recharges", row)
        s.insert("wallet_recharges_by_provider_order", {"provider_order_id": rz["id"], "order_id": oid})
        kid, _ = razorpay.keys(mode)
        return {"order_id": str(oid), "status": "created",
                "razorpay": {"key": kid, "order_id": rz["id"], "amount": body.amount_paise, "currency": "INR",
                             "description": "Wallet recharge", "prefill": {"email": user.email}}}
    if not body.test_card_last4:
        raise HTTPException(400, "Enter the test card")
    row["card_last4"] = body.test_card_last4
    s.insert("wallet_recharges", row)
    if body.test_card_last4 == "0002":
        s.update("wallet_recharges", {"order_id": oid}, {"status": "failed"})
        raise HTTPException(402, "Card declined (test card ending 0002). Try any other number.")
    return {"order_id": str(oid), "status": "paid", "test_mode": True, **_recharge_paid(oid, f"test_pay_{oid.hex[:14]}")}


def _recharge_paid(order_id: uuid.UUID, payment_id: str | None) -> dict:
    """Idempotent: the first call adds the money."""
    s = get_store()
    o = s.get("wallet_recharges", {"order_id": order_id})
    if not o:
        raise HTTPException(404, "No such recharge")
    if o["status"] == "paid" or not s.update("wallet_recharges", {"order_id": order_id},
                                             {"status": "paid", "provider_payment_id": payment_id, "paid_at": now()},
                                             if_={"status": "created"}):
        return balances(o["user_id"])
    out = credit(o["user_id"], o["amount_paise"], "recharge", str(order_id),
                 "Recharge" + (f" · test card •••• {o['card_last4']}" if o.get("card_last4") else ""))
    try:
        from common import internal
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(o["user_id"]), "kind": "wallet_recharged",
                                                               "payload": {"amount_paise": o["amount_paise"]}})
    except HTTPException:
        pass
    return out


def razorpay_recharge_paid(rz_order_id: str, payment_id: str | None) -> bool:
    link = get_store().get("wallet_recharges_by_provider_order", {"provider_order_id": rz_order_id})
    if not link:
        return False
    _recharge_paid(link["order_id"], payment_id)
    return True


class RechargeVerifyIn(BaseModel):
    order_id: uuid.UUID
    razorpay_payment_id: str
    razorpay_order_id: str
    razorpay_signature: str


@router.post("/wallet/recharge/verify")
def recharge_verify(body: RechargeVerifyIn, user: CurrentUser = Depends(current_user)):
    o = get_store().get("wallet_recharges", {"order_id": body.order_id})
    if not o or o["user_id"] != user.user_id or o.get("provider_order_id") != body.razorpay_order_id:
        raise HTTPException(404, "No such recharge")
    if not razorpay.signature_ok(o["mode"], body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature):
        raise HTTPException(400, "Payment could not be verified")
    return {"status": "paid", **_recharge_paid(body.order_id, body.razorpay_payment_id)}


# ---------------- used by other services ----------------

@router.get("/internal/wallet/{user_id}", dependencies=[Depends(require_internal)])
def internal_wallet(user_id: uuid.UUID):
    return balances(user_id)


@router.get("/internal/chat-rates", dependencies=[Depends(require_internal)])
def internal_chat_rates():
    return chat_rates()


@router.get("/internal/wallet/rate/{companion_id}", dependencies=[Depends(require_internal)])
def internal_rate(companion_id: uuid.UUID):
    return {"rate_paise": companion_rate(companion_id)}


class HoldIn(BaseModel):
    ref: str = Field(max_length=80)
    amount_paise: int = Field(gt=0)
    note: str = ""


@router.post("/internal/wallet/{user_id}/hold", dependencies=[Depends(require_internal)])
def hold(user_id: uuid.UUID, body: HoldIn):
    """Sets money aside for a booking request. 402 (with how much to recharge) if there isn't enough."""
    s = get_store()
    if not s.insert("wallet_holds", {"ref": body.ref, "user_id": user_id, "amount_paise": body.amount_paise,
                                     "status": "held", "created_at": now(), "updated_at": now()}, if_not_exists=True):
        return {"ref": body.ref, **balances(user_id)}   # already held (same request sent twice)
    try:
        return {"ref": body.ref, **apply(user_id, 0, body.amount_paise, "booking_hold", body.ref,
                                         body.note or f"{rupees(body.amount_paise)} held for a booking request",
                                         need=body.amount_paise, what="This booking")}
    except HTTPException:
        s.delete("wallet_holds", {"ref": body.ref})
        raise


class RefIn(BaseModel):
    ref: str = Field(max_length=80)
    note: str = ""


@router.post("/internal/wallet/release", dependencies=[Depends(require_internal)])
def release(body: RefIn):
    s = get_store()
    h = s.get("wallet_holds", {"ref": body.ref})
    if not h or h["status"] != "held":
        return {"released": False}
    if not s.update("wallet_holds", {"ref": body.ref}, {"status": "released", "updated_at": now()}, if_={"status": "held"}):
        return {"released": False}
    apply(h["user_id"], 0, -h["amount_paise"], "booking_release", body.ref,
          body.note or f"{rupees(h['amount_paise'])} returned: the booking request didn't go ahead")
    return {"released": True, "amount_paise": h["amount_paise"], **balances(h["user_id"])}


@router.post("/internal/wallet/charge-hold", dependencies=[Depends(require_internal)])
def charge_hold(body: RefIn):
    """The companion accepted: the held money is paid."""
    s = get_store()
    h = s.get("wallet_holds", {"ref": body.ref})
    if not h:
        raise HTTPException(404, "No money is held for this booking")
    if h["status"] == "charged":
        return {"charged": True, "amount_paise": h["amount_paise"]}
    if h["status"] != "held" or not s.update("wallet_holds", {"ref": body.ref}, {"status": "charged", "updated_at": now()},
                                             if_={"status": "held"}):
        raise HTTPException(409, "The held money was already released")
    apply(h["user_id"], -h["amount_paise"], -h["amount_paise"], "booking", body.ref,
          (body.note or "Booking confirmed") + f": the {rupees(h['amount_paise'])} held is now paid")
    return {"charged": True, "amount_paise": h["amount_paise"], "user_id": str(h["user_id"])}


class CreditIn(BaseModel):
    amount_paise: int = Field(gt=0)
    kind: str = Field(pattern="^(refund|admin|task_earning)$")
    ref: str = ""
    note: str = ""


@router.post("/internal/wallet/{user_id}/credit", dependencies=[Depends(require_internal)])
def internal_credit(user_id: uuid.UUID, body: CreditIn):
    if body.ref:
        return credit_once(user_id, body.amount_paise, body.kind, body.ref, body.note)
    return credit(user_id, body.amount_paise, body.kind, None, body.note)


class MinuteIn(BaseModel):
    seeker_id: uuid.UUID
    companion_id: uuid.UUID
    amount_paise: int = Field(gt=0)
    ref: str = Field(max_length=80)
    note: str = ""


@router.post("/internal/wallet/chat-minute", dependencies=[Depends(require_internal)])
def chat_minute(body: MinuteIn):
    """One minute of paid chat: taken from the person, the companion's share added to hers."""
    left = apply(body.seeker_id, -body.amount_paise, 0, "chat", body.ref, body.note or "Chat minute",
                 need=body.amount_paise, what="One more minute")
    share = body.amount_paise - round(body.amount_paise * settings.commission_percent / 100)
    credit(body.companion_id, share, "chat_earning", body.ref, body.note or "Chat minute")
    return left


@router.post("/internal/wallet/chat-refund", dependencies=[Depends(require_internal)])
def chat_refund(body: MinuteIn):
    """The companion left mid-minute: the person gets the minute back and her share of it is taken back."""
    left = credit(body.seeker_id, body.amount_paise, "chat_refund", body.ref, body.note or "Chat minute refunded")
    share = body.amount_paise - round(body.amount_paise * settings.commission_percent / 100)
    try:
        apply(body.companion_id, -share, 0, "chat_refund", body.ref, body.note or "Chat minute refunded")
    except Insufficient:   # she already had it paid out: the platform covers the refund
        log.warning("chat refund %s: companion %s had too little to take back %s", body.ref, body.companion_id, share)
    return left


# ---------------- admin ----------------

@router.get("/admin/wallets")
def admin_wallets(only: str = "", admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for w in s.scan("wallets", limit=5000):
        u = s.get("users", {"user_id": w["user_id"]}) or {}
        if u.get("app") != admin.app or (only and u.get("role") != only):
            continue
        out.append({**jsonable(w, drop=("version",)), "available_paise": (w["balance_paise"] or 0) - (w["held_paise"] or 0),
                    "email": u.get("email"), "role": u.get("role"), "is_fake": u.get("is_fake")})
    out.sort(key=lambda x: -(x["balance_paise"] or 0))
    return out


@router.get("/admin/wallets/{user_id}")
def admin_wallet(user_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    return {**balances(user_id), "ledger": [jsonable(r, drop=("user_id",)) for r in s.select("wallet_ledger", {"user_id": user_id}, limit=200)]}


class AdjustIn(BaseModel):
    amount_paise: int   # + adds, - takes away
    note: str = Field(min_length=3, max_length=200)


@router.post("/admin/wallets/{user_id}/adjust")
def admin_adjust(user_id: uuid.UUID, body: AdjustIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    if body.amount_paise == 0:
        raise HTTPException(400, "Enter an amount")
    audit.record(admin, "wallet.adjust", "user", user_id, body.model_dump(), request)
    return apply(user_id, body.amount_paise, 0, "admin", None, f"By admin: {body.note}", what="Taking this amount")


class PayoutIn(BaseModel):
    amount_paise: int = Field(gt=0)


@router.post("/admin/wallets/{user_id}/payout")
def admin_wallet_payout(user_id: uuid.UUID, body: PayoutIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Sends a companion's chat earnings (already after the platform fee) from her wallet to her bank account
    through Razorpay. The money leaves the wallet first; if Razorpay refuses, it is put back."""
    audit.record(admin, "wallet.payout", "user", user_id, body.model_dump(), request)
    return _to_bank(user_id, body.amount_paise)


def _to_bank(user_id, amount: int) -> dict:
    from .main import send_to_bank
    kyc.require_approved(user_id)   # before the money leaves the wallet
    ref = "w:" + uuid.uuid4().hex
    left = apply(user_id, -amount, 0, "payout", ref, "Sent to your bank account by Razorpay", need=amount, what="This payout")
    try:
        po = send_to_bank(user_id, amount, ref, "Your earnings", ref[2:])
    except razorpay.PayoutUnclear:
        # Razorpay may have sent it, so putting the money back could pay twice. It stays out of the wallet; if the
        # transfer failed, Razorpay's webhook puts it back (payout_reversed).
        log.error("payout %s of %s paise for %s: no clear answer from Razorpay. Check it in the RazorpayX dashboard.", ref, amount, user_id)
        return {**left, "payout_id": None, "razorpay_status": "checking"}
    except HTTPException:
        apply(user_id, amount, 0, "payout_reversed", ref, "Payout could not be sent: money put back")
        raise
    log.info("wallet payout %s for %s: %s", ref, user_id, po.get("id"))
    return {**left, "payout_id": po["id"], "razorpay_status": po.get("status")}


@router.post("/wallet/withdraw")
def withdraw(body: PayoutIn, user: CurrentUser = Depends(current_user)):
    """A helper sends money from their wallet to their own bank account."""
    if user.app != "companion" or user.role != "companion":
        raise HTTPException(403, "Only helpers' earnings can be withdrawn")
    if not (get_store().get("payout_accounts", {"companion_id": user.user_id}) or {}).get("account_number"):
        raise HTTPException(409, "Add your bank account first")
    kyc.require_approved(user.user_id)
    if body.amount_paise < MIN_WITHDRAW:
        raise HTTPException(400, f"Withdraw at least {rupees(MIN_WITHDRAW)}")
    return _to_bank(user.user_id, body.amount_paise)


def payout_reversed(ref: str, payout_id: str, reason: str) -> bool:
    """Razorpay reports a wallet payout failed or was reversed: give the money back to her wallet (once)."""
    s = get_store()
    rows = [r for r in s.scan("wallet_ledger", limit=100000) if r.get("ref") == ref]
    if not rows or any(r.get("kind") == "payout_reversed" for r in rows):
        return False
    out = next((r for r in rows if r.get("kind") == "payout"), None)
    if not out:
        return False
    log.error("wallet payout %s failed, the money is back in the wallet: %s", ref, reason)
    apply(out["user_id"], -out["amount_paise"], 0, "payout_reversed", ref, f"Payout failed ({reason[:60]}): money put back")
    return True
