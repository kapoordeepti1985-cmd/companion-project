"""Helper marketplace (companion app): customers book everyday help (errands, elder company, pets, events, tech
setup…) or, for a business, several helpers for a shift; verified helpers near them take the task.

A customer picks one helper near them, at the price that helper set (helper_prices), and that helper accepts or
declines; no answer in BOOKING_ACCEPT_HOURS returns the money. When nobody near them offers the service, and for
business shifts, the task goes to every matching helper at the standard price from Admin instead.

Money, all through the wallet:
  * booking holds the whole price in the customer's wallet (nothing is paid yet)
  * the helper starts with the customer's 4-digit code and finishes with a short report
  * the customer confirms (or it confirms by itself PAYOUT_HOLD_HOURS later): the held money is paid, each helper's
    share (the price minus the platform margin set in Admin) goes to their wallet, and any helper slot nobody
    filled is refunded to the customer
  * cancelling: free until CANCEL_FULL_REFUND_HOURS before the start, or while nobody has taken the task; later,
    LATE_CANCEL_REFUND_PERCENT comes back and the helpers get their share of the rest
Helpers have role 'companion' in the companion app (the same accounts, shown as "helpers").
"""
from __future__ import annotations

import datetime as dt
import logging
import re
import secrets
import time
import uuid
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, features, internal, pincodes
from common.config import settings
from common.security import CurrentUser, current_user, require_admin
from common.request_context import site as current_site
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import jsonable, new_id, now

router = APIRouter()
log = logging.getLogger("tasks")
TZ = ZoneInfo(settings.app_tz)
APP = "companion"
OTP_TRIES = 5   # wrong start codes before the code is changed
MIN_PRICE, MAX_PRICE = 1_000, 10_000_000   # what a helper can charge: ₹10 to ₹1,00,000
TOP_MIN_RATINGS = 3   # ratings needed to be shown as top rated, so one friend's 5 stars isn't enough
LIVE = ("open", "assigned", "in_progress", "done", "disputed")
CATEGORIES = {"home": "Home and errands", "care": "Care and company", "pets": "Pets", "events": "Events",
              "tech": "Tech and study", "business": "For business"}

# what a new website starts with; every price and text can be changed in Admin → Services & prices
DEFAULT_SERVICES = [
    # slug, name, category, description, price_type, rupees, min_hours, minutes, needs_badge, for_business
    ("errands", "Errands and shopping", "home", "Groceries, pharmacy, post office, bill payments, returns and pick-ups.", "hourly", 199, 1, 0, False, False),
    ("home_setup", "Home setup and organising", "home", "Unpacking after a move, arranging cupboards, a kitchen or a study.", "hourly", 249, 2, 0, False, False),
    ("gift_wrapping", "Gift wrapping and festive prep", "home", "Wrapping, hampers, rangoli, diyas and decoration before a festival.", "fixed", 299, 0, 60, False, False),
    ("elder_company", "Company for elders", "care", "A walk, a chat, reading the newspaper, going along to the doctor or the bank.", "hourly", 249, 2, 0, True, False),
    ("kids_activities", "Kids' activities and homework", "care", "Homework and revision, crafts, a park visit, picking up from class.", "hourly", 299, 1, 0, True, False),
    ("dog_walk", "Dog walking", "pets", "A walk of about 45 minutes, water and a short report with a photo.", "fixed", 149, 0, 45, True, False),
    ("pet_sitting", "Pet sitting at home", "pets", "Feeding, play and company for your pet while you're out.", "hourly", 199, 2, 0, True, False),
    ("event_help", "Party and event help", "events", "Setting up, welcoming guests, serving, games for kids, clearing up.", "hourly", 249, 3, 0, False, False),
    ("event_photos", "Event photos and reels", "events", "Photos and short videos of your event on the helper's phone.", "hourly", 399, 2, 0, False, False),
    ("tech_setup", "Phone, laptop and TV setup", "tech", "New phone or laptop, apps, WhatsApp backup, smart TV, printer, Wi-Fi.", "fixed", 349, 0, 60, False, False),
    ("research_typing", "Research, typing and data entry", "tech", "Typing, Excel sheets, online forms, research for a project.", "hourly", 249, 1, 0, False, False),
    ("shopping_helper", "Shopping helper (carries your bags)", "home", "Shop with free hands at a market or mall: carrying bags, holding your place in queues, finding shops.", "hourly", 149, 1, 0, False, False),
    ("personal_shopper", "Personal shopper and stylist", "home", "Someone with a good eye who plans the trip, picks styles and sizes with you, and helps you bargain.", "hourly", 999, 2, 0, False, False),
    ("wedding_shopping", "Wedding shopping companion", "home", "Lehenga, sherwani, jewellery and gifts: a helper who knows the markets and keeps the list on track.", "hourly", 799, 3, 0, False, False),
    ("biz_promoters", "Promoters, ushers and hostesses", "business", "Promoters, ushers, registration desk and hosts for events, exhibitions and launches.", "hourly", 300, 4, 0, False, True),
    ("biz_event_staff", "Event and promotion staff", "business", "Staff for stalls, launches, exhibitions, sampling and crowd help.", "hourly", 250, 4, 0, False, True),
    ("biz_sales", "Shop and store staff", "business", "Retail floor, billing help, festive rush, store openings, product demos.", "hourly", 250, 4, 0, False, True),
    ("biz_warehouse", "Warehouse and packing", "business", "Packing, sorting, labelling and stock counts.", "hourly", 220, 4, 0, False, True),
    ("biz_office", "Office, calling and data work", "business", "Data entry, tele-calling, surveys, back-office help.", "hourly", 220, 4, 0, False, True),
]


# ---------------- settings and services ----------------

def margin_percent() -> int:
    row = get_store().get("task_settings", {"app": APP})
    if row and row.get("margin_percent") is not None:
        return int(row["margin_percent"])
    return int(settings.commission_percent)


def seed_services():
    """Adds the built-in services that are missing (by short name). Services already there, and every change made
    in Admin, are left as they are."""
    s = get_store()
    for i, (slug, name, cat, about, ptype, rs, minh, mins, badge, biz) in enumerate(DEFAULT_SERVICES):
        s.insert("service_items", {"slug": slug, "name": name, "category": cat, "description": about, "price_type": ptype,
                                   "price_paise": rs * 100, "min_hours": minh or None, "duration_minutes": mins or None,
                                   "needs_badge": badge, "for_business": biz, "active": True, "sort": i,
                                   "updated_at": now()}, if_not_exists=True)


