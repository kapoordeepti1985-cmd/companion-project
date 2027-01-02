"""Helper marketplace (companion app): customers book everyday help (errands, elder company, pets, events, tech
setup…) or, for a business, several helpers for a shift; verified helpers near them take the task.

Every service has a standard price and a lowest and highest price, set in Admin → Services & prices. A helper starts at
the standard price and can set their own within those limits (helper_prices). A booking keeps the price it was made with.
A customer picks one helper near them, and that helper accepts or
declines; no answer in BOOKING_ACCEPT_HOURS returns the money. When nobody near them offers the service, and for
business shifts, the task goes to every matching helper at the standard price instead.

Money, with online payment on:
  * the customer pays the whole price on the website when booking, and it is held (nobody has it yet)
  * the helper starts with the customer's 4-digit start code. From accepting on, their share (the price minus the
    platform margin set in Admin) shows in their wallet as locked: they see it but can't withdraw it
  * when the helper finishes, the customer gets a second code, the happy code, by email and on the booking, and gives it
    to the helper if they are happy. Only that code (or our team, in Admin) completes the job: the held money is paid, each helper's share becomes theirs to withdraw, and any
    helper slot nobody filled is refunded. Nothing is released by a timer
  * cancelling: free until CANCEL_FULL_REFUND_HOURS before the start, while nobody has taken the task, or when the
    helper hasn't started NO_SHOW_MINUTES after the start; otherwise LATE_CANCEL_REFUND_PERCENT comes back and the
    helpers get their share of the rest
  * every way a booking can end goes through _settle, which can be repeated safely; the sweep finishes one that failed
While Admin → Features → "Online payment for bookings" is off (the default), none of that money moves: the customer
pays the helper directly after the job, there is no margin, and cancelling costs nothing. The happy code completes the
job there too, and nothing else does (except our team, in Admin). Each task remembers how it was booked (tasks.pay_mode), so switching it on or off never changes bookings already made.

A customer can book for someone else (a parent, say): care_people keeps that person's details, and the booking keeps
its own copy (tasks.visit_for). The helper sees them, and the customer's phone, only after taking the task.
Helpers have role 'companion' in the companion app (the same accounts, shown as "helpers").
"""
from __future__ import annotations

import contextvars
import datetime as dt
import json
import logging
import re
import secrets
import threading
import time
import uuid
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, crypto, features, inbox, internal, kyc as common_kyc, phones, pincodes, test_site
from common.config import settings
from common.security import CurrentUser, current_user, require_admin, visitor_or_user
from common.request_context import site as current_site
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import jsonable, new_id, now

from . import checks
from . import hours as worktime

router = APIRouter()
log = logging.getLogger("tasks")
TZ = ZoneInfo(settings.app_tz)
APP = "companion"
OTP_TRIES = 5   # wrong start codes before the code is changed
MAX_FINISH_TRIES = 15   # happy codes a helper can try in all: this code releases money
DEFAULT_MARGIN = 20   # percent the platform keeps, until another one is saved in Admin → Services & prices
SETTLE_AGAIN_MINUTES = 2   # a payment or refund that failed is tried again after this
MIN_PRICE, MAX_PRICE = 1_000, 10_000_000   # what a service can cost: ₹10 to ₹1,00,000
TOP_MIN_RATINGS = 3   # ratings needed to be shown as top rated, so one friend's 5 stars isn't enough
MAX_DIRECT_OPEN = 5   # bookings a customer can have waiting or upcoming when nothing is paid in advance
MAX_REGIONS = 10       # other areas a helper can work in, next to their own
SUGGESTIONS_PER_HOUR = 5   # services not in our list that one helper can name
MAX_PEOPLE = 10       # people a customer can book for
LATE_MINUTES = 30     # after the start time without a start code: ask both sides what happened
NO_SHOW_MINUTES = 15  # after the start time the customer can say that nobody came
OVERDUE_HOURS = 2     # after the end time without a report: remind both sides
WORKED = ("started", "finished", "paid")   # a helper who did the job
CLOSE_HOURS = 24      # then a job the customer pays for directly closes by itself
MAX_ALERTED = 200     # helpers told about one open shift, best rated first
OPEN_FROM, OPEN_TO = 8, 22   # the hours (India) that count when a job for today or tomorrow waits for a helper
LIVE = ("open", "assigned", "in_progress", "done", "disputed")
CATEGORIES = {"home": "Home and errands", "care": "Care and company", "pets": "Pets", "events": "Events",
              "tech": "Tech and study", "business": "Hire staff"}

# what a new website starts with; every price and text can be changed in Admin → Services & prices
DEFAULT_RUPEES = 99   # per hour, the same for every service for now (the owner, 2027-01-02)
DEFAULT_SERVICES = [
    # slug, name, category, description, price_type, rupees, min_hours, minutes, needs_badge, for_business
    ("errands", "Errands and shopping", "home", "Groceries, pharmacy, post office, bill payments, returns and pick-ups.", "hourly", DEFAULT_RUPEES, 1, 0, False, False),
    ("home_setup", "Home setup and organising", "home", "Unpacking after a move, arranging cupboards, a kitchen or a study.", "hourly", DEFAULT_RUPEES, 2, 0, False, False),
    ("gift_wrapping", "Gift wrapping and festive prep", "home", "Wrapping, hampers, rangoli, diyas and decoration before a festival.", "hourly", DEFAULT_RUPEES, 1, 0, False, False),
    ("elder_company", "Company for elders", "care", "A walk, a chat, reading the newspaper, going along to the bank or the temple.", "hourly", DEFAULT_RUPEES, 2, 0, True, False),
    ("hospital_visit", "Hospital and doctor visit", "care", "A companion goes along from home and back, helps with the queue, papers and pharmacy, and writes you a short report. Travel, medicines and hospital fees are extra. No medical care.", "hourly", DEFAULT_RUPEES, 2, 0, True, False),
    ("elder_outing", "Outings with an elder", "care", "Going along to the temple, the market, a family function or a park, from home and back. Travel and tickets are extra.", "hourly", DEFAULT_RUPEES, 3, 0, True, False),
    ("pension_bank", "Bank, pension and office help", "care", "Going along for the bank, the yearly life certificate, pension or Aadhaar work: forms, queues and papers. The companion never handles cash, PINs or OTPs.", "hourly", DEFAULT_RUPEES, 2, 0, True, False),
    ("kids_activities", "Kids' activities and homework", "care", "Homework and revision, crafts, a park visit, picking up from class.", "hourly", DEFAULT_RUPEES, 1, 0, True, False),
    ("dog_walk", "Dog walking", "pets", "A walk, water and a short report with a photo.", "hourly", DEFAULT_RUPEES, 1, 0, True, False),
    ("pet_sitting", "Pet sitting at home", "pets", "Feeding, play and company for your pet while you're out.", "hourly", DEFAULT_RUPEES, 2, 0, True, False),
    ("event_help", "Party and event help", "events", "Setting up, welcoming guests, serving, games for kids, clearing up.", "hourly", DEFAULT_RUPEES, 3, 0, False, False),
    ("event_photos", "Event photos and reels", "events", "Photos and short videos of your event on the helper's phone.", "hourly", DEFAULT_RUPEES, 2, 0, False, False),
    ("tech_setup", "Phone, laptop and TV setup", "tech", "New phone or laptop, apps, WhatsApp backup, smart TV, printer, Wi-Fi.", "hourly", DEFAULT_RUPEES, 1, 0, False, False),
    ("research_typing", "Research, typing and data entry", "tech", "Typing, Excel sheets, online forms, research for a project.", "hourly", DEFAULT_RUPEES, 1, 0, False, False),
    ("shopping_helper", "Shopping helper (carries your bags)", "home", "Shop with free hands at a market or mall: carrying bags, holding your place in queues, finding shops.", "hourly", DEFAULT_RUPEES, 1, 0, False, False),
    ("personal_shopper", "Personal shopper and stylist", "home", "Someone with a good eye who plans the trip, picks styles and sizes with you, and helps you bargain.", "hourly", DEFAULT_RUPEES, 2, 0, False, False),
    ("wedding_shopping", "Wedding shopping companion", "home", "Lehenga, sherwani, jewellery and gifts: a helper who knows the markets and keeps the list on track.", "hourly", DEFAULT_RUPEES, 3, 0, False, False),
    ("biz_promoters", "Promoters, ushers and hostesses", "business", "Promoters, ushers, registration desk and hosts for events, exhibitions and launches.", "hourly", DEFAULT_RUPEES, 4, 0, False, True),
    ("biz_event_staff", "Event and promotion staff", "business", "Staff for stalls, launches, exhibitions, sampling and crowd help.", "hourly", DEFAULT_RUPEES, 4, 0, False, True),
    ("biz_sales", "Shop and store staff", "business", "Retail floor, billing help, festive rush, store openings, product demos.", "hourly", DEFAULT_RUPEES, 4, 0, False, True),
    ("biz_warehouse", "Warehouse and packing", "business", "Packing, sorting, labelling and stock counts.", "hourly", DEFAULT_RUPEES, 4, 0, False, True),
    ("biz_office", "Office, calling and data work", "business", "Data entry, tele-calling, surveys, back-office help.", "hourly", DEFAULT_RUPEES, 4, 0, False, True),
]


# ---------------- settings and services ----------------

def margin_percent() -> int:
    row = get_store().get("task_settings", {"app": APP})
    if row and row.get("margin_percent") is not None:
        return int(row["margin_percent"])
    return DEFAULT_MARGIN


def seed_services():
    """Adds the built-in services that are missing (by short name). Services already there, and every change made
    in Admin, are left as they are."""
    s = get_store()
    for i, (slug, name, cat, about, ptype, rs, minh, mins, badge, biz) in enumerate(DEFAULT_SERVICES):
        s.insert("service_items", {"slug": slug, "name": name, "category": cat, "description": about, "price_type": ptype,
                                   "price_paise": rs * 100, "min_hours": minh or None, "duration_minutes": mins or None,
                                   "needs_badge": badge, "for_business": biz, "active": True, "sort": i,
                                   "updated_at": now()}, if_not_exists=True)


def _layout() -> tuple[list[str], set[str]]:
    """The categories in this website's order, and the ones hidden from it (Admin → Services & prices)."""
    row = get_store().get("task_settings", {"app": APP}) or {}
    order = [c for c in (row.get("category_order") or "").split() if c in CATEGORIES]
    return order + [c for c in CATEGORIES if c not in order], set((row.get("categories_off") or "").split()) & set(CATEGORIES)


def _services(all_: bool = False) -> list[dict]:
    off = set() if all_ else _layout()[1]
    rows = [r for r in get_store().scan("service_items", limit=500) if all_ or (r.get("active") and r.get("category") not in off)]
    rows.sort(key=lambda r: (r.get("sort") or 0, r["name"]))
    return rows


def _with_hindi(rows: list[dict]) -> list[dict]:
    """What the website gets for each service, with its Hindi name if Admin has typed one."""
    names = {r["slug"]: r.get("name_hi") for r in get_store().scan("service_names", limit=500)}
    return [{**_service_out(r), "name_hi": names.get(r["slug"])} for r in rows]


def _service(slug: str) -> dict:
    item = get_store().get("service_items", {"slug": slug})
    if not item or not item.get("active") or item.get("category") in _layout()[1]:
        raise HTTPException(400, "This service isn't available")
    return item


def _service_out(r: dict) -> dict:
    out = jsonable(r)
    out["limits_set"] = bool(r.get("min_price_paise") or r.get("max_price_paise"))
    out["min_price_paise"], out["max_price_paise"] = _limits(r)
    out["category_name"] = CATEGORIES.get(r.get("category"), r.get("category"))
    return out


