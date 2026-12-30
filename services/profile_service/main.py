"""Profile service: profiles, photos, nearby search, activities, cities, blocks, reports,
selfie verification. Port 8002."""
from __future__ import annotations

import json
import datetime as dt
import hashlib
import os
import random
import re
import uuid

from fastapi import Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from common import audit, catalogue, errorlog, geo, inbox, internal, jobs, pincodes, sample_data, test_site
from common.config import settings
from common.security import CurrentUser, current_user, current_user_for_files, require_admin, require_internal
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import client_ip, create_app, jsonable, new_id, now
from profile_service import growth

app = create_app("profile-service")
app.include_router(growth.router)

# A starter list of Indian cities (approximate centres). Load the free GeoNames list for more.
from common.cities import CITIES  # noqa: E402
ALLOWED_IMAGE = {b"\xff\xd8\xff": "jpg", b"\x89PNG": "png", b"RIFF": "webp"}
MAX_PHOTO_BYTES = 6 * 1024 * 1024


import logging

log = logging.getLogger("profile")
_clicks_ready = False


def _iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


def _tuples(conn):
    """A cursor that returns plain tuples (the store's connections return dicts), for the SQL below that reads r[0], r[1]."""
    from psycopg.rows import tuple_row
    return conn.cursor(row_factory=tuple_row)


def _ensure_clicks_table(s) -> None:
    global _clicks_ready
    if _clicks_ready or not hasattr(s, "pool"):
        return
    try:
        with s.pool.connection() as c, c.transaction():
            c.execute("""
                CREATE TABLE IF NOT EXISTS profile_clicks (
                  click_id bigserial PRIMARY KEY,
                  app text NOT NULL DEFAULT 'companion',
                  profile_key text NOT NULL,
                  profile_name text,
                  viewer_user_id uuid,
                  viewer_name text,
                  source text DEFAULT 'profile',
                  created_at timestamptz NOT NULL DEFAULT now()
                )
            """)
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_app_key ON profile_clicks (app, profile_key)")
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_viewer ON profile_clicks (viewer_user_id)")
            c.execute("ALTER TABLE profile_clicks ADD COLUMN IF NOT EXISTS viewer_key text")
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_dedup ON profile_clicks (app, profile_key, viewer_key, created_at)")
            c.execute("""
                CREATE TABLE IF NOT EXISTS site_visits (
                  visit_id bigserial PRIMARY KEY,
                  app text NOT NULL DEFAULT 'companion',
                  viewer_user_id uuid,
                  viewer_name text,
                  path text,
                  referrer text,
                  ip_address text,
                  country text,
                  region text,
                  city text,
                  timezone text,
                  language text,
                  user_agent text,
                  device_type text,
                  browser text,
                  os_name text,
                  screen text,
                  viewport text,
                  created_at timestamptz NOT NULL DEFAULT now()
                )
            """)
            for col in (
                "viewer_name text", "referrer text", "ip_address text",
                "country text", "region text", "city text", "timezone text",
                "language text", "user_agent text", "device_type text",
                "browser text", "os_name text", "screen text", "viewport text", "details_ok boolean",
            ):
                c.execute(f"ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS {col}")
            c.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_app_created ON site_visits (app, created_at)")
            c.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_dedup ON site_visits (app, ip_address, created_at)")
        _clicks_ready = True
        log.info("profile_clicks and site_visits tables ready")
    except Exception:
        log.exception("Failed to ensure profile_clicks table")
        raise


@app.on_event("startup")
def seed():
    s = get_store()
    for cid, name, state, lat, lon in CITIES:
        s.insert("cities", {"city_id": cid, "name": name, "state": state, "lat": lat, "lon": lon,
                            "geohash5": geo.encode(lat, lon, 5)})
    for item in catalogue.load():
        s.insert("activities", {"slug": item["slug"], "name": item["name"], "apps": set(item["apps"])})
    try:
        _ensure_clicks_table(s)
    except Exception:
        log.warning("profile_clicks table creation deferred to first request")


def _city(city_id: int | None):
    for c in CITIES:
        if c[0] == city_id:
            return c
    return None


def media_url(key: str | None) -> str | None:
    if key and key.startswith("https://"):  # sample companions use licensed stock photos hosted elsewhere
        return key
    return f"{settings.public_media_base}/{key}" if key else None


def _photos(user_id) -> list[dict]:
    rows = get_store().select("photos_by_user", {"user_id": user_id})
    return [{"position": r["position"], "photo_id": str(r["photo_id"]), "url": media_url(r["storage_key"]),
             "status": r["status"]} for r in rows if r["status"] != "rejected"]


def _cover(user_id) -> str | None:
    ph = [p for p in _photos(user_id) if p["status"] == "approved"]
    return ph[0]["url"] if ph else None


def summary(p: dict) -> dict:
    u = get_store().get("users", {"user_id": p["user_id"]}) or {}
    is_fake = bool(u.get("is_fake"))
    return {
        "user_id": str(p["user_id"]), "app": p["app"], "display_name": p["display_name"],
        "gender": p["gender"], "birth_year": p["birth_year"],
        "age": (dt.date.today().year - p["birth_year"]) if p.get("birth_year") else None,
        "city_id": p["city_id"], "city": (_city(p["city_id"]) or (None, None))[1],
        "activity_slugs": sorted(p["activity_slugs"] or []), "is_verified": bool(p["is_verified"]),
        "cover_photo": _cover(p["user_id"]), "bio": p.get("bio"), "job_title": p.get("job_title"),
        "height_cm": p.get("height_cm"), "languages": sorted(p.get("languages") or []),
        "relationship_goal": p.get("relationship_goal"),
        "is_fake": is_fake,
        "ai_simulation_enabled": is_fake and sample_data.sample(p["user_id"]) is not None,   # never a real person
    }


def _reindex(old: dict | None, new: dict) -> None:
    """Keep the discovery tables in step with the profile."""
    s = get_store()
    if old and old.get("geohash5") and old["geohash5"] != new.get("geohash5"):
        s.delete("profiles_by_geohash", {"app": old["app"], "geohash5": old["geohash5"], "user_id": old["user_id"]})
    if old and old.get("geohash5"):
        for slug in old.get("activity_slugs") or []:
            s.delete("profiles_by_activity", {"app": old["app"], "activity_slug": slug,
                                              "geohash4": old["geohash5"][:4], "user_id": old["user_id"]})
    if not new.get("geohash5"):
        return
    cover = _cover(new["user_id"])
    s.insert("profiles_by_geohash", {
        "app": new["app"], "geohash5": new["geohash5"], "user_id": new["user_id"],
        "display_name": new["display_name"], "gender": new["gender"], "birth_year": new["birth_year"],
        "activity_slugs": new.get("activity_slugs") or set(), "is_verified": bool(new.get("is_verified")),
        "cover_photo": cover, "last_active_at": now(),
        "ai_simulation_enabled": False,
    })
    for slug in new.get("activity_slugs") or []:
        s.insert("profiles_by_activity", {
            "app": new["app"], "activity_slug": slug, "geohash4": new["geohash5"][:4],
            "user_id": new["user_id"], "display_name": new["display_name"], "gender": new["gender"],
            "birth_year": new["birth_year"], "cover_photo": cover,
            "ai_simulation_enabled": False,
        })


# ---------------- catalogue ----------------

@app.get("/activities")
def activities(app_name: str = "dating"):
    return [{"slug": a["slug"], "name": a["name"], "group": a["group"], "rules": a.get("rules", {})}
            for a in catalogue.for_app(app_name)]


@app.get("/cities")
def cities():
    return [{"city_id": c[0], "name": c[1], "state": c[2], "lat": c[3], "lon": c[4]} for c in CITIES]


# ---------------- my profile ----------------

class ProfileIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=40)
    bio: str | None = Field(default=None, max_length=500)
    gender: str | None = Field(default=None, pattern="^(woman|man|non-binary|other)$")
    city_id: int | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    height_cm: int | None = Field(default=None, ge=120, le=230)
    job_title: str | None = Field(default=None, max_length=60)
    languages: list[str] | None = None
    activity_slugs: list[str] | None = None
    relationship_goal: str | None = None
    ai_simulation_enabled: bool | None = None


@app.get("/profiles/me")
def my_profile(user: CurrentUser = Depends(current_user)):
    p = get_store().get("profiles", {"user_id": user.user_id})
    if not p:
        raise HTTPException(404, "Profile not found")
    out = summary(p)
    out["photos"] = _photos(user.user_id)
    out["has_location"] = p.get("geohash5") is not None
    return out