def _services(all_: bool = False) -> list[dict]:
    rows = [r for r in get_store().scan("service_items", limit=500) if all_ or r.get("active")]
    rows.sort(key=lambda r: (r.get("sort") or 0, r["name"]))
    return rows


def _service(slug: str) -> dict:
    item = get_store().get("service_items", {"slug": slug})
    if not item or not item.get("active"):
        raise HTTPException(400, "This service isn't available")
    return item


def _service_out(r: dict) -> dict:
    out = jsonable(r)
    out["category_name"] = CATEGORIES.get(r.get("category"), r.get("category"))
    return out


@router.get("/service-catalogue")
def service_catalogue():
    """Public: what can be booked on this website, and the price. Each website (Admin → Websites) has its own
    services: the ones switched on in Admin → Services & prices for that website."""
    features.require("service_catalogue")
    return {"categories": CATEGORIES, "services": [_service_out(r) for r in _services()],
            "cancel_free_hours": settings.cancel_full_refund_hours, "late_refund_percent": settings.late_cancel_refund_percent,
            "lead_hours": settings.booking_lead_hours, "max_days_ahead": settings.booking_max_days_ahead}


# ---------------- small helpers ----------------

def _companion_app(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.app != APP:
        raise HTTPException(403, "Companion app only")
    return user


def _names(ids) -> dict:
    ids = [str(i) for i in ids if i]
    if not ids:
        return {}
    try:
        return internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": ids})
    except HTTPException:
        return {}


def _notify(user_id, kind, payload):
    try:
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(user_id), "kind": kind, "payload": payload})
    except HTTPException:
        pass


def _local(day: dt.date, hhmm: str) -> dt.datetime:
    if not re.fullmatch(r"\d{2}:\d{2}", hhmm or ""):
        raise HTTPException(400, "Times look like 09:30")
    t = dt.time.fromisoformat(hhmm)
    if t.minute % 15:
        raise HTTPException(400, "Start on the hour or at :15, :30 or :45")
    return dt.datetime.combine(day, t, TZ).astimezone(dt.timezone.utc)


def _assignments(task_id) -> list[dict]:
    return get_store().select("task_assignments", {"task_id": task_id})


def _helper(user_id) -> dict | None:
    return get_store().get("helper_profiles", {"user_id": user_id})


def _prices(user_id) -> dict:
    return {r["service_slug"]: r["price_paise"] for r in get_store().select("helper_prices", {"user_id": user_id})}


def _can_do(h: dict | None, item: dict) -> bool:
    """Approved, offers this service, and cleared for it when it needs a care badge."""
    return bool(h) and h["status"] == "approved" and item["slug"] in (h.get("skills") or set()) \
        and (not item.get("needs_badge") or item["slug"] in (h.get("badges") or set()))


def _rank(h: dict) -> tuple:
    """Best first. Each helper starts with five 4-star ratings, so 4.9 from 40 people beats 5.0 from one."""
    n = h.get("rating_count") or 0
    return ((h.get("rating_sum") or 0) + 20) / (n + 5), h.get("tasks_done") or 0


def _first_name(profile: dict | None) -> str:
    return ((profile or {}).get("display_name") or "Helper").split()[0]


def _trust(h: dict | None, profile: dict | None) -> dict:
    """What a customer sees about a helper: verified, tasks done, rating, care badges."""
    h, profile = h or {}, profile or {}
    count = h.get("rating_count") or 0
    rating = round((h.get("rating_sum") or 0) / count, 1) if count else None
    score = 40 + (20 if profile.get("is_verified") else 0) + min(20, (h.get("tasks_done") or 0) * 2) \
        + (round((rating - 3) * 10) if rating else 0)
    return {"name": profile.get("display_name") or "Helper", "photo": profile.get("cover_photo"),
            "selfie_verified": bool(profile.get("is_verified")), "college": h.get("college"),
            "tasks_done": h.get("tasks_done") or 0, "rating": rating, "ratings": count,
            "badges": sorted(h.get("badges") or []),
            "trust_score": max(0, min(100, score)) if features.on("trust_score") else None}


def _task_out(t: dict, user: CurrentUser | None = None) -> dict:
    out = jsonable(t)
    asg = _assignments(t["task_id"])
    names = _names([a["helper_id"] for a in asg] + [t["customer_id"], t.get("chosen_helper")])
    me_customer = bool(user and user.user_id == t["customer_id"])
    helpers = []
    for a in asg:
        if a["status"] == "left":
            continue
        row = {"helper_id": str(a["helper_id"]), "status": a["status"], "share_paise": a["share_paise"],
               "started_at": _iso(a.get("started_at")), "finished_at": _iso(a.get("finished_at")),
               "finish_note": a.get("finish_note"), **_trust(_helper(a["helper_id"]), names.get(str(a["helper_id"])))}
        if me_customer and a["status"] == "assigned":
            row["start_otp"] = a["start_otp"]   # the customer reads it out when the helper arrives
        if me_customer and t["status"] == "completed":
            row["my_rating"] = (get_store().get("task_reviews", {"task_id": t["task_id"], "helper_id": a["helper_id"]}) or {}).get("rating")
        if not me_customer and user and user.user_id != a["helper_id"]:
            row.pop("share_paise", None)
        helpers.append(row)
    out["helpers"] = helpers
    out["slots_left"] = max(0, (t["helpers_needed"] or 1) - len(helpers))
    if t.get("chosen_helper"):
        out["chosen_name"] = _first_name(names.get(str(t["chosen_helper"])))
        out["for_me"] = bool(user and user.user_id == t["chosen_helper"])
    out["customer_name"] = (names.get(str(t["customer_id"])) or {}).get("display_name")
    out["category_name"] = CATEGORIES.get((get_store().get("service_items", {"slug": t["service_slug"]}) or {}).get("category"))
    if user and not me_customer and not user.admin:
        # a helper sees the address only once they've taken the task; before that, the area
        mine = next((a for a in asg if a["helper_id"] == user.user_id and a["status"] != "left"), None)
        out["my_share_paise"] = mine["share_paise"] if mine else _slot_share(t)
        out["my_status"] = mine["status"] if mine else None
        if not mine:
            for k in ("address", "landmark", "company_name", "gstin"):
                out[k] = None
        for k in ("fee_paise", "margin_percent", "refund_paise"):
            out.pop(k, None)
        out.pop("amount_paise", None)
        out.pop("unit_price_paise", None)
    return out


