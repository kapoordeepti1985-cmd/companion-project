"""Profile service: profiles, photos, nearby search, activities, cities, blocks, reports,
selfie verification. Port 8002."""
from __future__ import annotations

import datetime as dt
import hashlib
import os
import random
import re
import threading
import uuid

from fastapi import Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from common import audit, catalogue, geo, images, inbox, internal, jobs, pincodes, sample_data, sample_people
from common.config import settings
from common.security import CurrentUser, current_user, current_user_for_files, hash_secret, require_admin, require_internal
from common.site_settings import APPS, site_settings as site_settings_of
from common.store import get_store
from common.textsafety import mask_contacts
from common.visits import ROBOTS, MEM_CLICKS as _MEM_CLICKS, MEM_VISITS as _MEM_VISITS, clicks_for_profile as _clicks_for_profile, ensure_tables as _ensure_clicks_table, tuples as _tuples
from common.web import client_ip, create_app, jsonable, new_id, now

app = create_app("profile-service")

# A starter list of Indian cities (approximate centres). Load the free GeoNames list for more.
from common.cities import CITIES  # noqa: E402
MAX_PHOTO_BYTES = 6 * 1024 * 1024


import logging

log = logging.getLogger("profile")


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


@app.on_event("startup")
def _clean_old_photos():
    """Photos sent before we removed hidden details (the place a photo was taken) are cleaned once."""
    def one_site():
        n = 0
        for r in get_store().scan("photos_by_user", limit=1_000_000):
            key = r["storage_key"] or ""
            if key and not key.startswith("https://"):
                n += images.clean_file(os.path.join(settings.media_dir, key))
        if n:
            log.info("removed hidden details from %d photos", n)

    def run():
        try:
            from common import sites
            sites.each(one_site)
        except Exception:   # never stop the service over a clean-up; the next start tries again
            log.exception("cleaning old photos failed")
    threading.Thread(target=run, daemon=True).start()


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
    if not new.get("geohash5") or not _app_status_ok(new["user_id"]):   # suspended or banned: stays out of every list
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

GOALS = ("long_term", "short_term", "friends", "figuring_out")
MAX_DATING_ACTIVITIES = 3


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
        if user.app == "dating" and mask_contacts(body.display_name)[1]:
            raise HTTPException(400, "Use only your first name here, without a number or a handle")
        values["display_name"] = body.display_name.strip() or old["display_name"]
    if body.bio is not None:
        values["bio"], hidden = mask_contacts(body.bio.strip())
        if hidden:
            note = "Phone numbers, emails and handles are hidden from bios."
    if body.gender is not None:
        values["gender"] = body.gender
    for f in ("height_cm", "job_title", "relationship_goal"):   # sent empty: the person cleared it
        if f in body.model_fields_set:
            values[f] = getattr(body, f) or None
    if values.get("relationship_goal") and values["relationship_goal"] not in GOALS:
        raise HTTPException(400, f"relationship_goal must be one of {list(GOALS)}")
    if user.app == "dating" and values.get("job_title"):
        values["job_title"], hidden = mask_contacts(values["job_title"].strip())
        if hidden:
            note = "Phone numbers, emails and handles are hidden from profiles."
    if body.ai_simulation_enabled is not None:
        values["ai_simulation_enabled"] = body.ai_simulation_enabled
    if body.languages is not None:
        values["languages"] = {mask_contacts(x.strip()[:30])[0] for x in body.languages[:15] if x.strip()}
    if body.activity_slugs is not None:
        allowed = {a["slug"] for a in catalogue.for_app(user.app)}
        bad = [x for x in body.activity_slugs if x not in allowed]
        if bad:
            raise HTTPException(400, f"Unknown activities: {bad}")
        if user.app == "dating" and len(body.activity_slugs) > MAX_DATING_ACTIVITIES:
            raise HTTPException(400, f"Pick up to {MAX_DATING_ACTIVITIES} activities")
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


async def _photo_from(file: UploadFile) -> tuple[bytes, str, int]:
    data = await file.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise HTTPException(400, "Photos must be under 6 MB")
    try:
        return await run_in_threadpool(images.clean, data)
    except ValueError:
        raise HTTPException(400, "Use a JPG, PNG or WebP photo")


def _ask_team(app_name: str, what: str, every_minutes: int = 60) -> None:
    """Dating: an email to our team that something waits in Admin. Waiting photos and selfies: at most one an hour."""
    if app_name != "dating":
        return
    try:
        s, t, key = get_store(), now(), f"team:{what}"
        if every_minutes and s.select("contact_rate", {"sender": key}, ranges=[("created_at", ">", t - dt.timedelta(minutes=every_minutes))]):
            return
        s.insert("contact_rate", {"sender": key, "created_at": t}, ttl=86400)
        jobs.enqueue("email.team", {"app": app_name, "what": what})   # the auth service sends it
    except Exception:
        log.exception("could not tell the team about %s", what)


