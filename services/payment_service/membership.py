"""Membership plans, chat credits, booking-request limits and Razorpay checkout (companion app).

* People who book need an active plan to send booking requests and to message companions.
* Starting a chat with someone new costs `credits_per_chat` credits; replying in an open chat is free.
* Each plan allows a number of booking requests per day.
* Admins edit plans, prices, credits and limits, switch Razorpay on/off and test/live,
  give or take away credits and plans, and refund membership payments.
"""
from __future__ import annotations

import datetime as dt
import logging
import re
import uuid
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, crypto, features, pincodes, request_context, sites, test_site
from common.config import settings
from common.security import CurrentUser, current_user, require_admin, require_internal
from common.store import get_store
from common.web import jsonable, new_id, now, time_id

from . import razorpay

router = APIRouter()
log = logging.getLogger("membership")
APP = "companion"

SAMPLE_PLANS = [
    {"name": "Starter", "price_paise": 49900, "days": 30, "credits": 10, "requests_per_day": 3, "highlight": False,
     "features": ["Full price added to your wallet", "3 booking requests a day", "Valid for 30 days"]},
    {"name": "Popular", "price_paise": 119900, "days": 90, "credits": 40, "requests_per_day": 5, "highlight": True,
     "features": ["Full price added to your wallet", "5 booking requests a day", "Valid for 90 days"]},
    {"name": "Premium", "price_paise": 299900, "days": 365, "credits": 150, "requests_per_day": 10, "highlight": False,
     "features": ["Full price added to your wallet", "10 booking requests a day", "Valid for 1 year"]},
]


def _tz():
    return ZoneInfo(settings.app_tz)


# ---------------- settings and plans ----------------

def pay_settings(app: str = APP) -> dict:
    """Admin payment settings. The first read also adds three sample plans for admins to edit."""
    s = get_store()
    row = s.get("payment_settings", {"app": app})
    if not row:
        row = {"app": app, "razorpay_enabled": False, "razorpay_mode": "test", "booking_method": "razorpay",
               "credits_per_chat": 1, "test_payments": True, "updated_at": now()}
        if s.insert("payment_settings", row, if_not_exists=True):
            for i, p in enumerate(SAMPLE_PLANS):
                s.insert("membership_plans", {"app": app, "plan_id": new_id(), **p, "active": True, "sort": i,
                                              "updated_at": now()})
        row = s.get("payment_settings", {"app": app})
    return row


def razorpay_live(app: str = APP) -> tuple[bool, str]:
    if test_site.on():
        return False, "test"   # a test website never uses Razorpay
    st = pay_settings(app)
    mode = st.get("razorpay_mode") or "test"
    return bool(st.get("razorpay_enabled")) and razorpay.configured(mode), mode


def test_payments_on(app: str = APP) -> bool:
    """Test payments: a plan activates without real money. On by default while setting up;
    always off while Razorpay is switched on in live mode. A test website (common/test_site.py) has nothing else."""
    if test_site.on():
        return True
    st = pay_settings(app)
    on, mode = razorpay_live(app)
    if on and mode == "live":
        return False
    if settings.production and features.on("online_payment"):
        return False   # on the live website, pretend money must never pay for a booking
    if settings.payment_provider == "mock":
        return True
    return st.get("test_payments") is not False


def _plans(app: str, only_active: bool) -> list[dict]:
    pay_settings(app)
    rows = get_store().select("membership_plans", {"app": app})
    if only_active:
        rows = [r for r in rows if r.get("active")]
    rows.sort(key=lambda r: (r.get("sort") or 0, r.get("price_paise") or 0))
    return [{**jsonable(r), "features": list(r.get("features") or [])} for r in rows]


def _plan(app: str, plan_id: uuid.UUID) -> dict:
    p = get_store().get("membership_plans", {"app": app, "plan_id": plan_id})
    if not p:
        raise HTTPException(404, "No such plan")
    return p


@router.get("/membership-plans")
def public_plans():
    """Public: plans shown on the pricing and membership pages."""
    st = pay_settings(APP)
    on, mode = razorpay_live(APP)
    test = test_payments_on(APP)
    return {"plans": _plans(APP, True), "credits_per_chat": st.get("credits_per_chat") or 1,
            "online_payments": on or test, "test_payments": test and not on, "mode": mode if on else None}


# ---------------- a person's membership and credits ----------------

def balance(user_id) -> int:
    r = get_store().get("credit_balances", {"user_id": user_id})
    return (r or {}).get("balance") or 0