def _iso(v):
    return v.isoformat() if v else None


def _slot_share(t: dict) -> int:
    """One helper's earning: their slot of the price minus the platform margin on it."""
    n = t["helpers_needed"] or 1
    slot = t["amount_paise"] // n
    return slot - (t["fee_paise"] // n)


def _set_status(t: dict, allowed: set, to: str, extra: dict | None = None) -> dict:
    s = get_store()
    if t["status"] not in allowed:
        raise HTTPException(409, f"This task is {t['status'].replace('_', ' ')}")
    vals = {"status": to, "updated_at": now(), **(extra or {})}
    if not s.update("tasks", {"task_id": t["task_id"]}, vals, if_={"status": t["status"]}):
        raise HTTPException(409, "The task just changed. Please reload.")
    return s.get("tasks", {"task_id": t["task_id"]})


# ---------------- customers: book, see, cancel, confirm ----------------

class TaskIn(BaseModel):
    service_slug: str = Field(max_length=40)
    details: str = Field("", max_length=1000)
    day: dt.date
    start: str = Field(max_length=5)
    hours: int = Field(1, ge=1, le=12)
    helpers: int = Field(1, ge=1, le=25)
    address: str = Field(min_length=5, max_length=300)
    area: str = Field("", max_length=120)
    landmark: str = Field("", max_length=120)
    pincode: str = Field(pattern=r"^\d{6}$")
    company_name: str = Field("", max_length=120)
    gstin: str = Field("", max_length=15)
    helper_id: uuid.UUID | None = None                   # the helper the customer picked
    unit_price_paise: int | None = Field(None, ge=0)     # the price they were shown, to catch a change in between


def price(item: dict, hours: int, helpers: int) -> tuple[int, int]:
    """(customer price, platform margin) in paise."""
    if item["price_type"] == "hourly":
        if hours < (item.get("min_hours") or 1):
            raise HTTPException(400, f"Book at least {item['min_hours']} hours of {item['name']}")
        amount = item["price_paise"] * hours * helpers
    else:
        amount = item["price_paise"] * helpers
    return amount, round(amount * margin_percent() / 100)


@router.post("/tasks", dependencies=[Depends(features.needs("task_booking"))])
def book_task(body: TaskIn, user: CurrentUser = Depends(_companion_app)):
    if user.role != "seeker":
        raise HTTPException(403, "Sign in as a customer to book. Helpers take tasks from their job board.")
    item = _service(body.service_slug)
    shift = bool(item.get("for_business"))
    if shift:
        features.require("business_shifts")
        if not body.company_name.strip():
            raise HTTPException(400, "Add the company name for a business booking")
        if body.gstin and not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]", body.gstin.upper()):
            raise HTTPException(400, "That GSTIN doesn't look right (15 characters, e.g. 07ABCDE1234F1Z5)")
    elif body.helpers != 1:
        raise HTTPException(400, "Household tasks are for one helper")
    pin = pincodes.lookup(body.pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    starts_at = _local(body.day, body.start)
    if starts_at < now() + dt.timedelta(hours=settings.booking_lead_hours):
        raise HTTPException(400, f"Book at least {settings.booking_lead_hours} hours ahead")
    if starts_at > now() + dt.timedelta(days=settings.booking_max_days_ahead):
        raise HTTPException(400, f"Book at most {settings.booking_max_days_ahead} days ahead")
    chosen = None
    if body.helper_id:
        if shift:
            raise HTTPException(400, "Business shifts go to every matching helper; you can't pick one")
        chosen = _helper(body.helper_id)
        if body.helper_id == user.user_id or not _can_do(chosen, item) or \
                not _near(chosen, {"pincode": body.pincode, "city": pin.get("district") or pin.get("city")}):
            raise HTTPException(409, "This helper isn't available for this service at your pincode. Please pick another one.")
        item = {**item, "price_paise": _prices(body.helper_id).get(item["slug"]) or item["price_paise"]}
    if body.unit_price_paise is not None and body.unit_price_paise != item["price_paise"]:
        raise HTTPException(409, f"The price just changed to ₹{item['price_paise'] / 100:,.0f}. Please check it and book again.")
    hours = body.hours if item["price_type"] == "hourly" else 0
    amount, fee = price(item, hours, body.helpers)
    task_id = new_id()
    w = internal.get(settings.payment_url, f"/internal/wallet/{user.user_id}")
    if w["available_paise"] < amount:
        short = amount - w["available_paise"]
        raise HTTPException(402, f"This booking costs ₹{amount / 100:,.0f}. Your wallet has ₹{w['available_paise'] / 100:,.0f} "
                                 f"available, so please add at least ₹{short / 100:,.0f}.")
    internal.post(settings.payment_url, f"/internal/wallet/{user.user_id}/hold",
                  {"ref": f"task:{task_id}", "amount_paise": amount, "note": f"Held for {item['name']}"})
    t = now()
    row = {"task_id": task_id, "customer_id": user.user_id, "kind": "shift" if shift else "task",
           "service_slug": item["slug"], "service_name": item["name"], "details": mask_contacts(body.details)[0] or None,
           "day": body.day, "start_time": starts_at.astimezone(TZ).time().replace(tzinfo=None), "starts_at": starts_at,
           "hours": hours or None, "helpers_needed": body.helpers,
           "address": body.address.strip(), "area": body.area.strip() or None, "landmark": body.landmark.strip() or None,
           "pincode": body.pincode, "city": pin.get("district") or pin.get("city"), "state": pin["state"],
           "price_type": item["price_type"], "unit_price_paise": item["price_paise"], "amount_paise": amount,
           "margin_percent": margin_percent(), "fee_paise": fee, "status": "open",
           "company_name": body.company_name.strip() or None, "gstin": body.gstin.upper() or None,
           "chosen_helper": body.helper_id,
           "respond_by": min(t + dt.timedelta(hours=settings.booking_accept_hours), starts_at) if chosen else None,
           "created_at": t, "updated_at": t}
    s = get_store()
    s.insert("tasks", row)
    s.insert("tasks_by_customer", {"customer_id": user.user_id, "created_at": t, "task_id": task_id})
    _notify(user.user_id, "task_requested" if chosen else "task_booked",
            {"task_id": str(task_id), "title": item["name"], "amount_paise": amount, "hours": settings.booking_accept_hours})
    if chosen:
        _notify(body.helper_id, "task_request", {"task_id": str(task_id), "title": item["name"],
                                                 "amount_paise": _slot_share(row), "hours": settings.booking_accept_hours})
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


def _get(task_id: uuid.UUID) -> dict:
    t = get_store().get("tasks", {"task_id": task_id})
    if not t:
        raise HTTPException(404, "Task not found")
    return t


def _mine(task_id: uuid.UUID, user: CurrentUser) -> dict:
    t = _get(task_id)
    if user.user_id == t["customer_id"] or user.admin:
        return t
    if any(a["helper_id"] == user.user_id and a["status"] != "left" for a in _assignments(task_id)):
        return t
    raise HTTPException(404, "Task not found")


@router.get("/tasks/mine")
def my_tasks(user: CurrentUser = Depends(_companion_app)):
    s = get_store()
    out = []
    for r in s.select("tasks_by_customer", {"customer_id": user.user_id}, limit=200):
        t = s.get("tasks", {"task_id": r["task_id"]})
        if t:
            out.append(_task_out(t, user))
    return out


@router.get("/tasks/{task_id}")
def task_detail(task_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    t = _get(task_id)
    if user.role == "companion" and t["status"] == "open" and user.user_id != t["customer_id"] \
            and t.get("chosen_helper") in (None, user.user_id):
        return _task_out(t, user)   # an open task on the job board: area only, no address
    return _task_out(_mine(task_id, user), user)


class ReasonIn(BaseModel):
    reason: str = Field("", max_length=300)


def _pay_out(t: dict, refund_extra: int = 0, note: str = "") -> int:
    """Pays the held money: each helper who finished gets their share, the customer gets back the unfilled
    slots (plus refund_extra). Returns what went back to the customer."""
    asg = [a for a in _assignments(t["task_id"]) if a["status"] in ("finished", "started", "assigned", "paid")]
    worked = [a for a in asg if a["status"] in ("finished", "started", "paid")]
    n = t["helpers_needed"] or 1
    slot = t["amount_paise"] // n
    refund = slot * (n - len(worked)) + refund_extra
    refund = min(refund, t["amount_paise"])
    internal.post(settings.payment_url, "/internal/wallet/charge-hold",
                  {"ref": f"task:{t['task_id']}", "note": note or t["service_name"]})
    s = get_store()
    for a in worked:
        if a["status"] == "paid":
            continue
        if s.update("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]}, {"status": "paid"},
                    if_={"status": a["status"]}):
            internal.post(settings.payment_url, f"/internal/wallet/{a['helper_id']}/credit",
                          {"amount_paise": a["share_paise"], "kind": "task_earning", "ref": f"task:{t['task_id']}",
                           "note": f"Earned: {t['service_name']}"})
            h = _helper(a["helper_id"]) or {}
            s.update("helper_profiles", {"user_id": a["helper_id"]}, {"tasks_done": (h.get("tasks_done") or 0) + 1})
            _notify(a["helper_id"], "task_paid", {"task_id": str(t["task_id"]), "title": t["service_name"],
                                                  "amount_paise": a["share_paise"]})
    if refund > 0:
        internal.post(settings.payment_url, f"/internal/wallet/{t['customer_id']}/credit",
                      {"amount_paise": refund, "kind": "refund", "ref": f"task:{t['task_id']}",
                       "note": f"Refund: {t['service_name']}"})
    return refund


def complete(t: dict, by: uuid.UUID | None) -> dict:
    t = _set_status(t, {"done", "disputed"}, "completed", {"completed_at": now()})
    refund = _pay_out(t)
    if refund:
        get_store().update("tasks", {"task_id": t["task_id"]}, {"refund_paise": refund})
    _notify(t["customer_id"], "task_completed", {"task_id": str(t["task_id"]), "title": t["service_name"],
                                                 "amount_paise": t["amount_paise"] - refund})
    return get_store().get("tasks", {"task_id": t["task_id"]})


@router.post("/tasks/{task_id}/confirm")
def confirm(task_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    t = _get(task_id)
    if user.user_id != t["customer_id"]:
        raise HTTPException(403, "Only the customer confirms the task")
    return _task_out(complete(t, user.user_id), user)


@router.post("/tasks/{task_id}/dispute")
def dispute(task_id: uuid.UUID, body: ReasonIn, user: CurrentUser = Depends(_companion_app)):
    t = _get(task_id)
    if user.user_id != t["customer_id"]:
        raise HTTPException(403, "Only the customer can report a problem")
    if not body.reason.strip():
        raise HTTPException(400, "Tell us what went wrong")
    t = _set_status(t, {"assigned", "in_progress", "done"}, "disputed", {"dispute_reason": body.reason.strip()})
    for a in _assignments(task_id):
        _notify(a["helper_id"], "task_disputed", {"task_id": str(task_id), "title": t["service_name"]})
    return _task_out(t, user)


@router.post("/tasks/{task_id}/cancel")
def cancel(task_id: uuid.UUID, body: ReasonIn = ReasonIn(), user: CurrentUser = Depends(_companion_app)):
    t = _get(task_id)
    if user.user_id != t["customer_id"]:
        raise HTTPException(403, "Only the customer can cancel. Helpers can step back from a task instead.")
    return _task_out(_cancel(t, user.user_id, body.reason, full=False), user)


def _cancel(t: dict, by, reason: str, full: bool, tell: str = "task_cancelled") -> dict:
    was = t["status"]
    t = _set_status(t, {"open", "assigned"}, "cancelled", {"cancel_reason": reason or None, "cancelled_by": by})
    takers = [a for a in _assignments(t["task_id"]) if a["status"] == "assigned"]
    hours_left = (t["starts_at"] - now()).total_seconds() / 3600
    if full or was == "open" or not takers or hours_left >= settings.cancel_full_refund_hours:
        internal.post(settings.payment_url, "/internal/wallet/release",
                      {"ref": f"task:{t['task_id']}", "note": f"Cancelled: {t['service_name']}"})
        refund = t["amount_paise"]
    else:
        # a late cancel: part comes back, the helpers who kept the time free get their share of the rest
        keep = t["amount_paise"] * (100 - settings.late_cancel_refund_percent) // 100
        n = t["helpers_needed"] or 1
        s = get_store()
        for a in takers:   # each helper's share of what is kept, after the margin
            share = (keep // n) - (keep // n) * (t["margin_percent"] or 0) // 100
            s.update("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]},
                     {"status": "finished", "share_paise": share, "finish_note": "Cancelled late by the customer"})
        refund = t["amount_paise"] - (keep // n) * len(takers)
        internal.post(settings.payment_url, "/internal/wallet/charge-hold",
                      {"ref": f"task:{t['task_id']}", "note": f"Cancelled late: {t['service_name']}"})
        for a in takers:
            a2 = get_store().get("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]})
            if a2["share_paise"] > 0:
                internal.post(settings.payment_url, f"/internal/wallet/{a['helper_id']}/credit",
                              {"amount_paise": a2["share_paise"], "kind": "task_earning", "ref": f"task:{t['task_id']}",
                               "note": f"Late cancel: {t['service_name']}"})
            get_store().update("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]}, {"status": "paid"})
        if refund > 0:
            internal.post(settings.payment_url, f"/internal/wallet/{t['customer_id']}/credit",
                          {"amount_paise": refund, "kind": "refund", "ref": f"task:{t['task_id']}",
                           "note": f"Cancelled late: {t['service_name']}"})
    get_store().update("tasks", {"task_id": t["task_id"]}, {"refund_paise": refund})
    _notify(t["customer_id"], tell, {"task_id": str(t["task_id"]), "title": t["service_name"], "amount_paise": refund})
    if t.get("chosen_helper") and was == "open" and by != t["chosen_helper"]:
        _notify(t["chosen_helper"], "task_cancelled_helper", {"task_id": str(t["task_id"]), "title": t["service_name"]})
    for a in takers:
        _notify(a["helper_id"], "task_cancelled_helper", {"task_id": str(t["task_id"]), "title": t["service_name"]})
    return get_store().get("tasks", {"task_id": t["task_id"]})


class ReviewIn(BaseModel):
    helper_id: uuid.UUID
    rating: int = Field(ge=1, le=5)
    body: str = Field("", max_length=1000)


@router.post("/tasks/{task_id}/review")
def review(task_id: uuid.UUID, body: ReviewIn, user: CurrentUser = Depends(_companion_app)):
    t = _get(task_id)
    if user.user_id != t["customer_id"] or t["status"] != "completed":
        raise HTTPException(400, "Reviews open after a completed task")
    if not get_store().get("task_assignments", {"task_id": task_id, "helper_id": body.helper_id}):
        raise HTTPException(404, "That helper wasn't on this task")
    s = get_store()
    if not s.insert("task_reviews", {"task_id": task_id, "helper_id": body.helper_id, "customer_id": user.user_id,
                                     "rating": body.rating, "body": mask_contacts(body.body)[0] or None,
                                     "created_at": now()}, if_not_exists=True):
        raise HTTPException(409, "You've already reviewed this helper for this task")
    for _ in range(5):
        h = _helper(body.helper_id) or {}
        if s.update("helper_profiles", {"user_id": body.helper_id},
                    {"rating_sum": (h.get("rating_sum") or 0) + body.rating, "rating_count": (h.get("rating_count") or 0) + 1},
                    if_={"rating_count": h.get("rating_count")}):
            break
    return {"ok": True}


# ---------------- helpers: profile, job board, take, start, finish ----------------

class HelperIn(BaseModel):
    skills: list[str] = Field(min_length=1, max_length=30)
    prices: dict[str, int] | None = None   # {service: paise}, what they charge; None = leave as it is
    pincode: str = Field(pattern=r"^\d{6}$")
    college: str = Field("", max_length=120)
    about: str = Field("", max_length=600)


def _helper_app(user: CurrentUser = Depends(_companion_app)) -> CurrentUser:
    if user.role != "companion":
        raise HTTPException(403, "Sign in as a helper for this")
    return user


@router.get("/helpers/me")
def my_helper_profile(user: CurrentUser = Depends(_helper_app)):
    h = _helper(user.user_id)
    prof = _names([user.user_id]).get(str(user.user_id), {})
    return {"profile": jsonable(h) if h else None, "trust": _trust(h, prof),
            "selfie_verified": bool(prof.get("is_verified")), "services": [_service_out(r) for r in _services()],
            "prices": _prices(user.user_id), "margin_percent": margin_percent()}


@router.put("/helpers/me", dependencies=[Depends(features.needs("helper_signup"))])
def save_helper_profile(body: HelperIn, user: CurrentUser = Depends(_helper_app)):
    items = {r["slug"]: r for r in _services()}
    known = set(items)
    skills = {x for x in body.skills if x in known}
    if not skills:
        raise HTTPException(400, "Pick at least one service you can do")
    pin = pincodes.lookup(body.pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    # their own price for each service they offer; business shifts always pay the standard rate
    prices = {k: v for k, v in (body.prices or {}).items() if k in skills and not items[k].get("for_business")}
    for k, v in prices.items():
        if not MIN_PRICE <= v <= MAX_PRICE:
            raise HTTPException(400, f"Your charge for {items[k]['name']} must be between ₹10 and ₹1,00,000")
    s = get_store()
    h = _helper(user.user_id)
    vals = {"skills": skills, "pincode": body.pincode, "city": pin.get("district") or pin.get("city"), "state": pin["state"],
            "college": body.college.strip() or None, "about": mask_contacts(body.about)[0] or None}
    if h:
        s.update("helper_profiles", {"user_id": user.user_id}, vals)
    else:
        s.insert("helper_profiles", {"user_id": user.user_id, "status": "pending", "badges": set(), "tasks_done": 0,
                                     "rating_sum": 0, "rating_count": 0, "applied_at": now(), **vals})
    if body.prices is not None:   # new bookings only: a booking keeps the price it was made with
        for old in _prices(user.user_id):
            if old not in prices:
                s.delete("helper_prices", {"user_id": user.user_id, "service_slug": old})
        for k, v in prices.items():
            s.insert("helper_prices", {"user_id": user.user_id, "service_slug": k, "price_paise": v, "updated_at": now()})
    return my_helper_profile(user)


def _near(h: dict, t: dict) -> bool:
    """Same district, or the same first three digits of the pincode (the same sorting district)."""
    return bool(h.get("pincode")) and (t["pincode"][:3] == h["pincode"][:3] or (t.get("city") and t["city"] == h.get("city")))


@router.get("/helpers/for/{slug}")
def helpers_for(slug: str, pincode: str, user: CurrentUser = Depends(_companion_app)):
    """Helpers near a pincode who do this service, with each one's own price. Best rated first."""
    features.require("task_booking")
    item = _service(slug)
    pin = pincodes.lookup(pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    where = {"pincode": pincode, "city": pin.get("district") or pin.get("city")}
    if item.get("for_business"):
        return []
    found = [h for h in get_store().scan("helper_profiles", limit=20000)
             if h["user_id"] != user.user_id and _can_do(h, item) and _near(h, where)]
    found = sorted(found, key=_rank, reverse=True)[:50]
    names = _names([h["user_id"] for h in found])
    return [{**_trust(h, names.get(str(h["user_id"]))), "name": _first_name(names.get(str(h["user_id"]))),
             "helper_id": str(h["user_id"]), "about": h.get("about"), "city": h.get("city"),
             "price_paise": _prices(h["user_id"]).get(slug) or item["price_paise"], "price_type": item["price_type"]}
            for h in found if str(h["user_id"]) in names]


_top_cache: dict = {}


@router.get("/helpers/top")
def top_helpers():
    """Public, for the front page: the best rated helpers. First name and city only, and no photo; test accounts
    are left out on the live website, so nobody is shown who isn't real."""
    if not features.on("task_booking") or not features.on("trust_score"):
        return []
    key = current_site.get()
    hit = _top_cache.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    items = {r["slug"]: r for r in _services()}
    rows = [h for h in get_store().scan("helper_profiles", limit=20000)
            if h["status"] == "approved" and (h.get("rating_count") or 0) >= TOP_MIN_RATINGS
            and (h.get("rating_sum") or 0) >= 4 * h["rating_count"]]
    rows = sorted(rows, key=_rank, reverse=True)[:24]
    names, out = _names([h["user_id"] for h in rows]), []
    for h in rows:
        p = names.get(str(h["user_id"]))
        does = [items[k] for k in sorted(h.get("skills") or []) if k in items and not items[k].get("for_business") and _can_do(h, items[k])]
        if not p or not does or (settings.production and p.get("is_fake")):
            continue
        out.append({"helper_id": str(h["user_id"]), "name": _first_name(p), "city": h.get("city"),
                    "rating": round(h["rating_sum"] / h["rating_count"], 1), "ratings": h["rating_count"],
                    "tasks_done": h.get("tasks_done") or 0, "services": [{"slug": i["slug"], "name": i["name"]} for i in does[:3]]})
    out = out[:8]
    _top_cache[key] = (time.monotonic() + 60, out)
    return out


@router.get("/tasks/jobs/open")
def job_board(user: CurrentUser = Depends(_helper_app)):
    features.require("helper_jobs")
    h = _helper(user.user_id)
    if not h or h["status"] != "approved":
        return {"approved": False, "status": h["status"] if h else None, "jobs": []}
    items = {r["slug"]: r for r in _services(all_=True)}
    jobs = []
    for t in get_store().scan("tasks", limit=20000):
        if t["status"] not in ("open", "assigned") or t["starts_at"] < now():
            continue
        if t.get("chosen_helper"):   # a customer picked one helper: only that helper sees the request
            if t["chosen_helper"] == user.user_id and t["status"] == "open" and t["respond_by"] > now():
                jobs.append(_task_out(t, user))
            continue
        item = items.get(t["service_slug"]) or {}
        if t["service_slug"] not in (h.get("skills") or set()):
            continue
        if item.get("needs_badge") and t["service_slug"] not in (h.get("badges") or set()):
            continue
        if not _near(h, t):
            continue
        asg = [a for a in _assignments(t["task_id"]) if a["status"] != "left"]
        if any(a["helper_id"] == user.user_id for a in asg) or len(asg) >= (t["helpers_needed"] or 1):
            continue
        jobs.append(_task_out(t, user))
    jobs.sort(key=lambda j: (not j.get("for_me"), j["starts_at"]))
    return {"approved": True, "status": "approved", "jobs": jobs}


@router.get("/tasks/jobs/mine")
def my_jobs(user: CurrentUser = Depends(_helper_app)):
    s = get_store()
    out = []
    for r in s.select("assignments_by_helper", {"helper_id": user.user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user.user_id})
        if t and a and a["status"] != "left":
            out.append(_task_out(t, user))
    out.sort(key=lambda j: j["starts_at"], reverse=True)
    return out


@router.post("/tasks/{task_id}/take")
def take(task_id: uuid.UUID, user: CurrentUser = Depends(_helper_app)):
    features.require("helper_jobs")
    h = _helper(user.user_id)
    if not h or h["status"] != "approved":
        raise HTTPException(403, "Your helper profile isn't approved yet")
    t = _get(task_id)
    if t["status"] not in ("open", "assigned") or t["starts_at"] < now():
        raise HTTPException(409, "This task is no longer open")
    if t.get("chosen_helper"):
        if t["chosen_helper"] != user.user_id:
            raise HTTPException(403, "The customer asked for another helper")
        if t["respond_by"] < now():
            raise HTTPException(409, "The time to accept this request is over")
    item = get_store().get("service_items", {"slug": t["service_slug"]}) or {}
    if (not t.get("chosen_helper") and t["service_slug"] not in (h.get("skills") or set())) or \
            (item.get("needs_badge") and t["service_slug"] not in (h.get("badges") or set())):
        raise HTTPException(403, "This task needs a skill or badge you don't have yet")
    s = get_store()
    old = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if old and old["status"] != "left":
        return _task_out(t, user)
    if old:
        s.delete("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    row = {"task_id": task_id, "helper_id": user.user_id, "status": "assigned",
           "start_otp": f"{secrets.randbelow(10000):04d}", "share_paise": _slot_share(t), "assigned_at": now()}
    if not s.insert("task_assignments", row, if_not_exists=True):
        raise HTTPException(409, "Please try again")
    live = [a for a in _assignments(task_id) if a["status"] != "left"]
    need = t["helpers_needed"] or 1
    if len(live) > need:   # someone else was faster for the last place
        s.delete("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
        raise HTTPException(409, "Someone just took the last place on this task")
    s.insert("assignments_by_helper", {"helper_id": user.user_id, "task_id": task_id, "starts_at": t["starts_at"]})
    if len(live) == need and t["status"] == "open":
        s.update("tasks", {"task_id": task_id}, {"status": "assigned", "updated_at": now()}, if_={"status": "open"})
    names = _names([user.user_id, t["customer_id"]])
    try:   # their chat about this task
        internal.post(settings.chat_url, "/internal/conversations/booking", {
            "booking_id": str(task_id),
            "members": [{"user_id": str(t["customer_id"]), "name": names.get(str(t["customer_id"]), {}).get("display_name", "")},
                        {"user_id": str(user.user_id), "name": names.get(str(user.user_id), {}).get("display_name", "")}]})
    except HTTPException:
        log.warning("could not open the chat for task %s", task_id)
    _notify(t["customer_id"], "task_assigned", {"task_id": str(task_id), "title": t["service_name"],
                                                "name": names.get(str(user.user_id), {}).get("display_name", "A helper")})
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


@router.post("/tasks/{task_id}/leave")
def leave(task_id: uuid.UUID, body: ReasonIn = ReasonIn(), user: CurrentUser = Depends(_helper_app)):
    """A helper steps back before starting: the place opens again for someone else."""
    s = get_store()
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "assigned":
        raise HTTPException(409, "You can step back only before you start")
    t = _get(task_id)
    s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id}, {"status": "left", "finish_note": body.reason or None})
    if t.get("chosen_helper"):   # booked with this helper at this helper's price: the money goes back in full
        _cancel(t, user.user_id, "The helper can't make it", full=True, tell="task_declined")
        return {"ok": True}
    if t["status"] == "assigned":
        s.update("tasks", {"task_id": task_id}, {"status": "open", "updated_at": now()}, if_={"status": "assigned"})
    _notify(t["customer_id"], "task_helper_left", {"task_id": str(task_id), "title": t["service_name"]})
    return {"ok": True}


@router.post("/tasks/{task_id}/decline")
def decline(task_id: uuid.UUID, user: CurrentUser = Depends(_helper_app)):
    """The helper the customer picked says no: the held money goes back in full."""
    t = _get(task_id)
    if t.get("chosen_helper") != user.user_id:
        raise HTTPException(404, "Task not found")
    if t["status"] != "open":
        raise HTTPException(409, "This request is no longer waiting for an answer")
    _cancel(t, user.user_id, "The helper isn't free", full=True, tell="task_declined")
    return {"ok": True}


class OtpIn(BaseModel):
    otp: str = Field(pattern=r"^\d{4}$")


@router.post("/tasks/{task_id}/start")
def start(task_id: uuid.UUID, body: OtpIn, user: CurrentUser = Depends(_helper_app)):
    s = get_store()
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "assigned":
        raise HTTPException(409, "You haven't taken this task, or it already started")
    t = _get(task_id)
    if t["status"] not in ("open", "assigned", "in_progress"):
        raise HTTPException(409, f"This task is {t['status']}")
    if now() < t["starts_at"] - dt.timedelta(minutes=60):
        raise HTTPException(400, "You can start from an hour before the booked time")
    if features.on("task_otp") and not secrets.compare_digest(body.otp, a["start_otp"]):
        tries = (a.get("otp_tries") or 0) + 1
        if tries >= OTP_TRIES:   # guessing protection: a new code, shown only to the customer
            s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id},
                     {"otp_tries": 0, "start_otp": f"{secrets.randbelow(10000):04d}"})
            _notify(t["customer_id"], "task_code_reset", {"task_id": str(task_id), "title": t["service_name"]})
            log.warning("task %s: %d wrong start codes from %s, code changed", task_id, tries, user.user_id)
            raise HTTPException(429, "Too many wrong codes. The customer now has a new code in their booking.")
        s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id}, {"otp_tries": tries})
        raise HTTPException(400, f"That code isn't right ({OTP_TRIES - tries} tries left). Ask the customer for the 4-digit code on their booking.")
    s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id},
             {"status": "started", "started_at": now(), "otp_tries": 0})
    if t["status"] != "in_progress":
        s.update("tasks", {"task_id": task_id}, {"status": "in_progress", "updated_at": now()}, if_={"status": t["status"]})
    _notify(t["customer_id"], "task_started", {"task_id": str(task_id), "title": t["service_name"]})
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


class FinishIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)


@router.post("/tasks/{task_id}/finish")
def finish(task_id: uuid.UUID, body: FinishIn, user: CurrentUser = Depends(_helper_app)):
    s = get_store()
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "started":
        raise HTTPException(409, "Start the task first")
    s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id},
             {"status": "finished", "finished_at": now(), "finish_note": mask_contacts(body.note)[0]})
    t = _get(task_id)
    live = [x for x in _assignments(task_id) if x["status"] not in ("left",)]
    if all(x["status"] in ("finished", "paid") for x in live) and t["status"] == "in_progress":
        t = _set_status(t, {"in_progress"}, "done", {"done_at": now()})
        _notify(t["customer_id"], "task_done", {"task_id": str(task_id), "title": t["service_name"],
                                                "hours": settings.payout_hold_hours})
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