@router.get("/service-catalogue")
def service_catalogue():
    """Public: what can be booked on this website, and the price. Each website (Admin → Websites) has its own
    services: the ones switched on in Admin → Services & prices for that website."""
    features.require("service_catalogue")
    order, off = _layout()
    return {"categories": {c: CATEGORIES[c] for c in order if c not in off}, "services": _with_hindi(_services()),
            "online_payment": features.on("online_payment"), "fee_percent": margin_percent(), "cancel_free_hours": settings.cancel_full_refund_hours, "late_refund_percent": settings.late_cancel_refund_percent, "accept_hours": settings.booking_accept_hours,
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


def _direct(t: dict | None) -> bool:
    """The customer pays the helper after the job: the platform holds and moves no money for this task."""
    return bool(t) and t.get("pay_mode") == "direct"


def _photos(task_id) -> list[dict]:
    rows = sorted(get_store().select("task_photos", {"task_id": task_id}), key=lambda r: r["created_at"])
    return [{"photo_id": str(r["photo_id"]), "url": f"/tasks/{task_id}/photos/{r['photo_id']}"} for r in rows]


def _alerts(task_id) -> list[dict]:
    rows = sorted(get_store().select("task_alerts", {"task_id": task_id}), key=lambda r: r["created_at"])
    return [{"who": r["who"], "at": r["created_at"].isoformat()} for r in rows]


def _answer_by(start: dt.datetime, starts_at: dt.datetime) -> dt.datetime:
    """Until when the helper a customer picked can answer: BOOKING_ACCEPT_HOURS (24). For a job that starts sooner the
    request closes 2 hours before the start, or halfway to it, so that the customer has time to pick someone else."""
    spare = min(dt.timedelta(hours=2), (starts_at - start) / 2)
    return min(start + dt.timedelta(hours=settings.booking_accept_hours), starts_at - spare)


def _accept_by(start: dt.datetime, starts_at: dt.datetime) -> tuple[dt.datetime, dt.datetime]:
    """A booking sent to every helper nearby: (until when one can accept, when the next group is asked). A job for today
    or tomorrow waits only minutes, not counting the night; all close in time for the customer to try something else."""
    last = _answer_by(start, starts_at)
    days = (starts_at.astimezone(TZ).date() - start.astimezone(TZ).date()).days
    if days > 1:
        return last, start + (last - start) / 12
    wait = dt.timedelta(minutes=settings.accept_tomorrow_minutes if days else settings.accept_today_minutes)
    return min(last, _awake(start, wait)), _awake(start, wait / (4 if days else 3))


def _awake(start: dt.datetime, wait: dt.timedelta) -> dt.datetime:
    """`wait` after `start`, not counting the night."""
    t = start.astimezone(TZ)
    while True:
        opens, closes = (t.replace(hour=h, minute=0, second=0, microsecond=0) for h in (OPEN_FROM, OPEN_TO))
        t = max(t, opens)
        if t < closes:
            if t + wait <= closes:
                return (t + wait).astimezone(dt.timezone.utc)
            wait -= closes - t
        t = opens + dt.timedelta(days=1)


def _by_text(t: dict) -> str:
    return t["respond_by"].astimezone(TZ).strftime("%a %d %b, %I:%M %p") if t.get("respond_by") else ""


def _notify(user_id, kind, payload):
    if payload.get("task_id") and _direct(get_store().get("tasks", {"task_id": uuid.UUID(payload["task_id"])})):
        payload = {**payload, "pay": "direct"}   # the words must not mention a wallet
    try:
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(user_id), "kind": kind, "payload": payload})
    except HTTPException:
        pass


def _call_off(t: dict, *but) -> None:
    """The request in `t` (as it was while open) needs no answer any more: the phones that ring for it stop."""
    asked = {t["chosen_helper"]} if t.get("chosen_helper") else set(t.get("asked") or ())
    asked -= {a["helper_id"] for a in _assignments(t["task_id"])} | set(but)   # the one who took it, and those who said no
    if asked:
        try:
            internal.post(settings.chat_url, "/internal/call-off", {"task_id": str(t["task_id"]), "user_ids": [str(u) for u in asked]})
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


def registration_missing(user_id, h: dict | None, prof: dict | None = None) -> list[str]:
    """What a new helper must still send before the registration is complete, in the order the pages ask for it. Nothing is
    refused without them (older versions of the app send the services alone), and the admin can approve anyone at any time.
    A selfie or papers waiting for our check count as sent; refused ones have to be sent again."""
    if not h:
        return ["services", *(["papers"] if features.on("helper_kyc") else []), *(["police"] if features.on("helper_police") else []), "selfie"]
    if h["status"] != "pending":
        return []
    from . import kyc, police
    out = []
    if features.on("helper_kyc") and kyc.state(user_id)["missing"]:
        out.append("papers")
    if police.missing(user_id):
        out.append("police")
    if prof is None:
        prof = _names([user_id]).get(str(user_id)) or {}
    if not prof.get("is_verified"):
        sent = get_store().select("verifications_by_user", {"user_id": user_id}, limit=1)   # the newest one
        if not sent or sent[0]["status"] == "rejected":
            out.append("selfie")
    return out


def _limits(item: dict) -> tuple[int, int]:
    """(lowest, highest) price a helper can set. Until the admin sets them: half and double the standard price."""
    p = item["price_paise"]
    if item.get("for_business"):   # a shift pays every helper the same
        return p, p
    lo, hi = item.get("min_price_paise") or -(-p // 200) * 100, item.get("max_price_paise") or p * 2
    return max(MIN_PRICE, min(lo, p)), min(MAX_PRICE, max(hi, p))


def _prices(user_id) -> dict:
    return {r["service_slug"]: r["price_paise"] for r in get_store().select("helper_prices", {"user_id": user_id})}


def _price_of(item: dict, own: dict) -> int:
    """What a helper with these own prices charges: theirs, kept inside today's limits, or the standard price."""
    lo, hi = _limits(item)
    return max(lo, min(hi, own.get(item["slug"]) or item["price_paise"]))


def _cleared(h: dict, item: dict) -> bool:
    """Care tasks: our team gave the care clearance, and the required background checks passed and are in date."""
    return not item.get("needs_badge") or (item["slug"] in (h.get("badges") or set()) and not checks.missing(h["user_id"]))


def _can_do(h: dict | None, item: dict) -> bool:
    """Approved, offers this service, and cleared for it when it is a care task."""
    return bool(h) and h["status"] == "approved" and item["slug"] in (h.get("skills") or set()) and _cleared(h, item)


def _minutes(t: dict, item: dict | None = None) -> int:
    """How long a task keeps the helper busy."""
    if t.get("hours"):
        return t["hours"] * 60
    item = item or get_store().get("service_items", {"slug": t["service_slug"]}) or {}
    return item.get("duration_minutes") or 60


def _clash(helper_id, starts_at: dt.datetime, minutes: int) -> bool:
    """The helper already has a job that overlaps this time."""
    s, ends_at = get_store(), starts_at + dt.timedelta(minutes=minutes)
    for r in s.select("assignments_by_helper", {"helper_id": helper_id}):
        if abs((r["starts_at"] - starts_at).total_seconds()) > 86400:
            continue
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": helper_id})
        t = s.get("tasks", {"task_id": r["task_id"]})
        if a and t and a["status"] in ("assigned", "started") and t["status"] in ("open", "assigned", "in_progress") and \
                t["starts_at"] < ends_at and starts_at < t["starts_at"] + dt.timedelta(minutes=_minutes(t)):
            return True
    return False


def _free(helper_id, starts_at: dt.datetime, minutes: int) -> bool:
    """They said they can work then (hours.py), and have no other job at that time."""
    return worktime.free(helper_id, starts_at, minutes) and not _clash(helper_id, starts_at, minutes)


def _suitable(item: dict, where: dict, customer_id, starts_at: dt.datetime, minutes: int, skip=()) -> list[dict]:
    """Helpers near `where` (pincode, city) who can do this service and are free then, best rated first."""
    found = [h for h in get_store().scan("helper_profiles", limit=20000)
             if h["user_id"] not in skip and h["user_id"] != customer_id and _near(h, where) and _can_do(h, item)
             and _free(h["user_id"], starts_at, minutes)]
    return sorted(found, key=_rank, reverse=True)


def _liked(customer_id, slug: str) -> set:
    """Helpers this customer gave 4 stars or more for this service: they are asked before the others."""
    s, out = get_store(), set()
    for r in s.select("tasks_by_customer", {"customer_id": customer_id}, limit=50):
        t = s.get("tasks", {"task_id": r["task_id"]})
        if t and t["service_slug"] == slug and t["status"] == "completed":
            out |= {v["helper_id"] for v in s.select("task_reviews", {"task_id": t["task_id"]}) if v["rating"] >= 4}
    return out


def _tell_helpers(t: dict, item: dict | None = None) -> int:
    """An open job that anyone suitable can take: tells the next group of helpers who haven't been told yet.
    A shift for a business needs many people, so everyone suitable is told at once."""
    s = get_store()
    if not features.on("helper_jobs") or t.get("chosen_helper"):
        return 0
    item = item or s.get("service_items", {"slug": t["service_slug"]})
    if not item:
        return 0
    asked = set(t.get("asked") or ())
    been = {a["helper_id"] for a in _assignments(t["task_id"])}   # on it already, stepped back, or not free
    found = _suitable(item, t, t["customer_id"], t["starts_at"], _minutes(t, item), skip=been | asked)
    most = MAX_ALERTED if t["kind"] == "shift" else max(1, settings.helpers_asked_at_once)
    if len(found) > most:
        liked = _liked(t["customer_id"], t["service_slug"])
        found = sorted(found, key=lambda h: h["user_id"] not in liked)[:most]
    if found and t["kind"] != "shift":
        s.update("tasks", {"task_id": t["task_id"]}, {"asked": asked | {h["user_id"] for h in found}}, if_={"status": "open"})
    for h in found:
        _notify(h["user_id"], "task_open", {"task_id": str(t["task_id"]), "title": t["service_name"], "amount_paise": _slot_share(t),
                                            "when": t["starts_at"].astimezone(TZ).strftime("%a %d %b, %I:%M %p"), "by": _by_text(t),
                                            "area": t.get("area") or t.get("city") or ""})
    return len(found)


def _tell_later(t: dict, item: dict | None = None) -> None:
    """The same, after the customer has their answer: telling many helpers takes a while."""
    ctx = contextvars.copy_context()   # keeps which website this is

    def run():
        try:
            _tell_helpers(t, item)
        except Exception:
            log.exception("could not tell helpers about task %s", t["task_id"])
    if settings.production:
        threading.Thread(target=ctx.run, args=(run,), daemon=True).start()
    else:
        run()


# ---------------- where we work ----------------

def _areas() -> list[str]:
    return ((get_store().get("task_settings", {"app": APP}) or {}).get("served_pincodes") or "").split()


def served(pincode: str) -> bool:
    """No list = everywhere. While we are only hiring helpers: nowhere."""
    if features.on(features.HIRING):
        return False
    areas = _areas()
    return not areas or any(pincode.startswith(a) for a in areas)


def _check_served(pincode: str) -> None:
    if features.on(features.HIRING):
        raise HTTPException(409, "Booking hasn't opened yet. We are adding helpers first, area by area.")
    if not served(pincode):
        raise HTTPException(409, "We don't work at this pincode yet. Leave a request and we'll tell you when we do.")


@router.get("/service-area")
def service_area(pincode: str):
    """Public: do we work here?"""
    if not re.fullmatch(r"\d{6}", pincode) or not pincodes.lookup(pincode):
        raise HTTPException(400, "We couldn't find that pincode")
    return {"pincode": pincode, "served": served(pincode)}


class AreaIn(BaseModel):
    pincode: str = Field(pattern=r"^\d{6}$")
    service_slug: str = Field("", max_length=40)


@router.post("/service-area/requests")
def ask_for_area(body: AreaIn, user: CurrentUser = Depends(_companion_app)):
    """Tell me when you work here."""
    if not pincodes.lookup(body.pincode):
        raise HTTPException(400, "We couldn't find that pincode")
    s = get_store()
    s.insert("area_requests", {"pincode": body.pincode, "user_id": user.user_id,
                               "service_slug": body.service_slug or None, "created_at": now()})
    return {"ok": True}


def _rank(h: dict) -> tuple:
    """Best first. Each helper starts with five 4-star ratings, so 4.9 from 40 people beats 5.0 from one."""
    n = h.get("rating_count") or 0
    return ((h.get("rating_sum") or 0) + 20) / (n + 5), h.get("tasks_done") or 0


def _first_name(profile: dict | None, nobody: str = "Helper") -> str:
    return ((profile or {}).get("display_name") or nobody).split()[0]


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
            "badges": sorted(h.get("badges") or []), "checks": checks.public(h["user_id"]) if h.get("user_id") else [],
            "trust_score": max(0, min(100, score)) if features.on("trust_score") else None}


