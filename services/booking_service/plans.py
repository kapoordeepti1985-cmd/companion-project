"""Regular visits: the same helper on the same weekdays, at the price agreed when the plan was made.

The customer asks, the helper accepts once, and from then on the visits of the next PLAN_DAYS days are always in both
calendars as ordinary bookings (each with its own start code, report and confirmation). The customer pays the helper
after each visit; there is no monthly bill, so new plans can be made only while online payment is off.
Either side can end a plan; the customer can pause it, or cancel one visit like any booking. A plan pauses by itself
when the helper can no longer do the service (approval, care clearance or a background check ran out)."""
from __future__ import annotations

import datetime as dt
import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from common import crypto, features, pincodes
from common.config import settings
from common.security import CurrentUser
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import new_id, now

from . import hours as worktime
from . import tasks as T
from .clock import today

router = APIRouter()
log = logging.getLogger("plans")
PLAN_DAYS, MAX_PLANS = 14, 5
OPEN = ("asked", "active", "paused")
needs = [Depends(features.needs("visit_plans")), Depends(features.needs("task_booking"))]


class PlanIn(BaseModel):
    service_slug: str = Field(max_length=40)
    helper_id: uuid.UUID
    person_id: uuid.UUID | None = None
    weekdays: list[int] = Field(min_length=1, max_length=7)   # 0 Monday to 6 Sunday
    start: str = Field(max_length=5)
    hours: int = Field(1, ge=1, le=12)
    starts_on: dt.date
    details: str = Field("", max_length=1000)
    address: str = Field(min_length=5, max_length=300)
    area: str = Field("", max_length=120)
    landmark: str = Field("", max_length=120)
    pincode: str = Field(pattern=r"^\d{6}$")
    photos_ok: bool = False
    unit_price_paise: int | None = Field(None, ge=0)


def _of(user_id) -> list[dict]:
    s = get_store()
    rows = (s.get("care_plans", {"plan_id": r["plan_id"]}) for r in s.select("care_plans_by_user", {"user_id": user_id}))
    return [p for p in rows if p]


def open_plans(user_id) -> int:
    return sum(p["status"] in OPEN for p in _of(user_id))


def _out(p: dict, user: CurrentUser) -> dict:
    s, mine = get_store(), user.user_id == p["customer_id"]
    names = T._names([p["customer_id"], p["helper_id"]])
    coming = [t for t in _visits(p) if t["status"] in ("open", "assigned")]
    out = {"plan_id": str(p["plan_id"]), "service_slug": p["service_slug"], "service_name": p["service_name"], "status": p["status"],
           "weekdays": sorted(int(d) for d in p["weekdays"]), "start": p["start_time"].strftime("%H:%M"), "hours": p.get("hours"),
           "starts_on": p["starts_on"].isoformat(), "area": p.get("area"), "city": p.get("city"), "pincode": p["pincode"],
           "details": p.get("details"), "visit_paise": p["visit_paise"], "respond_by": T._iso(p.get("respond_by")),
           "helper_name": T._first_name(names.get(str(p["helper_id"]))),
           "customer_name": T._first_name(names.get(str(p["customer_id"]))),
           "next": [{"task_id": str(t["task_id"]), "starts_at": t["starts_at"].isoformat()} for t in coming[:3]]}
    if mine and p.get("person_id"):
        who = s.get("care_people", {"customer_id": p["customer_id"], "person_id": p["person_id"]})
        out["person_name"] = T._person_out(who)["name"] if who else None
    return out


def _task_id(p: dict, day: dt.date) -> uuid.UUID:
    # made from the plan and the day, so two copies of the service can never make the same visit twice
    return uuid.uuid5(p["plan_id"], f"{day.isoformat()}:{p.get('round') or 0}")


def _visits(p: dict) -> list[dict]:
    """This plan's visits from yesterday to PLAN_DAYS ahead."""
    s = get_store()
    rows = (s.get("tasks", {"task_id": _task_id(p, today() + dt.timedelta(days=i))}) for i in range(-1, PLAN_DAYS + 1))
    return [t for t in rows if t]