# ---------------- automatic: expire untaken tasks, confirm finished ones ----------------

def sweep() -> dict:
    """Tasks nobody took by the start time are cancelled with a full refund; finished tasks the customer didn't
    confirm are confirmed PAYOUT_HOLD_HOURS after the helper finished."""
    s, n_exp, n_done = get_store(), 0, 0
    for t in s.scan("tasks", limit=200000):
        try:
            if t["status"] == "open" and (t.get("respond_by") or t["starts_at"]) < now():
                live = [a for a in _assignments(t["task_id"]) if a["status"] != "left"]
                if live:   # a shift with some places filled goes ahead with those helpers
                    s.update("tasks", {"task_id": t["task_id"]}, {"status": "assigned"}, if_={"status": "open"})
                    continue
                t = _set_status(t, {"open"}, "expired")
                internal.post(settings.payment_url, "/internal/wallet/release",
                              {"ref": f"task:{t['task_id']}", "note": f"No helper was free: {t['service_name']}"})
                s.update("tasks", {"task_id": t["task_id"]}, {"refund_paise": t["amount_paise"]})
                _notify(t["customer_id"], "task_declined" if t.get("chosen_helper") else "task_expired", {"task_id": str(t["task_id"]), "title": t["service_name"],
                                                           "amount_paise": t["amount_paise"]})
                n_exp += 1
            elif t["status"] == "done" and t.get("done_at") and \
                    t["done_at"] + dt.timedelta(hours=settings.payout_hold_hours) < now():
                complete(t, None)
                n_done += 1
        except HTTPException as e:
            log.warning("task %s: %s", t["task_id"], e.detail)
    return {"expired": n_exp, "confirmed": n_done}


