"""Booking service (companion app): companion listings, availability, slot booking without
double booking, check-ins and SOS, cancellations, disputes, reviews. Port 8005."""
from __future__ import annotations

import datetime as dt
import logging
import re
import uuid
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from common import audit, catalogue, features, internal, pincodes
from common.config import settings
from common.security import CurrentUser, current_user, require_admin, require_internal
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import create_app, jsonable, new_id, now, time_id

app = create_app("booking-service")

from . import tasks as _tasks   # noqa: E402  the helper marketplace (verified helpers for everyday tasks)
from . import browse as _browse, check_emails as _check_emails, checks as _checks, family as _family, kyc as _kyc, launch as _launch, plans as _plans, police as _police, visits as _visits   # noqa: E402
for _r in (_browse, _check_emails, _checks, _kyc, _launch, _plans, _police, _family, _visits, _tasks):   # /tasks/plans and /tasks/family come before /tasks/{task_id}
    app.include_router(_r.router)


@app.on_event("startup")
def _task_services():
    try:
        _tasks.seed_services()
    except Exception:
        logging.getLogger("booking").exception("could not add the default services")


@app.on_event("startup")
def _sample_companions():
    from common import sample_data
    sample_data.seed_in_background()


def expire_due_requests() -> int:
    """Turns down requests nobody answered in time (and returns their held money), even if no one opens them."""
    n = 0
    for b in get_store().scan("bookings", limit=200000):
        if b["status"] in ("requested", "accepted"):
            if _expire_if_due(b)["status"] == "expired":
                n += 1
    return n


@app.on_event("startup")
def _expiry_loop():
    import os
    import threading
    import time as _time
    if os.environ.get("BOOKING_EXPIRY_LOOP", "1") == "0":
        return

    def run():
        while True:
            _time.sleep(60)
            try:
                from common import sites
                for key, n in sites.each(expire_due_requests).items():   # every website's database
                    if n:
                        logging.getLogger("booking").info("%s: expired %d unanswered booking requests", key, n)
                for key, r in sites.each(_tasks.sweep).items():
                    if r and any(r.values()):
                        logging.getLogger("booking").info("%s tasks: %s", key, r)
                for key, r in sites.each(_plans.sweep).items():
                    if r and any(r.values()):
                        logging.getLogger("booking").info("%s plans: %s", key, r)
            except Exception:
                logging.getLogger("booking").exception("expiring booking requests failed")
    threading.Thread(target=run, daemon=True).start()
TZ = ZoneInfo(settings.app_tz)
BLOCK = 30  # minutes per slot block
TERMINAL = {"completed", "declined", "expired", "cancelled", "no_show"}


# ---------------- helpers ----------------

def _companion_app(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.app != "companion":
        raise HTTPException(403, "Companion app only")
    return user


def _role(user: CurrentUser, role: str):
    if user.role != role:
        raise HTTPException(403, f"Only a {role} can do this")


def _parse_hhmm(v: str) -> dt.time:
    if not re.fullmatch(r"\d{2}:\d{2}", v or ""):
        raise HTTPException(400, "Times look like 09:30")
    t = dt.time.fromisoformat(v)
    if t.minute % BLOCK:
        raise HTTPException(400, "Times must be on the hour or half hour")
    return t


def _mins(t: dt.time) -> int:
    return t.hour * 60 + t.minute


def _to_time(m: int) -> dt.time:
    return dt.time(m // 60, m % 60) if m < 1440 else dt.time(23, 59)


def _local_dt(day: dt.date, minutes: int) -> dt.datetime:
    return (dt.datetime.combine(day, dt.time(0, 0), TZ) + dt.timedelta(minutes=minutes)).astimezone(dt.timezone.utc)


def _service_rules(slug: str) -> dict:
    item = catalogue.get(slug)
    if not item or "companion" not in item["apps"]:
        raise HTTPException(400, "Unknown service")
    return item.get("rules", {})


def _profile(user_id) -> dict | None:
    return internal.get(settings.profile_url, f"/internal/profiles/{user_id}", ok_404=True)


def _approved_services(companion_id, slugs) -> set:
    """Services the companion can be booked for now (care services need admin approval)."""
    s = get_store()
    approvals = {r["activity_slug"]: r["status"] for r in s.select("companion_service_approvals", {"companion_id": companion_id})}
    out = set()
    for slug in slugs or ():
        item = catalogue.get(slug)
        if not item:
            continue
        if item.get("rules", {}).get("needs_admin_approval") and approvals.get(slug) != "approved":
            continue
        out.add(slug)
    return out


def _reindex(old: dict | None, new: dict | None):
    """Keep companions_by_city_activity in step with the companion's settings."""
    s = get_store()
    if old and old.get("city_id") is not None:
        for slug in old.get("_indexed", set()) | (old.get("activity_slugs") or set()):
            s.delete("companions_by_city_activity", {"city_id": old["city_id"], "activity_slug": slug, "user_id": old["user_id"]})
    if not new or new.get("kyc_status") != "approved" or not new.get("accepting") or new.get("city_id") is None:
        return
    p = _profile(new["user_id"]) or {}
    avg = (new["rating_sum"] / new["rating_count"]) if new.get("rating_count") else None
    for slug in _approved_services(new["user_id"], new.get("activity_slugs")):
        s.insert("companions_by_city_activity", {
            "city_id": new["city_id"], "activity_slug": slug, "user_id": new["user_id"],
            "display_name": p.get("display_name"), "gender": p.get("gender"),
            "hourly_rate_paise": new["hourly_rate_paise"], "rating_avg": avg,
            "is_verified": bool(p.get("is_verified")), "cover_photo": p.get("cover_photo"),
        })


def _payout_for(b: dict, kept_paise: int) -> int:
    """The companion's share of the money kept, after your commission on that part."""
    commission = (b["commission_paise"] or 0) * kept_paise // max(b["amount_paise"], 1)
    return kept_paise - commission


def _notify(user_id, kind, payload):
    try:
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(user_id), "kind": kind, "payload": payload})
    except HTTPException:
        pass


# ---------------- companion settings ----------------

class CompanionIn(BaseModel):
    hourly_rate_paise: int = Field(ge=10000, le=5_000_000)  # Rs 100 to Rs 50,000 an hour
    min_hours: int = Field(1, ge=1, le=12)
    max_hours: int = Field(4, ge=1, le=12)
    accepting: bool = True
    city_id: int
    activity_slugs: list[str]
    chat_rate_paise: int | None = Field(default=None, gt=0)   # her per-minute chat rate, within the admin's range