@app.put("/profiles/me")
def update_profile(body: ProfileIn, user: CurrentUser = Depends(current_user)):
    s = get_store()
    old = s.get("profiles", {"user_id": user.user_id})
    if not old:
        raise HTTPException(404, "Profile not found")
    values: dict = {"updated_at": now()}
    note = None
    if body.display_name is not None:
        values["display_name"] = body.display_name.strip() or old["display_name"]
    if body.bio is not None:
        values["bio"], hidden = mask_contacts(body.bio.strip())
        if hidden:
            note = "Phone numbers, emails and handles are hidden from bios."
    for f in ("gender", "height_cm", "job_title", "relationship_goal"):
        if getattr(body, f) is not None:
            values[f] = getattr(body, f)
    if body.ai_simulation_enabled is not None:
        values["ai_simulation_enabled"] = body.ai_simulation_enabled
    if body.languages is not None:
        values["languages"] = set(x.strip() for x in body.languages if x.strip())
    if body.activity_slugs is not None:
        allowed = {a["slug"] for a in catalogue.for_app(user.app)}
        bad = [x for x in body.activity_slugs if x not in allowed]
        if bad:
            raise HTTPException(400, f"Unknown activities: {bad}")
        if user.app == "dating" and len(body.activity_slugs) > 5:
            raise HTTPException(400, "Pick up to 5 activities")
        values["activity_slugs"] = set(body.activity_slugs)
    lat, lon = body.lat, body.lon
    if body.city_id is not None:
        c = _city(body.city_id)
        if not c:
            raise HTTPException(400, "Unknown city")
        values["city_id"] = c[0]
        if lat is None or lon is None:
            lat, lon = c[3], c[4]
    if lat is not None and lon is not None:
        values["lat"], values["lon"] = geo.blur(lat), geo.blur(lon)
        values["geohash5"] = geo.encode(lat, lon, 5)
        if body.city_id is None and old.get("city_id") is None:
            nearest = min(CITIES, key=lambda c: geo.km_between(lat, lon, c[3], c[4]))
            values["city_id"] = nearest[0]
    s.update("profiles", {"user_id": user.user_id}, values)
    new = s.get("profiles", {"user_id": user.user_id})
    _reindex(old, new)
    out = summary(new)
    out["note"] = note
    return out