def _task_out(t: dict, user: CurrentUser | None = None) -> dict:
    asked = t.get("asked") or ()
    out = jsonable({k: v for k, v in t.items() if k not in ("asked", "ask_next_at")})
    out["asked_count"], out["asked_me"] = len(asked), bool(user and user.user_id in asked)
    out["pay_mode"] = t.get("pay_mode") or "wallet"
    out["address"] = crypto.decrypt(t.get("address"))
    out["landmark"] = crypto.decrypt(t.get("landmark"))
    out["visit_for"] = _open_box(t.get("visit_for"))
    out["photos"], out["alerts"] = _photos(t["task_id"]), _alerts(t["task_id"])
    asg = _assignments(t["task_id"])
    names = _names([a["helper_id"] for a in asg] + [t["customer_id"], t.get("chosen_helper")])
    me_customer = bool(user and user.user_id == t["customer_id"])
    helpers = []
    for a in asg:
        if a["status"] == "left":
            continue
        row = {"helper_id": str(a["helper_id"]), "status": a["status"], "share_paise": a["share_paise"],
               "started_at": _iso(a.get("started_at")), "finished_at": _iso(a.get("finished_at")),
               "finish_note": a.get("finish_note"), "wellbeing": _open_box(a.get("wellbeing")), **_trust(_helper(a["helper_id"]), names.get(str(a["helper_id"])))}
        if me_customer and a["status"] == "assigned":
            row["start_otp"] = a["start_otp"]   # the customer reads it out when the helper arrives
        row["code_ok"] = bool(a.get("code_ok_at"))
        if me_customer and a["status"] == "finished" and not a.get("code_ok_at") and t["status"] in ("in_progress", "done"):
            row["finish_otp"] = a.get("finish_otp")   # the happy code: given to the helper if the customer is happy
        if me_customer and t["status"] == "completed":
            mine = get_store().get("task_reviews", {"task_id": t["task_id"], "helper_id": a["helper_id"]}) or {}
            row["my_rating"], row["my_review"] = mine.get("rating"), mine.get("body")
        if (me_customer and t["status"] in LIVE) or (user and user.admin):
            row["phone"] = _phone(a["helper_id"])   # so they can call each other on the day
        if not me_customer and user and user.user_id != a["helper_id"]:
            row.pop("share_paise", None)
        helpers.append(row)
    out["helpers"] = helpers
    out["slots_left"] = max(0, (t["helpers_needed"] or 1) - len(helpers))
    if t.get("chosen_helper"):
        out["chosen_name"] = _first_name(names.get(str(t["chosen_helper"])))
        out["for_me"] = bool(user and user.user_id == t["chosen_helper"])
    out["customer_name"] = (names.get(str(t["customer_id"])) or {}).get("display_name")
    item = get_store().get("service_items", {"slug": t["service_slug"]}) or {}
    out["category_name"] = CATEGORIES.get(item.get("category"))
    out["care"] = item.get("category") == "care"   # the helper's report also says how the person was
    out["duration_minutes"] = None if t.get("hours") else item.get("duration_minutes")   # fixed price: how long it may take
    if user and not me_customer and not user.admin:
        # a helper sees the address only once they've taken the task; before that, the area
        mine = next((a for a in asg if a["helper_id"] == user.user_id and a["status"] != "left"), None)
        out["my_share_paise"] = mine["share_paise"] if mine else _slot_share(t)
        out["my_status"] = mine["status"] if mine else None
        out["my_code_ok"] = bool(mine and mine.get("code_ok_at"))
        out["customer_score"] = customer_score(t["customer_id"])   # private: never sent to the customer
        if mine and t["status"] == "completed":
            out["customer_rated"] = (_customer_rating(t, user.user_id) or {}).get("rating")
        if not mine:
            for k in ("address", "landmark", "company_name", "gstin", "visit_for"):
                out[k] = None
            out["photos"], out["alerts"] = [], []
        elif t["status"] in LIVE:
            out["customer_phone"] = _phone(t["customer_id"])
        else:   # the job is over: the helper no longer needs the family's details
            out["visit_for"], out["photos"] = None, []
        for h in helpers if not mine or t["status"] not in LIVE else []:
            h["wellbeing"] = None
        for k in ("fee_paise", "margin_percent", "refund_paise", "person_id", "plan_id"):
            out.pop(k, None)
        out.pop("amount_paise", None)
        out.pop("unit_price_paise", None)
    elif user and user.admin:
        out["customer_phone"] = _phone(t["customer_id"])
    if user and user.admin and not me_customer:
        out["customer_score"] = customer_score(t["customer_id"])
        for h in helpers:
            got = _customer_rating(t, uuid.UUID(h["helper_id"])) or {}
            h["rated_customer"], h["rated_customer_note"] = got.get("rating"), got.get("body")
    return out


def _customer_rating(t: dict, helper_id) -> dict | None:
    return get_store().get("customer_ratings", {"customer_id": t["customer_id"], "task_id": t["task_id"], "helper_id": helper_id})


def customer_score(customer_id) -> dict:
    """What helpers think of a customer: the average only. For helpers and admins, never for the customer."""
    got = [r["rating"] for r in get_store().select("customer_ratings", {"customer_id": customer_id}, limit=500)]
    return {"rating": round(sum(got) / len(got), 1) if got else None, "ratings": len(got)}


def _phone(user_id) -> str | None:
    return crypto.decrypt((get_store().get("users", {"user_id": user_id}) or {}).get("phone"))


def _seal(data: dict) -> str:
    return crypto.encrypt(json.dumps(data, ensure_ascii=False))


def _open_box(value: str | None) -> dict | None:
    try:
        return json.loads(crypto.decrypt(value)) if value else None
    except ValueError:
        log.error("could not decrypt a person's details: check DATA_ENCRYPTION_KEY")
        return None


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


# ---------------- customers: the people they book for ----------------

class PersonIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    relation: str = Field("", max_length=30)
    phone: str = Field("", max_length=25)
    language: str = Field("", max_length=60)
    notes: str = Field("", max_length=600)               # what the helper should know: hearing, walking stick, allergies
    emergency_name: str = Field("", max_length=60)
    emergency_phone: str = Field("", max_length=25)
    address: str = Field("", max_length=300)
    area: str = Field("", max_length=120)
    landmark: str = Field("", max_length=120)
    pincode: str = Field("", pattern=r"^(\d{6})?$")


PERSON_ON_TASK = ("name", "relation", "phone", "language", "notes", "emergency_name", "emergency_phone")


def _customer(user: CurrentUser = Depends(_companion_app)) -> CurrentUser:
    if user.role != "seeker":
        raise HTTPException(403, "Sign in as a customer for this")
    return user


def _person_out(r: dict) -> dict:
    return {"person_id": str(r["person_id"]), **(_open_box(r.get("details")) or {"name": ""})}


def _person(user_id, person_id) -> dict:
    r = get_store().get("care_people", {"customer_id": user_id, "person_id": person_id})
    if not r:
        raise HTTPException(404, "We couldn't find that person in your list")
    return r


def _person_details(body: PersonIn) -> str:
    data = {k: v.strip() for k, v in body.model_dump().items()}
    if not data["name"]:
        raise HTTPException(400, "Enter the name of the person")
    data["phone"] = phones.clean(data["phone"]) or ""
    data["emergency_phone"] = phones.clean(data["emergency_phone"]) or ""
    return _seal(data)


@router.get("/tasks/people")
def my_people(user: CurrentUser = Depends(_customer)):
    rows = get_store().select("care_people", {"customer_id": user.user_id})
    return [_person_out(r) for r in sorted(rows, key=lambda r: r["created_at"])]


@router.post("/tasks/people")
def add_person(body: PersonIn, user: CurrentUser = Depends(_customer)):
    s = get_store()
    if len(s.select("care_people", {"customer_id": user.user_id})) >= MAX_PEOPLE:
        raise HTTPException(400, f"You can save up to {MAX_PEOPLE} people")
    row = {"customer_id": user.user_id, "person_id": new_id(), "details": _person_details(body),
           "created_at": now(), "updated_at": now()}
    s.insert("care_people", row)
    return _person_out(row)


@router.put("/tasks/people/{person_id}")
def edit_person(person_id: uuid.UUID, body: PersonIn, user: CurrentUser = Depends(_customer)):
    """New bookings only: a booking keeps the details it was made with."""
    _person(user.user_id, person_id)
    get_store().update("care_people", {"customer_id": user.user_id, "person_id": person_id},
                       {"details": _person_details(body), "updated_at": now()})
    return _person_out(_person(user.user_id, person_id))


@router.delete("/tasks/people/{person_id}")
def remove_person(person_id: uuid.UUID, user: CurrentUser = Depends(_customer)):
    _person(user.user_id, person_id)
    from . import plans
    if any(p.get("person_id") == person_id and p["status"] in plans.OPEN for p in plans._of(user.user_id)):
        raise HTTPException(409, "End the regular visits to this person first")
    get_store().delete("care_people", {"customer_id": user.user_id, "person_id": person_id})
    return {"ok": True}


def erase_people(user_id) -> None:
    """The account is deleted for good. The bookings stay as records, without the visited person's details."""
    from . import check_emails, family, kyc, plans, police, visits
    s = get_store()
    plans.end_all(user_id)
    family.leave_all(user_id)
    visits.erase_photos(user_id)
    for r in s.select("care_people", {"customer_id": user_id}):
        s.delete("care_people", {"customer_id": user_id, "person_id": r["person_id"]})
    for r in s.select("tasks_by_customer", {"customer_id": user_id}):
        s.update("tasks", {"task_id": r["task_id"]}, {"visit_for": None})
        for a in _assignments(r["task_id"]):
            s.update("task_assignments", {"task_id": r["task_id"], "helper_id": a["helper_id"]}, {"wellbeing": None})
    for r in s.select("customer_ratings", {"customer_id": user_id}):
        s.delete("customer_ratings", {"customer_id": user_id, "task_id": r["task_id"], "helper_id": r["helper_id"]})
    for r in s.select("helper_checks", {"user_id": user_id}):
        s.delete("helper_checks", {"user_id": user_id, "kind": r["kind"]})
    kyc.erase(user_id)
    police.erase(user_id)
    check_emails.erase(user_id)
    if s.get("helper_profiles", {"user_id": user_id}):   # the row stays for the jobs they did, without who and where
        s.update("helper_profiles", {"user_id": user_id}, {"status": "paused", "pincode": None, "city": None, "state": None,
                                                           "work_pincodes": set(), "college": None, "about": None,
                                                           "other_service": None, "admin_note": None})
    for p in plans._of(user_id):
        if p["customer_id"] == user_id:
            s.update("care_plans", {"plan_id": p["plan_id"]}, {"place": None, "details": None})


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
    person_id: uuid.UUID | None = None                   # who the visit is for, when it isn't the customer
    photos_ok: bool = False                              # the customer (and the person visited) agreed to photos
    helper_id: uuid.UUID | None = None                   # the helper the customer picked
    unit_price_paise: int | None = Field(None, ge=0)     # the price they were shown, to catch a change in between
    request_id: uuid.UUID | None = None                  # made by the page: the same booking sent twice is made once


def price(item: dict, hours: int, helpers: int) -> tuple[int, int]:
    """(customer price, platform margin) in paise."""
    if item["price_type"] == "hourly":
        if hours < (item.get("min_hours") or 1):
            raise HTTPException(400, f"Book at least {item['min_hours']} hours of {item['name']}")
        amount = item["price_paise"] * hours * helpers
    else:
        amount = item["price_paise"] * helpers
    return amount, round(amount * margin_percent() / 100)


NOBODY_FREE = "No helper near you is free at that time. Please try another day or time."