def _plan(plan_id, user: CurrentUser, side: str) -> dict:
    p = get_store().get("care_plans", {"plan_id": plan_id})
    ok = p and ((side != "helper" and p["customer_id"] == user.user_id) or (side != "customer" and p["helper_id"] == user.user_id))
    if not ok:
        raise HTTPException(404, "Plan not found")
    return p


def _set(p: dict, allowed: tuple, to: str, extra: dict | None = None) -> dict:
    s = get_store()
    if p["status"] not in allowed or not s.update("care_plans", {"plan_id": p["plan_id"]}, {
            "status": to, "updated_at": now(), **(extra or {})}, if_={"status": p["status"]}):
        raise HTTPException(409, "This plan just changed. Please reload.")
    return s.get("care_plans", {"plan_id": p["plan_id"]})


@router.get("/tasks/plans")
def my_plans(user: CurrentUser = Depends(T._companion_app)):
    rows = sorted(_of(user.user_id), key=lambda p: p["created_at"], reverse=True)
    return [_out(p, user) for p in rows if p["status"] in OPEN or p["updated_at"] > now() - dt.timedelta(days=30)]


@router.post("/tasks/plans", dependencies=needs)
def ask(body: PlanIn, user: CurrentUser = Depends(T._customer)):
    item, s = T._service(body.service_slug), get_store()
    if features.on("online_payment"):
        raise HTTPException(409, "Regular visits can't be paid online yet. Please book each visit.")
    if item.get("for_business"):
        raise HTTPException(400, "Regular visits are for household services")
    if any(not 0 <= d <= 6 for d in body.weekdays):
        raise HTTPException(400, "Pick days of the week")
    if not today() <= body.starts_on <= today() + dt.timedelta(days=settings.booking_max_days_ahead):
        raise HTTPException(400, f"Start within the next {settings.booking_max_days_ahead} days")
    if open_plans(user.user_id) >= MAX_PLANS:
        raise HTTPException(400, f"You can have up to {MAX_PLANS} regular visit plans")
    if not T._phone(user.user_id):
        raise HTTPException(400, "Add your phone number so the helper can reach you")
    first = T._local(body.starts_on, body.start)
    if body.person_id:
        T._person(user.user_id, body.person_id)
    item, pin = T._pick(item, body.helper_id, body.pincode, user.user_id)
    if body.unit_price_paise is not None and body.unit_price_paise != item["price_paise"]:
        raise HTTPException(409, f"The price just changed to ₹{item['price_paise'] / 100:,.0f}. Please check it and ask again.")
    hours = body.hours if item["price_type"] == "hourly" else 0
    amount, _ = T.price(item, hours, 1)
    days = [body.starts_on + dt.timedelta(days=(d - body.starts_on.weekday()) % 7) for d in sorted(set(body.weekdays))]
    for day in days:   # their normal week; a day off now and then only makes that one visit a request
        if not worktime.free(body.helper_id, T._local(day, body.start), T._minutes({"hours": hours}, item), week_only=True):
            raise HTTPException(409, "This helper isn't free at that time every week. "
                                     f"{worktime.words(body.helper_id, day, week_only=True)} Please pick another day or time.")
    t, plan_id = now(), new_id()
    row = {"plan_id": plan_id, "customer_id": user.user_id, "helper_id": body.helper_id, "person_id": body.person_id,
           "service_slug": item["slug"], "service_name": item["name"], "weekdays": {str(d) for d in body.weekdays},
           "start_time": first.astimezone(T.TZ).time().replace(tzinfo=None), "hours": hours or None, "starts_on": body.starts_on,
           "details": mask_contacts(body.details)[0] or None,
           "place": T._seal({"address": body.address.strip(), "landmark": body.landmark.strip()}), "area": body.area.strip() or None,
           "pincode": body.pincode, "city": pin.get("district") or pin.get("city"), "state": pin["state"],
           "price_type": item["price_type"], "unit_price_paise": item["price_paise"], "visit_paise": amount,
           "photos_ok": body.photos_ok and features.on("visit_photos"), "status": "asked", "round": 0,
           "respond_by": t + dt.timedelta(hours=settings.booking_accept_hours), "created_at": t, "updated_at": t}
    s.insert("care_plans", row)
    for uid in (user.user_id, body.helper_id):
        s.insert("care_plans_by_user", {"user_id": uid, "plan_id": plan_id})
    T._notify(body.helper_id, "plan_request", {"title": item["name"], "amount_paise": amount, "hours": settings.booking_accept_hours, "to": "plans"})
    return _out(row, user)