@app.post("/profiles/me/photos")
async def upload_photo(position: int = Form(...), file: UploadFile = File(...),
                       user: CurrentUser = Depends(current_user)):
    if not 0 <= position <= 8:
        raise HTTPException(400, "Position must be 0 to 8")
    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(400, "Photos must be under 6 MB")
    ext = next((e for magic, e in ALLOWED_IMAGE.items() if data.startswith(magic)), None)
    if ext is None or (ext == "webp" and data[8:12] != b"WEBP"):
        raise HTTPException(400, "Use a JPG, PNG or WebP photo")
    photo_id = new_id()
    key = f"{user.user_id}/{photo_id}.{ext}"
    path = os.path.join(settings.media_dir, key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    s = get_store()
    s.insert("photos_by_user", {"user_id": user.user_id, "position": position, "photo_id": photo_id,
                                "storage_key": key, "created_at": now(),
                                # dating photos show to others only after an admin approves them (Admin → Photo checks)
                                "status": "pending" if user.app == "dating" else "approved"})
    _drop_stale_badge(user)
    p = s.get("profiles", {"user_id": user.user_id})
    _reindex(p, p)
    return {"photos": _photos(user.user_id)}


@app.delete("/profiles/me/photos/{position}")
def delete_photo(position: int, user: CurrentUser = Depends(current_user)):
    s = get_store()
    row = s.get("photos_by_user", {"user_id": user.user_id, "position": position})
    if row:
        s.delete("photos_by_user", {"user_id": user.user_id, "position": position})
        try:
            os.remove(os.path.join(settings.media_dir, row["storage_key"]))
        except OSError:
            pass
    _drop_stale_badge(user)
    p = s.get("profiles", {"user_id": user.user_id})
    _reindex(p, p)
    return {"photos": _photos(user.user_id)}


def _drop_stale_badge(user: CurrentUser) -> None:
    """Dating: the verified badge says the selfie matched the photos. Once none of the approved photos is left
    there is nothing it matches any more, so the person does the selfie check again with the new ones."""
    if user.app != "dating":
        return
    s = get_store()
    p = s.get("profiles", {"user_id": user.user_id})
    if p and p.get("is_verified") and not any(x["status"] == "approved" for x in _photos(user.user_id)):
        s.update("profiles", {"user_id": user.user_id}, {"is_verified": False})


def _app_of(user_id) -> str | None:
    return (get_store().get("users", {"user_id": user_id}) or {}).get("app")


def _tell(user_id, kind: str, payload: dict | None = None) -> None:
    try:
        internal.post(settings.chat_url, "/internal/notify", {"user_id": str(user_id), "kind": kind, "payload": payload or {}})
    except Exception:   # the decision stands even if the notice can't be sent
        log.warning("could not send notice %s", kind)


# ---------------- photo checks (dating) ----------------

@app.get("/admin/photos")
def admin_photos(admin: CurrentUser = Depends(require_admin)):
    """Photos waiting for a check, oldest first, next to the person's photos that are already approved."""
    s, out = get_store(), []
    for r in s.scan("photos_by_user", limit=200000):
        if r["status"] != "pending":
            continue
        u = s.get("users", {"user_id": r["user_id"]}) or {}
        if u.get("app") != admin.app or u.get("status") not in (None, "active"):
            continue
        p = s.get("profiles", {"user_id": r["user_id"]}) or {}
        out.append({"user_id": str(r["user_id"]), "photo_id": str(r["photo_id"]), "url": media_url(r["storage_key"]),
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                    "display_name": p.get("display_name"), "is_verified": bool(p.get("is_verified")),
                    "approved_photos": [x for x in _photos(r["user_id"]) if x["status"] == "approved"]})
    out.sort(key=lambda x: x["created_at"] or "")
    return out


class PhotoDecision(BaseModel):
    approve: bool


@app.post("/admin/photos/{user_id}/{photo_id}")
def decide_photo(user_id: uuid.UUID, photo_id: uuid.UUID, body: PhotoDecision, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    row = next((r for r in s.select("photos_by_user", {"user_id": user_id}) if r["photo_id"] == photo_id), None)
    if not row or _app_of(user_id) != admin.app:
        raise HTTPException(404, "Not found")
    status = "approved" if body.approve else "rejected"
    # only while this same photo is still there: the person may have replaced it a moment ago
    if not s.update("photos_by_user", {"user_id": user_id, "position": row["position"]}, {"status": status},
                    if_={"photo_id": photo_id}):
        raise HTTPException(409, "This photo was just changed. Refresh the page.")
    audit.record(admin, "photo.decide", "user", user_id, {"photo_id": str(photo_id), "status": status})
    p = s.get("profiles", {"user_id": user_id})
    if p and _app_status_ok(user_id):
        _reindex(p, p)
    if not body.approve:
        _tell(user_id, "photo_rejected")
    return {"status": status}


def _app_status_ok(user_id) -> bool:
    return (get_store().get("users", {"user_id": user_id}) or {}).get("status") in (None, "active")


@app.get("/media/{user_dir}/{name}")
def media(user_dir: str, name: str, viewer: CurrentUser = Depends(current_user_for_files)):
    """Profile photos: signed-in people only, only files that are a current profile photo,
    and never to someone either person has blocked."""
    try:
        owner = uuid.UUID(user_dir)
    except ValueError:
        raise HTTPException(404, "Not found")
    if "/" in name or ".." in name or "\\" in name:
        raise HTTPException(404, "Not found")
    key = f"{owner}/{name}"
    row = next((p for p in get_store().select("photos_by_user", {"user_id": owner}) if p["storage_key"] == key), None)
    if not row:
        raise HTTPException(404, "Not found")
    if row["status"] != "approved" and owner != viewer.user_id and not viewer.admin:
        raise HTTPException(404, "Not found")   # waiting for a check, or refused: only its owner and admins see it
    if owner != viewer.user_id and not viewer.admin and owner in _blocked_ids(viewer.user_id):
        raise HTTPException(404, "Not found")
    path = os.path.join(settings.media_dir, key)
    if not os.path.isfile(path):
        raise HTTPException(404, "Not found")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"})


def _blocked_ids(user_id) -> set:
    s = get_store()
    a = {r["blocked_id"] for r in s.select("blocks_by_blocker", {"blocker_id": user_id})}
    b = {r["blocker_id"] for r in s.select("blocks_by_blocked", {"blocked_id": user_id})}
    return a | b


@app.get("/profiles/{user_id}")
def public_profile(user_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    if user_id in _blocked_ids(user.user_id):
        raise HTTPException(404, "Profile not found")
    p = get_store().get("profiles", {"user_id": user_id})
    if not p or p["app"] != user.app:
        raise HTTPException(404, "Profile not found")
    out = summary(p)
    out["photos"] = [x for x in _photos(user_id) if x["status"] == "approved"]
    return out


# ---------------- selfie verification (reviewed by your team) ----------------

CHALLENGES = ["turn your head left", "turn your head right", "blink twice", "smile", "touch your ear",
              "show a thumbs up", "look up"]


@app.get("/verification/challenge")
def challenge(user: CurrentUser = Depends(current_user)):
    return {"challenge": ", then ".join(random.sample(CHALLENGES, 2))}


@app.post("/verification/selfie")
async def submit_selfie(challenge: str = Form(...), file: UploadFile = File(...),
                        user: CurrentUser = Depends(current_user)):
    data = await file.read(MAX_PHOTO_BYTES + 1)
    ext = next((e for magic, e in ALLOWED_IMAGE.items() if data.startswith(magic)), None)
    if ext is None or len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(400, "Use a JPG, PNG or WebP photo under 6 MB")
    vid = new_id()
    key = f"private/{user.user_id}/{vid}.{ext}"
    path = os.path.join(settings.media_dir, key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    s, t = get_store(), now()
    s.insert("verifications_by_user", {"user_id": user.user_id, "created_at": t, "verification_id": vid,
                                       "kind": "selfie", "evidence_key": key, "challenge": challenge[:120],
                                       "status": "pending"})
    s.insert("verification_queue", {"status": "pending", "day": t.date(), "created_at": t,
                                    "verification_id": vid, "user_id": user.user_id, "kind": "selfie"})
    return {"status": "pending"}


@app.get("/verification/me")
def my_verification(user: CurrentUser = Depends(current_user)):
    rows = get_store().select("verifications_by_user", {"user_id": user.user_id}, limit=1)
    return jsonable(rows[0], drop=("evidence_key",)) if rows else {"status": "none"}


@app.get("/admin/verifications")
def admin_verifications(admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    # every waiting selfie, however old
    for r in sorted((r for r in s.scan("verification_queue", limit=100000) if r["status"] == "pending"), key=lambda r: r["created_at"]):
        if _app_of(r["user_id"]) != admin.app:
            continue
        p = s.get("profiles", {"user_id": r["user_id"]})
        v = s.select("verifications_by_user", {"user_id": r["user_id"], "created_at": r["created_at"]})
        out.append({**jsonable(r), "display_name": p and p["display_name"],
                    "challenge": v and v[0]["challenge"],
                    "selfie_url": v and f"/admin/verifications/file/{r['user_id']}/{r['verification_id']}",
                    "photos": _photos(r["user_id"])})
    return out


@app.get("/admin/verifications/file/{user_id}/{verification_id}")
def admin_selfie(user_id: uuid.UUID, verification_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    for v in get_store().select("verifications_by_user", {"user_id": user_id}):
        if v["verification_id"] == verification_id and v["evidence_key"]:
            return FileResponse(os.path.join(settings.media_dir, v["evidence_key"]))
    raise HTTPException(404, "Not found")


class Decision(BaseModel):
    approve: bool
    reason: str | None = None


@app.post("/admin/verifications/{user_id}/{verification_id}")
def decide_verification(user_id: uuid.UUID, verification_id: uuid.UUID, body: Decision,
                        admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    if _app_of(user_id) != admin.app:
        raise HTTPException(404, "Not found")
    if body.approve and admin.app == "dating" and not any(x["status"] == "approved" for x in _photos(user_id)):
        raise HTTPException(400, "Approve at least one of their photos first (Photo checks), so the selfie has a photo to match")
    audit.record(admin, "verification.decide", "user", user_id, body.model_dump())
    match = [v for v in s.select("verifications_by_user", {"user_id": user_id}) if v["verification_id"] == verification_id]
    if not match:
        raise HTTPException(404, "Not found")
    v = match[0]
    status = "approved" if body.approve else "rejected"
    s.update("verifications_by_user", {"user_id": user_id, "created_at": v["created_at"], "verification_id": verification_id},
             {"status": status, "reviewed_by": admin.user_id, "reason": body.reason, "decided_at": now(),
              "evidence_key": None})
    s.delete("verification_queue", {"status": "pending", "day": v["created_at"].date(),
                                    "created_at": v["created_at"], "verification_id": verification_id})
    try:  # evidence is deleted after the decision
        os.remove(os.path.join(settings.media_dir, v["evidence_key"]))
    except (OSError, TypeError):
        pass
    if body.approve:
        old = s.get("profiles", {"user_id": user_id})
        s.update("profiles", {"user_id": user_id}, {"is_verified": True})
        _reindex(old, s.get("profiles", {"user_id": user_id}))
    if admin.app == "dating":
        _tell(user_id, "selfie_approved" if body.approve else "selfie_rejected")
    return {"status": status}


# ---------------- blocks and reports ----------------

class BlockIn(BaseModel):
    user_id: uuid.UUID


@app.post("/safety/blocks")
def block(body: BlockIn, user: CurrentUser = Depends(current_user)):
    if body.user_id == user.user_id:
        raise HTTPException(400, "You can't block yourself")
    s = get_store()
    s.insert("blocks_by_blocker", {"blocker_id": user.user_id, "blocked_id": body.user_id, "created_at": now()})
    s.insert("blocks_by_blocked", {"blocked_id": body.user_id, "blocker_id": user.user_id})
    # close any chat between the two
    try:
        internal.post(settings.chat_url, "/internal/conversations/close-between",
                      {"a": str(user.user_id), "b": str(body.user_id)})
    except HTTPException:
        pass
    return {"blocked": True}


@app.delete("/safety/blocks/{blocked_id}")
def unblock(blocked_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    s = get_store()
    s.delete("blocks_by_blocker", {"blocker_id": user.user_id, "blocked_id": blocked_id})
    s.delete("blocks_by_blocked", {"blocked_id": blocked_id, "blocker_id": user.user_id})
    return {"blocked": False}


@app.get("/safety/blocks")
def my_blocks(user: CurrentUser = Depends(current_user)):
    s, out = get_store(), []
    for r in s.select("blocks_by_blocker", {"blocker_id": user.user_id}):
        p = s.get("profiles", {"user_id": r["blocked_id"]})
        out.append({"user_id": str(r["blocked_id"]), "display_name": p and p["display_name"]})
    return out


REASONS = {"sos", "fake_profile", "harassment", "inappropriate_photos", "asked_for_money", "sexual_request",
           "underage", "safety_threat", "spam", "no_show", "other"}


class ReportIn(BaseModel):
    reported_id: uuid.UUID
    context_type: str = "profile"
    context_id: str | None = None
    reason: str
    details: str | None = Field(default=None, max_length=1000)


@app.post("/safety/reports")
def report(body: ReportIn, user: CurrentUser = Depends(current_user)):
    if body.reason not in REASONS:
        raise HTTPException(400, f"Reason must be one of {sorted(REASONS)}")
    s, t, rid = get_store(), now(), new_id()
    row = {"report_id": rid, "reporter_id": user.user_id, "reported_id": body.reported_id,
           "context_type": body.context_type, "context_id": body.context_id, "reason": body.reason,
           "details": body.details, "status": "open", "created_at": t}
    s.insert("reports", row)
    s.insert("reports_by_status", {"status": "open", "day": t.date(), "created_at": t, "report_id": rid,
                                   "reported_id": body.reported_id, "reason": body.reason})
    s.insert("reports_by_reported", {"reported_id": body.reported_id, "created_at": t, "report_id": rid,
                                     "reason": body.reason})
    return {"report_id": str(rid), "status": "open"}


@app.get("/admin/reports")
def admin_reports(admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    # every open report, however old, newest first
    for r in sorted((r for r in s.scan("reports_by_status", limit=100000) if r["status"] == "open"), key=lambda r: r["created_at"], reverse=True):
        if (_app_of(r["reported_id"]) or admin.app) != admin.app:
            continue
        full = s.get("reports", {"report_id": r["report_id"]})
        p = s.get("profiles", {"user_id": r["reported_id"]})
        prior = len(s.select("reports_by_reported", {"reported_id": r["reported_id"]}))
        out.append({**jsonable(full), "reported_name": p and p["display_name"], "reports_against_user": prior})
    return out


class CloseReport(BaseModel):
    action: str  # 'dismiss' | 'warn' | 'suspend' | 'ban'
    note: str | None = None


@app.post("/admin/reports/{report_id}/close")
def close_report(report_id: uuid.UUID, body: CloseReport, admin: CurrentUser = Depends(require_admin)):
    if body.action not in ("dismiss", "warn", "suspend", "ban"):
        raise HTTPException(400, "Bad action")
    s = get_store()
    r = s.get("reports", {"report_id": report_id})
    if not r or (_app_of(r["reported_id"]) or admin.app) != admin.app:
        raise HTTPException(404, "Not found")
    audit.record(admin, "report.close", "report", report_id, body.model_dump())
    status = "dismissed" if body.action == "dismiss" else "actioned"
    s.update("reports", {"report_id": report_id}, {"status": status, "handled_by": admin.user_id, "closed_at": now()})
    s.delete("reports_by_status", {"status": "open", "day": r["created_at"].date(),
                                   "created_at": r["created_at"], "report_id": report_id})
    if body.action != "dismiss":
        s.insert("moderation_actions_by_user", {"user_id": r["reported_id"], "created_at": now(), "action_id": new_id(),
                                                "action": body.action, "reason": body.note, "admin_id": admin.user_id,
                                                "report_id": report_id})
    if body.action in ("suspend", "ban"):
        internal.post(settings.auth_url, f"/internal/users/{r['reported_id']}/status",
                      {"status": "suspended" if body.action == "suspend" else "banned"})
        p = s.get("profiles", {"user_id": r["reported_id"]})
        if p and p.get("geohash5"):  # hide from discovery
            _reindex(p, {**p, "geohash5": None})
    return {"status": status}


# ---------------- internal ----------------

@app.get("/internal/profiles/{user_id}", dependencies=[Depends(require_internal)])
def internal_profile(user_id: uuid.UUID):
    p = get_store().get("profiles", {"user_id": user_id})
    if not p:
        raise HTTPException(404, "No profile")
    out = summary(p)
    out["lat"], out["lon"], out["geohash5"] = p.get("lat"), p.get("lon"), p.get("geohash5")
    return out


class Ids(BaseModel):
    ids: list[uuid.UUID]


@app.post("/internal/profiles/batch", dependencies=[Depends(require_internal)])
def internal_batch(body: Ids):
    s, out = get_store(), {}
    for i in body.ids[:200]:
        p = s.get("profiles", {"user_id": i})
        if p:
            out[str(i)] = summary(p)
    return out


@app.post("/internal/profiles/{user_id}/hide", dependencies=[Depends(require_internal)])
def internal_hide(user_id: uuid.UUID):
    """Deactivated (deletion requested): out of discovery and lists, but nothing is deleted yet."""
    p = get_store().get("profiles", {"user_id": user_id})
    if p:
        _reindex(p, {**p, "geohash5": None})
    return {"hidden": True}


@app.post("/internal/profiles/{user_id}/show", dependencies=[Depends(require_internal)])
def internal_show(user_id: uuid.UUID):
    """An admin restored the account: back in discovery."""
    p = get_store().get("profiles", {"user_id": user_id})
    if p:
        _reindex(None, p)
    return {"shown": True}


@app.post("/internal/profiles/{user_id}/erase", dependencies=[Depends(require_internal)])
def internal_erase(user_id: uuid.UUID):
    """Admin deletes the account: remove the person's name, words and photos, and take them out of discovery.
    Bookings, payments and reports are kept (the law requires records), but they no longer show who it was."""
    s = get_store()
    p = s.get("profiles", {"user_id": user_id})
    for row in s.select("photos_by_user", {"user_id": user_id}):
        s.delete("photos_by_user", {"user_id": user_id, "position": row["position"]})
        try:
            os.remove(os.path.join(settings.media_dir, row["storage_key"]))
        except OSError:
            pass
    for v in s.select("verifications_by_user", {"user_id": user_id}):   # a selfie nobody decided on yet
        if v.get("evidence_key"):
            s.update("verifications_by_user", {"user_id": user_id, "created_at": v["created_at"], "verification_id": v["verification_id"]},
                     {"status": "deleted", "evidence_key": None})
            s.delete("verification_queue", {"status": "pending", "day": v["created_at"].date(),
                                            "created_at": v["created_at"], "verification_id": v["verification_id"]})
            try:
                os.remove(os.path.join(settings.media_dir, v["evidence_key"]))
            except OSError:
                pass
    if p:
        _reindex(p, {**p, "geohash5": None})
        s.update("profiles", {"user_id": user_id}, {"display_name": "Deleted user", "bio": None, "job_title": None,
                                                    "languages": None, "relationship_goal": None, "height_cm": None,
                                                    "lat": None, "lon": None, "geohash5": None,
                                                    "ai_simulation_enabled": False, "updated_at": now()})
    _forget_visitor(s, user_id)
    log.info("profile %s erased for account deletion", user_id)
    return {"erased": True}


@app.get("/internal/blocked/{user_id}", dependencies=[Depends(require_internal)])
def internal_blocked(user_id: uuid.UUID):
    return {"ids": [str(x) for x in _blocked_ids(user_id)]}


@app.get("/internal/nearby", dependencies=[Depends(require_internal)])
def internal_nearby(app_name: str, lat: float, lon: float, max_km: int = 50, limit: int = 300):
    """Profiles in the person's geohash cell and the cells around it, nearest first.
    For distances past ~5 km the search widens to 4-character cells (~20 km) and their neighbours."""
    s = get_store()
    precision = 5 if max_km <= 5 else 4
    cells = geo.neighbours(geo.encode(lat, lon, precision))
    if precision == 4:  # expand each 4-char cell into its 32 5-char children, keep those in range
        kids = [c + ch for c in cells for ch in geo._BASE32]
        cells = []
        for k in kids:
            (la0, la1), (lo0, lo1) = geo.decode_box(k)
            if geo.km_between(lat, lon, (la0 + la1) / 2, (lo0 + lo1) / 2) <= max_km + 4:
                cells.append(k)
    out = []
    for cell in cells:
        for r in s.select("profiles_by_geohash", {"app": app_name, "geohash5": cell}):
            p = s.get("profiles", {"user_id": r["user_id"]})
            if not p or p.get("lat") is None:
                continue
            km = geo.km_between(lat, lon, p["lat"], p["lon"])
            if km <= max_km:
                item = summary(p)
                item["km"] = round(km, 1)
                out.append(item)
        if len(out) >= limit:
            break
    out.sort(key=lambda x: x["km"])
    return out[:limit]


class InternalReport(BaseModel):
    reporter_id: uuid.UUID
    reported_id: uuid.UUID
    context_type: str
    context_id: str | None = None
    reason: str
    details: str | None = None


@app.post("/internal/reports", dependencies=[Depends(require_internal)])
def internal_report(body: InternalReport):
    s, t, rid = get_store(), now(), new_id()
    s.insert("reports", {"report_id": rid, "reporter_id": body.reporter_id, "reported_id": body.reported_id,
                         "context_type": body.context_type, "context_id": body.context_id, "reason": body.reason,
                         "details": body.details, "status": "open", "created_at": t})
    s.insert("reports_by_status", {"status": "open", "day": t.date(), "created_at": t, "report_id": rid,
                                   "reported_id": body.reported_id, "reason": body.reason})
    s.insert("reports_by_reported", {"reported_id": body.reported_id, "created_at": t, "report_id": rid,
                                     "reason": body.reason})
    return {"report_id": str(rid)}


# ---------------- error log ----------------

# ---------------- website contact form ----------------

CONTACT_TOPICS = {"general", "safety", "account", "payments", "companions", "press",
                  "quote",       # a business asking for staff (Design: helpers → For business)
                  "booking",     # someone who wants to book, while we are still hiring helpers
                  "callback"}    # a family asking us to call about care for their parents (Design: care)
NEEDS_PHONE = {"quote", "callback"}
CONTACT_PER_HOUR = 5


class ContactIn(BaseModel):
    app: str
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=200)
    topic: str = "general"
    message: str = Field(min_length=10, max_length=3000)
    phone: str = Field("", max_length=20)
    website: str | None = None  # hidden field: people leave it empty, bots fill it in


def _sender_ip(request: Request) -> str:
    return client_ip(request)


@app.post("/site/contact")
def contact(body: ContactIn, request: Request):
    """Public: messages from the website's contact page. No sign-in needed."""
    if body.app not in ("dating", "companion"):
        raise HTTPException(400, "Unknown app")
    if body.topic not in CONTACT_TOPICS:
        raise HTTPException(400, f"Topic must be one of {sorted(CONTACT_TOPICS)}")
    email = body.email.strip().lower()
    if "@" not in email or "." not in email.split("@")[-1]:
        raise HTTPException(400, "Enter a valid email")
    phone = re.sub(r"[^\d+]", "", body.phone)
    if phone and not 10 <= len(phone.lstrip("+")) <= 15:
        raise HTTPException(400, "Enter a phone number with 10 to 15 digits")
    if body.topic in NEEDS_PHONE and not phone:
        raise HTTPException(400, "Enter a phone number so we can call you")
    if body.website:  # a bot filled the hidden field: pretend it worked
        return {"sent": True}
    s, t = get_store(), now()
    hour_ago = t - dt.timedelta(hours=1)
    for sender in (f"ip:{_sender_ip(request)}", f"email:{email}"):
        if len(s.select("contact_rate", {"sender": sender}, ranges=[("created_at", ">", hour_ago)])) >= CONTACT_PER_HOUR:
            raise HTTPException(429, "Too many messages. Please try again in an hour.")
    for sender in (f"ip:{_sender_ip(request)}", f"email:{email}"):
        s.insert("contact_rate", {"sender": sender, "created_at": t}, ttl=86400)
    inbox.add(body.app, body.topic, body.name.strip(), email, body.message.strip(), phone or None)
    return {"sent": True}


@app.get("/admin/contact")
def admin_contact(days: int = 30, admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for i in range(min(days, 90)):
        day = (now() - dt.timedelta(days=i)).date()
        for r in s.select("contact_by_status", {"status": "open", "day": day}):
            full = s.get("contact_messages", {"message_id": r["message_id"]})
            if full and (full.get("app") or admin.app) == admin.app:
                out.append(jsonable(full))
    out.sort(key=lambda m: m["created_at"], reverse=True)
    return out


@app.post("/admin/contact/{message_id}/close")
def close_contact(message_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    m = s.get("contact_messages", {"message_id": message_id})
    if not m:
        raise HTTPException(404, "Not found")
    s.update("contact_messages", {"message_id": message_id},
             {"status": "closed", "handled_by": admin.user_id, "closed_at": now()})
    s.delete("contact_by_status", {"status": "open", "day": m["created_at"].date(),
                                   "created_at": m["created_at"], "message_id": message_id})
    return {"status": "closed"}


# ---------------- website settings ----------------
# The brand name, company name and contact details shown all over the website.
# Blank fields fall back to what is written in the website's own text.

SITE_FLAGS = ("signups_are_test",)
SITE_FIELDS = ("brand_name", "company_name", "support_email", "support_phone", "registered_address",
               "registered_pincode", "registered_state",
               "postal_address", "jurisdiction_city", "privacy_email", "grievance_officer",
               "grievance_designation", "grievance_email", "support_whatsapp", "support_telegram")
APPS = ("dating", "companion")


class SiteSettingsIn(BaseModel):
    brand_name: str = Field("", max_length=40)
    company_name: str = Field("", max_length=120)
    support_email: str = Field("", max_length=120)
    support_phone: str = Field("", max_length=30)
    registered_address: str = Field("", max_length=300)
    registered_pincode: str = Field("", max_length=6)
    registered_state: str = Field("", max_length=60)
    postal_address: str = Field("", max_length=300)
    jurisdiction_city: str = Field("", max_length=60)
    privacy_email: str = Field("", max_length=120)
    grievance_officer: str = Field("", max_length=80)
    grievance_designation: str = Field("", max_length=80)
    grievance_email: str = Field("", max_length=120)
    support_whatsapp: str = Field("", max_length=20)
    support_telegram: str = Field("", max_length=40)


def _site_settings(app_name: str, admin: bool = False) -> dict:
    row = get_store().get("site_settings", {"app": app_name}) or {}
    out = {f: (row.get(f) or "") for f in SITE_FIELDS}
    if app_name == "companion":
        out["maps_key"] = settings.google_maps_api_key  # browser key, locked to the website's addresses in Google Cloud
    ai = get_store().get("ai_settings", {"app": app_name}) or {}
    out["hide_sample_profiles"] = bool(ai.get("hide_ai_profiles"))   # Admin → AI: "Hide AI profiles" also hides the sample profiles
    out["hide_ai_chat"] = bool(ai.get("hide_ai_chat"))
    from common import features
    out["features"] = features.flags(app_name)   # Admin → Features
    if app_name == "companion":
        from common import request_context, sites
        out["layout"] = sites.layout(request_context.site.get())   # Admin → Websites → Design
        out["test_site"] = test_site.on()
        off = (get_store().get("task_settings", {"app": app_name}) or {}).get("categories_off") or ""
        out["hire_staff"] = "business" not in off.split()   # Admin → Services & prices: no menu link while hidden
    if admin:
        out["signups_are_test"] = settings.signups_are_test   # from .env (SIGNUPS_ARE_TEST)
        out["production"] = settings.production
    return out


@app.get("/site/settings")
def site_settings(app: str):
    """Public: the website loads this on every page to show the right names and contact details."""
    if app not in APPS:
        raise HTTPException(400, "Unknown app")
    return _site_settings(app)


@app.get("/admin/site-settings")
def admin_site_settings(admin: CurrentUser = Depends(require_admin)):
    return _site_settings(admin.app, admin=True)


@app.put("/admin/site-settings")
def save_site_settings(body: SiteSettingsIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "site.settings", "app", admin.app, {"brand_name": body.brand_name, "company_name": body.company_name})
    values = {f: getattr(body, f).strip() for f in SITE_FIELDS}
    if values["registered_pincode"]:
        found = pincodes.lookup(values["registered_pincode"])
        if not found:
            raise HTTPException(400, "Registered pincode not found")
        values["registered_state"] = values["registered_state"] or found["state"]
    wa = re.sub(r"[^\d]", "", values["support_whatsapp"])
    if wa and len(wa) == 10:
        wa = "91" + wa   # an Indian mobile number without the country code
    if wa and not 11 <= len(wa) <= 15:
        raise HTTPException(400, "WhatsApp number: enter the mobile number with country code, e.g. 919876543210")
    values["support_whatsapp"] = wa
    tg = values["support_telegram"].lstrip("@")
    if tg and not re.fullmatch(r"[A-Za-z0-9_]{5,32}", tg):
        raise HTTPException(400, "Telegram: enter the username, e.g. saathi_support")
    values["support_telegram"] = tg
    for f in ("support_email", "privacy_email", "grievance_email"):
        v = values[f]
        if v and ("@" not in v or "." not in v.split("@")[-1]):
            raise HTTPException(400, f"{f.replace('_', ' ').capitalize()} is not a valid email")
    get_store().insert("site_settings", {"app": admin.app, **values, "updated_by": admin.user_id, "updated_at": now()})
    return _site_settings(admin.app, admin=True)


# ---------------- feature switches (Admin → Features) ----------------

@app.get("/admin/features")
def admin_features(admin: CurrentUser = Depends(require_admin)):
    from common import features
    return features.listing(admin.app)


class FeatureIn(BaseModel):
    key: str = Field(max_length=40)
    enabled: bool
    confirm_risk: bool = False   # needed to switch on a part marked as a legal risk


@app.put("/admin/features")
def set_feature(body: FeatureIn, admin: CurrentUser = Depends(require_admin)):
    """Switch a part of the companion website on or off. Nothing is deleted; switched-off parts are hidden."""
    from common import features
    if admin.app != "companion":
        raise HTTPException(400, "Feature switches are for the companion website")
    item = next((f for f in features.FEATURES if f[0] == body.key), None)
    if not item:
        raise HTTPException(404, "Unknown feature")
    if item[1] == "core":
        raise HTTPException(400, "This part is used by the whole website and stays on")
    if body.enabled and body.key in features.RISKS and not body.confirm_risk:
        raise HTTPException(409, "This part carries a legal risk: " + features.RISKS[body.key])
    if body.enabled and body.key == "online_payment" and settings.production and not test_site.on():
        st = get_store().get("payment_settings", {"app": admin.app}) or {}
        if not st.get("razorpay_enabled") or st.get("razorpay_mode") != "live":
            raise HTTPException(409, "Turn on Razorpay in live mode first (Admin → Payments & Razorpay). Without it nobody could pay, so nobody could book.")
    audit.record(admin, "feature.set", "feature", body.key, {"enabled": body.enabled, "confirmed_risk": body.confirm_risk})
    get_store().insert("feature_flags", {"app": admin.app, "key": body.key, "enabled": body.enabled,
                                         "updated_by": admin.user_id, "updated_at": now()})
    features.clear_cache()
    return features.listing(admin.app)


# ---------------- websites (Admin → Websites): each brand has its own database and look ----------------

@app.get("/site/theme")
def site_theme(preview: str = ""):
    """Public: the look of the website the browser is on (found from its address). null = the built-in look.
    ?preview=<website> shows another website's look (colours only; used by Admin → Websites → Preview)."""
    from common import request_context, sites
    key = preview if preview and sites.KEY_RE.match(preview) and sites.get(preview) else request_context.site.get()
    return {"theme": sites.look(sites.get(key)), "fonts": sites.FONTS}


@app.get("/site/domain-allowed")
def domain_allowed(domain: str = ""):
    """Caddy asks this before getting an HTTPS certificate for a new address: only domains added in Admin."""
    from common import sites
    if not sites.allowed_domain(domain):
        raise HTTPException(404, "Not one of our domains")
    return {"ok": True}


def _ensure_main_site():
    from common import sites
    from common.store import main_store
    if not sites.rows().get(sites.MAIN):
        main_store().insert("sites", {"site_key": sites.MAIN, "label": "Main website", "domains": set(), "active": True,
                                      "created_at": now(), "updated_at": now()}, if_not_exists=True)
        sites.clear_cache()


@app.get("/admin/sites")
def admin_sites(admin: CurrentUser = Depends(require_admin)):
    from common import sites
    _ensure_main_site()
    rows = [sites.admin_out(r) for r in sites.rows(fresh=True).values()]
    rows.sort(key=lambda r: (r["site_key"] != sites.MAIN, r["label"].lower()))
    return {"sites": rows, "fonts": sites.FONTS, "color_keys": sites.COLOR_KEYS}


def _check_domains(domains: list[str], site_key: str) -> set:
    from common import sites
    out = set()
    for d in domains:
        d = sites.normalise(d)
        if not d:
            continue
        if not sites.DOMAIN_RE.match(d):
            raise HTTPException(400, f"'{d}' isn't a domain like helpnoida.in")
        for k, r in sites.rows(fresh=True).items():
            if k != site_key and d in (r.get("domains") or ()):
                raise HTTPException(409, f"{d} is already used by the website '{r.get('label') or k}'")
        out.add(d)
    return out


class NewSiteIn(BaseModel):
    site_key: str = Field(pattern=r"^[a-z][a-z0-9_]{1,30}$")
    label: str = Field(min_length=2, max_length=60)
    domains: list[str] = Field(default_factory=list, max_length=10)
    own_database: bool = False    # usually its own schema in the main database; True only for a very big business
    layout: str | None = Field(None, pattern="^(helpers|care|companion)$")
    test_site: bool = False       # private, with pretend payments (common/test_site.py)


@app.post("/admin/sites")
def create_site(body: NewSiteIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """A new business website with its own, empty data (own accounts, services, wallets, settings): a new schema in
    the main database (site_<name>.table_name), or its own database for a very big business."""
    from common import sites
    from common.store import get_store as site_store, main_store
    _ensure_main_site()
    if body.site_key == sites.MAIN or sites.rows(fresh=True).get(body.site_key):
        raise HTTPException(409, "That short name is taken")
    domains = _check_domains(body.domains, body.site_key)
    name = f"site_{body.site_key}"
    if body.own_database:
        sites.create_database(name)
    audit.record(admin, "site.create", "site", body.site_key, {"label": body.label, "domains": sorted(domains),
                                                               "own_database": body.own_database, "test_site": body.test_site}, request)
    main_store().insert("sites", {"site_key": body.site_key, "label": body.label.strip(), "domains": domains,
                                  "schema_name": None if body.own_database else name,
                                  "db_name": name if body.own_database else None,
                                  "layout": body.layout, "active": True, "test_site": body.test_site, "dark_mode": "auto", "created_at": now(),
                                  "updated_by": admin.user_id, "updated_at": now()}, if_not_exists=True)
    sites.clear_cache()
    with sites.use(body.site_key):      # the new database: tables, cities, services, brand name
        require_admin(admin)            # this admin's account row in the new database ("changed by")
        seed()
        site_store().insert("site_settings", {"app": "companion", "brand_name": body.label.strip(),
                                              "updated_by": admin.user_id, "updated_at": now()})
        internal.post(settings.booking_url, "/internal/site-setup")
        if body.test_site:
            test_site.set_up(admin)
    return sites.admin_out(sites.rows(fresh=True)[body.site_key])


class SiteIn(BaseModel):
    label: str = Field(min_length=2, max_length=60)
    domains: list[str] = Field(default_factory=list, max_length=10)
    colors: dict = {}
    font_body: str = "System"
    font_heading: str = "System"
    radius: int | None = Field(None, ge=0, le=40)
    dark_mode: str = Field("auto", pattern="^(auto|off)$")
    custom_css: str = ""
    layout: str | None = Field(None, pattern="^(helpers|care|companion)$")
    active: bool = True


@app.put("/admin/sites/{site_key}")
def save_site(site_key: str, body: SiteIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    from common import sites
    from common.store import main_store
    _ensure_main_site()
    row = sites.rows(fresh=True).get(site_key)
    if not row:
        raise HTTPException(404, "Unknown website")
    if body.font_body not in sites.FONTS or body.font_heading not in sites.FONTS:
        raise HTTPException(400, "Pick a font from the list")
    if site_key == sites.MAIN and not body.active:
        raise HTTPException(400, "The main website can't be switched off")
    vals = {"label": body.label.strip(), "domains": _check_domains(body.domains, site_key),
            "colors": json.dumps(sites.clean_colors(body.colors)), "font_body": body.font_body,
            "font_heading": body.font_heading, "radius": body.radius, "dark_mode": body.dark_mode,
            "custom_css": sites.clean_css(body.custom_css) or None, "layout": body.layout, "active": body.active,
            "updated_by": admin.user_id, "updated_at": now()}
    audit.record(admin, "site.save", "site", site_key, {k: v for k, v in vals.items() if k in ("label", "active", "layout")}
                 | {"domains": sorted(vals["domains"])}, request)
    main_store().update("sites", {"site_key": site_key}, vals)
    sites.clear_cache()
    return sites.admin_out(sites.rows(fresh=True)[site_key])


# ---------------- pincode lookup ----------------

class PincodeIn(BaseModel):
    pincode: str = Field(max_length=6)


@app.post("/site/pincode")
def pincode_lookup(body: PincodeIn):
    """Public: state and district for an Indian pincode. POST, so the pincode stays out of URLs and logs."""
    found = pincodes.lookup(body.pincode)
    if not found:
        raise HTTPException(404, "Pincode not found")
    return found


@app.get("/site/states")
def state_list():
    return pincodes.states()


# ---------------- admin audit log ----------------

@app.get("/admin/audit")
def admin_audit(limit: int = 300, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    rows = s.select("admin_audit", {"app": admin.app}, limit=min(limit, 1000))
    names = {}
    out = []
    for r in rows:
        aid = r["admin_id"]
        if aid not in names:
            u = s.get("users", {"user_id": aid}) or {}
            names[aid] = u.get("email") or ""
        out.append({**jsonable(r), "admin_email": names[aid]})
    return out


# ---------------- profile click tracking ----------------

_MEM_CLICKS: list[dict] = []


class ProfileClickIn(BaseModel):
    app: str = Field("companion", max_length=20)
    profile_name: str = Field("", max_length=80)
    source: str = Field("profile", max_length=32)
    details: bool = False   # the visitor accepted the cookie notice: we may record who it was


def _optional_user(request: Request) -> CurrentUser | None:
    from common.security import ACCESS_COOKIE, user_from_token
    auth = request.headers.get("authorization") or ""
    token = auth[7:].strip() if auth.lower().startswith("bearer ") else (request.cookies.get(ACCESS_COOKIE) or "")
    if not token:
        return None
    try:
        return user_from_token(token)
    except Exception:
        return None


def _viewer_display_name(s, user: CurrentUser | None) -> str:
    if not user:
        return "Anonymous"
    p = s.get("profiles", {"user_id": user.user_id}) or {}
    if p.get("display_name"):
        return p["display_name"]
    u = s.get("users", {"user_id": user.user_id}) or {}
    return u.get("email") or "Member"


def _profile_display_name(s, key: str, fallback: str = "") -> str:
    if fallback:
        return fallback
    try:
        uid = uuid.UUID(key)
        p = s.get("profiles", {"user_id": uid}) or {}
        if p.get("display_name"):
            return p["display_name"]
    except Exception:
        pass
    return key


@app.post("/profiles/{profile_key}/click")
def record_profile_click(profile_key: str, request: Request, body: ProfileClickIn | None = None):
    """Public or authenticated: logs a click/view on a profile (real UUID or demo/AI key)."""
    key = (profile_key or "").strip()[:80]
    if not key:
        raise HTTPException(400, "Invalid profile key")
    s = get_store()
    viewer = _optional_user(request)
    if viewer and str(viewer.user_id) == key:
        log.info("profile_click ignored self-view key=%s user=%s", key, viewer.user_id)
        return {"recorded": False, "reason": "self"}
    app_name = (body.app if body else None) or (viewer.app if viewer else "companion")
    if app_name not in APPS:
        app_name = "companion"
    pname = _profile_display_name(s, key, (body.profile_name if body else "").strip())
    source = ((body.source if body else "profile") or "profile")[:32]
    vkey = _viewer_key(viewer, request)
    if not (body and body.details):   # counted, with a code that changes every day instead of who it was
        vkey, viewer = "anon-" + _one_way(f"{now().date()}:{vkey}"), None
    vname = _viewer_display_name(s, viewer)
    since = now() - dt.timedelta(hours=VIEW_WINDOW_HOURS)
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        with s.pool.connection() as c, c.transaction():
            seen = c.execute(
                """SELECT 1 FROM profile_clicks WHERE app = %s AND profile_key = %s AND viewer_key = %s
                   AND created_at > %s LIMIT 1""", (app_name, key, vkey, since)).fetchone()
            if seen:   # the same person or address again: counted once, so views can't be pumped up
                return {"recorded": False, "reason": "already counted"}
            c.execute(
                """INSERT INTO profile_clicks (app, profile_key, profile_name, viewer_user_id, viewer_name, source, viewer_key)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                (app_name, key, pname, viewer.user_id if viewer else None, vname, source, vkey),
            )
    else:
        if any(x["app"] == app_name and x["profile_key"] == key and x.get("viewer_key") == vkey and x["created_at"] > since
               for x in _MEM_CLICKS):
            return {"recorded": False, "reason": "already counted"}
        _MEM_CLICKS.append({
            "app": app_name, "profile_key": key, "profile_name": pname,
            "viewer_user_id": str(viewer.user_id) if viewer else None,
            "viewer_name": vname, "source": source, "created_at": now(), "viewer_key": vkey,
        })
    log.info("profile_click recorded app=%s key=%s viewer=%s source=%s", app_name, key, viewer.user_id if viewer else "anonymous", source)
    return {"recorded": True}


def _clicks_for_profile(s, app_name: str, profile_key: str) -> dict:
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        with s.pool.connection() as c:
            row = _tuples(c).execute(
                """SELECT COUNT(*)::int, COUNT(DISTINCT COALESCE(viewer_user_id::text, 'anonymous'))::int
                   FROM profile_clicks WHERE app = %s AND profile_key = %s""",
                (app_name, profile_key),
            ).fetchone()
            total, unique = (row[0] or 0, row[1] or 0) if row else (0, 0)
            rows = _tuples(c).execute(
                """SELECT viewer_user_id, COALESCE(MAX(viewer_name), 'Anonymous'), COUNT(*)::int AS clicks, MAX(created_at) AS last_at
                   FROM profile_clicks
                   WHERE app = %s AND profile_key = %s
                   GROUP BY viewer_user_id
                   ORDER BY clicks DESC, last_at DESC
                   LIMIT 200""",
                (app_name, profile_key),
            ).fetchall()
            viewers = [{
                "viewer_user_id": str(r[0]) if r[0] else None,
                "viewer_name": r[1] or "Anonymous",
                "clicks": r[2],
                "last_clicked_at": _iso(r[3]),
            } for r in rows]
            return {"profile_key": profile_key, "total_clicks": total, "unique_viewers": unique, "viewers": viewers}
    items = [x for x in _MEM_CLICKS if x["app"] == app_name and x["profile_key"] == profile_key]
    grouped: dict = {}
    for x in items:
        k = x["viewer_user_id"] or "anonymous"
        g = grouped.setdefault(k, {"viewer_user_id": x["viewer_user_id"], "viewer_name": x["viewer_name"], "clicks": 0, "last_clicked_at": x["created_at"]})
        g["clicks"] += 1
        if x["created_at"] > g["last_clicked_at"]:
            g["last_clicked_at"] = x["created_at"]
    viewers = sorted(grouped.values(), key=lambda v: (-v["clicks"], str(v["last_clicked_at"])))
    for v in viewers:
        v["last_clicked_at"] = _iso(v["last_clicked_at"])
    return {"profile_key": profile_key, "total_clicks": len(items), "unique_viewers": len(grouped), "viewers": viewers}


@app.get("/profiles/me/clicks")
def my_profile_clicks(user: CurrentUser = Depends(current_user)):
    """Authenticated profile owner: see total views and who clicked how many times."""
    log.info("profile_clicks read owner app=%s user=%s", user.app, user.user_id)
    return _clicks_for_profile(get_store(), user.app, str(user.user_id))


_MEM_VISITS: list[dict] = []


class SiteVisitIn(BaseModel):
    app: str = Field("companion", max_length=20)
    path: str = Field("/", max_length=200)
    referrer: str = Field("", max_length=300)
    timezone: str = Field("", max_length=64)
    language: str = Field("", max_length=32)
    screen: str = Field("", max_length=32)
    viewport: str = Field("", max_length=32)
    details: bool = False   # the visitor accepted the cookie notice: we may record who it was


def _client_ip(request: Request) -> str:
    """The address nginx saw (X-Real-IP). X-Forwarded-For is not used: a visitor can put anything in it."""
    from common.web import client_ip
    return client_ip(request)


VIEW_WINDOW_HOURS = 6      # one view per person (or address) per profile in this time
VISIT_WINDOW_MINUTES = 30  # one visit per browser and address per page in this time (many phones share one address)


def _viewer_key(viewer, request: Request) -> str:
    """Signed-in: the user. Signed-out: a one-way hash of the address (the address itself isn't kept for views)."""
    if viewer:
        return f"u:{viewer.user_id}"
    return "ip:" + _one_way(_client_ip(request))


def _one_way(text: str) -> str:
    """A code that is always the same for the same text, and from which nobody can work out the text."""
    salt = settings.data_encryption_key or settings.jwt_secret
    return hashlib.sha256(f"{salt}:{text}".encode()).hexdigest()[:32]


def _parse_ua(ua: str) -> tuple[str, str, str]:
    u = (ua or "").lower()
    if any(k in u for k in ("ipad", "tablet")):
        device = "Tablet"
    elif any(k in u for k in ("mobi", "android", "iphone", "ipod")):
        device = "Mobile"
    else:
        device = "Desktop"
    if "edg/" in u:
        browser = "Edge"
    elif "opr/" in u or "opera" in u:
        browser = "Opera"
    elif "firefox/" in u:
        browser = "Firefox"
    elif "chrome/" in u and "chromium" not in u:
        browser = "Chrome"
    elif "safari/" in u and "chrome/" not in u:
        browser = "Safari"
    else:
        browser = "Other"
    if "windows" in u:
        os_name = "Windows"
    elif "android" in u:
        os_name = "Android"
    elif "iphone" in u or "ipad" in u or "ipod" in u:
        os_name = "iOS"
    elif "mac os" in u or "macintosh" in u:
        os_name = "macOS"
    elif "linux" in u:
        os_name = "Linux"
    else:
        os_name = "Other"
    return device, browser, os_name


def _range_bounds(range_key: str) -> tuple[dt.datetime | None, dt.datetime | None]:
    """Returns (start_utc, end_utc) for 'today', 'yesterday', 'month' (30d), or 'all'."""
    from zoneinfo import ZoneInfo
    tz = ZoneInfo(settings.app_tz)
    now_local = dt.datetime.now(tz)
    start_today = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    if range_key == "today":
        return start_today.astimezone(dt.timezone.utc), None
    if range_key == "yesterday":
        return (start_today - dt.timedelta(days=1)).astimezone(dt.timezone.utc), start_today.astimezone(dt.timezone.utc)
    if range_key == "month":
        return (start_today - dt.timedelta(days=30)).astimezone(dt.timezone.utc), None
    return None, None


def _in_range(ts, start, end) -> bool:
    if ts is None:
        return start is None
    if start is not None and ts < start:
        return False
    if end is not None and ts >= end:
        return False
    return True


@app.get("/admin/profile-clicks")
def admin_profile_clicks(range: str = "all", admin: CurrentUser = Depends(require_admin)):
    """Admin: all profiles ranked by total clicks (Most viewed / Top star), filterable by date range."""
    rkey = range if range in ("today", "yesterday", "month", "all") else "all"
    start, end = _range_bounds(rkey)
    s = get_store()
    log.info("profile_clicks read admin app=%s range=%s admin=%s", admin.app, rkey, admin.user_id)
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        clauses, params = ["app = %s"], [admin.app]
        if start is not None:
            clauses.append("created_at >= %s"); params.append(start)
        if end is not None:
            clauses.append("created_at < %s"); params.append(end)
        where = " AND ".join(clauses)
        with s.pool.connection() as c:
            rows = _tuples(c).execute(
                f"""SELECT profile_key, COALESCE(MAX(NULLIF(profile_name, '')), profile_key) AS pname,
                           COUNT(*)::int AS total_clicks,
                           COUNT(DISTINCT COALESCE(viewer_user_id::text, 'anonymous'))::int AS unique_viewers,
                           MAX(created_at) AS last_at
                    FROM profile_clicks
                    WHERE {where}
                    GROUP BY profile_key
                    ORDER BY total_clicks DESC, last_at DESC
                    LIMIT 300""",
                tuple(params),
            ).fetchall()
            profiles = [{
                "profile_key": r[0],
                "profile_name": r[1],
                "total_clicks": r[2],
                "unique_viewers": r[3],
                "last_clicked_at": _iso(r[4]),
            } for r in rows]
            return {"range": rkey, "total_clicks": sum(p["total_clicks"] for p in profiles), "profiles": profiles}
    items = [x for x in _MEM_CLICKS if x["app"] == admin.app and _in_range(x["created_at"], start, end)]
    grouped: dict = {}
    for x in items:
        k = x["profile_key"]
        g = grouped.setdefault(k, {"profile_key": k, "profile_name": x["profile_name"] or k, "total_clicks": 0, "viewers": set(), "last_clicked_at": x["created_at"]})
        g["total_clicks"] += 1
        g["viewers"].add(x["viewer_user_id"] or "anonymous")
        if x["created_at"] > g["last_clicked_at"]:
            g["last_clicked_at"] = x["created_at"]
    profiles = [{
        "profile_key": g["profile_key"], "profile_name": g["profile_name"],
        "total_clicks": g["total_clicks"], "unique_viewers": len(g["viewers"]),
        "last_clicked_at": jsonable(g["last_clicked_at"]),
    } for g in sorted(grouped.values(), key=lambda z: -z["total_clicks"])]
    return {"range": rkey, "total_clicks": len(items), "profiles": profiles}


VISITS_KEPT_DAYS = 396   # 13 months, as the privacy policy says; the growth charts go back 12
_visits_cleared: dt.date | None = None


def _clear_old_visits(s) -> None:
    """Once a day: delete the records of who opened the website or a profile once they are 13 months old."""
    global _visits_cleared
    if _visits_cleared == now().date():
        return
    _visits_cleared = now().date()
    before = now() - dt.timedelta(days=VISITS_KEPT_DAYS)
    if hasattr(s, "pool"):
        with s.pool.connection() as c, c.transaction():
            _forget_unasked_visitors(c)
            c.execute("DELETE FROM site_visits WHERE created_at < %s", (before,))
            c.execute("DELETE FROM profile_clicks WHERE created_at < %s", (before,))
    else:
        _MEM_VISITS[:] = [v for v in _MEM_VISITS if v["created_at"] >= before]
        _MEM_CLICKS[:] = [v for v in _MEM_CLICKS if v["created_at"] >= before]


def _forget_unasked_visitors(c) -> None:
    """Visits recorded before the cookie notice asked for it (details_ok is empty): take out name, IP address and place.
    The random salt is used once and kept nowhere, so one visitor stays one visitor in the charts, but nobody can work out who.
    Our own accounts' visits are marked like a robot's: the charts leave them out by account, which is gone after this."""
    done = c.execute("""UPDATE site_visits v SET
            user_agent = CASE WHEN EXISTS (SELECT 1 FROM users u WHERE u.user_id = v.viewer_user_id
                AND (u.is_fake OR lower(COALESCE(u.email, '')) = ANY(%s))) THEN 'bot' ELSE v.user_agent END,
            ip_address = 'anon-' || left(encode(sha256(convert_to(%s || COALESCE(v.ip_address, ''), 'UTF8')), 'hex'), 16),
            viewer_user_id = NULL, viewer_name = 'Anonymous', country = NULL, region = NULL, city = NULL, details_ok = false
        WHERE v.details_ok IS NULL""", (sorted(settings.admin_emails), uuid.uuid4().hex)).rowcount
    if done:
        log.info("site_visits: name, address and place taken out of %d older visits", done)


def _forget_visitor(s, user_id: uuid.UUID) -> None:
    """A deleted account: its visits and profile views stay in the counts, without saying who or where it was."""
    who = f"deleted-{uuid.uuid4().hex[:12]}"   # one made-up value, so the charts still count one visitor
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        with s.pool.connection() as c, c.transaction():
            c.execute("""UPDATE site_visits SET viewer_user_id = NULL, viewer_name = NULL, ip_address = %s, region = NULL,
                         city = NULL, referrer = NULL WHERE viewer_user_id = %s""", (who, user_id))
            c.execute("""UPDATE profile_clicks SET viewer_user_id = NULL, viewer_name = NULL, viewer_key = %s
                         WHERE viewer_user_id = %s""", (who, user_id))
    else:
        for v in _MEM_VISITS:
            if v["viewer_user_id"] == str(user_id):
                v.update(viewer_user_id=None, viewer_name=None, ip_address=who, region="", city="", referrer="")
        for v in _MEM_CLICKS:
            if v["viewer_user_id"] == str(user_id):
                v.update(viewer_user_id=None, viewer_name=None, viewer_key=who)


@app.post("/site/visit")
def record_site_visit(request: Request, body: SiteVisitIn | None = None):
    """Public: counts a website open. With the visitor's OK (body.details) also IP, place, browser, referrer and name;
    without it only the page, phone or computer, and a code that changes every day, so the same visitor counts once a day."""
    s = get_store()
    viewer = _optional_user(request)
    app_name = (body.app if body else None) or (viewer.app if viewer else "companion")
    if app_name not in APPS:
        app_name = "companion"
    path = ((body.path if body else "/") or "/")[:200]
    referrer = ((body.referrer if body else "") or "")[:300]
    timezone = ((body.timezone if body else "") or "")[:64]
    language = ((body.language if body else "") or (request.headers.get("accept-language") or "").split(",")[0])[:32]
    screen = ((body.screen if body else "") or "")[:32]
    viewport = ((body.viewport if body else "") or "")[:32]
    ip_addr = _client_ip(request)
    ua = (request.headers.get("user-agent") or "")[:400]
    device, browser, os_name = _parse_ua(ua)
    country = (request.headers.get("cf-ipcountry") or request.headers.get("x-geo-country") or "")[:64]
    region = (request.headers.get("x-geo-region") or request.headers.get("cf-region") or "")[:64]
    city = (request.headers.get("x-geo-city") or request.headers.get("cf-ipcity") or "")[:64]
    if not (body and body.details):
        if viewer and (viewer.admin or (s.get("users", {"user_id": viewer.user_id}) or {}).get("is_fake")):
            return {"recorded": False, "reason": "our own account"}   # the charts leave these out by account, which isn't kept here
        ip_addr = "anon-" + _one_way(f"{now().date()}:{ip_addr}:{ua}")[:16]
        ua = "bot" if re.search(growth.ROBOTS, ua, re.I) else ""
        viewer = None
        referrer = timezone = language = screen = viewport = country = region = city = browser = os_name = ""
    vname = _viewer_display_name(s, viewer)
    since = now() - dt.timedelta(minutes=VISIT_WINDOW_MINUTES)
    _ensure_clicks_table(s)
    _clear_old_visits(s)
    if hasattr(s, "pool"):
        with s.pool.connection() as c, c.transaction():
            if c.execute("""SELECT 1 FROM site_visits WHERE app = %s AND ip_address = %s AND path IS NOT DISTINCT FROM %s
                            AND user_agent IS NOT DISTINCT FROM %s AND created_at > %s LIMIT 1""", (app_name, ip_addr, path, ua, since)).fetchone():
                return {"recorded": False, "reason": "already counted"}   # reloads and scripts don't inflate visits
            c.execute(
                """INSERT INTO site_visits (
                       app, viewer_user_id, viewer_name, path, referrer,
                       ip_address, country, region, city, timezone, language,
                       user_agent, device_type, browser, os_name, screen, viewport, details_ok
                   ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (app_name, viewer.user_id if viewer else None, vname, path, referrer,
                 ip_addr, country, region, city, timezone, language,
                 ua, device, browser, os_name, screen, viewport, bool(body and body.details)),
            )
    else:
        if any(v["app"] == app_name and v["ip_address"] == ip_addr and v["user_agent"] == ua and v["path"] == path and v["created_at"] > since for v in _MEM_VISITS):
            return {"recorded": False, "reason": "already counted"}
        _MEM_VISITS.append({
            "app": app_name,
            "viewer_user_id": str(viewer.user_id) if viewer else None,
            "viewer_name": vname,
            "path": path,
            "referrer": referrer,
            "ip_address": ip_addr,
            "country": country,
            "region": region,
            "city": city,
            "timezone": timezone,
            "language": language,
            "user_agent": ua,
            "device_type": device,
            "browser": browser,
            "os_name": os_name,
            "screen": screen,
            "viewport": viewport,
            "created_at": now(),
        })
    log.info("site_visit recorded app=%s viewer=%s ip=%s device=%s browser=%s path=%s",
             app_name, viewer.user_id if viewer else "anonymous", ip_addr, device, browser, path)
    return {"recorded": True}


@app.get("/admin/site-visits")
def admin_site_visits(range: str = "today", admin: CurrentUser = Depends(require_admin)):
    """Admin: how many times the website has been opened, plus detailed recent visitor logs."""
    rkey = range if range in ("today", "yesterday", "month", "all") else "today"
    s_today, _ = _range_bounds("today")
    s_yest, e_yest = _range_bounds("yesterday")
    s_month, _ = _range_bounds("month")
    start, end = _range_bounds(rkey)
    s = get_store()
    log.info("site_visits read admin app=%s range=%s admin=%s", admin.app, rkey, admin.user_id)
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        with s.pool.connection() as c:
            def _count(st, en=None):
                q = "SELECT COUNT(*)::int, COUNT(*) FILTER (WHERE viewer_user_id IS NOT NULL)::int, COUNT(*) FILTER (WHERE viewer_user_id IS NULL)::int FROM site_visits WHERE app = %s"
                p: list = [admin.app]
                if st is not None:
                    q += " AND created_at >= %s"; p.append(st)
                if en is not None:
                    q += " AND created_at < %s"; p.append(en)
                r = _tuples(c).execute(q, tuple(p)).fetchone()
                return (r[0] or 0, r[1] or 0, r[2] or 0) if r else (0, 0, 0)
            total, signed_in, anon = _count(start, end)
            dq = """SELECT visit_id, viewer_user_id, viewer_name, path, referrer, ip_address,
                           country, region, city, timezone, language, device_type, browser, os_name,
                           screen, viewport, created_at
                    FROM site_visits WHERE app = %s"""
            dp: list = [admin.app]
            if start is not None:
                dq += " AND created_at >= %s"; dp.append(start)
            if end is not None:
                dq += " AND created_at < %s"; dp.append(end)
            dq += " ORDER BY created_at DESC LIMIT 100"
            rows = _tuples(c).execute(dq, tuple(dp)).fetchall()
            recent = [{
                "visit_id": r[0],
                "viewer_user_id": str(r[1]) if r[1] else None,
                "viewer_name": r[2] or ("Member" if r[1] else "Anonymous"),
                "path": r[3] or "/",
                "referrer": r[4] or "",
                "ip_address": r[5] or "",
                "country": r[6] or "",
                "region": r[7] or "",
                "city": r[8] or "",
                "timezone": r[9] or "",
                "language": r[10] or "",
                "device_type": r[11] or "",
                "browser": r[12] or "",
                "os_name": r[13] or "",
                "screen": r[14] or "",
                "viewport": r[15] or "",
                "created_at": _iso(r[16]),
            } for r in rows]
            return {
                "range": rkey,
                "total_visits": total,
                "signed_in_visits": signed_in,
                "anonymous_visits": anon,
                "today": _count(s_today)[0],
                "yesterday": _count(s_yest, e_yest)[0],
                "month": _count(s_month)[0],
                "all": _count(None)[0],
                "recent": recent,
            }
    all_rows = [x for x in _MEM_VISITS if x["app"] == admin.app]
    in_r = [x for x in all_rows if _in_range(x["created_at"], start, end)]
    signed_in = sum(1 for x in in_r if x["viewer_user_id"])
    recent = [{
        **{k: v for k, v in x.items() if k != "app" and k != "user_agent"},
        "visit_id": idx + 1,
        "created_at": _iso(x["created_at"]),
    } for idx, x in enumerate(sorted(in_r, key=lambda r: r["created_at"], reverse=True)[:100])]
    return {
        "range": rkey,
        "total_visits": len(in_r),
        "signed_in_visits": signed_in,
        "anonymous_visits": len(in_r) - signed_in,
        "today": sum(1 for x in all_rows if _in_range(x["created_at"], s_today, None)),
        "yesterday": sum(1 for x in all_rows if _in_range(x["created_at"], s_yest, e_yest)),
        "month": sum(1 for x in all_rows if _in_range(x["created_at"], s_month, None)),
        "all": len(all_rows),
        "recent": recent,
    }


@app.get("/site/profile-clicks")
def public_profile_clicks(app: str = "companion"):
    """Public: aggregate total click/view count per profile (no viewer info). Missing keys mean 0 views."""
    if app not in APPS:
        raise HTTPException(400, "Unknown app")
    s = get_store()
    if hasattr(s, "pool"):
        _ensure_clicks_table(s)
        with s.pool.connection() as c:
            rows = _tuples(c).execute(
                "SELECT profile_key, COUNT(*)::int FROM profile_clicks WHERE app = %s GROUP BY profile_key",
                (app,),
            ).fetchall()
            log.info("profile_clicks read public app=%s count=%d", app, len(rows))
            return {r[0]: r[1] for r in rows}
    counts: dict[str, int] = {}
    for x in _MEM_CLICKS:
        if x["app"] == app:
            counts[x["profile_key"]] = counts.get(x["profile_key"], 0) + 1
    log.info("profile_clicks read public (mem) app=%s count=%d", app, len(counts))
    return counts


@app.get("/admin/profile-clicks/{profile_key}")
def admin_profile_click_detail(profile_key: str, admin: CurrentUser = Depends(require_admin)):
    """Admin: drill down into who clicked a specific profile and how many times."""
    log.info("profile_clicks detail admin app=%s key=%s admin=%s", admin.app, profile_key, admin.user_id)
    return _clicks_for_profile(get_store(), admin.app, profile_key)
