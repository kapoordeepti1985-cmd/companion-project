"""Admin → Helper approvals → "Ask by email": asks a helper to finish the ID check or the face check
(selfie), and tells them that our team does the police check. The words are in common/notices.py ("check_needed"); the helper's name is filled in there. The helper also
sees it under the bell. Nobody is asked for something that is done or waits for our own look."""
from __future__ import annotations

import datetime as dt
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from common import audit, features, internal, notices
from common.config import settings
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import now

from . import checks, kyc

router = APIRouter()
KINDS = {"id": "ID check", "face": "Face check", "police": "Police check"}
AGAIN_AFTER = dt.timedelta(hours=24)   # emailing a whole list leaves out whoever was asked in this time
POLICE_READY = False   # the police email waits for the owner's yes to its words: until then there is no button and nothing is sent
KIND = "^(id|face|police)$"


def _id_state(user_id) -> str:
    if not features.on("helper_kyc"):
        return "off"   # the page where they send it is switched off
    k = kyc.state(user_id)
    if k["missing"]:
        return "todo"
    return "done" if k["status"] == "approved" else "waiting"


def _face_state(user_id, verified: bool) -> str:
    if verified:
        return "done"
    last = get_store().select("verifications_by_user", {"user_id": user_id}, limit=1)
    return "waiting" if last and last[0]["status"] == "pending" else "todo"


def _police_state(user_id) -> str:
    if not POLICE_READY:
        return "off"
    state = next(c["state"] for c in checks.listing(user_id) if c["kind"] == "police")
    return {"passed": "done", "failed": "failed"}.get(state, "todo")


def listing(h: dict, verified: bool) -> list[dict]:
    """state: todo (can be asked), waiting (sent, our team looks at it), done, failed, off; and when we last asked."""
    uid = h["user_id"]
    sent = {r["kind"]: r["sent_at"] for r in get_store().select("helper_check_emails", {"user_id": uid})}
    states = {"id": _id_state(uid), "face": _face_state(uid, verified), "police": _police_state(uid)}
    return [{"kind": k, "label": label, "state": states[k], "sent_at": sent[k].isoformat() if sent.get(k) else None}
            for k, label in KINDS.items()]


def _payload(user_id, kind: str, note: str) -> dict:
    p = {"check": kind, "note": note.strip()}
    if kind == "id" or (kind == "police" and features.on("helper_kyc")):   # our team needs the ID for the police check
        p["missing"] = kyc.state(user_id)["missing"]
    return p


def _why_not(user_id, kind: str) -> tuple[str | None, dict | None]:
    """(why this helper can't be emailed, or None; the account)."""
    s = get_store()
    h, u = s.get("helper_profiles", {"user_id": user_id}), s.get("users", {"user_id": user_id})
    if not h or not u:
        return "No helper profile", None
    if h["status"] == "rejected":
        return "Rejected as a helper", u
    if not u.get("email") or u["email"].endswith(".test") or u.get("status") in ("deleted", "banned", "deactivated"):
        return "This account gets no emails", u
    p = s.get("profiles", {"user_id": user_id}) or {}
    row = next(r for r in listing(h, bool(p.get("is_verified"))) if r["kind"] == kind)
    return {"todo": None, "done": "Already done", "waiting": "Already sent, waiting for your check", "failed": "Recorded as not passed",
            "off": "Switched off"}[row["state"]], u


@router.get("/admin/helpers/{user_id}/check-email/{kind}")
def preview(user_id: uuid.UUID, kind: str, note: str = "", admin: CurrentUser = Depends(require_admin)):
    """The email as this helper would get it."""
    if kind not in KINDS:
        raise HTTPException(404, "Unknown check")
    why, u = _why_not(user_id, kind)
    if why:
        raise HTTPException(409, why)
    subject, text, _ = notices.render("check_needed", _payload(user_id, kind, note[:500]), u)
    return {"to": u["email"], "subject": subject, "text": text}


class AskIn(BaseModel):
    kind: str = Field(pattern=KIND)
    user_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    note: str = Field("", max_length=500)
    again: bool = False   # also to someone who was asked in the last 24 hours


@router.post("/admin/helpers/check-emails")
def ask(body: AskIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    s, t, sent, skipped = get_store(), now(), [], []
    for uid in dict.fromkeys(body.user_ids):
        why, _ = _why_not(uid, body.kind)
        last = s.get("helper_check_emails", {"user_id": uid, "kind": body.kind})
        if not why and not body.again and last and last["sent_at"] > t - AGAIN_AFTER:
            why = "Asked in the last 24 hours"
        if not why:
            try:
                internal.post(settings.chat_url, "/internal/notify",
                              {"user_id": str(uid), "kind": "check_needed", "payload": _payload(uid, body.kind, body.note)})
            except HTTPException:
                why = "Couldn't be sent. Please try again."
        if why:
            skipped.append({"user_id": str(uid), "why": why})
            continue
        s.insert("helper_check_emails", {"user_id": uid, "kind": body.kind, "sent_at": t, "sent_by": admin.user_id})
        audit.record(admin, "helper.check_email", "user", uid, {"kind": body.kind}, request)
        sent.append(str(uid))
    return {"sent": sent, "skipped": skipped}


def erase(user_id) -> None:
    s = get_store()
    for r in s.select("helper_check_emails", {"user_id": user_id}):
        s.delete("helper_check_emails", {"user_id": user_id, "kind": r["kind"]})