def _pick(item: dict, helper_id, pincode: str, customer_id) -> tuple[dict, dict]:
    """(the service at this helper's price, the pincode), after checking that the helper can do it there."""
    pin = pincodes.lookup(pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    _check_served(pincode)
    chosen = _helper(helper_id)
    if helper_id == customer_id or not _can_do(chosen, item) or \
            not _near(chosen, {"pincode": pincode, "city": pin.get("district") or pin.get("city")}):
        raise HTTPException(409, "This helper isn't available for this service at your pincode. Please pick another one.")
    return {**item, "price_paise": _price_of(item, _prices(helper_id))}, pin


def _visit_box(person: dict | None) -> str | None:
    """The booking's own copy of the visited person's details."""
    return _seal({k: person.get(k) or "" for k in PERSON_ON_TASK}) if person else None


@router.post("/tasks", dependencies=[Depends(features.needs("task_booking"))])
def book_task(body: TaskIn, user: CurrentUser = Depends(_companion_app)):
    if user.role != "seeker":
        raise HTTPException(403, "Sign in as a customer to book. Helpers take tasks from their job board.")
    task_id = uuid.uuid5(user.user_id, str(body.request_id)) if body.request_id else new_id()
    if body.request_id:
        before = get_store().get("tasks", {"task_id": task_id})
        if before:   # the page sends a booking again when the first answer was lost or the server was busy
            _announce(before)
            return _task_out(before, user)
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
    _check_served(body.pincode)
    starts_at = _local(body.day, body.start)
    if starts_at < now() + dt.timedelta(hours=settings.booking_lead_hours):
        raise HTTPException(400, f"Book at least {settings.booking_lead_hours} hours ahead")
    if starts_at > now() + dt.timedelta(days=settings.booking_max_days_ahead):
        raise HTTPException(400, f"Book at most {settings.booking_max_days_ahead} days ahead")
    chosen, minutes = None, _minutes({"hours": body.hours if item["price_type"] == "hourly" else 0}, item)
    if body.helper_id:
        if shift:
            raise HTTPException(400, "Business shifts go to every matching helper; you can't pick one")
        item, pin = _pick(item, body.helper_id, body.pincode, user.user_id)
        chosen = body.helper_id
        if _clash(chosen, starts_at, minutes):
            raise HTTPException(409, "This helper already has a job at that time. Please pick another time or helper.")
        if not worktime.free(chosen, starts_at, minutes):
            raise HTTPException(409, f"This helper isn't free at that time. {worktime.words(chosen, body.day)} Please pick another time or helper.".replace("  ", " "))
    elif not shift and features.on("helper_jobs") and \
            not _suitable(item, {"pincode": body.pincode, "city": pin.get("district") or pin.get("city")}, user.user_id, starts_at, minutes):
        raise HTTPException(409, NOBODY_FREE)   # before any money is taken
    if body.unit_price_paise is not None and body.unit_price_paise != item["price_paise"]:
        raise HTTPException(409, f"The price just changed to ₹{item['price_paise'] / 100:,.0f}. Please check it and book again.")
    hours = body.hours if item["price_type"] == "hourly" else 0
    amount, fee = price(item, hours, body.helpers)
    visit_for = None
    if body.person_id:
        if shift:
            raise HTTPException(400, "Business shifts aren't booked for a person")
        visit_for = _visit_box(_person_out(_person(user.user_id, body.person_id)))
    direct = not features.on("online_payment")
    if direct:
        fee = 0   # no money passes through the platform, so there is no margin to take
        if not _phone(user.user_id):
            raise HTTPException(400, "Add your phone number so the helper can reach you")
        if _waiting(user.user_id) >= MAX_DIRECT_OPEN:
            raise HTTPException(409, f"You already have {MAX_DIRECT_OPEN} upcoming bookings. Finish or cancel one before booking another.")
    else:
        w = internal.get(settings.payment_url, f"/internal/wallet/{user.user_id}")
        if w["available_paise"] < amount:
            short = amount - w["available_paise"]
            raise HTTPException(402, f"This booking costs ₹{amount / 100:,.0f}. Your wallet has ₹{w['available_paise'] / 100:,.0f} "
                                     f"available, so please add at least ₹{short / 100:,.0f}.")
        internal.post(settings.payment_url, f"/internal/wallet/{user.user_id}/hold",
                      {"ref": f"task:{task_id}", "amount_paise": amount, "note": f"Held for {item['name']}"})
    t = now()
    respond_by, ask_next = (_answer_by(t, starts_at), None) if chosen else (None, None) if shift else _accept_by(t, starts_at)
    row = {"task_id": task_id, "customer_id": user.user_id, "kind": "shift" if shift else "task",
           "service_slug": item["slug"], "service_name": item["name"], "details": mask_contacts(body.details)[0] or None,
           "day": body.day, "start_time": starts_at.astimezone(TZ).time().replace(tzinfo=None), "starts_at": starts_at,
           "hours": hours or None, "helpers_needed": body.helpers,
           "address": crypto.encrypt(body.address.strip()), "area": body.area.strip() or None,
           "landmark": crypto.encrypt(body.landmark.strip()) or None, "visit_for": visit_for,
           "person_id": body.person_id, "photos_ok": body.photos_ok and not shift and features.on("visit_photos"),
           "pincode": body.pincode, "city": pin.get("district") or pin.get("city"), "state": pin["state"],
           "price_type": item["price_type"], "unit_price_paise": item["price_paise"], "amount_paise": amount,
           "margin_percent": 0 if direct else margin_percent(), "fee_paise": fee, "status": "open",
           "pay_mode": "direct" if direct else "wallet",
           "company_name": body.company_name.strip() or None, "gstin": body.gstin.upper() or None,
           "chosen_helper": body.helper_id,
           "respond_by": respond_by, "ask_next_at": ask_next,
           "created_at": t, "updated_at": t}
    s = get_store()
    s.insert("tasks", row, if_not_exists=True)   # exists: the same booking, sent again while the first try was still running
    _announce(row)
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


def _announce(t: dict) -> None:
    """Puts a new booking on the customer's list and tells everyone. Does nothing the second time."""
    s, task_id, chosen = get_store(), t["task_id"], t.get("chosen_helper")
    if not s.insert("tasks_by_customer", {"customer_id": t["customer_id"], "created_at": t["created_at"], "task_id": task_id},
                    if_not_exists=True):
        return
    _notify(t["customer_id"], "task_requested" if chosen else "task_booked",
            {"task_id": str(task_id), "title": t["service_name"], "amount_paise": t["amount_paise"], "by": _by_text(t)})
    if chosen:
        _notify(chosen, "task_request", {"task_id": str(task_id), "title": t["service_name"],
                                         "amount_paise": _slot_share(t), "by": _by_text(t)})
    else:
        _tell_later(s.get("tasks", {"task_id": task_id}))


def _waiting(user_id) -> int:
    s = get_store()
    found = (s.get("tasks", {"task_id": r["task_id"]}) for r in s.select("tasks_by_customer", {"customer_id": user_id}, limit=200))
    return sum(1 for t in found if t and not t.get("plan_id") and t["status"] in ("open", "assigned"))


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


def _late_share(t: dict) -> int:
    """What a helper gets when the customer cancels late: their slot of what is kept, after the margin."""
    keep = t["amount_paise"] * (100 - settings.late_cancel_refund_percent) // 100 // (t["helpers_needed"] or 1)
    return keep - keep * (t["margin_percent"] or 0) // 100


def _settle(t: dict) -> None:
    """Moves the money of a booking that just ended: what goes back is tasks.refund_paise, the rest is paid to the
    helpers minus the margin. Every step can be repeated without paying twice, so a failure half-way is finished later."""
    s, direct, ref = get_store(), _direct(t), f"task:{t['task_id']}"
    refund, title = t.get("refund_paise"), t["service_name"]
    late = t["status"] == "cancelled" and not direct and refund is not None and refund < t["amount_paise"]
    if t["status"] == "completed" or late:
        if not direct:
            internal.post(settings.payment_url, "/internal/wallet/charge-hold", {"ref": ref, "note": f"Cancelled late: {title}" if late else title})
        for a in _assignments(t["task_id"]):
            if a["status"] not in (("assigned",) if late else ("started", "finished")):
                continue
            share = _late_share(t) if late else a["share_paise"]
            if not direct and share > 0:
                internal.post(settings.payment_url, f"/internal/wallet/{a['helper_id']}/credit",
                              {"amount_paise": share, "kind": "task_earning", "ref": ref, "note": f"{'Late cancel' if late else 'Earned'}: {title}"})
            paid = {"status": "paid", "share_paise": share, **({"finish_note": "Cancelled late by the customer"} if late else {})}
            if s.update("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]}, paid, if_={"status": a["status"]}) and not late:
                h = _helper(a["helper_id"]) or {}
                s.update("helper_profiles", {"user_id": a["helper_id"]}, {"tasks_done": (h.get("tasks_done") or 0) + 1})
                _notify(a["helper_id"], "task_paid", {"task_id": str(t["task_id"]), "title": title, "amount_paise": share})
        if refund and not direct:
            internal.post(settings.payment_url, f"/internal/wallet/{t['customer_id']}/credit",
                          {"amount_paise": refund, "kind": "refund", "ref": ref, "note": f"{'Cancelled late' if late else 'Refund'}: {title}"})
    elif not direct:
        internal.post(settings.payment_url, "/internal/wallet/release",
                      {"ref": ref, "note": f"{'No helper was free' if t['status'] == 'expired' else 'Cancelled'}: {title}"})
    s.update("tasks", {"task_id": t["task_id"]}, {"settled_at": now()})


def _try_settle(t: dict) -> None:
    """The booking has ended either way: if the payment service is down, the sweep settles it a little later."""
    try:
        _settle(t)
    except HTTPException as e:
        log.error("task %s: the money hasn't moved yet, trying again soon: %s", t["task_id"], e.detail)


def complete(t: dict, by: uuid.UUID | None) -> dict:
    worked = [a for a in _assignments(t["task_id"]) if a["status"] in ("finished", "started", "paid")]
    n = t["helpers_needed"] or 1
    refund = 0 if _direct(t) else t["amount_paise"] // n * max(0, n - len(worked))   # places nobody filled
    t = _set_status(t, {"done", "disputed"}, "completed", {"completed_at": now(), "refund_paise": refund or None})
    _try_settle(t)
    _notify(t["customer_id"], "task_completed", {"task_id": str(t["task_id"]), "title": t["service_name"],
                                                 "amount_paise": t["amount_paise"] - refund})
    return get_store().get("tasks", {"task_id": t["task_id"]})


@router.post("/tasks/{task_id}/confirm")
def confirm(task_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    """Pages opened before the happy code became the only way still have a button for this: say what to do instead."""
    t = _get(task_id)
    if user.user_id != t["customer_id"]:
        raise HTTPException(403, "Only the customer confirms the task")
    raise HTTPException(409, "Pay your helper, then give them the happy code on this booking. That completes the job." if _direct(t) else
                        "Give your helper the happy code on this booking. That completes the job and pays them.")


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
    nobody_came = now() >= t["starts_at"] + dt.timedelta(minutes=NO_SHOW_MINUTES)   # and no helper has started
    return _task_out(_cancel(t, user.user_id, body.reason, full=nobody_came), user)


def _cancel(t: dict, by, reason: str, full: bool, tell: str | None = "task_cancelled") -> dict:
    """tell: the notice for the customer; None = tell nobody (the caller does)."""
    was = t["status"]
    takers = [a for a in _assignments(t["task_id"]) if a["status"] == "assigned"]
    hours_left = (t["starts_at"] - now()).total_seconds() / 3600
    if _direct(t):   # nothing was held, so nothing goes back
        refund = 0
    elif full or was == "open" or not takers or hours_left >= settings.cancel_full_refund_hours:
        refund = t["amount_paise"]
    else:   # a late cancel: part comes back, the helpers who kept the time free get their share of the rest
        keep = t["amount_paise"] * (100 - settings.late_cancel_refund_percent) // 100
        refund = t["amount_paise"] - (keep // (t["helpers_needed"] or 1)) * len(takers)
    t = _set_status(t, {"open", "assigned"}, "cancelled", {"cancel_reason": reason or None, "cancelled_by": by, "refund_paise": refund})
    if was == "open":
        _call_off(t, by)
    _try_settle(t)
    if tell is None:
        return get_store().get("tasks", {"task_id": t["task_id"]})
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


class CustomerRatingIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    body: str = Field("", max_length=1000)


# ---------------- helpers: profile, job board, take, start, finish ----------------

class HelperIn(BaseModel):
    skills: list[str] = Field(max_length=30)
    other_service: str | None = Field(None, max_length=80)   # "Other": a service that isn't in our list; "" = none, None = leave it
    prices: dict[str, int] | None = None   # {service: paise}, their own prices; None = leave them as they are
    pincode: str = Field(pattern=r"^\d{6}$")
    work_pincodes: list[str] | None = Field(None, max_length=MAX_REGIONS)   # other areas they can work in; None = leave them
    college: str = Field("", max_length=120)
    about: str = Field("", max_length=600)
    availability: worktime.HoursIn | None = None   # when they can work; None = leave it


def _helper_app(user: CurrentUser = Depends(_companion_app)) -> CurrentUser:
    if user.role != "companion":
        raise HTTPException(403, "Sign in as a helper for this")
    return user


@router.get("/helpers/me")
def my_helper_profile(user: CurrentUser = Depends(_helper_app)):
    h = _helper(user.user_id)
    from . import browse
    prof = _names([user.user_id]).get(str(user.user_id), {})
    items, own = _services(), _prices(user.user_id)
    return {"photo_state": browse.photo_state(h) if h else "none", "profile": jsonable(h) if h else None, "registration_missing": registration_missing(user.user_id, h, prof), "regions": _regions(h), "trust": _trust(h, prof),
            "selfie_verified": bool(prof.get("is_verified")), "services": [_service_out(r) for r in items],
            "prices": {r["slug"]: _price_of(r, own) for r in items},   # what a customer who picks them pays today
            "margin_percent": margin_percent() if features.on("online_payment") else 0,   # what is taken today
            "fee_percent": margin_percent(),   # what we take once customers pay online
            "availability": worktime.get(user.user_id),
            "phone": _phone(user.user_id), "checks": checks.listing(user.user_id), "checks_missing": checks.missing(user.user_id)}


@router.put("/helpers/me", dependencies=[Depends(features.needs("helper_signup"))])
def save_helper_profile(body: HelperIn, user: CurrentUser = Depends(_helper_app)):
    items = {r["slug"]: r for r in _services()}
    known = set(items)
    skills = {x for x in body.skills if x in known}
    h = _helper(user.user_id)
    if h:   # a service the admin has hidden isn't on the form: the helper still offers it when it comes back
        skills |= {x for x in h.get("skills") or () if x not in known}
    had = (h or {}).get("other_service") or ""
    other = had if body.other_service is None else " ".join(body.other_service.split())
    if other and sum(c.isalpha() for c in other) < 2:
        raise HTTPException(400, "Type the name of the other service")
    if not skills and not other:
        raise HTTPException(400, "Pick at least one service you can do")
    pin = pincodes.lookup(body.pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    prices = {k: v for k, v in (body.prices or {}).items() if k in skills & known and not items[k].get("for_business")}
    for k, v in prices.items():
        lo, hi = _limits(items[k])
        if not lo <= v <= hi:
            raise HTTPException(400, f"Your price for {items[k]['name']} must be between ₹{lo / 100:,.0f} and ₹{hi / 100:,.0f}")
    if body.availability is not None:
        worktime.check(body.availability)
    s = get_store()
    suggested = other if other.lower() != had.lower() else ""   # new to us: tell our team
    if suggested:
        sender = f"service:{user.user_id}"
        if len(s.select("contact_rate", {"sender": sender}, ranges=[("created_at", ">", now() - dt.timedelta(hours=1))])) >= SUGGESTIONS_PER_HOUR:
            raise HTTPException(429, "You changed the other service many times. Please try again in an hour.")
        s.insert("contact_rate", {"sender": sender, "created_at": now()}, ttl=86400)
    vals = {"skills": skills, "other_service": other or None, "pincode": body.pincode, "city": pin.get("district") or pin.get("city"), "state": pin["state"],
            "college": body.college.strip() or None, "about": mask_contacts(body.about)[0] or None}
    if body.work_pincodes is not None:
        wrong = [p for p in body.work_pincodes if not pincodes.lookup(p)]
        if wrong:
            raise HTTPException(400, f"We couldn't find the pincode {wrong[0][:12]}")
        vals["work_pincodes"] = set(body.work_pincodes) - {body.pincode}
    if h:
        s.update("helper_profiles", {"user_id": user.user_id}, vals)
    else:
        s.insert("helper_profiles", {"user_id": user.user_id, "status": "pending", "badges": set(), "tasks_done": 0,
                                     "rating_sum": 0, "rating_count": 0, "applied_at": now(), **vals})
    if body.availability is not None:
        worktime.save(user.user_id, body.availability)
    if body.prices is not None:   # new bookings only: a booking keeps the price it was made with
        old = _prices(user.user_id)
        for k in known:
            if k in prices and prices[k] != items[k]["price_paise"]:
                if old.get(k) != prices[k]:
                    s.insert("helper_prices", {"user_id": user.user_id, "service_slug": k, "price_paise": prices[k], "updated_at": now()})
            elif k in old:   # the same as the standard price: from now on it follows that one
                s.delete("helper_prices", {"user_id": user.user_id, "service_slug": k})
    if suggested:
        name = (_names([user.user_id]).get(str(user.user_id)) or {}).get("display_name")
        inbox.add(user.app, "new_service", name or "A helper", user.email, suggested)
    return my_helper_profile(user)


def _hours_out(user_id) -> dict:
    """When they can work, and the accepted jobs that are outside it: those stay, so the helper must know."""
    s, outside = get_store(), []
    for r in s.select("assignments_by_helper", {"helper_id": user_id}):
        if r["starts_at"] < now():
            continue
        a, t = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user_id}), s.get("tasks", {"task_id": r["task_id"]})
        if a and t and a["status"] == "assigned" and t["status"] in ("open", "assigned", "in_progress") and \
                not worktime.free(user_id, t["starts_at"], _minutes(t)):
            outside.append({"task_id": str(t["task_id"]), "service_name": t["service_name"], "starts_at": t["starts_at"].isoformat()})
    return {**worktime.get(user_id), "jobs_outside": sorted(outside, key=lambda j: j["starts_at"])}


@router.get("/helpers/me/availability")
def my_hours(user: CurrentUser = Depends(_helper_app)):
    return _hours_out(user.user_id)


@router.put("/helpers/me/availability")
def save_my_hours(body: worktime.HoursIn, user: CurrentUser = Depends(_helper_app)):
    worktime.save(user.user_id, body)
    return _hours_out(user.user_id)


def _regions(h: dict | None) -> list[dict]:
    """Where a helper can work: around their own pincode first, then the other areas they added."""
    h = h or {}
    pins = [h["pincode"]] if h.get("pincode") else []
    return [{"pincode": p, "district": pin["district"], "state": pin["state"]}
            for p in pins + sorted(h.get("work_pincodes") or ()) if (pin := pincodes.lookup(p))]


def _near(h: dict, t: dict) -> bool:
    """In one of the helper's areas: the same district, or the same first three digits of the pincode (the same sorting
    district). On a test website the test helper goes anywhere."""
    if test_site.on():
        return True
    if not h.get("pincode"):
        return False
    if any(t["pincode"][:3] == p[:3] for p in (h["pincode"], *(h.get("work_pincodes") or ()))):
        return True
    return bool(t.get("city")) and (t["city"] == h.get("city") or any(t["city"] == r["district"] for r in _regions(h)[1:]))


def _said_no(user: CurrentUser | None, slug: str) -> set:
    """Helpers who declined or didn't answer this customer's request for this service in the last 3 days."""
    if not user or user.role != "seeker":
        return set()
    s, out = get_store(), set()
    for r in s.select("tasks_by_customer", {"customer_id": user.user_id}, limit=30):
        t = s.get("tasks", {"task_id": r["task_id"]})
        if t and t.get("chosen_helper") and t["service_slug"] == slug and t["updated_at"] > now() - dt.timedelta(days=3) \
                and (t["status"] == "expired" or t["status"] == "cancelled" and t.get("cancelled_by") == t["chosen_helper"]):
            out.add(t["chosen_helper"])
    return out


@router.get("/helpers/for/{slug}")
def helpers_for(slug: str, pincode: str, user: CurrentUser | None = Depends(visitor_or_user)):
    """Public: helpers near a pincode who do this service, with each one's own price. Best rated
    first, except that helpers who just turned down
    this customer's request, or didn't answer it, come last: the first one is picked by default. A visitor who
    isn't signed in sees no photo or college, and no test accounts on the live website (as in /helpers/top)."""
    if user:
        _companion_app(user)
    features.require("task_booking")
    item = _service(slug)
    pin = pincodes.lookup(pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    where = {"pincode": pincode, "city": pin.get("district") or pin.get("city")}
    if item.get("for_business"):
        return []
    found = [h for h in get_store().scan("helper_profiles", limit=20000)
             if (not user or h["user_id"] != user.user_id) and _can_do(h, item) and _near(h, where)]
    no = _said_no(user, slug)
    found = sorted(found, key=lambda h: (h["user_id"] not in no, _rank(h)), reverse=True)[:50]
    names = _names([h["user_id"] for h in found])
    if not user and settings.production:
        found = [h for h in found if not (names.get(str(h["user_id"])) or {}).get("is_fake")]
    hide = {} if user else {"photo": None, "college": None}
    return [{**_trust(h, names.get(str(h["user_id"]))), "name": _first_name(names.get(str(h["user_id"]))),
             "helper_id": str(h["user_id"]), "about": h.get("about"), "city": h.get("city"),
             "price_paise": _price_of(item, _prices(h["user_id"])), "price_type": item["price_type"], **hide}
            for h in found if str(h["user_id"]) in names]


@router.get("/helpers/near/{slug}")
def helpers_near(slug: str, pincode: str, day: dt.date, start: str, hours: int = 0):
    """Public: how many helpers near a pincode do this service and are free then. Only the number: in a normal
    booking all of them are asked and the first to accept comes."""
    features.require("task_booking")
    item = _service(slug)
    pin = pincodes.lookup(pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode")
    minutes = _minutes({"hours": max(0, min(hours, 24)) if item["price_type"] == "hourly" else 0}, item)
    found = _suitable(item, {"pincode": pincode, "city": pin.get("district") or pin.get("city")}, None, _local(day, start), minutes)
    return {"helpers": len(found)}


_top_cache: dict = {}


@router.get("/helpers/top")
def top_helpers():
    """Public, for the front page: the best rated helpers. First name and city only, and no photo; test accounts
    are left out on the live website, so nobody is shown who isn't real."""
    if not features.on("task_booking") or not features.on("trust_score") or features.on(features.HIRING):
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
        return {"approved": False, "status": h["status"] if h else None, "registration_missing": registration_missing(user.user_id, h), "jobs": []}
    items = {r["slug"]: r for r in _services(all_=True)}
    jobs = []
    for t in get_store().scan("tasks", limit=20000):
        if t["status"] not in ("open", "assigned") or t["starts_at"] < now():
            continue
        if t["status"] == "open" and t.get("respond_by") and t["respond_by"] < now():
            continue
        if t.get("chosen_helper"):   # a customer picked one helper: only that helper sees the request
            if t["chosen_helper"] == user.user_id and t["status"] == "open":
                jobs.append(_task_out(t, user))
            continue
        item = items.get(t["service_slug"]) or {}
        if t["service_slug"] not in (h.get("skills") or set()):
            continue
        if item.get("needs_badge") and not _cleared(h, item):
            continue
        if not _near(h, t):
            continue
        asg = _assignments(t["task_id"])
        if any(a["helper_id"] == user.user_id and (a["status"] != "left" or a.get("finish_note") == NOT_FREE) for a in asg) or \
                sum(a["status"] != "left" for a in asg) >= (t["helpers_needed"] or 1):
            continue
        if not worktime.free(user.user_id, t["starts_at"], _minutes(t, item)):
            continue
        if t["kind"] == "task" and _clash(user.user_id, t["starts_at"], _minutes(t, item)):
            continue
        jobs.append(_task_out(t, user))
    jobs.sort(key=lambda j: (not j.get("for_me"), not j.get("asked_me"), j["starts_at"]))
    return {"approved": True, "status": "approved", "jobs": jobs}


@router.get("/tasks/jobs/waiting")
def waiting_requests(user: CurrentUser = Depends(_helper_app)):
    """How many requests wait for this helper's yes or no: the number on the menu."""
    s, h = get_store(), _helper(user.user_id)

    def waits(t: dict) -> bool:
        if t["status"] != "open" or not t.get("respond_by") or t["respond_by"] < now():
            return False
        return t.get("chosen_helper") == user.user_id or (user.user_id in (t.get("asked") or ()) and not t.get("chosen_helper") and
                                                          not s.get("task_assignments", {"task_id": t["task_id"], "helper_id": user.user_id})
                                                          and _free(user.user_id, t["starts_at"], _minutes(t)))
    if not features.on("helper_jobs") or not h or h["status"] != "approved":
        return {"requests": 0, "plans": 0}
    plans = (s.get("care_plans", {"plan_id": r["plan_id"]}) for r in s.select("care_plans_by_user", {"user_id": user.user_id})) \
        if features.on("visit_plans") else ()
    return {"requests": sum(waits(t) for t in s.scan("tasks", limit=20000)),
            "plans": sum(bool(p) and p["helper_id"] == user.user_id and p["status"] == "asked" and p["respond_by"] > now() for p in plans)}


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


@router.get("/tasks/jobs/ratings")
def job_ratings(user: CurrentUser = Depends(_helper_app)):
    """The helper's ratings page: for each completed job, the customer's rating of them and theirs of the customer."""
    s, jobs = get_store(), []
    for r in s.select("assignments_by_helper", {"helper_id": user.user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user.user_id})
        if t and a and t["status"] == "completed" and a["status"] in WORKED:
            jobs.append(t)
    names, out = _names({t["customer_id"] for t in jobs}), []
    for t in sorted(jobs, key=lambda t: t["starts_at"], reverse=True):
        got = s.get("task_reviews", {"task_id": t["task_id"], "helper_id": user.user_id}) or {}
        gave = _customer_rating(t, user.user_id) or {}
        out.append({"task_id": str(t["task_id"]), "service_name": t["service_name"], "service_slug": t["service_slug"], "starts_at": _iso(t["starts_at"]),
                    "customer_name": _first_name(names.get(str(t["customer_id"])), "Customer"),
                    "rating": got.get("rating"), "review": got.get("body"), "rated_at": _iso(got.get("created_at")),
                    "gave_rating": gave.get("rating"), "gave_note": gave.get("body")})
    h = _helper(user.user_id) or {}
    n = h.get("rating_count") or 0
    return {"rating": round((h.get("rating_sum") or 0) / n, 1) if n else None, "ratings": n, "jobs": out}


@router.post("/tasks/{task_id}/rate-customer")
def rate_customer(task_id: uuid.UUID, body: CustomerRatingIn, user: CurrentUser = Depends(_helper_app)):
    t = _get(task_id)
    a = get_store().get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] not in WORKED:
        raise HTTPException(404, "You weren't on this task")
    if t["status"] != "completed":
        raise HTTPException(400, "You can rate the customer once the job is completed")
    if not get_store().insert("customer_ratings", {"customer_id": t["customer_id"], "task_id": task_id, "helper_id": user.user_id,
                                                   "rating": body.rating, "body": mask_contacts(body.body)[0].strip() or None,
                                                   "created_at": now()}, if_not_exists=True):
        raise HTTPException(409, "You've already rated this customer for this job")
    return {"ok": True}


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
    if t["status"] == "open" and t.get("respond_by") and t["respond_by"] < now():
        raise HTTPException(409, "The time to accept this request is over")
    item = get_store().get("service_items", {"slug": t["service_slug"]}) or {}
    if (not t.get("chosen_helper") and t["service_slug"] not in (h.get("skills") or set())) or \
            (item.get("needs_badge") and not _cleared(h, item)):
        raise HTTPException(403, "This task needs a skill, care clearance or background check you don't have yet")
    s = get_store()
    old = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if old and old["status"] != "left":
        return _task_out(t, user)
    if t["kind"] == "task" and t["status"] == "assigned":
        raise HTTPException(409, TAKEN)
    if _clash(user.user_id, t["starts_at"], _minutes(t, item)):
        raise HTTPException(409, "You already have a job at that time")
    if old:
        s.delete("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    names = _assign(t, user.user_id)
    _notify(t["customer_id"], "task_assigned", {"task_id": str(task_id), "title": t["service_name"],
                                                "name": names.get(str(user.user_id), {}).get("display_name", "A helper")})
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


TAKEN = "Another helper was faster and took this job"
NOT_FREE = "Not free"   # on a request sent to many helpers: this one said no


def _assign(t: dict, helper_id) -> dict:
    """Gives a place on the task to a helper, with their start code and the chat. Returns the two names."""
    s, task_id = get_store(), t["task_id"]
    row = {"task_id": task_id, "helper_id": helper_id, "status": "assigned",
           "start_otp": f"{secrets.randbelow(10000):04d}", "share_paise": _slot_share(t), "assigned_at": now()}
    need = t["helpers_needed"] or 1
    if not s.insert_if_room("task_assignments", row, most=need, not_counting={"status": "left"}):
        raise HTTPException(409, "Someone just took the last place on this task" if need > 1 else TAKEN)   # someone else was faster
    live = [a for a in _assignments(task_id) if a["status"] != "left"]
    if len(live) == need and t["status"] == "open":
        if not s.update("tasks", {"task_id": task_id}, {"status": "assigned", "updated_at": now()}, if_={"status": "open"}) and \
                _get(task_id)["status"] in ("cancelled", "expired"):   # the customer cancelled, or the time ran out, at this very moment
            s.delete("task_assignments", {"task_id": task_id, "helper_id": helper_id})
            raise HTTPException(409, "This task is no longer open")
    s.insert("assignments_by_helper", {"helper_id": helper_id, "task_id": task_id, "starts_at": t["starts_at"]})
    if len(live) == need:
        _call_off(s.get("tasks", {"task_id": task_id}), helper_id)
    names = _names([helper_id, t["customer_id"]])
    try:   # their chat about this task
        internal.post(settings.chat_url, "/internal/conversations/booking", {
            "booking_id": str(task_id),
            "members": [{"user_id": str(t["customer_id"]), "name": names.get(str(t["customer_id"]), {}).get("display_name", "")},
                        {"user_id": str(helper_id), "name": names.get(str(helper_id), {}).get("display_name", "")}]})
    except HTTPException:
        log.warning("could not open the chat for task %s", task_id)
    return names


@router.post("/tasks/{task_id}/leave")
def leave(task_id: uuid.UUID, body: ReasonIn = ReasonIn(), user: CurrentUser = Depends(_helper_app)):
    """A helper steps back before starting: the place opens again for someone else."""
    s = get_store()
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "assigned":
        raise HTTPException(409, "You can step back only before you start")
    t = _get(task_id)
    s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id}, {"status": "left", "finish_note": body.reason or None})
    if t.get("chosen_helper"):   # booked with this helper: the money goes back in full
        _cancel(t, user.user_id, "The helper can't make it", full=True, tell="task_declined")
        return {"ok": True}
    if t["status"] == "assigned":
        again = {}
        if t["kind"] == "task":   # it goes out again to every helper nearby, from the beginning
            by, ask_next = _accept_by(now(), t["starts_at"])
            again = {"respond_by": by, "ask_next_at": ask_next, "asked": None}
        s.update("tasks", {"task_id": task_id}, {"status": "open", "updated_at": now(), **again}, if_={"status": "assigned"})
    _notify(t["customer_id"], "task_helper_left", {"task_id": str(task_id), "title": t["service_name"]})
    if t["starts_at"] > now():
        _tell_later(_get(task_id))
    return {"ok": True}


class NoShowIn(BaseModel):
    helper_id: uuid.UUID


@router.post("/tasks/{task_id}/no-show")
def no_show(task_id: uuid.UUID, body: NoShowIn, user: CurrentUser = Depends(_companion_app)):
    """The customer says a helper never came: that helper is off the job. With nobody left the booking is closed, and
    money held for it goes back in full."""
    s, t = get_store(), _get(task_id)
    if user.user_id != t["customer_id"]:
        raise HTTPException(403, "Only the customer can say that nobody came")
    if t["status"] not in ("open", "assigned", "in_progress"):
        raise HTTPException(409, f"This task is {t['status'].replace('_', ' ')}")
    if now() < t["starts_at"] + dt.timedelta(minutes=NO_SHOW_MINUTES):
        raise HTTPException(400, f"Please give them until {NO_SHOW_MINUTES} minutes after the start, and try calling them")
    key = {"task_id": task_id, "helper_id": body.helper_id}
    if not s.update("task_assignments", key, {"status": "left", "finish_note": "The customer said they didn't come"}, if_={"status": "assigned"}):
        raise HTTPException(409, "This helper has already started, or isn't on this job")
    h = _helper(body.helper_id) or {}
    s.update("helper_profiles", {"user_id": body.helper_id}, {"no_shows": (h.get("no_shows") or 0) + 1})
    _notify(body.helper_id, "task_no_show", {"task_id": str(task_id), "title": t["service_name"]})
    if not [a for a in _assignments(task_id) if a["status"] != "left"]:
        t = _cancel(t, user.user_id, "The helper didn't come", full=True, tell=None)
    else:
        t = _finish_if_all_done(_get(task_id))
    return _task_out(t, user)


@router.post("/tasks/{task_id}/decline")
def decline(task_id: uuid.UUID, user: CurrentUser = Depends(_helper_app)):
    """The helper the customer picked says no: the held money goes back in full. One of many who were asked: only they
    stop seeing it, and when all of them said no the next group is asked straight away."""
    t = _get(task_id)
    asked = not t.get("chosen_helper") and user.user_id in (t.get("asked") or ())
    if t.get("chosen_helper") != user.user_id and not asked:
        raise HTTPException(404, "Task not found")
    if t["status"] != "open":
        raise HTTPException(409, "This request is no longer waiting for an answer")
    if asked:
        s = get_store()
        s.insert("task_assignments", {"task_id": task_id, "helper_id": user.user_id, "status": "left", "finish_note": NOT_FREE,
                                      "assigned_at": now()}, if_not_exists=True)
        if t["asked"] <= {a["helper_id"] for a in _assignments(task_id) if a["status"] == "left"}:
            s.update("tasks", {"task_id": task_id}, {"ask_next_at": now()}, if_={"status": "open"})
        return {"ok": True}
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
    if now() < t["starts_at"] - dt.timedelta(minutes=60) and not test_site.on():   # a test needn't wait for the day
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
    _tell_family(t, "family_visit_started")
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


class Wellbeing(BaseModel):
    """How the visited person was, as the helper saw it. Not a medical check."""
    mood: str = Field("", pattern="^(good|okay|low|)$")
    meal: str = Field("", pattern="^(yes|no|not_sure|)$")
    medicines: str = Field("", pattern="^(yes|no|not_sure|)$")
    concern: str = Field("", max_length=500)


class FinishIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)
    wellbeing: Wellbeing | None = None


def _check_finish_code(t: dict, a: dict, otp: str) -> None:
    """Every try is counted before the code is compared, so many tries at once can't get past the limit."""
    if t["status"] not in ("in_progress", "done"):
        raise HTTPException(409, "The customer reported a problem, so the payment is on hold. Our team will contact you."
                            if t["status"] == "disputed" else f"This task is {t['status'].replace('_', ' ')}")
    s, key, before = get_store(), {"task_id": t["task_id"], "helper_id": a["helper_id"]}, a.get("finish_tries")
    tries = (before or 0) + 1
    if tries > MAX_FINISH_TRIES:
        raise HTTPException(429, "Too many wrong codes for this job. Write to us through the Contact page and our team will check it with the customer.")
    if not s.update("task_assignments", key, {"finish_tries": tries}, if_={"finish_tries": before, "finish_otp": a.get("finish_otp")}):
        raise HTTPException(409, "Please try again")
    if a.get("finish_otp") and secrets.compare_digest(otp, a["finish_otp"]):
        return
    if tries % OTP_TRIES == 0:
        code = f"{secrets.randbelow(10000):04d}"
        s.update("task_assignments", key, {"finish_otp": code})
        _notify(t["customer_id"], "task_happy_code_reset", {"task_id": str(t["task_id"]), "title": t["service_name"], "code": code})
        log.warning("task %s: %d wrong happy codes from %s, code changed", t["task_id"], tries, a["helper_id"])
        raise HTTPException(429, "Too many wrong codes. The customer now has a new happy code, by email and on their booking.")
    raise HTTPException(400, f"That code isn't right ({OTP_TRIES - tries % OTP_TRIES} tries left). Ask the customer for the 4-digit happy code from their email or their booking.")


def _tell_family(t: dict, kind: str, **extra) -> None:
    from . import family
    for m in family.followers(t):
        _notify(m, kind, {"task_id": str(t["task_id"]), "title": t["service_name"], "to": "family", **extra})


def _send_happy_code(t: dict, helper_id) -> None:
    """This helper has finished: thanks the customer and gives them the code that completes the job."""
    code = f"{secrets.randbelow(10000):04d}"
    get_store().update("task_assignments", {"task_id": t["task_id"], "helper_id": helper_id}, {"finish_otp": code})
    if t["status"] == "in_progress":   # not after a reported problem: the payment is on hold then
        _notify(t["customer_id"], "task_done", {"task_id": str(t["task_id"]), "title": t["service_name"], "code": code,
                                                "helper": _first_name(_names([helper_id]).get(str(helper_id))),
                                                "amount_paise": t["amount_paise"]})


@router.post("/tasks/{task_id}/finish")
def finish(task_id: uuid.UUID, body: FinishIn, user: CurrentUser = Depends(_helper_app)):
    s = get_store()
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "started":
        raise HTTPException(409, "Start the task first")
    t = _get(task_id)
    if not s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id},
                    {"status": "finished", "finished_at": now(), "finish_note": mask_contacts(body.note)[0]}, if_={"status": "started"}):
        raise HTTPException(409, "This job just changed. Please reload.")
    _send_happy_code(t, user.user_id)
    t = _get(task_id)
    w = body.wellbeing
    if w and (get_store().get("service_items", {"slug": t["service_slug"]}) or {}).get("category") == "care" and any(w.model_dump().values()):
        s.update("task_assignments", {"task_id": task_id, "helper_id": user.user_id}, {"wellbeing": _seal(w.model_dump())})
        if w.concern.strip() or w.mood == "low" or w.medicines == "no":   # don't wait for someone to open the report
            _notify(t["customer_id"], "visit_concern", {"task_id": str(task_id), "title": t["service_name"], "to": "task"})
            _tell_family(t, "visit_concern")
    _finish_if_all_done(t)
    return _task_out(s.get("tasks", {"task_id": task_id}), user)


