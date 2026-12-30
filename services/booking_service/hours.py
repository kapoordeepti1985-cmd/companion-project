"""When a helper can work: the days and hours of a normal week, and dates that are different (days off, or extra days).

A helper who never said anything can work at any time, so nobody has to fill this in. What they say here decides which jobs
they are asked for (tasks._suitable, the job board) and when a customer can book them by name. It never touches a job they
already accepted, and a helper can still accept a request they were shown.
Times are in India (APP_TZ). Kept in availability_rules and availability_exceptions, one row per day; 23:59 stands for
midnight. A day off wins over an extra day."""
from __future__ import annotations

import datetime as dt

from fastapi import HTTPException
from pydantic import BaseModel, Field

from common.store import get_store

from .clock import TZ, today

MAX_AHEAD = 366   # days ahead that a date can be
MAX_ROWS = 400    # different dates in all
MIDNIGHT = dt.time(23, 59)
DAY = 1440
HHMM = r"^([01]\d|2[0-3]):[0-5]\d$"
UNTIL = r"^(([01]\d|2[0-3]):[0-5]\d|24:00)$"


class Weekday(BaseModel):
    weekday: int = Field(ge=0, le=6)   # 0 Monday to 6 Sunday
    start: str = Field("00:00", pattern=HHMM)
    end: str = Field("24:00", pattern=UNTIL)


class Dates(BaseModel):
    first: dt.date
    last: dt.date
    start: str = Field("00:00", pattern=HHMM)
    end: str = Field("24:00", pattern=UNTIL)
    available: bool = False   # False: not free then; True: free then, on top of the normal week


class HoursIn(BaseModel):
    weekly: list[Weekday] = Field(max_length=28)   # empty = any day, any time
    dates: list[Dates] = Field(max_length=100)


def _time(hhmm: str) -> dt.time:
    return MIDNIGHT if hhmm == "24:00" else dt.time.fromisoformat(hhmm)


def _text(t: dt.time) -> str:
    return "24:00" if t == MIDNIGHT else t.strftime("%H:%M")


def _span(r: dict) -> tuple[int, int]:
    a, b = r["start_time"], r["end_time"]
    return a.hour * 60 + a.minute, DAY if b == MIDNIGHT else b.hour * 60 + b.minute


def _rows(body: HoursIn) -> tuple[dict, dict]:
    """What will be in the two tables, by key. Says what is wrong before anything is saved."""
    if any(_time(x.end) <= _time(x.start) for x in (*body.weekly, *body.dates)):
        raise HTTPException(400, "The end time must be after the start time")
    week: dict = {}
    for w in body.weekly:
        key = (w.weekday, _time(w.start))
        week[key] = max(_time(w.end), week.get(key, dt.time.min))
    days: dict = {}
    for d in body.dates:
        if d.last < d.first:
            raise HTTPException(400, "The last date must not be before the first date")
        if d.last > today() + dt.timedelta(days=MAX_AHEAD):
            raise HTTPException(400, "Choose dates within the next 12 months")
        for n in range((d.last - max(d.first, today())).days + 1):
            key = (max(d.first, today()) + dt.timedelta(days=n), _time(d.start))
            old = days.get(key)
            if old and old[1] != d.available:   # both start at the same time: not free wins
                if d.available:
                    continue
                old = None
            days[key] = (max(_time(d.end), old[0]) if old else _time(d.end), d.available)
    if len(days) > MAX_ROWS:
        raise HTTPException(400, "These are too many dates. Please remove some.")
    return week, days


def check(body: HoursIn) -> None:
    _rows(body)


