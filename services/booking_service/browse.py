"""Browse helpers: the public page with every approved helper, and the photo a helper agreed to show there.

What a visitor sees: first name, city, rating, jobs done, checks passed, their own words and services. Never a price
(it shows when the booking is confirmed), a surname, a college, a phone number or an address.

The photo is the helper's own choice (Helper profile → "Show my photo on the website", off until they switch it on), and
our team looks at it first (Admin → Helper approvals). A new photo is looked at again. Until then the page shows the
first letter of the name.
"""
from __future__ import annotations

import functools
import hashlib
import io
import os
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image, ImageOps
from pydantic import BaseModel

from common import audit, features
from common.config import settings
from common.request_context import site as current_site
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import now

from . import tasks as T

router = APIRouter()
PAGE = 24
KEEP_SECONDS = 60   # the list is made again after this
PHOTO_WIDTH, PHOTO_HEIGHT = 640, 480
_cache: dict = {}


# ---------------- the photo ----------------

def _photo_key(user_id) -> str | None:
    """The file of their first profile photo."""
    rows = [r for r in get_store().select("photos_by_user", {"user_id": user_id}) if r["status"] == "approved"]
    return min(rows, key=lambda r: r["position"])["storage_key"] if rows else None


def photo_state(h: dict | None) -> str:
    """none: no profile photo; off: they didn't agree; waiting: our team must look at it; shown."""
    key = _photo_key(h["user_id"]) if h else None
    if not key:
        return "none"
    if not h.get("photo_public"):
        return "off"
    return "shown" if h.get("photo_checked") == key else "waiting"


def _photo_url(h: dict) -> str | None:
    if photo_state(h) != "shown":
        return None
    return f"/helpers/photo/{h['user_id']}?v={hashlib.sha256(h['photo_checked'].encode()).hexdigest()[:10]}"


@functools.lru_cache(maxsize=200)
def _small(path: str) -> bytes:
    """Cut to the size of the card, without the place and phone details that cameras add."""
    img = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    img = ImageOps.fit(img, (PHOTO_WIDTH, PHOTO_HEIGHT), centering=(0.5, 0.25))   # faces are near the top
    out = io.BytesIO()
    img.save(out, "JPEG", quality=80)
    return out.getvalue()


@router.get("/helpers/photo/{user_id}")
def public_photo(user_id: uuid.UUID):
    """Public: the photo of a helper who agreed to show it, once our team looked at it."""
    h = T._helper(user_id)
    if not h or not features.on("helper_browse") or not _listed(h) or photo_state(h) != "shown":
        raise HTTPException(404, "Not found")
    try:
        data = _small(os.path.join(settings.media_dir, h["photo_checked"]))
    except (OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(404, "Not found")
    # five minutes, so that a photo a helper hides is soon gone everywhere
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff"})


class ShowIn(BaseModel):
    show: bool


@router.put("/helpers/me/photo")
def show_my_photo(body: ShowIn, user: CurrentUser = Depends(T._helper_app)):
    if not T._helper(user.user_id):
        raise HTTPException(409, "Choose your services first")
    get_store().update("helper_profiles", {"user_id": user.user_id},
                       {"photo_public": body.show, "photo_public_at": now()})   # when they agreed, or stopped
    _cache.clear()
    return {"state": photo_state(T._helper(user.user_id))}


@router.post("/admin/helpers/{user_id}/photo")
def check_photo(user_id: uuid.UUID, body: ShowIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Our team looked at the photo: show it, or take it off the website."""
    h = T._helper(user_id)
    if not h:
        raise HTTPException(404, "No helper profile")
    if body.show and not h.get("photo_public"):
        raise HTTPException(409, "This helper didn't agree to show their photo on the website")
    key = _photo_key(user_id)
    if body.show and not key:
        raise HTTPException(409, "This helper has no photo")
    audit.record(admin, "helper.photo", "user", user_id, {"show": body.show}, request)
    get_store().update("helper_profiles", {"user_id": user_id}, {"photo_checked": key if body.show else None})
    _cache.clear()
    return {"state": photo_state(T._helper(user_id))}


# ---------------- the list ----------------

def _listed(h: dict) -> bool:
    """Approved, and their account wasn't suspended or closed since."""
    return h["status"] == "approved" and (get_store().get("users", {"user_id": h["user_id"]}) or {}).get("status") == "active"


def _card(h: dict, profile: dict | None, items: list[dict]) -> dict | None:
    does = [i for i in items if not i.get("for_business") and T._can_do(h, i)]   # teams for businesses can't be picked by name
    if not profile or not does or (settings.production and profile.get("is_fake")):
        return None
    t = T._trust(h, profile)
    return {"helper_id": str(h["user_id"]), "name": T._first_name(profile), "city": h.get("city"), "about": h.get("about"),
            "photo": _photo_url(h), "rating": t["rating"], "ratings": t["ratings"], "tasks_done": t["tasks_done"],
            "checks": t["checks"], "services": [{"slug": i["slug"], "name": i["name"]} for i in does]}


def _all() -> list[dict]:
    """Every helper on the page, best rated first."""
    site = current_site.get()
    hit = _cache.get(site)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    rows = sorted((h for h in get_store().scan("helper_profiles", limit=20000) if _listed(h)), key=T._rank, reverse=True)
    names, items = {}, T._services()
    for n in range(0, len(rows), 200):   # the profile service answers for 200 people at a time
        names.update(T._names([h["user_id"] for h in rows[n:n + 200]]))
    out = [c for h in rows if (c := _card(h, names.get(str(h["user_id"])), items))]
    if names or not rows:   # not when the profile service didn't answer
        _cache[site] = (time.monotonic() + KEEP_SECONDS, out)
    return out


def _needs_page():
    features.require("helper_browse")
    features.require("task_booking")
    if features.on(features.HIRING):   # nobody can book yet
        raise HTTPException(404, "This page opens when booking opens")


@router.get("/helpers/browse", dependencies=[Depends(_needs_page)])
def browse(service: str = "", city: str = "", q: str = "", page: int = 1):
    """Public. cities: only the ones with a helper."""
    cards = _all()
    cities = sorted({c["city"] for c in cards if c["city"]})
    words = q.lower().split()[:6]

    def fits(c):
        text = " ".join([c["name"], c["city"] or "", c["about"] or "", *(s["name"] for s in c["services"])]).lower()
        return (not service or any(s["slug"] == service for s in c["services"])) and (not city or c["city"] == city) \
            and all(w in text for w in words)
    found = [c for c in cards if fits(c)]
    start = (max(1, page) - 1) * PAGE
    return {"helpers": found[start:start + PAGE], "total": len(found), "more": len(found) > start + PAGE, "cities": cities}


@router.get("/helpers/card/{user_id}", dependencies=[Depends(_needs_page)])
def card(user_id: uuid.UUID):
    """Public: one of them, for the booking that starts from their card."""
    c = next((c for c in _all() if c["helper_id"] == str(user_id)), None)
    if not c:
        raise HTTPException(404, "This helper isn't available any more")
    return c