class FinishCodeIn(BaseModel):
    otp: str = Field(pattern=r"^\d{4}$")


@router.post("/tasks/{task_id}/finish-code")
def finish_code(task_id: uuid.UUID, body: FinishCodeIn, user: CurrentUser = Depends(_helper_app)):
    """The customer is happy and gave the helper the code: the job completes and the helper's money is unlocked."""
    s = get_store()
    key = {"task_id": task_id, "helper_id": user.user_id}
    a, t = s.get("task_assignments", key), _get(task_id)
    if not a or a["status"] != "finished" or a.get("code_ok_at"):
        raise HTTPException(409, "Finish the job first, or the code was already accepted")
    _check_finish_code(t, a, body.otp)
    s.update("task_assignments", key, {"code_ok_at": now()})
    return _task_out(_complete_if_coded(_get(task_id)), user)


def _coded(t: dict) -> bool:
    """Every helper on the job has entered the customer's happy code."""
    live = [a for a in _assignments(t["task_id"]) if a["status"] != "left"]
    return bool(live) and all(a.get("code_ok_at") for a in live)


def _complete_if_coded(t: dict) -> dict:
    if t["status"] == "done" and _coded(t):
        try:
            return complete(t, None)
        except HTTPException:   # another helper's code, entered at the same moment, completed it
            log.info("task %s was completed by another request", t["task_id"])
    return _get(t["task_id"])


