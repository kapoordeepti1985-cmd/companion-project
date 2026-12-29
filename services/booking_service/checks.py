"""Background checks on helpers. Our team does each check (a call, the ID in hand, a police certificate, a former
employer) and records the result here: what was checked, when, and until when it counts. The ID and PAN a
helper sends are in kyc.py; approving them there records the ID check here. Care tasks (services that need a care clearance) go only to helpers whose required checks passed and are
in date, while Admin → Features → "Background checks for care work" is on."""
from __future__ import annotations

import datetime as dt
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, crypto, features
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import now

from .clock import today

router = APIRouter()
KINDS = {"id": "ID check", "address": "Address check", "police": "Police check", "references": "References"}
REQUIRED = ("id", "police")   # for care tasks


def _rows(user_id) -> dict:
    return {r["kind"]: r for r in get_store().select("helper_checks", {"user_id": user_id})}


def _counts(r: dict | None) -> bool:
    return bool(r) and r["status"] == "passed" and (not r.get("valid_until") or r["valid_until"] >= today())


def missing(user_id) -> list[str]:
    """The names of the required checks this helper hasn't passed, or whose date has run out."""
    if not features.on("background_checks"):
        return []
    rows = _rows(user_id)
    return [KINDS[k] for k in REQUIRED if not _counts(rows.get(k))]


def public(user_id) -> list[dict]:
    """What customers see: only checks that passed and are in date."""
    rows = _rows(user_id)
    return [{"kind": k, "label": label, "checked_on": rows[k]["checked_on"].isoformat()}
            for k, label in KINDS.items() if _counts(rows.get(k))]


def listing(user_id, notes: bool = False) -> list[dict]:
    """Every check with its state, for the helper; admins also see the notes."""
    rows, out = _rows(user_id), []
    for k, label in KINDS.items():
        r = rows.get(k) or {}
        state = r.get("status") or "none"
        if state == "passed" and not _counts(r):
            state = "out_of_date"
        row = {"kind": k, "label": label, "required": k in REQUIRED, "state": state,
               "checked_on": r["checked_on"].isoformat() if r.get("checked_on") else None,
               "valid_until": r["valid_until"].isoformat() if r.get("valid_until") else None}
        if notes:
            row["note"] = crypto.decrypt(r.get("note")) or ""
        out.append(row)
    return out


class CheckIn(BaseModel):
    status: str = Field(pattern="^(passed|failed|pending)$")
    checked_on: dt.date | None = None
    valid_until: dt.date | None = None
    note: str = Field("", max_length=300)


@router.put("/admin/helpers/{user_id}/checks/{kind}")
def record_check(user_id: uuid.UUID, kind: str, body: CheckIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    if kind not in KINDS:
        raise HTTPException(400, "Unknown check")
    if not s.get("helper_profiles", {"user_id": user_id}):
        raise HTTPException(404, "No helper profile")
    day = body.checked_on or today()
    if day > today():
        raise HTTPException(400, "The day of the check can't be in the future")
    if body.valid_until and body.valid_until < day:
        raise HTTPException(400, "\"Valid until\" must be after the day of the check")
    if kind == "police" and body.status == "passed" and not body.valid_until:
        raise HTTPException(400, "Add until when the police check counts")
    audit.record(admin, "helper.check", "user", user_id, {"kind": kind, "status": body.status, "checked_on": day.isoformat()}, request)
    s.insert("helper_checks", {"user_id": user_id, "kind": kind, "status": body.status, "checked_on": day,
                               "valid_until": body.valid_until, "note": crypto.encrypt(body.note.strip()) or None,
                               "checked_by": admin.user_id, "updated_at": now()})
    return {"checks": listing(user_id, notes=True), "missing": missing(user_id), "upcoming": upcoming(user_id)}


def upcoming(user_id) -> int:
    """Jobs this helper has taken and not started, so the team can act when a check fails."""
    s, n = get_store(), 0
    for r in s.select("assignments_by_helper", {"helper_id": user_id}, limit=500):
        a = s.get("task_assignments", {"task_id": r["task_id"], "helper_id": user_id})
        t = s.get("tasks", {"task_id": r["task_id"]})
        n += bool(a and t and a["status"] == "assigned" and t["status"] in ("open", "assigned"))
    return n
