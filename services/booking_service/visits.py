"""During a visit: photos from the helper (only when the customer agreed) and the SOS button."""
from __future__ import annotations

import datetime as dt
import io
import logging
import os
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

from common import features, internal
from common.config import settings
from common.security import CurrentUser, current_user_for_files
from common.store import get_store
from common.web import new_id, now

from . import family, tasks as T

router = APIRouter()
log = logging.getLogger("visits")
MAX_BYTES, MAX_PHOTOS, MAX_SIDE, MAX_PIXELS = 8_000_000, 8, 1600, 60_000_000


def _path(task_id, photo_id) -> str:
    return os.path.join(settings.media_dir, "visits", str(task_id), f"{photo_id}.jpg")


def _clean(data: bytes) -> bytes:
    """A smaller JPEG with nothing but the picture: the place and phone details that cameras add are dropped."""
    try:
        img = Image.open(io.BytesIO(data), formats=("JPEG", "PNG", "WEBP"))
        if img.width * img.height > MAX_PIXELS:
            raise HTTPException(400, "This photo is too large")
        img = ImageOps.exif_transpose(img).convert("RGB")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(400, "Use a JPG, PNG or WebP photo")
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=82)
    return out.getvalue()


@router.post("/tasks/{task_id}/photos", dependencies=[Depends(features.needs("visit_photos"))])
def add_photo(task_id: uuid.UUID, file: UploadFile = File(...), user: CurrentUser = Depends(T._helper_app)):
    s, t = get_store(), T._get(task_id)
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not a or a["status"] != "started":
        raise HTTPException(409, "You can add photos after you start the visit and before you finish it")
    if not t.get("photos_ok"):
        raise HTTPException(403, "The customer didn't ask for photos from this visit")
    if len(s.select("task_photos", {"task_id": task_id})) >= MAX_PHOTOS:
        raise HTTPException(400, f"You can add up to {MAX_PHOTOS} photos")
    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(400, "Photos must be under 8 MB")
    data, photo_id = _clean(data), new_id()
    path = _path(task_id, photo_id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)
    s.insert("task_photos", {"task_id": task_id, "photo_id": photo_id, "helper_id": user.user_id, "created_at": now()})
    return {"photos": T._photos(task_id)}


@router.get("/tasks/{task_id}/photos/{photo_id}")
def photo(task_id: uuid.UUID, photo_id: uuid.UUID, viewer: CurrentUser = Depends(current_user_for_files)):
    """The customer, family they shared the visits with, our team, and the helper until the job is over."""
    t = get_store().get("tasks", {"task_id": task_id})
    ok = t and viewer.app == T.APP and (viewer.admin or viewer.user_id == t["customer_id"] or family.follows(viewer.user_id, t) or (
        t["status"] in T.LIVE and any(a["helper_id"] == viewer.user_id and a["status"] != "left" for a in T._assignments(task_id))))
    path = _path(task_id, photo_id)
    if not ok or not get_store().get("task_photos", {"task_id": task_id, "photo_id": photo_id}) or not os.path.isfile(path):
        raise HTTPException(404, "Not found")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.delete("/tasks/{task_id}/photos/{photo_id}")
def remove_photo(task_id: uuid.UUID, photo_id: uuid.UUID, user: CurrentUser = Depends(T._companion_app)):
    """The customer at any time; the helper until they finish."""
    s, t = get_store(), T._get(task_id)
    a = s.get("task_assignments", {"task_id": task_id, "helper_id": user.user_id})
    if not s.get("task_photos", {"task_id": task_id, "photo_id": photo_id}) or not (
            user.user_id == t["customer_id"] or user.admin or (a and a["status"] == "started")):
        raise HTTPException(404, "Not found")
    _delete(task_id, photo_id)
    return {"photos": T._photos(task_id)}


def _delete(task_id, photo_id) -> None:
    try:
        os.remove(_path(task_id, photo_id))
    except FileNotFoundError:
        pass
    get_store().delete("task_photos", {"task_id": task_id, "photo_id": photo_id})


def erase_photos(customer_id) -> None:
    """The customer's account is deleted for good."""
    s = get_store()
    for r in s.select("tasks_by_customer", {"customer_id": customer_id}):
        for p in s.select("task_photos", {"task_id": r["task_id"]}):
            _delete(r["task_id"], p["photo_id"])


# ---------------- SOS ----------------

class SosIn(BaseModel):
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    note: str = Field("", max_length=300)


@router.post("/tasks/{task_id}/sos")
def sos(task_id: uuid.UUID, body: SosIn, user: CurrentUser = Depends(T._companion_app)):
    """Tells our team (Admin → Reports) and everyone on the visit. It doesn't call an ambulance or the police: the page
    says to call 112 first."""
    s, t = get_store(), T._get(task_id)
    helpers = [a["helper_id"] for a in T._assignments(task_id) if a["status"] != "left"]
    who = "customer" if user.user_id == t["customer_id"] else "helper" if user.user_id in helpers else \
        "family" if family.follows(user.user_id, t) else None
    if not who:
        raise HTTPException(404, "Task not found")
    if t["status"] not in ("assigned", "in_progress", "done", "disputed") or not helpers:
        raise HTTPException(409, "This booking isn't running. In an emergency call 112.")
    recent = [r for r in s.select("task_alerts", {"task_id": task_id})
              if r["user_id"] == user.user_id and r["created_at"] > now() - dt.timedelta(minutes=2)]
    if not recent:   # pressed again and again: one alert, not ten
        s.insert("task_alerts", {"task_id": task_id, "alert_id": new_id(), "user_id": user.user_id, "who": who, "created_at": now()})
        where = f" Position: {body.lat:.5f}, {body.lon:.5f}." if body.lat is not None and body.lon is not None else ""
        name = (T._names([user.user_id]).get(str(user.user_id)) or {}).get("display_name") or "Someone"
        for uid, link in [(t["customer_id"], "task"), *((h, "job") for h in helpers), *((m, "family") for m in family.followers(t))]:
            if uid != user.user_id:
                T._notify(uid, "visit_sos", {"task_id": str(task_id), "title": t["service_name"], "name": name, "to": link})
        internal.post(settings.profile_url, "/internal/reports", {
            "reporter_id": str(user.user_id), "reported_id": str(t["customer_id"] if who == "helper" else helpers[0]),
            "context_type": "task", "context_id": str(task_id), "reason": "sos",
            "details": f"SOS from the {who} during {t['service_name']} at {t.get('area') or t.get('city')}. {body.note}{where} Phone numbers: Admin, Helper tasks."})
    return {"ok": True, "alerts": T._alerts(task_id)}