def _finish_if_all_done(t: dict) -> dict:
    """Every helper on the job has finished: with every happy code entered it is complete."""
    live = [x for x in _assignments(t["task_id"]) if x["status"] != "left"]
    if t["status"] == "in_progress" and live and all(x["status"] in ("finished", "paid") for x in live):
        t = _set_status(t, {"in_progress"}, "done", {"done_at": now()})
        _tell_family(t, "family_visit_done")
        return _complete_if_coded(t)
    return t


# ---------------- automatic: expire untaken tasks, confirm finished ones ----------------

def sweep() -> dict:
    """Tasks nobody took by the start time are cancelled with a full refund. Finished tasks wait
    for the customer's happy code; see _ask_for_code. Jobs nobody started or finished: see _chase. Money that couldn't move is tried again."""
    s, n_exp, n_done, n_chased, n_settled = get_store(), 0, 0, 0, 0
    for t in s.scan("tasks", limit=200000):
        try:
            if t["status"] == "open" and (t.get("respond_by") or t["starts_at"]) < now():
                live = [a for a in _assignments(t["task_id"]) if a["status"] != "left"]
                if live:   # a shift with some places filled goes ahead with those helpers
                    s.update("tasks", {"task_id": t["task_id"]}, {"status": "assigned"}, if_={"status": "open"})
                    continue
                t = _set_status(t, {"open"}, "expired", {} if _direct(t) else {"refund_paise": t["amount_paise"]})
                _call_off(t)
                _try_settle(t)
                _notify(t["customer_id"], "task_declined" if t.get("chosen_helper") else "task_expired", {"task_id": str(t["task_id"]), "title": t["service_name"],
                                                           "amount_paise": t["amount_paise"], "no_answer": True})
                n_exp += 1
            elif t["status"] == "open" and t.get("ask_next_at") and t["ask_next_at"] < now():
                _, ask_next = _accept_by(now(), t["starts_at"])
                if s.update("tasks", {"task_id": t["task_id"]}, {"ask_next_at": ask_next}, if_={"ask_next_at": t["ask_next_at"]}):
                    _tell_helpers(_get(t["task_id"]))   # nobody has accepted yet: ask the next group
            elif t["status"] in ("completed", "cancelled", "expired"):
                if not t.get("settled_at") and t["updated_at"] + dt.timedelta(minutes=SETTLE_AGAIN_MINUTES) < now():
                    _settle(t)
                    n_settled += 1
            elif t["status"] == "done" and _coded(t):   # the code was accepted, but completing it was interrupted
                n_done += _complete_if_coded(t)["status"] == "completed"
            elif t["status"] == "done":
                n_chased += _ask_for_code(t)
            elif t["status"] in ("assigned", "in_progress"):
                n_chased += _chase(t)
        except HTTPException as e:
            log.warning("task %s: %s", t["task_id"], e.detail)
    return {"expired": n_exp, "confirmed": n_done, "chased": n_chased, "settled": n_settled}