@router.post("/tasks/plans/{plan_id}/accept", dependencies=needs)
def accept(plan_id: uuid.UUID, user: CurrentUser = Depends(T._helper_app)):
    p = _plan(plan_id, user, "helper")
    if p["status"] == "asked" and p["respond_by"] < now():
        raise HTTPException(409, "The time to accept this request is over")
    if not _able(p):
        raise HTTPException(403, "You need an approved profile, and the care clearance and background checks for this service")
    p = _set(p, ("asked",), "active")
    make_visits(p)
    T._notify(p["customer_id"], "plan_active", {"title": p["service_name"], "to": "plans",
                                                "name": T._first_name(T._names([user.user_id]).get(str(user.user_id)))})
    return _out(p, user)


@router.post("/tasks/plans/{plan_id}/decline")
def decline(plan_id: uuid.UUID, user: CurrentUser = Depends(T._helper_app)):
    p = _set(_plan(plan_id, user, "helper"), ("asked",), "declined")
    T._notify(p["customer_id"], "plan_declined", {"title": p["service_name"], "to": "plans"})
    return _out(p, user)


@router.post("/tasks/plans/{plan_id}/pause")
def pause(plan_id: uuid.UUID, user: CurrentUser = Depends(T._customer)):
    p = _set(_plan(plan_id, user, "customer"), ("active",), "paused")
    _cancel_coming(p, user.user_id, "Regular visits paused")
    T._notify(p["helper_id"], "plan_paused", {"title": p["service_name"], "to": "plans"})
    return _out(p, user)


@router.post("/tasks/plans/{plan_id}/resume", dependencies=needs)
def resume(plan_id: uuid.UUID, user: CurrentUser = Depends(T._customer)):
    p = _plan(plan_id, user, "customer")
    if not _able(p):
        raise HTTPException(409, "This helper isn't available right now. End the plan and pick another helper.")
    p = _set(p, ("paused",), "active", {"round": (p.get("round") or 0) + 1})
    make_visits(p)
    T._notify(p["helper_id"], "plan_resumed", {"title": p["service_name"], "to": "plans"})
    return _out(p, user)


@router.post("/tasks/plans/{plan_id}/end")
def end(plan_id: uuid.UUID, user: CurrentUser = Depends(T._companion_app)):
    p = _set(_plan(plan_id, user, "either"), OPEN, "ended")
    _cancel_coming(p, user.user_id, "Regular visits ended")
    other = p["helper_id"] if user.user_id == p["customer_id"] else p["customer_id"]
    T._notify(other, "plan_ended", {"title": p["service_name"], "to": "plans"})
    return _out(p, user)


def _cancel_coming(p: dict, by, reason: str) -> None:
    for t in _visits(p):
        if t["status"] in ("open", "assigned"):
            try:
                T._cancel(t, by, reason, full=True, tell=None)   # one notice about the plan, not one for each visit
            except HTTPException:   # it started just now: that visit goes on
                log.info("visit %s of plan %s wasn't cancelled", t["task_id"], p["plan_id"])


def _able(p: dict) -> bool:
    s = get_store()
    item = s.get("service_items", {"slug": p["service_slug"]})
    people = [s.get("users", {"user_id": p[k]}) for k in ("customer_id", "helper_id")]
    return bool(item) and bool(item.get("active")) and all(u and u.get("status") == "active" for u in people) \
        and T._can_do(T._helper(p["helper_id"]), item)