def add_credits(user_id, delta: int, reason: str, ref: str = "", actor=None) -> int:
    """Adds (or with a negative delta, spends) credits. Safe when two requests race."""
    s = get_store()
    for _ in range(8):
        row = s.get("credit_balances", {"user_id": user_id})
        old = (row or {}).get("balance") or 0
        new = old + delta
        if new < 0:
            raise HTTPException(402, f"This needs {-delta} chat credit{'s' if -delta != 1 else ''} and you have {old}. Choose a plan to get more.")
        if row is None:
            ok = s.insert("credit_balances", {"user_id": user_id, "balance": new}, if_not_exists=True)
        else:
            ok = s.update("credit_balances", {"user_id": user_id}, {"balance": new}, if_={"balance": row.get("balance")})
        if ok:
            break
    else:
        raise HTTPException(409, "Credits are busy, please try again")
    s.insert("credit_ledger", {"user_id": user_id, "entry_id": time_id(), "delta": delta, "reason": reason,
                               "ref_type": reason, "ref_id": ref, "balance_after": new, "actor_id": actor})
    return new


def active_membership(user_id) -> dict | None:
    m = get_store().get("memberships", {"user_id": user_id})
    if m and m.get("ends_at") and m["ends_at"] > now():
        return m
    return None


def _today() -> dt.date:
    return now().astimezone(_tz()).date()


def requests_today(user_id) -> int:
    r = get_store().get("request_counts", {"user_id": user_id, "day": _today()})
    return (r or {}).get("count") or 0


def status_for(user_id) -> dict:
    from .wallet import balances
    m = active_membership(user_id)
    st = pay_settings(APP)
    return {"active": bool(m), "membership": jsonable(m) if m else None, "credits": balance(user_id),
            "credits_per_chat": st.get("credits_per_chat") or 1,
            "requests_today": requests_today(user_id),
            "requests_per_day": (m or {}).get("requests_per_day") or 0,
            **{f"wallet_{k}": v for k, v in balances(user_id).items()}}


def activate(user_id, plan: dict, order_id=None, granted_by=None) -> dict:
    """Starts or extends the plan and adds its credits."""
    s, t = get_store(), now()
    cur = active_membership(user_id)
    start = cur["starts_at"] if cur else t
    ends = max(cur["ends_at"], t) if cur else t
    ends = ends + dt.timedelta(days=int(plan["days"]))
    per_day = max(int(plan.get("requests_per_day") or 0), int((cur or {}).get("requests_per_day") or 0)) if cur else int(plan.get("requests_per_day") or 0)
    s.insert("memberships", {"user_id": user_id, "plan_id": plan["plan_id"], "plan_name": plan["name"],
                             "starts_at": start, "ends_at": ends, "requests_per_day": per_day,
                             "order_id": order_id, "granted_by": granted_by})
    if plan.get("credits"):
        add_credits(user_id, int(plan["credits"]), "plan" if not granted_by else "admin",
                    str(order_id or plan["plan_id"]), actor=granted_by)
    return status_for(user_id)


@router.get("/memberships/me")
def my_membership(user: CurrentUser = Depends(current_user)):
    out = status_for(user.user_id)
    s = get_store()
    orders = []
    for r in s.select("membership_orders_by_user", {"user_id": user.user_id}, limit=20):
        o = s.get("membership_orders", {"order_id": r["order_id"]})
        if o:
            orders.append({k: v for k, v in _order_out(o).items() if k not in ("refund_id",)})
    out["orders"] = orders
    out["ledger"] = [jsonable(e) for e in s.select("credit_ledger", {"user_id": user.user_id}, limit=30)]
    return out


# ---------------- checkout ----------------

class CheckoutIn(BaseModel):
    plan_id: uuid.UUID
    billing_name: str = Field(min_length=2, max_length=80)
    pincode: str
    address_line: str = Field("", max_length=200)
    gstin: str = Field("", max_length=15)
    test_card_last4: str | None = Field(default=None, pattern=r"^\d{4}$")  # test mode only; the full number never leaves the browser


def _set_order(order: dict, values: dict, expect: str | None = None) -> bool:
    return get_store().update("membership_orders", {"order_id": order["order_id"]}, values,
                              if_={"status": expect} if expect else None)