def _ask_for_code(t: dict) -> int:
    """Finished, and no happy code for PAYOUT_HOLD_HOURS: reminds both sides once. Our team sees it
    in Admin → Helper tasks → Needs attention and can complete or cancel it."""
    if not _behind(t) or t.get("code_alert_at") or \
            not get_store().update("tasks", {"task_id": t["task_id"]}, {"code_alert_at": now()}, if_={"code_alert_at": None}):
        return 0
    note = {"task_id": str(t["task_id"]), "title": t["service_name"]}
    _notify(t["customer_id"], "task_code_wanted", note)
    for a in _assignments(t["task_id"]):
        if a["status"] == "finished" and not a.get("code_ok_at"):
            _notify(a["helper_id"], "task_code_wanted_helper", note)
    return 1


def _behind(t: dict, asg: list[dict] | None = None) -> str | None:
    """'late': a helper hasn't started LATE_MINUTES after the start. 'overdue': no report OVERDUE_HOURS after the end.
    'no_code': finished, but the happy code is still missing after PAYOUT_HOLD_HOURS.
    'no_answer': half the time to accept is over and no helper has, so our team can phone some."""
    if t["status"] == "open" and t.get("respond_by") and t["created_at"] + (t["respond_by"] - t["created_at"]) / 2 < now():
        return "no_answer"
    if t["status"] == "done" and t.get("done_at"):
        return "no_code" if t["done_at"] + dt.timedelta(hours=settings.payout_hold_hours) < now() else None
    if t["status"] not in ("assigned", "in_progress") or t["starts_at"] + dt.timedelta(minutes=LATE_MINUTES) > now():
        return None
    asg = _assignments(t["task_id"]) if asg is None else asg
    if any(a["status"] == "assigned" for a in asg):
        return "late"
    begun = [a["started_at"] for a in asg if a["status"] == "started" and a.get("started_at")]
    if begun and max([t["starts_at"], *begun]) + dt.timedelta(minutes=_minutes(t), hours=OVERDUE_HOURS) < now():
        return "overdue"
    return None


def _chase(t: dict) -> int:
    """A job that is late or was never finished: tells both sides once. A day later, a job paid directly that
    nobody started is cancelled, and one without a report counts as finished and waits for the happy code; one paid online
    waits for our team (Admin → Helper tasks → Needs attention), because money is held."""
    s, asg = get_store(), _assignments(t["task_id"])
    kind = _behind(t, asg)
    if not kind:
        return 0
    column, waiting = (("late_alert_at", "assigned") if kind == "late" else ("overdue_alert_at", "started"))
    slow = [a for a in asg if a["status"] == waiting]
    told = t.get(column)
    if not told:
        if not s.update("tasks", {"task_id": t["task_id"]}, {column: now()}, if_={column: None}):
            return 0   # another copy of the service was faster
        note = {"task_id": str(t["task_id"]), "title": t["service_name"]}
        _notify(t["customer_id"], f"task_{kind}", note)
        for a in slow:
            _notify(a["helper_id"], f"task_{kind}_helper", note)
        return 1
    if not _direct(t) or told + dt.timedelta(hours=CLOSE_HOURS) > now():
        return 0
    for a in slow:
        to = {"status": "left", "finish_note": "Closed by itself: never started"} if kind == "late" else \
            {"status": "finished", "finished_at": now(), "finish_note": "Closed by itself: the helper sent no report"}
        if s.update("task_assignments", {"task_id": t["task_id"], "helper_id": a["helper_id"]}, to, if_={"status": waiting}) and kind == "overdue":
            _send_happy_code(t, a["helper_id"])
    if any(a["status"] != "left" for a in _assignments(t["task_id"])):
        _finish_if_all_done(s.get("tasks", {"task_id": t["task_id"]}))
    else:
        _cancel(t, None, "Nobody started this job", full=True)
    return 1


# ---------------- admin ----------------

class MarginIn(BaseModel):
    margin_percent: int = Field(ge=0, le=60)


@router.get("/admin/task-settings")
def admin_task_settings(admin: CurrentUser = Depends(require_admin)):
    return {"margin_percent": margin_percent()}


class AreasIn(BaseModel):
    pincodes: str = Field("", max_length=4000)


@router.get("/admin/service-area")
def admin_areas(admin: CurrentUser = Depends(require_admin)):
    """Where we work, and where people are waiting for us."""
    waiting: dict = {}
    for r in get_store().scan("area_requests", limit=20000):
        waiting[r["pincode"]] = waiting.get(r["pincode"], 0) + 1
    rows = [{"pincode": p, "people": n, "city": (pincodes.lookup(p) or {}).get("district"), "served": served(p)} for p, n in waiting.items()]
    return {"pincodes": _areas(), "waiting": sorted(rows, key=lambda r: (r["served"], -r["people"], r["pincode"]))}