@app.put("/companions/me")
def put_companion(body: CompanionIn, user: CurrentUser = Depends(_companion_app)):
    _role(user, "companion")
    if body.min_hours > body.max_hours:
        raise HTTPException(400, "Minimum hours are above maximum hours")
    if not body.activity_slugs:
        raise HTTPException(400, "Pick at least one service")
    for slug in body.activity_slugs:
        _service_rules(slug)
    rates = internal.get(settings.payment_url, "/internal/chat-rates")
    if body.chat_rate_paise is not None and not rates["chat_rate_min_paise"] <= body.chat_rate_paise <= rates["chat_rate_max_paise"]:
        raise HTTPException(400, f"Chat rate must be between ₹{rates['chat_rate_min_paise'] / 100:,.0f} and "
                                 f"₹{rates['chat_rate_max_paise'] / 100:,.0f} a minute")
    s = get_store()
    old = s.get("companion_profiles", {"user_id": user.user_id})
    first = old is None
    row = {"user_id": user.user_id, "hourly_rate_paise": body.hourly_rate_paise, "min_hours": body.min_hours,
           "max_hours": body.max_hours, "accepting": body.accepting, "city_id": body.city_id,
           "activity_slugs": set(body.activity_slugs)}
    if body.chat_rate_paise is not None:
        row["chat_rate_paise"] = body.chat_rate_paise
    if first:
        row.update({"kyc_status": "pending", "rating_sum": 0, "rating_count": 0})
        s.insert("companions_by_kyc_status", {"kyc_status": "pending", "user_id": user.user_id, "created_at": now()})
    s.insert("companion_profiles", row)
    for slug in body.activity_slugs:  # care services wait for admin approval
        if catalogue.get(slug).get("rules", {}).get("needs_admin_approval"):
            if not s.get("companion_service_approvals", {"companion_id": user.user_id, "activity_slug": slug}):
                s.insert("companion_service_approvals", {"companion_id": user.user_id, "activity_slug": slug,
                                                         "status": "pending", "updated_at": now()})
    new = s.get("companion_profiles", {"user_id": user.user_id})
    _reindex(old, new)
    return get_companion_me(user)


@app.get("/companions/me")
def get_companion_me(user: CurrentUser = Depends(_companion_app)):
    _role(user, "companion")
    s = get_store()
    c = s.get("companion_profiles", {"user_id": user.user_id})
    if not c:
        return {"exists": False, "chat_rates": internal.get(settings.payment_url, "/internal/chat-rates")}
    approvals = {r["activity_slug"]: r["status"] for r in s.select("companion_service_approvals", {"companion_id": user.user_id})}
    rates = internal.get(settings.payment_url, "/internal/chat-rates")
    return {"exists": True, **jsonable(c), "service_approvals": approvals, "chat_rates": rates,
            "bookable_services": sorted(_approved_services(user.user_id, c["activity_slugs"]))}


class Rule(BaseModel):
    weekday: int = Field(ge=0, le=6)  # 0 = Monday
    start: str
    end: str


class RulesIn(BaseModel):
    rules: list[Rule]


@app.put("/companions/me/availability")
def put_availability(body: RulesIn, user: CurrentUser = Depends(_companion_app)):
    _role(user, "companion")
    s = get_store()
    s.delete("availability_rules", {"companion_id": user.user_id})
    for r in body.rules:
        st, en = _parse_hhmm(r.start), (_parse_hhmm(r.end) if r.end != "24:00" else dt.time(23, 59))
        if _mins(en) <= _mins(st):
            raise HTTPException(400, "End time must be after start time")
        s.insert("availability_rules", {"companion_id": user.user_id, "weekday": r.weekday, "start_time": st, "end_time": en})
    return get_availability(user)


@app.get("/companions/me/availability")
def get_availability(user: CurrentUser = Depends(_companion_app)):
    s = get_store()
    rules = s.select("availability_rules", {"companion_id": user.user_id})
    exc = s.select("availability_exceptions", {"companion_id": user.user_id},
                   ranges=[("day", ">=", dt.datetime.now(TZ).date())])
    return {"rules": [{"weekday": r["weekday"], "start": r["start_time"].strftime("%H:%M"),
                       "end": "24:00" if r["end_time"] == dt.time(23, 59) else r["end_time"].strftime("%H:%M")} for r in rules],
            "exceptions": [{"day": r["day"].isoformat(), "start": r["start_time"].strftime("%H:%M"),
                            "end": r["end_time"].strftime("%H:%M"), "available": r["available"]} for r in exc]}


class ExceptionIn(BaseModel):
    day: dt.date
    start: str = "00:00"
    end: str = "24:00"
    available: bool = False


@app.post("/companions/me/availability/exceptions")
def add_exception(body: ExceptionIn, user: CurrentUser = Depends(_companion_app)):
    _role(user, "companion")
    st = _parse_hhmm(body.start)
    en = dt.time(23, 59) if body.end == "24:00" else _parse_hhmm(body.end)
    get_store().insert("availability_exceptions", {"companion_id": user.user_id, "day": body.day, "start_time": st,
                                                   "end_time": en, "available": body.available})
    return get_availability(user)


@app.delete("/companions/me/availability/exceptions/{day}/{start}")
def delete_exception(day: dt.date, start: str, user: CurrentUser = Depends(_companion_app)):
    get_store().delete("availability_exceptions", {"companion_id": user.user_id, "day": day, "start_time": _parse_hhmm(start)})
    return get_availability(user)


# ---------------- discovery ----------------

@app.get("/services")
def services():
    return [{"slug": a["slug"], "name": a["name"], "group": a["group"], "note": a.get("rules", {}).get("note"),
             "rules": a.get("rules", {})} for a in catalogue.for_app("companion")]