def save(user_id, body: HoursIn) -> None:
    """Replaces everything. The new rows go in before old ones go out: with no rows for a moment they would look free."""
    week, days = _rows(body)
    s, me = get_store(), {"companion_id": user_id}
    for (weekday, start), end in week.items():
        s.insert("availability_rules", {**me, "weekday": weekday, "start_time": start, "end_time": end})
    for r in s.select("availability_rules", me):
        if (r["weekday"], r["start_time"]) not in week:
            s.delete("availability_rules", {**me, "weekday": r["weekday"], "start_time": r["start_time"]})
    for (day, start), (end, available) in days.items():
        s.insert("availability_exceptions", {**me, "day": day, "start_time": start, "end_time": end, "available": available})
    for r in s.select("availability_exceptions", me):
        if (r["day"], r["start_time"]) not in days:
            s.delete("availability_exceptions", {**me, "day": r["day"], "start_time": r["start_time"]})


def clear(user_id) -> None:
    save(user_id, HoursIn(weekly=[], dates=[]))


def get(user_id) -> dict:
    """The same shape as HoursIn: dates in a row with the same times are one line again."""
    s, me = get_store(), {"companion_id": user_id}
    week = sorted(s.select("availability_rules", me), key=lambda r: (r["weekday"], r["start_time"]))
    rows = [r for r in s.select("availability_exceptions", me) if r["day"] >= today()]
    out: list[dict] = []
    for r in sorted(rows, key=lambda r: (r["start_time"], r["end_time"], bool(r["available"]), r["day"])):
        same = {"start": _text(r["start_time"]), "end": _text(r["end_time"]), "available": bool(r["available"])}
        if out and out[-1]["last"] == r["day"] - dt.timedelta(days=1) and all(out[-1][k] == v for k, v in same.items()):
            out[-1]["last"] = r["day"]
        else:
            out.append({"first": r["day"], "last": r["day"], **same})
    return {"weekly": [{"weekday": r["weekday"], "start": _text(r["start_time"]), "end": _text(r["end_time"])} for r in week],
            "dates": [{**d, "first": d["first"].isoformat(), "last": d["last"].isoformat()} for d in sorted(out, key=lambda d: (d["first"], d["start"]))]}


def _join(spans: list[tuple[int, int]]) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1]:
            out[-1] = (out[-1][0], max(b, out[-1][1]))
        else:
            out.append((a, b))
    return out


def of_day(user_id, day: dt.date, week_only: bool = False) -> list[tuple[int, int]]:
    """The free times of one date, in minutes from midnight. Doesn't look at their jobs.
    week_only: as in a normal week, without days off and extra days."""
    s, me = get_store(), {"companion_id": user_id}
    week = s.select("availability_rules", me)
    spans = [_span(r) for r in week if r["weekday"] == day.weekday()] if week else [(0, DAY)]
    other = [] if week_only else s.select("availability_exceptions", {**me, "day": day})
    spans = _join(spans + [_span(r) for r in other if r["available"]])
    for a, b in (_span(r) for r in other if not r["available"]):
        spans = [p for x, y in spans for p in ((x, min(y, a)), (max(x, b), y)) if p[0] < p[1]]
    return spans


def free(user_id, starts_at: dt.datetime, minutes: int, week_only: bool = False) -> bool:
    """They can work for this whole time (also past midnight)."""
    t = starts_at.astimezone(TZ)
    day, start = t.date(), t.hour * 60 + t.minute
    while minutes > 0:
        end = min(DAY, start + minutes)
        if not any(a <= start and end <= b for a, b in of_day(user_id, day, week_only)):
            return False
        minutes -= end - start
        day, start = day + dt.timedelta(days=1), 0
    return True


def _clock(m: int) -> str:
    return "midnight" if m == DAY else dt.time(m // 60, m % 60).strftime("%I:%M %p").lstrip("0")


def words(user_id, day: dt.date, week_only: bool = False) -> str:
    """For the customer, after a time that doesn't fit: when this helper is free on that day."""
    spans = of_day(user_id, day, week_only)
    if not spans:
        return f"They don't work on {day.strftime('%a %d %b')}."
    if spans == [(0, DAY)]:
        return ""
    return f"On {day.strftime('%a %d %b')} they work " + " and ".join(f"from {_clock(a)} to {_clock(b)}" for a, b in spans) + "."