def _mark_paid(order: dict, payment_id: str | None) -> dict:
    """Idempotent: only the first call for an order activates the plan."""
    if order["status"] == "paid":
        return status_for(order["user_id"])
    if not _set_order(order, {"status": "paid", "provider_payment_id": payment_id, "paid_at": now()}, expect="created"):
        return status_for(order["user_id"])
    plan = get_store().get("membership_plans", {"app": order["app"], "plan_id": order["plan_id"]})
    if not plan:  # plan deleted after the order: use what was bought
        plan = {"plan_id": order["plan_id"], "name": order["plan_name"], "days": 30, "credits": 0, "requests_per_day": 3}
    from .wallet import credit
    money = plan.get("wallet_paise")
    credit(order["user_id"], int(order["amount_paise"] if money is None else money), "plan", str(order["order_id"]),
           f"{order['plan_name']} plan")
    return activate(order["user_id"], plan, order_id=order["order_id"])


@router.post("/memberships/checkout")
def checkout(body: CheckoutIn, user: CurrentUser = Depends(current_user)):
    if user.app != APP:
        raise HTTPException(404, "Not available")
    if user.role == "companion":
        raise HTTPException(400, "Companions don't need a plan")
    plan = _plan(APP, body.plan_id)
    if not plan.get("active"):
        raise HTTPException(400, "This plan is no longer offered")
    place = pincodes.lookup(body.pincode)
    if not place:
        raise HTTPException(400, "That pincode was not found. Check the 6 digits.")
    on, mode = razorpay_live(APP)
    if not on and not test_payments_on(APP):
        raise HTTPException(503, "Online payments are not switched on yet. Please try again later.")
    s, t, oid = get_store(), now(), new_id()
    order = {"order_id": oid, "app": APP, "user_id": user.user_id, "plan_id": plan["plan_id"], "plan_name": plan["name"],
             "amount_paise": plan["price_paise"], "provider": "razorpay" if on else "mock", "mode": mode if on else "test",
             "status": "created", "billing_name": body.billing_name.strip(), "billing_address": crypto.encrypt(body.address_line.strip()),
             "pincode": place["pincode"], "state": place["state"], "district": place["district"],
             "gstin": crypto.encrypt(body.gstin.strip().upper()), "created_at": t}
    if not on:
        order["provider"] = "test_card" if body.test_card_last4 else "test"
        order["card_last4"] = body.test_card_last4
    if on:
        rz = razorpay.create_order(mode, plan["price_paise"], f"mem_{oid.hex[:20]}",
                                   {"order_id": str(oid), "user_id": str(user.user_id), "plan": plan["name"]})
        order["provider_order_id"] = rz["id"]
    s.insert("membership_orders", order)
    s.insert("membership_orders_by_user", {"user_id": user.user_id, "created_at": t, "order_id": oid})
    if on:
        s.insert("membership_orders_by_provider_order", {"provider_order_id": order["provider_order_id"], "order_id": oid})
        kid, _ = razorpay.keys(mode)
        return {"order_id": str(oid), "status": "created",
                "razorpay": {"key": kid, "order_id": order["provider_order_id"], "amount": plan["price_paise"],
                             "currency": "INR", "description": f"{plan['name']} plan",
                             "prefill": {"name": order["billing_name"], "email": user.email}}}
    # test payments (set up / testing only): no money taken. Test card ending 0002 is declined.
    if body.test_card_last4 == "0002":
        _set_order(order, {"status": "failed"})
        raise HTTPException(402, "Card declined (test card ending 0002). Try any other number.")
    pay_id = f"test_pay_{oid.hex[:14]}"
    return {"order_id": str(oid), "status": "paid", "test_mode": True, "payment_id": pay_id,
            "amount_paise": plan["price_paise"], "plan_name": plan["name"], "email": user.email,
            "paid_at": now().isoformat(), "card_last4": body.test_card_last4, **_mark_paid(order, pay_id)}


class VerifyIn(BaseModel):
    order_id: uuid.UUID
    razorpay_payment_id: str
    razorpay_order_id: str
    razorpay_signature: str


@router.post("/memberships/verify")
def verify(body: VerifyIn, user: CurrentUser = Depends(current_user)):
    """Called by the page after Razorpay Checkout succeeds."""
    order = get_store().get("membership_orders", {"order_id": body.order_id})
    if not order or order["user_id"] != user.user_id:
        raise HTTPException(404, "No such order")
    if order.get("provider_order_id") != body.razorpay_order_id:
        raise HTTPException(400, "Order does not match")
    if not razorpay.signature_ok(order["mode"], body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature):
        raise HTTPException(400, "Payment could not be verified")
    return {"status": "paid", **_mark_paid(order, body.razorpay_payment_id)}