@app.get("/companions")
def list_companions(city_id: int, activity: str | None = None, gender: str | None = None,
                    max_rate_paise: int | None = None, user: CurrentUser = Depends(_companion_app)):
    s = get_store()
    slugs = [activity] if activity else [a["slug"] for a in catalogue.for_app("companion")]
    blocked = set(internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"])
    seen, out = set(), []
    for slug in slugs:
        for r in s.select("companions_by_city_activity", {"city_id": city_id, "activity_slug": slug}):
            uid = str(r["user_id"])
            if uid in seen or uid in blocked or uid == str(user.user_id):
                continue
            if gender and r["gender"] != gender:
                continue
            if max_rate_paise and r["hourly_rate_paise"] > max_rate_paise:
                continue
            seen.add(uid)
            c = s.get("companion_profiles", {"user_id": r["user_id"]})
            item = jsonable(r)
            item["services"] = sorted(_approved_services(r["user_id"], c["activity_slugs"])) if c else [slug]
            item.update(_availability_chips(r["user_id"]) if c and c.get("accepting") else
                        {"available_today": False, "available_weekend": False})
            out.append(item)
    out.sort(key=lambda x: (-(x["rating_avg"] or 0), x["hourly_rate_paise"]))
    return out


@app.get("/companions/{companion_id}")
def companion_detail(companion_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    s = get_store()
    c = s.get("companion_profiles", {"user_id": companion_id})
    if not c or c["kyc_status"] != "approved":
        raise HTTPException(404, "Companion not found")
    if str(companion_id) in internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"]:
        raise HTTPException(404, "Companion not found")
    p = _profile(companion_id)
    reviews = s.select("reviews_by_reviewee", {"reviewee_id": companion_id}, limit=20)
    services_ = []
    for slug in sorted(_approved_services(companion_id, c["activity_slugs"])):
        item = catalogue.get(slug)
        services_.append({"slug": slug, "name": item["name"], "note": item.get("rules", {}).get("note"),
                          "rules": item.get("rules", {})})
    chat_rate = internal.get(settings.payment_url, f"/internal/wallet/rate/{companion_id}")["rate_paise"]
    return {"profile": p, "hourly_rate_paise": c["hourly_rate_paise"], "chat_rate_paise": chat_rate, "min_hours": c["min_hours"],
            "refund_policy": refund_policy(),
            "max_hours": c["max_hours"], "accepting": c["accepting"], "services": services_,
            "rating_avg": (c["rating_sum"] / c["rating_count"]) if c["rating_count"] else None,
            "rating_count": c["rating_count"],
            "reviews": [{"rating": r["rating"], "body": r["body"], "created_at": r["created_at"].isoformat()}
                        for r in reviews if r["status"] == "published"]}


def _free_intervals(companion_id, day: dt.date) -> list[tuple[int, int]]:
    s = get_store()
    ivs = [(_mins(r["start_time"]), 1440 if r["end_time"] == dt.time(23, 59) else _mins(r["end_time"]))
           for r in s.select("availability_rules", {"companion_id": companion_id, "weekday": day.weekday()})]
    for e in s.select("availability_exceptions", {"companion_id": companion_id, "day": day}):
        a, b = _mins(e["start_time"]), 1440 if e["end_time"] == dt.time(23, 59) else _mins(e["end_time"])
        if e["available"]:
            ivs.append((a, b))
        else:
            new = []
            for x, y in ivs:
                if b <= x or a >= y:
                    new.append((x, y))
                else:
                    if x < a:
                        new.append((x, a))
                    if b < y:
                        new.append((b, y))
            ivs = new
    return ivs


def accept_by(b: dict) -> dt.datetime:
    """The companion must answer a request within BOOKING_ACCEPT_HOURS (and before it starts)."""
    return min(b["created_at"] + dt.timedelta(hours=settings.booking_accept_hours), b["starts_at"])


def _expire_if_due(b: dict) -> dict:
    """Bookings that nobody acted on in time expire, which frees their slots and returns the held money."""
    t = now()
    if b["status"] == "requested" and accept_by(b) <= t:
        try:
            out = _transition(b, {"requested"}, "expired", None,
                              f"Not accepted within {settings.booking_accept_hours} hours. The money held was returned to the wallet.")
        except HTTPException:   # another copy of the service expired it a moment ago
            return get_store().get("bookings", {"booking_id": b["booking_id"]}) or b
        payload = {"booking_id": str(b["booking_id"]), "amount_paise": b["amount_paise"]}
        _notify(b["seeker_id"], "booking_expired", payload)
        _notify(b["companion_id"], "booking_expired_companion", payload)
        return out
    if b["status"] == "accepted" and b.get("pay_by") and b["pay_by"] <= t:
        return _transition(b, {"accepted"}, "expired", None, "Not paid in time")
    return b


def _locked_blocks(companion_id, day) -> set[int]:
    s = get_store()
    taken = set()
    for lock in s.select("slot_locks", {"companion_id": companion_id, "day": day}):
        b = s.get("bookings", {"booking_id": lock["booking_id"]})
        if b:
            b = _expire_if_due(b)
        if not b or b["status"] in TERMINAL:
            s.delete("slot_locks", {"companion_id": companion_id, "day": day, "slot_start": lock["slot_start"]},
                     if_={"booking_id": lock["booking_id"]})
            continue
        taken.add(_mins(lock["slot_start"]))
    return taken


def refund_policy() -> dict:
    """The cancellation rules the cancel endpoint applies, so the booking form shows the same numbers."""
    return {"full_refund_hours": settings.cancel_full_refund_hours, "late_refund_percent": settings.late_cancel_refund_percent,
            "accept_hours": settings.booking_accept_hours}


# ---------------- saved companions (favourites) ----------------

@app.get("/favorites")
def list_favorites(user: CurrentUser = Depends(_companion_app)):
    """The companions this person saved, newest first, with what a listing card needs."""
    s, out = get_store(), []
    rows = sorted(s.select("favorites", {"user_id": user.user_id}), key=lambda x: x["created_at"], reverse=True)
    people = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(f["companion_id"]) for f in rows]}) if rows else {}
    for f in rows:
        c = s.get("companion_profiles", {"user_id": f["companion_id"]})
        p = people.get(str(f["companion_id"]))
        if not c or c.get("kyc_status") != "approved" or not p:
            continue
        out.append({"user_id": str(f["companion_id"]), "saved_at": f["created_at"].isoformat(),
                    "display_name": p["display_name"], "cover_photo": p.get("cover_photo"), "city": p.get("city"),
                    "is_verified": p.get("is_verified"), "rating_avg": c.get("rating_avg"),
                    **(_availability_chips(f["companion_id"]) if c.get("accepting") else {"available_today": False, "available_weekend": False})})
    return out