# ---------------- admin ----------------

class MarginIn(BaseModel):
    margin_percent: int = Field(ge=0, le=60)


@router.get("/admin/task-settings")
def admin_task_settings(admin: CurrentUser = Depends(require_admin)):
    return {"margin_percent": margin_percent()}


@router.put("/admin/task-settings")
def set_task_settings(body: MarginIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "tasks.margin", "app", APP, body.model_dump(), request)
    get_store().insert("task_settings", {"app": APP, "margin_percent": body.margin_percent,
                                         "updated_by": admin.user_id, "updated_at": now()})
    return {"margin_percent": margin_percent()}


@router.get("/admin/service-catalogue")
def admin_services(admin: CurrentUser = Depends(require_admin)):
    return {"categories": CATEGORIES, "services": [_service_out(r) for r in _services(all_=True)],
            "margin_percent": margin_percent()}


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    category: str
    description: str = Field("", max_length=400)
    price_type: str = Field(pattern="^(fixed|hourly)$")
    price_paise: int = Field(ge=1000, le=10_000_000)
    min_hours: int | None = Field(None, ge=1, le=12)
    duration_minutes: int | None = Field(None, ge=10, le=720)
    needs_badge: bool = False
    for_business: bool = False
    active: bool = True
    sort: int = 0