@router.post("/payments/razorpay/webhook")
async def razorpay_webhook(request: Request):
    """Set this URL in the Razorpay dashboard (events: payment.captured, order.paid) and in RazorpayX
    (payout.failed, payout.reversed, payout.rejected) with the same webhook secret.
    It activates plans even if the buyer closed the page before it could call /memberships/verify."""
    raw = await request.body()
    if not razorpay.webhook_ok(raw, request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(400, "Bad signature")
    data = await request.json()
    if str(data.get("event", "")).startswith("payout."):   # RazorpayX: a payout to a companion's bank
        po = (data.get("payload", {}).get("payout") or {}).get("entity") or {}
        if data["event"] in ("payout.failed", "payout.reversed", "payout.rejected") and po.get("reference_id"):
            from .main import payout_failed
            reason = (po.get("status_details") or {}).get("description") or po.get("failure_reason") or data["event"]
            payout_failed(po["reference_id"], po.get("id") or "", reason)
        return {"ok": True}
    pay = (data.get("payload", {}).get("payment") or {}).get("entity") or {}
    rz_order = pay.get("order_id") or ((data.get("payload", {}).get("order") or {}).get("entity") or {}).get("id")
    if data.get("event") not in ("payment.captured", "order.paid") or not rz_order:
        return {"ok": True, "ignored": True}
    # Razorpay calls one address for every website, so look for the order on this one first, then on the others
    here = request_context.site.get()
    for key in [here] + [k for k in sites.keys() if k != here]:
        with sites.use(key):
            if _order_paid(rz_order, pay.get("id")):
                return {"ok": True}
    log.error("Razorpay says order %s was paid (payment %s), but no website has that order", rz_order, pay.get("id"))
    return {"ok": True}


def _order_paid(rz_order: str, payment_id: str | None) -> bool:
    """False: this website has no such order."""
    s = get_store()
    link = s.get("membership_orders_by_provider_order", {"provider_order_id": rz_order})
    if link:
        order = s.get("membership_orders", {"order_id": link["order_id"]})
        if order:
            _mark_paid(order, payment_id)
        return True
    from .wallet import razorpay_recharge_paid  # money for a booking, or a wallet recharge
    if razorpay_recharge_paid(rz_order, payment_id):
        return True
    from .main import razorpay_booking_paid  # booking payments made with Razorpay (older bookings)
    return razorpay_booking_paid(rz_order, payment_id) is not None


# ---------------- used by the booking and chat services ----------------

@router.get("/internal/membership/{user_id}", dependencies=[Depends(require_internal)])
def internal_status(user_id: uuid.UUID):
    return status_for(user_id)


FREE_REQUESTS_PER_DAY = 5   # booking requests a day without a plan (stops spam; each request also needs the money)


@router.post("/internal/membership/{user_id}/use-request", dependencies=[Depends(require_internal)])
def use_request(user_id: uuid.UUID):
    m = active_membership(user_id)   # a plan is optional now: sign-up is free and the wallet pays
    limit = (m.get("requests_per_day") or 0) if m else FREE_REQUESTS_PER_DAY
    s, day = get_store(), _today()
    used = requests_today(user_id)
    if used >= limit:
        raise HTTPException(429, f"You've sent {used} booking request{'s' if used != 1 else ''} today, the daily limit. Please try again tomorrow.")
    s.insert("request_counts", {"user_id": user_id, "day": day, "count": used + 1})
    return {"requests_today": used + 1, "requests_per_day": limit}


class SpendIn(BaseModel):
    reason: str = "chat"
    ref: str = ""


@router.post("/internal/credits/{user_id}/spend-chat", dependencies=[Depends(require_internal)])
def spend_chat(user_id: uuid.UUID, body: SpendIn):
    if not active_membership(user_id):
        raise HTTPException(402, "You need an active plan to message companions. Choose a plan to continue.")
    cost = pay_settings(APP).get("credits_per_chat") or 1
    left = add_credits(user_id, -int(cost), body.reason, body.ref)
    return {"spent": cost, "credits": left}


# ---------------- admin ----------------

class SettingsIn(BaseModel):
    razorpay_enabled: bool
    razorpay_mode: str
    booking_method: str = "razorpay"   # kept for older admin pages; bookings are always paid online
    credits_per_chat: int = Field(default=0, ge=0, le=100)
    test_payments: bool = False
    chat_rate_min_paise: int = Field(default=500, ge=100, le=1_000_000)
    chat_rate_max_paise: int = Field(default=5000, ge=100, le=1_000_000)
    chat_rate_default_paise: int = Field(default=1000, ge=100, le=1_000_000)
    razorpayx_account_test: str | None = Field(default=None, max_length=30)   # payouts are sent from this account
    razorpayx_account_live: str | None = Field(default=None, max_length=30)


@router.get("/admin/payment-settings")
def admin_get_settings(admin: CurrentUser = Depends(require_admin)):
    st = jsonable(pay_settings(admin.app))
    st["test_payments"] = st.get("test_payments") is not False
    st["test_payments_active"] = test_payments_on(admin.app)
    st["keys"] = {m: {"configured": razorpay.configured(m), "key_id": razorpay.masked_key(m)} for m in ("test", "live")}
    st["webhook_secret_set"] = bool(settings.razorpay_webhook_secret)
    st["webhook_path"] = "/payments/razorpay/webhook"
    from .wallet import chat_rates
    st.update(chat_rates())
    return st


@router.put("/admin/payment-settings")
def admin_save_settings(body: SettingsIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "payments.settings", "app", admin.app, body.model_dump())
    if body.razorpay_mode not in ("test", "live"):
        raise HTTPException(400, "Mode must be test or live")
    body.booking_method = "razorpay"
    if not body.chat_rate_min_paise <= body.chat_rate_default_paise <= body.chat_rate_max_paise:
        raise HTTPException(400, "The default chat rate must be between the lowest and highest rate")
    if body.razorpay_enabled and not razorpay.configured(body.razorpay_mode):
        raise HTTPException(400, f"Add the Razorpay {body.razorpay_mode} keys to .env and restart before turning Razorpay on")
    if body.test_payments and body.razorpay_enabled and body.razorpay_mode == "live":
        raise HTTPException(400, "Turn off test payments before taking live payments with Razorpay")
    values = body.model_dump()
    for k in ("razorpayx_account_test", "razorpayx_account_live"):
        if values[k] is None:
            values.pop(k)   # not sent: keep what is saved
        else:
            values[k] = re.sub(r"\s", "", values[k])
            if values[k] and not re.fullmatch(r"\d{8,25}", values[k]):
                raise HTTPException(400, "The RazorpayX account number is 8 to 25 digits (Razorpay → RazorpayX → My Account)")
    pay_settings(admin.app)
    get_store().update("payment_settings", {"app": admin.app}, {**values, "updated_by": admin.user_id,
                                                                  "updated_at": now()})
    return admin_get_settings(admin)


class PlanIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    price_paise: int = Field(ge=100)
    days: int = Field(ge=1, le=3650)
    credits: int = Field(default=0, ge=0, le=100000)
    wallet_paise: int | None = Field(default=None, ge=0, le=100_000_000)   # money added to the wallet; blank = the price
    requests_per_day: int = Field(ge=0, le=1000)
    features: list[str] = []
    highlight: bool = False
    active: bool = True
    sort: int = 0


@router.get("/admin/plans")
def admin_plans(admin: CurrentUser = Depends(require_admin)):
    return _plans(admin.app, False)


@router.post("/admin/plans")
def admin_create_plan(body: PlanIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "plan.create", "plan", None, body.model_dump())
    pay_settings(admin.app)
    pid = new_id()
    get_store().insert("membership_plans", {"app": admin.app, "plan_id": pid, **body.model_dump(),
                                            "features": [f.strip() for f in body.features if f.strip()], "updated_at": now()})
    return _plans(admin.app, False)


@router.put("/admin/plans/{plan_id}")
def admin_update_plan(plan_id: uuid.UUID, body: PlanIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "plan.update", "plan", plan_id, body.model_dump())
    _plan(admin.app, plan_id)
    get_store().update("membership_plans", {"app": admin.app, "plan_id": plan_id},
                       {**body.model_dump(), "features": [f.strip() for f in body.features if f.strip()], "updated_at": now()})
    return _plans(admin.app, False)


@router.delete("/admin/plans/{plan_id}")
def admin_delete_plan(plan_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    """Removes the plan from sale. People who already bought it keep it until it ends."""
    audit.record(admin, "plan.delete", "plan", plan_id)
    _plan(admin.app, plan_id)
    get_store().delete("membership_plans", {"app": admin.app, "plan_id": plan_id})
    return _plans(admin.app, False)


class OrderSearch(BaseModel):
    status: str = ""
    user_id: uuid.UUID | None = None
    days: int = Field(0, ge=0, le=3650)


def _order_out(o: dict) -> dict:
    out = jsonable(o)
    out["billing_address"] = crypto.decrypt(o.get("billing_address"))
    out["gstin"] = crypto.decrypt(o.get("gstin"))
    return out


@router.post("/admin/membership-orders/search")
def admin_orders(body: OrderSearch, admin: CurrentUser = Depends(require_admin)):
    status, user_id, days = body.status, body.user_id, body.days
    s = get_store()
    if user_id:
        rows = [s.get("membership_orders", {"order_id": r["order_id"]})
                for r in s.select("membership_orders_by_user", {"user_id": user_id}, limit=500)]
        rows = [r for r in rows if r]
    else:
        rows = [r for r in s.scan("membership_orders", limit=50000) if r.get("app") == admin.app]
    if status:
        rows = [r for r in rows if r.get("status") == status]
    if days:
        since = now() - dt.timedelta(days=days)
        rows = [r for r in rows if r["created_at"] >= since]
    out = []
    for r in rows:
        u = s.get("users", {"user_id": r["user_id"]}) or {}
        out.append({**_order_out(r), "email": u.get("email") or ""})
    out.sort(key=lambda r: r["created_at"], reverse=True)
    paid = [r for r in out if r["status"] in ("paid", "refunded")]
    return {"total": len(out), "received_paise": sum(r["amount_paise"] for r in paid),
            "refunded_paise": sum(r["amount_paise"] for r in out if r["status"] == "refunded"), "orders": out[:2000]}


class OrderRefundIn(BaseModel):
    end_membership: bool = True
    note: str = Field("", max_length=200)


@router.post("/admin/membership-orders/{order_id}/refund")
def admin_refund_order(order_id: uuid.UUID, body: OrderRefundIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "order.refund", "order", order_id, body.model_dump())
    s = get_store()
    o = s.get("membership_orders", {"order_id": order_id})
    if not o or o["app"] != admin.app:
        raise HTTPException(404, "No such order")
    if o["status"] != "paid":
        raise HTTPException(409, f"This order is {o['status']}")
    refund_id = None
    if o["provider"] == "razorpay" and o.get("provider_payment_id"):
        refund_id = razorpay.refund(o["mode"], o["provider_payment_id"], note=body.note or "Membership refund")["id"]
    _set_order(o, {"status": "refunded", "refund_id": refund_id or "manual"}, expect="paid")
    if body.end_membership:
        m = s.get("memberships", {"user_id": o["user_id"]})
        if m and m.get("order_id") == order_id:
            s.update("memberships", {"user_id": o["user_id"]}, {"ends_at": now()})
    return {"status": "refunded", "refund_id": refund_id}


@router.get("/admin/members/{user_id}")
def admin_member(user_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    out = status_for(user_id)
    out["ledger"] = [jsonable(e) for e in get_store().select("credit_ledger", {"user_id": user_id}, limit=50)]
    return out


class CreditsIn(BaseModel):
    delta: int = Field(ge=-100000, le=100000)
    note: str = Field("", max_length=200)


@router.post("/admin/members/{user_id}/credits")
def admin_credits(user_id: uuid.UUID, body: CreditsIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "member.credits", "user", user_id, body.model_dump())
    if body.delta == 0:
        raise HTTPException(400, "Enter a number of credits to add or remove")
    delta = max(body.delta, -balance(user_id))  # can't go below zero
    if delta:
        add_credits(user_id, delta, "admin", body.note, actor=admin.user_id)
    return admin_member(user_id, admin)


class GrantIn(BaseModel):
    plan_id: uuid.UUID


@router.post("/admin/members/{user_id}/membership")
def admin_grant(user_id: uuid.UUID, body: GrantIn, admin: CurrentUser = Depends(require_admin)):
    """Gives a plan free (for example as a goodwill gesture). Adds its days and credits."""
    audit.record(admin, "member.grant_plan", "user", user_id, body.model_dump())
    activate(user_id, _plan(admin.app, body.plan_id), granted_by=admin.user_id)
    return admin_member(user_id, admin)


@router.delete("/admin/members/{user_id}/membership")
def admin_end(user_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "member.end_plan", "user", user_id)
    s = get_store()
    if s.get("memberships", {"user_id": user_id}):
        s.update("memberships", {"user_id": user_id}, {"ends_at": now()})
    return admin_member(user_id, admin)