def make_visits(p: dict) -> int:
    """Puts the visits of the next PLAN_DAYS days in the calendar. Safe to run again and again."""
    s, n = get_store(), 0
    who = s.get("care_people", {"customer_id": p["customer_id"], "person_id": p["person_id"]}) if p.get("person_id") else None
    if p.get("person_id") and not who:
        return 0
    person = T._person_out(who) if who else None
    item = s.get("service_items", {"slug": p["service_slug"]}) or {}
    place = T._open_box(p["place"]) or {}
    for i in range(PLAN_DAYS + 1):
        day = today() + dt.timedelta(days=i)
        starts_at = dt.datetime.combine(day, p["start_time"], T.TZ).astimezone(dt.timezone.utc)
        if day < p["starts_on"] or str(day.weekday()) not in p["weekdays"] or \
                starts_at < now() + dt.timedelta(hours=settings.booking_lead_hours):
            continue
        t, task_id = now(), _task_id(p, day)
        if s.get("tasks", {"task_id": task_id}):
            continue
        row = {"task_id": task_id, "plan_id": p["plan_id"], "customer_id": p["customer_id"], "kind": "task", "service_slug": p["service_slug"],
               "service_name": p["service_name"], "details": p.get("details"), "day": day, "start_time": p["start_time"], "starts_at": starts_at,
               "hours": p.get("hours"), "helpers_needed": 1, "address": crypto.encrypt(place.get("address")),
               "landmark": crypto.encrypt(place.get("landmark")) or None, "area": p.get("area"), "pincode": p["pincode"], "city": p.get("city"),
               "state": p.get("state"), "person_id": p.get("person_id"), "visit_for": T._visit_box(person),
               "photos_ok": p.get("photos_ok"), "price_type": p["price_type"], "unit_price_paise": p["unit_price_paise"],
               "amount_paise": p["visit_paise"], "margin_percent": 0, "fee_paise": 0, "status": "open", "pay_mode": "direct",
               "chosen_helper": p["helper_id"], "respond_by": T._answer_by(t, starts_at),
               "created_at": t, "updated_at": t}
        if not s.insert("tasks", row, if_not_exists=True):
            continue   # another copy of the service was faster
        s.insert("tasks_by_customer", {"customer_id": p["customer_id"], "created_at": t, "task_id": task_id})
        n += 1
        if not T._free(p["helper_id"], starts_at, T._minutes(row, item)):
            # they took another job at that time, or said they aren't free: this one visit becomes a request they can accept or decline
            T._notify(p["helper_id"], "task_request", {"task_id": str(task_id), "title": p["service_name"],
                                                       "amount_paise": p["visit_paise"], "hours": settings.booking_accept_hours})
        else:
            T._assign(row, p["helper_id"])
    return n


def sweep() -> dict:
    """Keeps every active plan's calendar full, and closes requests nobody answered."""
    s, made, closed = get_store(), 0, 0
    for p in s.scan("care_plans", limit=200000):
        try:
            if p["status"] == "asked" and p["respond_by"] < now():
                _set(p, ("asked",), "declined")
                T._notify(p["customer_id"], "plan_declined", {"title": p["service_name"], "to": "plans"})
                closed += 1
            elif p["status"] == "active" and features.on("visit_plans"):
                if _able(p):
                    made += make_visits(p)
                else:
                    p = _set(p, ("active",), "paused")
                    _cancel_coming(p, None, "The helper isn't available")
                    for uid in (p["customer_id"], p["helper_id"]):
                        T._notify(uid, "plan_stopped", {"title": p["service_name"], "to": "plans"})
                    closed += 1
        except HTTPException as e:
            log.warning("plan %s: %s", p["plan_id"], e.detail)
    return {"plan_visits": made, "plans_closed": closed}


def end_all(user_id) -> None:
    """The account is deleted for good."""
    for p in _of(user_id):
        if p["status"] in OPEN:
            _cancel_coming(_set(p, OPEN, "ended"), user_id, "The account was closed")