@app.put("/favorites/{companion_id}")
def add_favorite(companion_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    if user.role != "seeker":
        raise HTTPException(403, "Only people who book can save companions")
    c = get_store().get("companion_profiles", {"user_id": companion_id})
    if not c or c.get("kyc_status") != "approved":
        raise HTTPException(404, "Companion not found")
    get_store().insert("favorites", {"user_id": user.user_id, "companion_id": companion_id, "created_at": now()}, if_not_exists=True)
    return {"saved": True}


@app.delete("/favorites/{companion_id}")
def remove_favorite(companion_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    get_store().delete("favorites", {"user_id": user.user_id, "companion_id": companion_id})
    return {"saved": False}


def _free_starts(companion_id, day: dt.date) -> list[int]:
    """Start times (minutes after midnight) that can still be booked on this day."""
    earliest = dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=settings.booking_lead_hours)
    taken = _locked_blocks(companion_id, day)
    free = []
    for a, b in _free_intervals(companion_id, day):
        m = a + (-a % BLOCK)
        while m + BLOCK <= b:
            if m not in taken and _local_dt(day, m) >= earliest:
                free.append(m)
            m += BLOCK
    return sorted(set(free))


def _availability_chips(companion_id) -> dict:
    """For listing cards: free today? free this weekend (the coming Saturday and Sunday)?"""
    today = dt.datetime.now(TZ).date()
    sat = today + dt.timedelta(days=(5 - today.weekday()) % 7)
    weekend = [d for d in (sat, sat + dt.timedelta(days=1)) if d >= today] if today.weekday() != 6 else [today]
    return {"available_today": bool(_free_starts(companion_id, today)),
            "available_weekend": any(_free_starts(companion_id, d) for d in weekend)}


@app.get("/companions/{companion_id}/slots")
def slots(companion_id: uuid.UUID, day: dt.date, user: CurrentUser = Depends(_companion_app)):
    c = get_store().get("companion_profiles", {"user_id": companion_id})
    if not c or c["kyc_status"] != "approved":
        raise HTTPException(404, "Companion not found")
    free = _free_starts(companion_id, day)
    return {"day": day.isoformat(), "free_starts": [f"{m // 60:02d}:{m % 60:02d}" for m in free],
            "min_hours": c["min_hours"], "max_hours": c["max_hours"], "hourly_rate_paise": c["hourly_rate_paise"],
            "accepting": c["accepting"]}


# ---------------- bookings ----------------

def _transition(b: dict, allowed: set, to: str, actor, note: str | None, extra: dict | None = None) -> dict:
    s = get_store()
    if b["status"] not in allowed:
        raise HTTPException(409, f"This booking is {b['status']}, so that can't be done now")
    values = {"status": to, **(extra or {})}
    if not s.update("bookings", {"booking_id": b["booking_id"]}, values, if_={"status": b["status"]}):
        raise HTTPException(409, "The booking changed meanwhile. Reload and try again.")
    s.update("bookings_by_seeker", {"seeker_id": b["seeker_id"], "starts_at": b["starts_at"], "booking_id": b["booking_id"]}, {"status": to})
    s.update("bookings_by_companion", {"companion_id": b["companion_id"], "starts_at": b["starts_at"], "booking_id": b["booking_id"]}, {"status": to})
    s.insert("booking_events", {"booking_id": b["booking_id"], "event_id": time_id(), "from_status": b["status"],
                                "to_status": to, "actor_id": actor, "note": note})
    if to in TERMINAL - {"completed"}:
        _release_locks(b)
    if b["status"] == "requested" and to in ("declined", "expired", "cancelled"):
        try:  # the money held for the request goes back to the wallet
            internal.post(settings.payment_url, "/internal/wallet/release", {"ref": f"booking:{b['booking_id']}"})
        except HTTPException:
            pass
    return s.get("bookings", {"booking_id": b["booking_id"]})


def _release_locks(b: dict):
    s = get_store()
    m = _mins(b["start_time"])
    end = 1440 if b["end_time"] == dt.time(23, 59) else _mins(b["end_time"])
    while m < end:
        s.delete("slot_locks", {"companion_id": b["companion_id"], "day": b["day"], "slot_start": _to_time(m)},
                 if_={"booking_id": b["booking_id"]})
        m += BLOCK


class BookingIn(BaseModel):
    companion_id: uuid.UUID
    activity_slug: str
    day: dt.date
    start: str
    hours: int = Field(ge=1, le=12)
    place_name: str = Field(min_length=3, max_length=120)       # venue name
    place_address: str = Field(min_length=8, max_length=250)    # building / street
    place_area: str = Field(min_length=2, max_length=80)        # area / locality
    place_landmark: str = Field(default="", max_length=120)
    place_city: str = Field(min_length=2, max_length=60)
    place_pincode: str = Field(pattern=r"^[1-9][0-9]{5}$")
    place_google_id: str | None = Field(default=None, max_length=300)
    place_lat: float | None = Field(default=None, ge=6, le=38)    # India
    place_lon: float | None = Field(default=None, ge=68, le=98)
    note: str | None = Field(default=None, max_length=500)
    public_place_confirmed: bool = False
    filming_ok: bool = False


@app.post("/bookings", dependencies=[Depends(features.needs("companion_booking"))])
def create_booking(body: BookingIn, user: CurrentUser = Depends(_companion_app)):
    _role(user, "seeker")
    if not body.public_place_confirmed:
        raise HTTPException(400, "Bookings must be at a public place")
    pin = pincodes.lookup(body.place_pincode)
    if not pin:
        raise HTTPException(400, "We couldn't find that pincode. Check the 6 digits of the meeting place.")
    s = get_store()
    c = s.get("companion_profiles", {"user_id": body.companion_id})
    if not c or c["kyc_status"] != "approved" or not c["accepting"]:
        raise HTTPException(400, "This companion is not taking bookings")
    if body.activity_slug not in _approved_services(body.companion_id, c["activity_slugs"]):
        raise HTTPException(400, "This companion doesn't offer that service")
    rules = _service_rules(body.activity_slug)
    if not c["min_hours"] <= body.hours <= c["max_hours"]:
        raise HTTPException(400, f"Book between {c['min_hours']} and {c['max_hours']} hours")
    start = _mins(_parse_hhmm(body.start))
    end = start + body.hours * 60
    if end > 1440:
        raise HTTPException(400, "A booking must end the same day")
    if rules.get("latest_end") and end > _mins(dt.time.fromisoformat(rules["latest_end"])):
        raise HTTPException(400, f"This service must end by {rules['latest_end']}")
    if rules.get("needs_filming_consent") and not body.filming_ok:
        raise HTTPException(400, "Agree to filming for a Reels or YouTube booking")
    starts_at, ends_at = _local_dt(body.day, start), _local_dt(body.day, end)
    if starts_at < now() + dt.timedelta(hours=settings.booking_lead_hours):
        raise HTTPException(400, f"Book at least {settings.booking_lead_hours} hours ahead")
    if starts_at > now() + dt.timedelta(days=settings.booking_max_days_ahead):
        raise HTTPException(400, f"Book at most {settings.booking_max_days_ahead} days ahead")
    if str(body.companion_id) in internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"]:
        raise HTTPException(404, "Companion not found")
    ivs = _free_intervals(body.companion_id, body.day)
    if not any(a <= start and end <= b for a, b in ivs):
        raise HTTPException(409, "The companion isn't available for that whole time")

    booking_id = new_id()
    locks = [{"companion_id": body.companion_id, "day": body.day, "slot_start": _to_time(m), "booking_id": booking_id}
             for m in range(start, end, BLOCK)]
    if not s.insert_all_if_not_exists("slot_locks", locks):
        _locked_blocks(body.companion_id, body.day)  # frees locks of expired bookings
        if not s.insert_all_if_not_exists("slot_locks", locks):
            raise HTTPException(409, "Someone just booked part of that time. Pick another slot.")
    amount = c["hourly_rate_paise"] * body.hours
    try:
        # the wallet must have the whole amount (rate x hours) before the request goes
        w = internal.get(settings.payment_url, f"/internal/wallet/{user.user_id}")
        if w["available_paise"] < amount:
            short = amount - w["available_paise"]
            raise HTTPException(402, f"This booking costs ₹{amount / 100:,.0f} ({body.hours} hour{'s' if body.hours > 1 else ''} × "
                                     f"₹{c['hourly_rate_paise'] / 100:,.0f}). Your wallet has ₹{w['available_paise'] / 100:,.0f} available, "
                                     f"so please recharge at least ₹{short / 100:,.0f}.")
        # counts towards the daily request limit (the plan's, or FREE_REQUESTS_PER_DAY without one)
        internal.post(settings.payment_url, f"/internal/membership/{user.user_id}/use-request")
        # set the money aside until the companion answers
        internal.post(settings.payment_url, f"/internal/wallet/{user.user_id}/hold",
                      {"ref": f"booking:{booking_id}", "amount_paise": amount, "note": "Booking request"})
    except HTTPException:
        for lk in locks:
            s.delete("slot_locks", {k: lk[k] for k in ("companion_id", "day", "slot_start")})
        raise
    commission = round(amount * settings.commission_percent / 100)
    t = now()
    row = {"booking_id": booking_id, "seeker_id": user.user_id, "companion_id": body.companion_id,
           "activity_slug": body.activity_slug, "day": body.day, "start_time": _to_time(start),
           "end_time": _to_time(end), "starts_at": starts_at, "ends_at": ends_at,
           "place_name": mask_contacts(body.place_name)[0], "place_lat": body.place_lat, "place_lon": body.place_lon,
           "place_address": mask_contacts(body.place_address)[0], "place_area": mask_contacts(body.place_area)[0],
           "place_landmark": mask_contacts(body.place_landmark)[0] or None, "place_city": body.place_city.strip(),
           "place_pincode": body.place_pincode, "place_state": pin["state"], "place_district": pin["district"],
           "place_google_id": body.place_google_id,
           "status": "requested", "rate_paise": c["hourly_rate_paise"], "amount_paise": amount,
           "commission_paise": commission, "created_at": t,
           "note": mask_contacts(body.note)[0] if body.note else None, "filming_ok_seeker": body.filming_ok}
    s.insert("bookings", row)
    s.insert("bookings_by_seeker", {"seeker_id": user.user_id, "starts_at": starts_at, "booking_id": booking_id,
                                    "companion_id": body.companion_id, "status": "requested", "amount_paise": amount})
    s.insert("bookings_by_companion", {"companion_id": body.companion_id, "starts_at": starts_at, "booking_id": booking_id,
                                       "seeker_id": user.user_id, "status": "requested", "amount_paise": amount})
    s.insert("booking_events", {"booking_id": booking_id, "event_id": time_id(), "from_status": None,
                                "to_status": "requested", "actor_id": user.user_id, "note": None})
    names = internal.post(settings.profile_url, "/internal/profiles/batch",
                          {"ids": [str(user.user_id), str(body.companion_id)]})
    internal.post(settings.chat_url, "/internal/conversations/booking", {
        "booking_id": str(booking_id),
        "members": [{"user_id": str(user.user_id), "name": names.get(str(user.user_id), {}).get("display_name", "")},
                    {"user_id": str(body.companion_id), "name": names.get(str(body.companion_id), {}).get("display_name", "")}]})
    _notify(body.companion_id, "booking_requested", {"booking_id": str(booking_id)})
    _notify(user.user_id, "booking_request_sent", {"booking_id": str(booking_id), "amount_paise": amount})
    return _booking_out(s.get("bookings", {"booking_id": booking_id}), user)


def _mine(booking_id: uuid.UUID, user: CurrentUser) -> dict:
    b = get_store().get("bookings", {"booking_id": booking_id})
    if not b or user.user_id not in (b["seeker_id"], b["companion_id"]):
        raise HTTPException(404, "Booking not found")
    return _expire_if_due(b)


def _booking_out(b: dict, user: CurrentUser | None) -> dict:
    out = jsonable(b)
    item = catalogue.get(b["activity_slug"]) or {}
    out["activity_name"] = item.get("name", b["activity_slug"])
    out["service_note"] = item.get("rules", {}).get("note")
    out["payout_paise"] = b["amount_paise"] - (b["commission_paise"] or 0)
    if b["status"] == "requested":
        out["accept_by"] = accept_by(b).isoformat()
    if user:
        out["my_role"] = "seeker" if user.user_id == b["seeker_id"] else "companion"
        other = b["companion_id"] if out["my_role"] == "seeker" else b["seeker_id"]
        out["other"] = _profile(other)
    conv = internal.get(settings.chat_url, f"/internal/conversations/by-ref/{b['booking_id']}", ok_404=True)
    out["conversation_id"] = conv and conv["conversation_id"]
    return out


@app.get("/bookings")
def my_bookings(user: CurrentUser = Depends(_companion_app)):
    s = get_store()
    if user.role == "companion":
        rows = s.select("bookings_by_companion", {"companion_id": user.user_id}, limit=200)
    else:
        rows = s.select("bookings_by_seeker", {"seeker_id": user.user_id}, limit=200)
    out = []
    for r in rows:
        b = s.get("bookings", {"booking_id": r["booking_id"]})
        if b:
            out.append(_booking_out(_expire_if_due(b), user))
    return out


@app.get("/bookings/{booking_id}")
def booking_detail(booking_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    out = _booking_out(b, user)
    out["events"] = [{**jsonable(e), "at": dt.datetime.fromtimestamp((e["event_id"].time - 0x01B21DD213814000) / 1e7, dt.timezone.utc).isoformat()}
                     for e in get_store().select("booking_events", {"booking_id": booking_id})]
    out["events"].sort(key=lambda e: e["at"])
    out["payment"] = internal.get(settings.payment_url, f"/internal/payments/{booking_id}", ok_404=True)
    return out


class AcceptIn(BaseModel):
    filming_ok: bool = False


@app.post("/bookings/{booking_id}/accept")
def accept(booking_id: uuid.UUID, body: AcceptIn = AcceptIn(), user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    if user.user_id != b["companion_id"]:
        raise HTTPException(403, "Only the companion can accept")
    rules = _service_rules(b["activity_slug"])
    if rules.get("needs_filming_consent") and not body.filming_ok:
        raise HTTPException(400, "Agree to filming to accept a Reels or YouTube booking")
    pay_by = min(now() + dt.timedelta(minutes=settings.payment_window_minutes), b["starts_at"])
    b = _transition(b, {"requested"}, "accepted", user.user_id, None,
                    {"pay_by": pay_by, "filming_ok_companion": body.filming_ok or None})
    try:  # the amount was held in the wallet when the request was sent: charge it now, the booking is paid
        internal.post(settings.payment_url, "/internal/payments/wallet",
                      {"booking_id": str(booking_id), "amount_paise": b["amount_paise"]})
        b = get_store().get("bookings", {"booking_id": booking_id})   # /internal/bookings/{id}/paid already told both of them
        return _booking_out(b, user)
    except HTTPException as e:
        if e.status_code not in (404, 409):
            raise
    # older requests sent before the wallet: the person pays online now
    internal.post(settings.payment_url, "/internal/payments", {
        "booking_id": str(booking_id), "seeker_id": str(b["seeker_id"]), "companion_id": str(b["companion_id"]),
        "amount_paise": b["amount_paise"], "commission_paise": b["commission_paise"] or 0})
    _notify(b["seeker_id"], "booking_accepted", {"booking_id": str(booking_id), "pay_by": pay_by.isoformat()})
    return _booking_out(b, user)


class ReasonIn(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


@app.post("/bookings/{booking_id}/decline")
def decline(booking_id: uuid.UUID, body: ReasonIn = ReasonIn(), user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    if user.user_id != b["companion_id"]:
        raise HTTPException(403, "Only the companion can decline")
    b = _transition(b, {"requested"}, "declined", user.user_id, body.reason)
    _notify(b["seeker_id"], "booking_declined", {"booking_id": str(booking_id)})
    return _booking_out(b, user)


@app.post("/bookings/{booking_id}/cancel")
def cancel(booking_id: uuid.UUID, body: ReasonIn = ReasonIn(), user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    was = b["status"]
    b = _transition(b, {"requested", "accepted", "paid"}, "cancelled", user.user_id, body.reason,
                    {"cancelled_by": user.user_id, "cancel_reason": body.reason})
    refund_paise = 0
    if was == "paid":
        hours_left = (b["starts_at"] - now()).total_seconds() / 3600
        if user.user_id == b["companion_id"] or hours_left >= settings.cancel_full_refund_hours:
            refund_paise = b["amount_paise"]
        else:
            refund_paise = b["amount_paise"] * settings.late_cancel_refund_percent // 100
        internal.post(settings.payment_url, "/internal/refunds", {
            "booking_id": str(booking_id), "amount_paise": refund_paise,
            "reason": "cancelled by companion" if user.user_id == b["companion_id"] else "cancelled by seeker"})
        if refund_paise < b["amount_paise"]:  # the companion keeps the rest for a late cancel
            internal.post(settings.payment_url, "/internal/payouts/schedule", {
                "booking_id": str(booking_id), "companion_id": str(b["companion_id"]),
                "amount_paise": _payout_for(b, b["amount_paise"] - refund_paise),
                "release_after": (now() + dt.timedelta(hours=settings.payout_hold_hours)).isoformat()})
    other = b["companion_id"] if user.user_id == b["seeker_id"] else b["seeker_id"]
    _notify(other, "booking_cancelled", {"booking_id": str(booking_id)})
    if refund_paise:   # the person who paid always hears how much came back
        _notify(b["seeker_id"], "booking_refunded", {"booking_id": str(booking_id), "amount_paise": refund_paise})
    out = _booking_out(b, user)
    out["refund_paise"] = refund_paise
    return out


class CheckinIn(BaseModel):
    kind: str  # 'start' | 'end' | 'sos'
    lat: float | None = None
    lon: float | None = None
    note: str | None = Field(default=None, max_length=300)


@app.post("/bookings/{booking_id}/checkin")
def checkin(booking_id: uuid.UUID, body: CheckinIn, user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    s, t = get_store(), now()
    if body.kind not in ("start", "end", "sos"):
        raise HTTPException(400, "Kind must be start, end or sos")
    s.insert("booking_checkins", {"booking_id": booking_id, "created_at": t, "checkin_id": new_id(),
                                  "user_id": user.user_id, "kind": body.kind, "lat": body.lat, "lon": body.lon})
    if body.kind == "sos":
        other = b["companion_id"] if user.user_id == b["seeker_id"] else b["seeker_id"]
        internal.post(settings.profile_url, "/internal/reports", {
            "reporter_id": str(user.user_id), "reported_id": str(other), "context_type": "booking",
            "context_id": str(booking_id), "reason": "sos",
            "details": f"SOS during booking at {b['place_name']}. {body.note or ''} lat={body.lat} lon={body.lon}"})
        return {"sos": "recorded", "call": "Call 112 now if you are in danger. Women's helpline: 181.",
                "booking": _booking_out(b, user)}
    if body.kind == "start":
        if t < b["starts_at"] - dt.timedelta(minutes=30):
            raise HTTPException(400, "You can check in from 30 minutes before the start")
        b = _transition(b, {"paid"}, "in_progress", user.user_id, "started")
    else:
        b = _transition(b, {"in_progress"}, "completed", user.user_id, "ended")
        internal.post(settings.payment_url, "/internal/payouts/schedule", {
            "booking_id": str(booking_id), "companion_id": str(b["companion_id"]),
            "amount_paise": b["amount_paise"] - (b["commission_paise"] or 0),
            "release_after": (max(t, b["ends_at"]) + dt.timedelta(hours=settings.payout_hold_hours)).isoformat()})
        _notify(b["seeker_id"], "booking_completed", {"booking_id": str(booking_id)})
        _notify(b["companion_id"], "booking_completed", {"booking_id": str(booking_id)})
    return _booking_out(b, user)


@app.get("/bookings/{booking_id}/share-text")
def share_text(booking_id: uuid.UUID, user: CurrentUser = Depends(_companion_app)):
    """Text the person can send a friend themselves (no SMS service needed)."""
    b = _mine(booking_id, user)
    other = _profile(b["companion_id"] if user.user_id == b["seeker_id"] else b["seeker_id"]) or {}
    item = catalogue.get(b["activity_slug"]) or {}
    local = b["starts_at"].astimezone(TZ)
    return {"text": f"I'm meeting {other.get('display_name', 'someone')} for {item.get('name', b['activity_slug'])} "
                    f"at {b['place_name']} on {local.strftime('%a %d %b, %I:%M %p')} until "
                    f"{b['ends_at'].astimezone(TZ).strftime('%I:%M %p')}. Booking {str(booking_id)[:8]}."}


@app.post("/bookings/{booking_id}/dispute")
def dispute(booking_id: uuid.UUID, body: ReasonIn, user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    if b["status"] == "completed" and now() > b["ends_at"] + dt.timedelta(hours=settings.payout_hold_hours):
        raise HTTPException(400, "Disputes are open until the payout is released")
    if b["status"] == "paid" and now() < b["starts_at"] + dt.timedelta(minutes=30):
        raise HTTPException(400, "You can report a no-show 30 minutes after the start")
    b = _transition(b, {"paid", "in_progress", "completed"}, "disputed", user.user_id, body.reason)
    get_store().insert("open_disputes", {"status": "open", "booking_id": booking_id, "reason": body.reason,
                                         "opened_by": user.user_id, "created_at": now()})
    internal.post(settings.payment_url, "/internal/payouts/hold", {"booking_id": str(booking_id)})
    return _booking_out(b, user)


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    body: str | None = Field(default=None, max_length=1000)


@app.post("/bookings/{booking_id}/review")
def review(booking_id: uuid.UUID, body: ReviewIn, user: CurrentUser = Depends(_companion_app)):
    b = _mine(booking_id, user)
    if b["status"] != "completed":
        raise HTTPException(400, "Reviews open after a completed booking")
    s, rid, t = get_store(), new_id(), now()
    reviewee = b["companion_id"] if user.user_id == b["seeker_id"] else b["seeker_id"]
    if not s.insert("reviews_by_booking", {"booking_id": booking_id, "reviewer_id": user.user_id, "review_id": rid,
                                           "reviewee_id": reviewee, "rating": body.rating}, if_not_exists=True):
        raise HTTPException(409, "You've already reviewed this booking")
    text = mask_contacts(body.body)[0] if body.body else None
    s.insert("reviews_by_reviewee", {"reviewee_id": reviewee, "created_at": t, "review_id": rid, "booking_id": booking_id,
                                     "reviewer_id": user.user_id, "rating": body.rating, "body": text, "status": "published"})
    if reviewee == b["companion_id"]:
        for _ in range(5):  # optimistic update on the rating totals
            c = s.get("companion_profiles", {"user_id": reviewee})
            if s.update("companion_profiles", {"user_id": reviewee},
                        {"rating_sum": (c["rating_sum"] or 0) + body.rating, "rating_count": (c["rating_count"] or 0) + 1},
                        if_={"rating_count": c["rating_count"]}):
                _reindex(c, s.get("companion_profiles", {"user_id": reviewee}))
                break
    return {"review_id": str(rid)}


# ---------------- admin ----------------

@app.get("/admin/companions")
def admin_companions(status: str = "pending", admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for r in s.select("companions_by_kyc_status", {"kyc_status": status}):
        c = s.get("companion_profiles", {"user_id": r["user_id"]})
        approvals = {a["activity_slug"]: a["status"] for a in s.select("companion_service_approvals", {"companion_id": r["user_id"]})}
        out.append({"user_id": str(r["user_id"]), "applied_at": r["created_at"].isoformat(),
                    "profile": _profile(r["user_id"]), "companion": jsonable(c), "service_approvals": approvals})
    return out


@app.get("/admin/service-approvals")
def admin_service_approvals(admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for r in s.select("companions_by_kyc_status", {"kyc_status": "approved"}):
        for a in s.select("companion_service_approvals", {"companion_id": r["user_id"]}):
            if a["status"] == "pending":
                out.append({"companion_id": str(r["user_id"]), "activity_slug": a["activity_slug"],
                            "profile": _profile(r["user_id"])})
    return out


class ApproveIn(BaseModel):
    approve: bool


@app.post("/admin/companions/{companion_id}/kyc")
def admin_kyc(companion_id: uuid.UUID, body: ApproveIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "companion.kyc", "user", companion_id, body.model_dump())
    s = get_store()
    c = s.get("companion_profiles", {"user_id": companion_id})
    if not c:
        raise HTTPException(404, "Not found")
    p = _profile(companion_id) or {}
    if body.approve and not p.get("is_verified"):
        raise HTTPException(400, "Approve their selfie verification first")
    status = "approved" if body.approve else "rejected"
    s.delete("companions_by_kyc_status", {"kyc_status": c["kyc_status"], "user_id": companion_id})
    s.insert("companions_by_kyc_status", {"kyc_status": status, "user_id": companion_id, "created_at": now()})
    s.update("companion_profiles", {"user_id": companion_id}, {"kyc_status": status})
    _reindex(c, s.get("companion_profiles", {"user_id": companion_id}))
    _notify(companion_id, "companion_" + status, {})
    return {"kyc_status": status}


@app.post("/admin/companions/{companion_id}/services/{slug}")
def admin_service(companion_id: uuid.UUID, slug: str, body: ApproveIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "companion.service", "user", companion_id, {"service": slug, **body.model_dump()})
    s = get_store()
    s.insert("companion_service_approvals", {"companion_id": companion_id, "activity_slug": slug,
                                             "status": "approved" if body.approve else "rejected", "updated_at": now()})
    c = s.get("companion_profiles", {"user_id": companion_id})
    _reindex(c, c)
    return {"ok": True}


@app.get("/admin/disputes")
def admin_disputes(admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for d in s.select("open_disputes", {"status": "open"}):
        b = s.get("bookings", {"booking_id": d["booking_id"]})
        out.append({**jsonable(d), "booking": _booking_out(b, None) if b else None})
    return out


class ResolveIn(BaseModel):
    refund_percent: int = Field(ge=0, le=100)  # 0 = pay the companion in full, 100 = full refund
    note: str | None = None


@app.post("/admin/disputes/{booking_id}/resolve")
def resolve_dispute(booking_id: uuid.UUID, body: ResolveIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "dispute.resolve", "booking", booking_id, body.model_dump())
    s = get_store()
    b = s.get("bookings", {"booking_id": booking_id})
    if not b or b["status"] != "disputed":
        raise HTTPException(404, "No open dispute for this booking")
    refund = b["amount_paise"] * body.refund_percent // 100
    payout = _payout_for(b, b["amount_paise"] - refund)
    internal.post(settings.payment_url, "/internal/payouts/settle", {
        "booking_id": str(booking_id), "companion_id": str(b["companion_id"]),
        "payout_paise": payout, "refund_paise": refund, "reason": body.note or "dispute"})
    b = _transition(b, {"disputed"}, "completed", admin.user_id, f"Dispute resolved, refund {body.refund_percent}%")
    s.delete("open_disputes", {"status": "open", "booking_id": booking_id})
    s.insert("open_disputes", {"status": "resolved", "booking_id": booking_id, "reason": body.note,
                               "opened_by": admin.user_id, "created_at": now()})
    return {"refund_paise": refund, "payout_paise": payout}


# ---------------- internal ----------------

@app.post("/internal/site-setup", dependencies=[Depends(require_internal)])
def internal_site_setup():
    """A new website (Admin → Websites): its database gets the built-in services."""
    _tasks.seed_services()
    return {"ok": True}


OPEN_STATUSES = {"requested", "accepted", "paid", "in_progress", "disputed"}


@app.get("/internal/account/{user_id}/open-bookings", dependencies=[Depends(require_internal)])
def internal_open_bookings(user_id: uuid.UUID):
    """Bookings that must finish (or be cancelled) before the account can be deleted."""
    s, n = get_store(), 0
    for table, col in (("bookings_by_seeker", "seeker_id"), ("bookings_by_companion", "companion_id")):
        for r in s.select(table, {col: user_id}, limit=1000):
            b = s.get("bookings", {"booking_id": r["booking_id"]})
            if b and _expire_if_due(b)["status"] in OPEN_STATUSES:
                n += 1
    return {"open": n + _tasks.open_tasks_for(user_id)}


@app.post("/internal/account/{user_id}/erase", dependencies=[Depends(require_internal)])
def internal_erase_account(user_id: uuid.UUID):
    """An admin deleted the account for good: remove the people they booked for, with their phones and health notes,
    and the times they can work."""
    _tasks.erase_people(user_id)
    _tasks.worktime.clear(user_id)
    return {"ok": True}


@app.post("/internal/account/{user_id}/close", dependencies=[Depends(require_internal)])
def internal_close_account(user_id: uuid.UUID):
    """Account deletion: take a companion off every list and remove saved-companion entries."""
    s = get_store()
    if s.get("helper_profiles", {"user_id": user_id}):   # a helper: off the job board
        s.update("helper_profiles", {"user_id": user_id}, {"status": "paused"})
    c = s.get("companion_profiles", {"user_id": user_id})
    if c:
        _reindex(c, None)
        s.update("companion_profiles", {"user_id": user_id}, {"accepting": False})
    for f in s.select("favorites", {"user_id": user_id}):
        s.delete("favorites", {"user_id": user_id, "companion_id": f["companion_id"]})
    for f in s.scan("favorites", limit=100000):
        if f["companion_id"] == user_id:
            s.delete("favorites", {"user_id": f["user_id"], "companion_id": user_id})
    return {"closed": True}


@app.get("/internal/bookings/by-user/{user_id}", dependencies=[Depends(require_internal)])
def internal_bookings_of(user_id: uuid.UUID, role: str = "seeker"):
    """For the transaction history: a person's bookings with the other person's name."""
    s = get_store()
    rows = s.select("bookings_by_companion" if role == "companion" else "bookings_by_seeker",
                    {"companion_id" if role == "companion" else "seeker_id": user_id}, limit=500)
    out, others = [], set()
    for r in rows:
        b = s.get("bookings", {"booking_id": r["booking_id"]})
        if not b:
            continue
        other = b["seeker_id"] if role == "companion" else b["companion_id"]
        others.add(str(other))
        out.append({"booking_id": str(b["booking_id"]), "status": b["status"], "starts_at": b["starts_at"].isoformat(),
                    "activity_name": (catalogue.get(b["activity_slug"]) or {}).get("name", b["activity_slug"]),
                    "other_id": str(other), "amount_paise": b["amount_paise"],
                    "payout_paise": b["amount_paise"] - (b["commission_paise"] or 0)})
    names = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": sorted(others)}) if others else {}
    for o in out:
        o["other_name"] = (names.get(o["other_id"]) or {}).get("display_name", "")
    return out


@app.get("/internal/bookings/{booking_id}", dependencies=[Depends(require_internal)])
def internal_booking(booking_id: uuid.UUID):
    b = get_store().get("bookings", {"booking_id": booking_id})
    if not b:
        t = get_store().get("tasks", {"task_id": booking_id})
        if t:   # a helper task's chat is free while the task is live (status as the chat service knows it)
            live = t["status"] in ("assigned", "in_progress", "done", "disputed", "open")
            return {"booking_id": str(booking_id), "kind": "task", "status": "paid" if live else t["status"]}
        raise HTTPException(404, "No booking")
    return jsonable(_expire_if_due(b))


@app.post("/internal/bookings/{booking_id}/paid", dependencies=[Depends(require_internal)])
def internal_paid(booking_id: uuid.UUID):
    s = get_store()
    b = s.get("bookings", {"booking_id": booking_id})
    if not b:
        raise HTTPException(404, "No booking")
    if b["status"] != "accepted":
        return {"ok": False, "status": b["status"]}
    b = _transition(b, {"accepted"}, "paid", None, "payment confirmed")
    _notify(b["seeker_id"], "booking_paid", {"booking_id": str(booking_id)})
    _notify(b["companion_id"], "booking_paid", {"booking_id": str(booking_id)})
    return {"ok": True, "status": "paid"}


# ---------------- admin: every booking ----------------
# Reads profiles straight from the shared store so the list loads in one go.

def _names(s, ids) -> dict:
    out = {}
    for i in {i for i in ids if i}:
        p = s.get("profiles", {"user_id": i}) or {}
        u = s.get("users", {"user_id": i}) or {}
        out[i] = {"user_id": str(i), "display_name": p.get("display_name") or "", "email": u.get("email") or ""}
    return out


class BookingSearch(BaseModel):
    status: str = ""
    user_id: uuid.UUID | None = None
    q: str = Field("", max_length=120)
    days: int = Field(0, ge=0, le=3650)
    limit: int = Field(500, ge=1, le=2000)


@app.post("/admin/bookings/search")
def admin_bookings(body: BookingSearch, admin: CurrentUser = Depends(require_admin)):
    """Every booking, newest first. Filter by status, by one person (as seeker or companion),
    by a name or email, or by how many days back it was made."""
    status, user_id, q, days, limit = body.status, body.user_id, body.q, body.days, body.limit
    s = get_store()
    if user_id:
        rows = [s.get("bookings", {"booking_id": r["booking_id"]})
                for t, col in (("bookings_by_seeker", "seeker_id"), ("bookings_by_companion", "companion_id"))
                for r in s.select(t, {col: user_id}, limit=2000)]
        rows = [b for b in rows if b]
    else:
        rows = s.scan("bookings", limit=50000)
    if status:
        rows = [b for b in rows if b.get("status") == status]
    if days:
        since = now() - dt.timedelta(days=days)
        rows = [b for b in rows if b.get("created_at") and b["created_at"] >= since]
    names = _names(s, [b["seeker_id"] for b in rows] + [b["companion_id"] for b in rows])
    out = []
    for b in rows:
        row = jsonable(b)
        row["activity_name"] = (catalogue.get(b["activity_slug"]) or {}).get("name", b["activity_slug"])
        row["seeker"] = names.get(b["seeker_id"])
        row["companion"] = names.get(b["companion_id"])
        out.append(row)
    if q.strip():
        k = q.strip().lower()
        out = [r for r in out if any(k in (x or {}).get(f, "").lower()
                                     for x in (r["seeker"], r["companion"]) for f in ("display_name", "email"))]
    out.sort(key=lambda r: r.get("created_at") or "", reverse=True)
    counted = [r for r in out if r["status"] in ("paid", "in_progress", "completed")]
    return {
        "total": len(out),
        "booked_value_paise": sum(r.get("amount_paise") or 0 for r in counted),
        "commission_paise": sum(r.get("commission_paise") or 0 for r in counted),
        "bookings": out[:max(1, min(limit, 2000))],
        "statuses": ["requested", "accepted", "paid", "in_progress", "completed", "declined",
                     "expired", "cancelled", "no_show", "disputed"],
    }


@app.get("/admin/bookings/{booking_id}")
def admin_booking(booking_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    b = s.get("bookings", {"booking_id": booking_id})
    if not b:
        raise HTTPException(404, "No such booking")
    out = _booking_out(b, None)
    names = _names(s, [b["seeker_id"], b["companion_id"]])
    out["seeker"], out["companion"] = names.get(b["seeker_id"]), names.get(b["companion_id"])
    out["history"] = [jsonable(e) for e in s.select("booking_events", {"booking_id": booking_id})]
    out["payment"] = internal.get(settings.payment_url, f"/internal/payments/{booking_id}", ok_404=True)
    return out