@app.post("/profiles/me/photos")
async def upload_photo(position: int = Form(...), file: UploadFile = File(...),
                       user: CurrentUser = Depends(current_user)):
    if not 0 <= position <= 8:
        raise HTTPException(400, "Position must be 0 to 8")
    data, ext, looks = await _photo_from(file)
    photo_id = new_id()
    key = f"{user.user_id}/{photo_id}.{ext}"
    path = os.path.join(settings.media_dir, key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    s = get_store()
    old = s.get("photos_by_user", {"user_id": user.user_id, "position": position})
    s.insert("photos_by_user", {"user_id": user.user_id, "position": position, "photo_id": photo_id,
                                "storage_key": key, "created_at": now(),
                                # dating photos show to others only after an admin approves them (Admin → Photo checks)
                                "status": "pending" if user.app == "dating" else "approved", "phash": looks})
    if user.app == "dating":
        s.insert("photos_by_phash", {"phash": looks, "photo_id": photo_id, "user_id": user.user_id})
        _ask_team(user.app, "photo")
    if old:
        _remove_photo_file(s, old)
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
        _remove_photo_file(s, row)
    _drop_stale_badge(user)
    p = s.get("profiles", {"user_id": user.user_id})
    _reindex(p, p)
    return {"photos": _photos(user.user_id)}


def _remove_photo_file(s, row: dict) -> None:
    if row.get("phash") is not None:
        s.delete("photos_by_phash", {"phash": row["phash"], "photo_id": row["photo_id"]})
    try:
        os.remove(os.path.join(settings.media_dir, row["storage_key"]))
    except OSError:
        pass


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
        same = {x["user_id"] for x in s.select("photos_by_phash", {"phash": r["phash"]})} - {r["user_id"]} if r.get("phash") is not None else set()
        out.append({"same_photo": sorted((s.get("profiles", {"user_id": x}) or {}).get("display_name") or "Someone" for x in same),   # also on these accounts
                    "user_id": str(r["user_id"]), "photo_id": str(r["photo_id"]), "url": media_url(r["storage_key"]),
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
    if not p or p["app"] != user.app or (user.app == "dating" and not _app_status_ok(user_id)):
        raise HTTPException(404, "Profile not found")
    out = summary(p)
    if user.app == "dating":
        for k in ("birth_year", "is_fake", "ai_simulation_enabled"):
            del out[k]
    out["photos"] = [x for x in _photos(user_id) if x["status"] == "approved"]
    return out


# ---------------- selfie verification (reviewed by your team) ----------------

CHALLENGES = ["turn your head left", "turn your head right", "blink twice", "smile", "touch your ear",
              "show a thumbs up", "look up"]
POSE_SECONDS = 1800


@app.get("/verification/challenge")
def challenge(user: CurrentUser = Depends(current_user)):
    return {"challenge": _poses(user.user_id)[0]}


def _poses(user_id) -> list[str]:
    """The pose asked of this person now, and the one before it. Worked out from a secret, so the browser can't choose it."""
    turn = int(now().timestamp() // POSE_SECONDS)
    return [", then ".join(random.Random(hash_secret(f"pose:{user_id}:{t}")).sample(CHALLENGES, 2)) for t in (turn, turn - 1)]


@app.post("/verification/selfie")
async def submit_selfie(challenge: str = Form(...), file: UploadFile = File(...),
                        user: CurrentUser = Depends(current_user)):
    data, ext, _ = await _photo_from(file)
    vid = new_id()
    key = f"private/{user.user_id}/{vid}.{ext}"
    path = os.path.join(settings.media_dir, key)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    s, t = get_store(), now()
    s.insert("verifications_by_user", {"user_id": user.user_id, "created_at": t, "verification_id": vid,
                                       "kind": "selfie", "evidence_key": key,
                                       "challenge": challenge if challenge in (poses := _poses(user.user_id)) else poses[0],
                                       "status": "pending"})
    s.insert("verification_queue", {"status": "pending", "day": t.date(), "created_at": t,
                                    "verification_id": vid, "user_id": user.user_id, "kind": "selfie"})
    _ask_team(user.app, "selfie")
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
    if not s.get("users", {"user_id": body.user_id}):
        raise HTTPException(404, "Person not found")
    s.insert("blocks_by_blocker", {"blocker_id": user.user_id, "blocked_id": body.user_id, "created_at": now()})
    s.insert("blocks_by_blocked", {"blocked_id": body.user_id, "blocker_id": user.user_id})
    # end the match (dating) and close any chat between the two
    if user.app == "dating":
        try:
            internal.post(settings.match_url, "/internal/matches/end-between", {"a": str(user.user_id), "b": str(body.user_id)})
        except HTTPException:
            pass   # every list and call checks the block itself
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


REPORTS_PER_DAY = 20


class ReportIn(BaseModel):
    reported_id: uuid.UUID
    context_type: str = Field("profile", max_length=30)
    context_id: str | None = Field(None, max_length=80)
    reason: str
    details: str | None = Field(default=None, max_length=1000)


@app.post("/safety/reports")
def report(body: ReportIn, user: CurrentUser = Depends(current_user)):
    if body.reason not in REASONS:
        raise HTTPException(400, f"Reason must be one of {sorted(REASONS)}")
    s, t, rid = get_store(), now(), new_id()
    if body.reported_id == user.user_id:
        raise HTTPException(400, "You can't report yourself")
    if _app_of(body.reported_id) != user.app:
        raise HTTPException(404, "Person not found")
    sent = {"sender": f"report:{user.user_id}"}
    if len(s.select("contact_rate", sent, ranges=[("created_at", ">", t - dt.timedelta(days=1))])) >= REPORTS_PER_DAY:
        raise HTTPException(429, "You have sent many reports today. We are looking at them. If you are in danger, call 112.")
    s.insert("contact_rate", {**sent, "created_at": t}, ttl=86400)
    row = {"report_id": rid, "reporter_id": user.user_id, "reported_id": body.reported_id,
           "context_type": body.context_type, "context_id": body.context_id, "reason": body.reason,
           "details": body.details, "status": "open", "created_at": t}
    s.insert("reports", row)
    s.insert("reports_by_status", {"status": "open", "day": t.date(), "created_at": t, "report_id": rid,
                                   "reported_id": body.reported_id, "reason": body.reason})
    s.insert("reports_by_reported", {"reported_id": body.reported_id, "created_at": t, "report_id": rid,
                                     "reason": body.reason})
    _ask_team(user.app, "report", every_minutes=0)
    return {"report_id": str(rid), "status": "open"}


# ---------------- internal ----------------

@app.get("/internal/profiles/{user_id}", dependencies=[Depends(require_internal)])
def internal_profile(user_id: uuid.UUID):
    p = get_store().get("profiles", {"user_id": user_id})
    if not p:
        raise HTTPException(404, "No profile")
    out = {**summary(p), "active": _app_status_ok(user_id)}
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
            out[str(i)] = {**summary(p), "active": _app_status_ok(i)}
    return out


@app.post("/internal/sample-people/{user_id}", dependencies=[Depends(require_internal)])
def internal_sample_people(user_id: uuid.UUID):
    """Testing only: a few sample people near this member (common/sample_people.py)."""
    p = get_store().get("profiles", {"user_id": user_id})
    if not settings.sample_people or not p or p["app"] != "dating" or p.get("lat") is None:
        return {"added": 0}

    def save(owner, data):
        key = f"{owner}/{uuid.uuid4().hex}.jpg"
        path = os.path.join(settings.media_dir, key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        return key

    known = {a["slug"] for a in catalogue.for_app("dating")}
    age = dt.date.today().year - (p.get("birth_year") or dt.date.today().year - 30)
    return {"added": sample_people.ensure(get_store(), p["lat"], p["lon"], age, known, p.get("city_id"), save)}


@app.post("/internal/site-setup", dependencies=[Depends(require_internal)])
def internal_site_setup():
    """A new website (Admin → Websites): its cities and activities."""
    seed()
    return {"ok": True}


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
        _remove_photo_file(s, row)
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


# ---------------- website settings (saved in admin-service) ----------------

@app.get("/site/settings")
def site_settings(app: str):
    """Public: the website loads this on every page to show the right names and contact details."""
    if app not in APPS:
        raise HTTPException(400, "Unknown app")
    return site_settings_of(app)


# ---------------- the look of each website (Admin → Websites) ----------------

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


# ---------------- profile click tracking ----------------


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


@app.get("/profiles/me/clicks")
def my_profile_clicks(user: CurrentUser = Depends(current_user)):
    """Authenticated profile owner: see total views and who clicked how many times."""
    log.info("profile_clicks read owner app=%s user=%s", user.app, user.user_id)
    return _clicks_for_profile(get_store(), user.app, str(user.user_id))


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
        ua = "bot" if re.search(ROBOTS, ua, re.I) else ""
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