@router.put("/admin/service-area")
def set_areas(body: AreasIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Pincodes, or their first 3 to 5 digits. Blank = everywhere. Bookings already made are not touched. People who
    asked for a pincode that is now served are told."""
    areas = sorted(set(re.split(r"[\s,;]+", body.pincodes.strip())) - {""})
    bad = [a for a in areas if not re.fullmatch(r"[1-9]\d{2,5}", a) or (len(a) == 6 and not pincodes.lookup(a))]
    if bad:
        raise HTTPException(400, f"Not a pincode, or its first 3 to 5 digits: {', '.join(bad[:5])}")
    audit.record(admin, "tasks.areas", "app", APP, {"pincodes": areas}, request)
    save_areas(areas, admin)
    return admin_areas(admin)


def save_areas(areas: list[str], admin: CurrentUser) -> None:
    s = get_store()
    s.update("task_settings", {"app": APP}, {"served_pincodes": " ".join(areas) or None, "updated_by": admin.user_id, "updated_at": now()})
    tell_waiting()


def tell_waiting() -> None:
    """People who asked for a pincode that is served now get a message, once."""
    s = get_store()
    for r in s.scan("area_requests", limit=20000):
        if served(r["pincode"]):
            _notify(r["user_id"], "area_open", {"pincode": r["pincode"]})
            s.delete("area_requests", {"pincode": r["pincode"], "user_id": r["user_id"]})


@router.put("/admin/task-settings")
def set_task_settings(body: MarginIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "tasks.margin", "app", APP, body.model_dump(), request)
    get_store().insert("task_settings", {"app": APP, "margin_percent": body.margin_percent,
                                         "updated_by": admin.user_id, "updated_at": now()})
    return {"margin_percent": margin_percent()}


@router.get("/admin/service-catalogue")
def admin_services(admin: CurrentUser = Depends(require_admin)):
    order, off = _layout()
    return {"categories": {c: CATEGORIES[c] for c in order}, "hidden_categories": sorted(off),
            "services": _with_hindi(_services(all_=True)),
            "margin_percent": margin_percent()}


class ServiceIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    name_hi: str | None = Field(None, max_length=80)   # for the Hindi website; None (an older page) keeps the saved one
    category: str
    description: str = Field("", max_length=400)
    price_type: str = Field(pattern="^(fixed|hourly)$")
    price_paise: int = Field(ge=MIN_PRICE, le=MAX_PRICE)
    min_hours: int | None = Field(None, ge=1, le=12)
    duration_minutes: int | None = Field(None, ge=10, le=720)
    needs_badge: bool = False
    for_business: bool = False
    active: bool = True
    sort: int = 0


def _check_limits(name: str, price_paise: int, lo: int | None, hi: int | None):
    if (lo and price_paise < lo) or (hi and price_paise > hi):
        raise HTTPException(400, f"{name}: the standard price must be between the lowest and the highest price")


class CatalogueLayoutIn(BaseModel):
    """Only what changed is sent."""
    category_order: list[str] | None = Field(None, max_length=50)
    service_order: list[str] | None = Field(None, max_length=500)   # some services, e.g. those of one category, in their new order
    show_categories: dict[str, bool] = {}
    show_services: dict[str, bool] = {}
    prices: dict[str, int] = {}   # {service: paise}, the standard price
    price_limits: dict[str, tuple[int, int]] = {}   # {service: (lowest, highest)} a helper can set, in paise


@router.put("/admin/service-catalogue")
def save_layout(body: CatalogueLayoutIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """The order of categories and services on the website, which of them it shows, and the prices. Hidden ones can't be
    booked; bookings already made are not touched and keep their price."""
    rows = _services(all_=True)
    by_slug = {r["slug"]: r for r in rows}
    for given, known in ((body.category_order, CATEGORIES), (body.show_categories, CATEGORIES),
                         (body.service_order, by_slug), (body.show_services, by_slug), (body.prices, by_slug), (body.price_limits, by_slug)):
        if given and (set(given) - set(known) or len(set(given)) != len(given)):
            raise HTTPException(400, "The list of services has changed. Please reload the page.")
    if any(not MIN_PRICE <= v <= MAX_PRICE for v in [*body.prices.values(), *(x for lim in body.price_limits.values() for x in lim)]):
        raise HTTPException(400, "A price must be between ₹10 and ₹1,00,000")
    for slug in {*body.prices, *body.price_limits}:
        r = by_slug[slug]
        _check_limits(r["name"], body.prices.get(slug, r["price_paise"]), *body.price_limits.get(slug, (r.get("min_price_paise"), r.get("max_price_paise"))))
    audit.record(admin, "tasks.catalogue", "app", APP, body.model_dump(exclude_defaults=True), request)
    s = get_store()
    if body.category_order or body.show_categories:
        order, off = _layout()
        if body.category_order:
            order = body.category_order + [c for c in order if c not in body.category_order]
        off = {c for c in CATEGORIES if not body.show_categories.get(c, c not in off)}
        s.update("task_settings", {"app": APP}, {"category_order": " ".join(order), "categories_off": " ".join(sorted(off)) or None,
                                                 "updated_by": admin.user_id, "updated_at": now()})
    slugs = [r["slug"] for r in rows]
    if body.service_order:   # they swap the places they already have; the other services stay where they are
        new = iter(body.service_order)
        slugs = [next(new) if x in body.service_order else x for x in slugs]
    for i, slug in enumerate(slugs):
        r, change = by_slug[slug], {}
        if body.service_order and r.get("sort") != i:
            change["sort"] = i
        if slug in body.show_services and bool(r.get("active")) != body.show_services[slug]:
            change["active"] = body.show_services[slug]
        if body.prices.get(slug, r["price_paise"]) != r["price_paise"]:
            change["price_paise"] = body.prices[slug]
        if slug in body.price_limits:
            change["min_price_paise"], change["max_price_paise"] = body.price_limits[slug]
        if change:
            s.update("service_items", {"slug": slug}, {**change, "updated_at": now()})
    return admin_services(admin)


@router.put("/admin/service-catalogue/{slug}")
def save_service(slug: str, body: ServiceIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    if not re.fullmatch(r"[a-z0-9_]{2,40}", slug):
        raise HTTPException(400, "The short name uses small letters, digits and _ only")
    if body.category not in CATEGORIES:
        raise HTTPException(400, "Unknown category")
    r = get_store().get("service_items", {"slug": slug}) or {}
    _check_limits(body.name, body.price_paise, r.get("min_price_paise"), r.get("max_price_paise"))
    audit.record(admin, "tasks.service", "service", slug, body.model_dump(), request)
    if body.name_hi is not None:
        get_store().insert("service_names", {"slug": slug, "name_hi": body.name_hi.strip() or None})
    get_store().insert("service_items", {"slug": slug, **body.model_dump(exclude={"name_hi"}),
                                         "min_hours": body.min_hours if body.price_type == "hourly" else None,
                                         "updated_at": now()})
    return admin_services(admin)


@router.get("/admin/helpers")
def admin_helpers(status: str = "pending", admin: CurrentUser = Depends(require_admin)):
    """status "kyc": everyone whose ID and PAN (and bank account, while online payment is on) wait for our check, also helpers approved long ago."""
    from . import browse, check_emails, kyc, police
    ask = features.on("helper_kyc")
    states = {}
    rows = get_store().scan("helper_profiles", limit=20000)
    if status == "kyc":
        states = {h["user_id"]: kyc.state(h["user_id"]) for h in rows}
        rows = [h for h in rows if states[h["user_id"]]["status"] == "submitted" and not states[h["user_id"]]["missing"]]
    elif status == "photo":   # they agreed to show a photo on the Browse helpers page and nobody looked at it yet
        rows = [h for h in rows if h["status"] == "approved" and browse.photo_state(h) == "waiting"]
    elif status != "all":
        rows = [h for h in rows if h["status"] == status]
    names = _names([h["user_id"] for h in rows])
    out = []
    for h in rows:
        p = names.get(str(h["user_id"])) or {}
        out.append({**jsonable(h), "name": p.get("display_name"), "selfie_verified": bool(p.get("is_verified")), "registration_missing": registration_missing(h["user_id"], h, p),
                    "trust": _trust(h, p), "regions": _regions(h), "availability": worktime.get(h["user_id"]), "photo_state": browse.photo_state(h), "checks": checks.listing(h["user_id"], notes=True), "checks_missing": checks.missing(h["user_id"]), "ask": check_emails.listing(h, bool(p.get("is_verified"))),
                    "kyc": (states.get(h["user_id"]) or kyc.state(h["user_id"])) if ask else None,
                    "police": police.state(h["user_id"]) if features.on("helper_police") else None})
    out.sort(key=lambda r: r.get("applied_at") or "", reverse=True)
    out.sort(key=lambda r: bool(r["registration_missing"]))   # complete registrations first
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
    new = {b for b in body.badges if b in badge_ok} - (h.get("badges") or set())
    lacking = checks.missing(user_id)
    if new and lacking:
        raise HTTPException(409, f"Record these as passed before giving a care clearance: {', '.join(lacking)}")
    first = body.status == "approved" and h["status"] != "approved" and features.on("approval_checks")
    if first and not (_names([user_id]).get(str(user_id)) or {}).get("is_verified"):
        raise HTTPException(409, "Approve the selfie check first (Admin → Selfie checks)")
    if first and features.on("helper_kyc") and (common_kyc.row(user_id) or {}).get("status") != "approved":
        raise HTTPException(409, "Check and approve their ID, PAN and bank details first" if common_kyc.bank_needed() else "Check and approve their ID and PAN first")
    audit.record(admin, "helper.decide", "user", user_id, body.model_dump(), request)
    s.update("helper_profiles", {"user_id": user_id}, {"status": body.status, "badges": {b for b in body.badges if b in badge_ok},
                                                       "admin_note": body.note or None, "decided_by": admin.user_id,
                                                       "decided_at": now()})
    if body.status in ("approved", "rejected") and body.status != h["status"]:
        _notify(user_id, f"helper_{body.status}", {"hiring": features.on(features.HIRING)})
    return jsonable(_helper(user_id))


@router.get("/admin/tasks")
def admin_tasks(status: str = "live", admin: CurrentUser = Depends(require_admin)):
    rows = [t for t in get_store().scan("tasks", limit=20000)
            if status == "all" or (status == "live" and t["status"] in LIVE) or t["status"] == status
            or (status == "attention" and (t["status"] == "disputed" or _behind(t)))]
    rows.sort(key=lambda t: t["starts_at"], reverse=True)
    return [{**_task_out(t, admin), "behind": _behind(t), "asked": _asked_list(t)} for t in rows[:500]]


def _asked_list(t: dict) -> list[dict]:
    """While nobody has accepted: who was asked, so that our team can phone them."""
    if t["status"] != "open" or not t.get("asked"):
        return []
    no, names = {a["helper_id"] for a in _assignments(t["task_id"])}, _names(list(t["asked"]))
    return [{"helper_id": str(h), "name": (names.get(str(h)) or {}).get("display_name") or "Helper", "phone": _phone(h), "said_no": h in no}
            for h in t["asked"]]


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
        t = _set_status(t, {t["status"]}, "cancelled", {"cancel_reason": body.note or "Closed by support",
                                                       "cancelled_by": admin.user_id,
                                                       "refund_paise": 0 if _direct(t) else t["amount_paise"]})
        _try_settle(t)
        _notify(t["customer_id"], "task_cancelled", {"task_id": str(task_id), "title": t["service_name"],
                                                     "amount_paise": t["refund_paise"]})
    return _task_out(get_store().get("tasks", {"task_id": task_id}), admin)


# ---------------- account closing (self-delete checks) ----------------

def open_tasks_for(user_id) -> int:
    """Live tasks this person booked or is doing: they must be finished or cancelled before deleting the account."""
    s, n = get_store(), 0
    for r in s.select("tasks_by_customer", {"customer_id": user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        n += bool(t and t["status"] in LIVE and not (_direct(t) and t["status"] == "done" and _behind(t)))   # a missing code must not keep an account open
    for r in s.select("assignments_by_helper", {"helper_id": user_id}, limit=500):
        t = s.get("tasks", {"task_id": r["task_id"]})
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user_id})
        n += bool(t and a and t["status"] in LIVE and (a["status"] in ("assigned", "started") or (a["status"] == "finished" and not _direct(t))))
    from . import plans
    return n + plans.open_plans(user_id)
