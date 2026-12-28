"""Sample companions for testing, so booking requests and messages work end to end before launch.

The 444 people on the website's Discover page are added as companion accounts marked is_fake = true,
with their services, rates, weekly hours (every day 08:00-22:00), ratings and a stock photo.
Each one can be signed in to with <id>@sample.saathi.test (for example p310@sample.saathi.test) to
accept a booking or reply to a chat (the sign-in code shows on screen in development).

Runs once at start-up of the booking service when SEED_SAMPLE_COMPANIONS is on (the default in
development). Never in production. Safe to run again: people already added are skipped.
"""
from __future__ import annotations

import datetime as dt
import functools
import json
import logging
import os
import threading
import uuid

from . import catalogue, geo
from .cities import CITIES
from .config import settings
from .store import get_store

log = logging.getLogger("sample_data")
EMAIL_DOMAIN = "sample.saathi.test"
UNSPLASH = "https://images.unsplash.com/{}?auto=format&fit=crop&w=800&q=75"


def _load() -> list[dict]:
    with open(os.path.join(os.path.dirname(__file__), "data", "sample_companions.json"), encoding="utf-8") as f:
        return json.load(f)["companions"]


@functools.lru_cache(maxsize=1)
def _by_uid() -> dict:
    return {uuid.UUID(p["uid"]): p for p in _load()}


def sample(user_id) -> dict | None:
    """The built-in sample profile with this id, or None for everyone else (so: for every real person)."""
    return _by_uid().get(user_id)


def seed(limit: int | None = None) -> int:
    """Add missing sample companions. Returns how many were added."""
    s = get_store()
    city_ids = {name: cid for cid, name, *_ in CITIES}
    for cid, name, state, lat, lon in CITIES:      # cities must exist for the foreign keys
        s.insert("cities", {"city_id": cid, "name": name, "state": state, "lat": lat, "lon": lon,
                            "geohash5": geo.encode(lat, lon, 5)})
    by_name = {i["name"].lower(): i for i in catalogue.for_app("companion")}
    now = dt.datetime.now(dt.timezone.utc)
    today = dt.date.today()
    added = 0
    for p in _load()[:limit]:
        uid = uuid.UUID(p["uid"])
        if s.get("users", {"user_id": uid}):
            continue
        email = f"{p['id']}@{EMAIL_DOMAIN}"
        city_id = city_ids.get(p["city"])
        services = [by_name[a.lower()] for a in p["activities"] if a.lower() in by_name]
        slugs = {i["slug"] for i in services}
        s.insert("users", {"user_id": uid, "app": "companion", "role": "companion", "email": email,
                           "email_verified_at": now, "date_of_birth": dt.date(today.year - p["age"], 1, 1),
                           "gender": p["gender"], "is_fake": True, "status": "active", "created_at": now,
                           "last_active_at": now})
        s.insert("users_by_email", {"app": "companion", "email": email, "user_id": uid}, if_not_exists=True)
        s.insert("profiles", {"user_id": uid, "app": "companion", "display_name": p["name"], "bio": p["bio"],
                              "gender": p["gender"], "birth_year": today.year - p["age"], "city_id": city_id,
                              "job_title": p["job"], "languages": set(p["languages"]), "activity_slugs": slugs,
                              "is_verified": bool(p["verified"]), "updated_at": now})
        photo = UNSPLASH.format(p["photo"])
        s.insert("photos_by_user", {"user_id": uid, "position": 0, "photo_id": uuid.uuid5(uid, "photo0"),
                                    "storage_key": photo, "status": "approved", "created_at": now})
        rating_count = int(p["reviews"])
        s.insert("companion_profiles", {"user_id": uid, "hourly_rate_paise": int(p["rate"]) * 100, "min_hours": 1,
                                        "max_hours": 6, "accepting": True, "kyc_status": "approved",
                                        "city_id": city_id, "activity_slugs": slugs,
                                        "rating_sum": round(float(p["rating"]) * rating_count), "rating_count": rating_count})
        s.insert("companions_by_kyc_status", {"kyc_status": "approved", "user_id": uid, "created_at": now})
        for i in services:   # care services are approved for sample people so every service can be tried
            if i.get("rules", {}).get("needs_admin_approval"):
                s.insert("companion_service_approvals", {"companion_id": uid, "activity_slug": i["slug"],
                                                         "status": "approved", "updated_at": now})
        for wd in range(7):
            s.insert("availability_rules", {"companion_id": uid, "weekday": wd,
                                            "start_time": dt.time(8, 0), "end_time": dt.time(22, 0)})
        avg = float(p["rating"]) if rating_count else None
        if city_id is not None:
            for slug in slugs:
                s.insert("companions_by_city_activity", {
                    "city_id": city_id, "activity_slug": slug, "user_id": uid, "display_name": p["name"],
                    "gender": p["gender"], "hourly_rate_paise": int(p["rate"]) * 100, "rating_avg": avg,
                    "is_verified": bool(p["verified"]), "cover_photo": photo})
        added += 1
    return added


def seed_in_background():
    """Start-up hook: one service process does it (database lock), without delaying start-up."""
    if not settings.seed_sample_companions:
        return

    def run():
        try:
            with get_store().pool.connection() as c:
                got = c.execute("SELECT pg_try_advisory_lock(515151) AS ok").fetchone()["ok"]
                if not got:
                    return
                try:
                    n = seed()
                    if n:
                        log.info("added %s sample companions (is_fake = true)", n)
                finally:
                    c.execute("SELECT pg_advisory_unlock(515151)")
        except Exception:
            log.exception("sample companions could not be added")

    threading.Thread(target=run, name="sample-companions", daemon=True).start()