@router.put("/admin/service-catalogue/{slug}")
def save_service(slug: str, body: ServiceIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    if not re.fullmatch(r"[a-z0-9_]{2,40}", slug):
        raise HTTPException(400, "The short name uses small letters, digits and _ only")
    if body.category not in CATEGORIES:
        raise HTTPException(400, "Unknown category")
    audit.record(admin, "tasks.service", "service", slug, body.model_dump(), request)
    get_store().insert("service_items", {"slug": slug, **body.model_dump(),
                                         "min_hours": body.min_hours if body.price_type == "hourly" else None,
                                         "updated_at": now()})
    return admin_services(admin)


@router.get("/admin/helpers")
def admin_helpers(status: str = "pending", admin: CurrentUser = Depends(require_admin)):
    rows = [h for h in get_store().scan("helper_profiles", limit=20000) if status == "all" or h["status"] == status]
    names = _names([h["user_id"] for h in rows])
    out = []
    for h in rows:
        p = names.get(str(h["user_id"])) or {}
        out.append({**jsonable(h), "name": p.get("display_name"), "selfie_verified": bool(p.get("is_verified")),
                    "trust": _trust(h, p)})
    out.sort(key=lambda r: r.get("applied_at") or "", reverse=True)
    return out


class DecideIn(BaseModel):
    status: str = Field(pattern="^(approved|rejected|paused|pending)$")
    badges: list[str] = []
    note: str = Field("", max_length=300)


@router.post("/admin/helpers/{user_id}/decide")
def decide_helper(user_id: uuid.UUID, body: DecideIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    h = _helper(user_id)
    if not h:
        raise HTTPException(404, "No helper profile")
    badge_ok = {r["slug"] for r in _services(all_=True) if r.get("needs_badge")}
    audit.record(admin, "helper.decide", "user", user_id, body.model_dump(), request)
    s.update("helper_profiles", {"user_id": user_id}, {"status": body.status, "badges": {b for b in body.badges if b in badge_ok},
                                                       "admin_note": body.note or None, "decided_by": admin.user_id,
                                                       "decided_at": now()})
    if body.status in ("approved", "rejected") and body.status != h["status"]:
        _notify(user_id, f"helper_{body.status}", {})
    return jsonable(_helper(user_id))


@router.get("/admin/tasks")
def admin_tasks(status: str = "live", admin: CurrentUser = Depends(require_admin)):
    rows = [t for t in get_store().scan("tasks", limit=20000)
            if status == "all" or (status == "live" and t["status"] in LIVE) or t["status"] == status]
    rows.sort(key=lambda t: t["starts_at"], reverse=True)
    return [_task_out(t, admin) for t in rows[:500]]


class ResolveIn(BaseModel):
    outcome: str = Field(pattern="^(pay_helpers|refund_customer|cancel)$")
    note: str = Field("", max_length=300)


@router.post("/admin/tasks/{task_id}/resolve")
def resolve(task_id: uuid.UUID, body: ResolveIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """A problem reported by the customer, or a task that must be stopped: pay the helpers, or refund in full."""
    t = _get(task_id)
    audit.record(admin, "tasks.resolve", "task", task_id, body.model_dump(), request)
    if body.outcome == "pay_helpers":
        if t["status"] not in ("done", "disputed"):
            raise HTTPException(409, "Pay out once the helpers have finished, or after a reported problem")
        t = complete(t, admin.user_id)
    elif body.outcome == "cancel" and t["status"] in ("open", "assigned"):
        t = _cancel(t, admin.user_id, body.note or "Cancelled by support", full=True)
    else:
        if t["status"] not in ("assigned", "in_progress", "done", "disputed"):
            raise HTTPException(409, f"This task is {t['status']}")
        t = _set_status(t, {t["status"]}, "cancelled", {"cancel_reason": body.note or "Refunded by support",
                                                       "cancelled_by": admin.user_id, "refund_paise": t["amount_paise"]})
        internal.post(settings.payment_url, "/internal/wallet/release",
                      {"ref": f"task:{task_id}", "note": f"Refunded by support: {t['service_name']}"})
        _notify(t["customer_id"], "task_cancelled", {"task_id": str(task_id), "title": t["service_name"],
                                                     "amount_paise": t["amount_paise"]})
    return _task_out(get_store().get("tasks", {"task_id": task_id}), admin)


# ---------------- account closing (self-delete checks) ----------------

def open_tasks_for(user_id) -> int:
    """Live tasks this person booked or is doing: they must be finished or cancelled before deleting the account."""
    s, n = get_store(), 0
    for r in s.select("tasks_by_customer", {"customer_id": user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        n += bool(t and t["status"] in LIVE)
    for r in s.select("assignments_by_helper", {"helper_id": user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user_id})
        n += bool(t and a and a["status"] in ("assigned", "started") and t["status"] in LIVE)
    return n
