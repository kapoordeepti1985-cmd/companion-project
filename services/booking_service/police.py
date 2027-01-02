"""What our team needs to apply for a helper's police check: father's or husband's name, current and permanent address, a
proof of address, a photo of the helper like a passport photo, and consent. Our team applies and records the result in Admin → Helper approvals (checks.py);
helpers are never asked for a certificate.

The name and addresses are stored encrypted, and so are the photos (next to the ID in MEDIA_DIR/kyc, so kyc.erase removes it).
Only admins can open them, and each look is in the audit log. The back of an Aadhaar card shows the number too: the page covers
it before the photo is sent, and an admin sends back a photo that still shows it, which deletes it."""
from __future__ import annotations

import os
import re
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from common import audit, crypto, features
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import new_id, now

from . import kyc, tasks as T

router = APIRouter()
PROOFS = {"aadhaar": "Aadhaar card (back)", "voter_id": "Voter ID", "driving_licence": "Driving licence", "passport": "Passport",
          "ration_card": "Ration card", "utility_bill": "Electricity, water or phone bill", "rent_agreement": "Rent agreement", "bank_passbook": "Bank passbook"}
PIN = re.compile(r"(?<!\d)[1-9]\d{2} ?\d{3}(?!\d)")
SECRET = ("relative_name", "current_address", "permanent_address")


def _row(user_id) -> dict | None:
    return get_store().get("helper_police", {"user_id": user_id})


def state(user_id) -> dict:
    """Safe for lists. status: none, sent or rejected (to be sent again)."""
    r = _row(user_id)
    return {"status": r["status"] if r else "none", "reason": (r or {}).get("reason")}


def missing(user_id) -> bool:
    return features.on("helper_police") and state(user_id)["status"] != "sent"


def _mine(user_id) -> dict:
    r = _row(user_id) or {}
    return {"required": features.on("helper_police"), **state(user_id), "proof_types": PROOFS, "proof_type": r.get("proof_type"),
            **{k: crypto.decrypt(r.get(k)) for k in SECRET}}


@router.get("/helpers/me/police")
def my_details(user: CurrentUser = Depends(T._helper_app)):
    return _mine(user.user_id)


def _address(text: str, which: str) -> str:
    text = " ".join(text.split())
    if len(text) < 15 or not PIN.search(text):
        raise HTTPException(400, f"Write your full {which} address with the 6-digit pincode")
    return text


@router.post("/helpers/me/police", dependencies=[Depends(features.needs("helper_police"))])
def send_details(relative_name: str = Form(..., max_length=120), current_address: str = Form(..., max_length=400),
                 permanent_address: str = Form(..., max_length=400), proof_type: str = Form(...), covered: bool = Form(False),
                 agree: bool = Form(False), proof_file: UploadFile = File(...), photo_file: UploadFile = File(...),
                 user: CurrentUser = Depends(T._helper_app)):
    uid = user.user_id
    if not T._helper(uid):
        raise HTTPException(409, "Choose your services first")
    if not agree:
        raise HTTPException(400, "Tick the box to agree to the police check")
    if proof_type not in PROOFS:
        raise HTTPException(400, "Choose which proof of address you are giving")
    if proof_type == "aadhaar" and not covered:
        raise HTTPException(400, "Cover the first 8 digits of the Aadhaar number on the photo first")
    relative = " ".join(relative_name.split())
    if not kyc.NAME_RE.fullmatch(relative):
        raise HTTPException(400, "Write your father's or husband's name in English letters")
    values = {"relative_name": relative, "current_address": _address(current_address, "current"),
              "permanent_address": _address(permanent_address, "permanent")}
    pictures = {"proof_key": kyc._picture(proof_file, "proof of address"), "photo_key": kyc._picture(photo_file, "face")}
    keys, old, t = {k: str(new_id()) for k in pictures}, _row(uid), now()
    os.makedirs(kyc._dir(uid), mode=0o700, exist_ok=True)
    for k, data in pictures.items():
        with open(kyc._path(uid, keys[k]), "wb") as f:
            f.write(data)
    get_store().insert("helper_police", {"user_id": uid, "status": "sent", **{k: crypto.encrypt(v) for k, v in values.items()},
                                         "proof_type": proof_type, **keys, "reason": None, "agreed_at": t, "updated_at": t})
    if old:
        kyc._drop(uid, [old.get("proof_key"), old.get("photo_key")])
    return _mine(uid)


# ---------------- admin ----------------

@router.get("/admin/helpers/{user_id}/police")
def admin_details(user_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    """Everything an application for a police check asks for, on one page."""
    r = _row(user_id)
    if not r:
        raise HTTPException(404, "This helper hasn't sent these details yet")
    audit.record(admin, "helper.police_view", "user", user_id, {}, request)
    u, k = get_store().get("users", {"user_id": user_id}) or {}, kyc.K.row(user_id) or {}
    dob = u.get("date_of_birth")
    return {**state(user_id), **{f: crypto.decrypt(r.get(f)) for f in SECRET}, "id_name": k.get("id_name"), "date_of_birth": str(dob) if dob else None,
            "phone": T._phone(user_id), "proof_label": PROOFS.get(r["proof_type"], "Proof of address"), "proof_type": r["proof_type"],
            "proof_url": r.get("proof_key") and f"/admin/helpers/{user_id}/police/proof",
            "photo_url": r.get("photo_key") and f"/admin/helpers/{user_id}/police/photo", "agreed_at": r["agreed_at"].isoformat(), "seen": r["updated_at"].isoformat()}


@router.get("/admin/helpers/{user_id}/police/{which}")
def admin_picture(user_id: uuid.UUID, which: str, request: Request, admin: CurrentUser = Depends(require_admin)):
    key = (_row(user_id) or {}).get(f"{which}_key") if which in ("proof", "photo") else None
    if not key or not os.path.isfile(kyc._path(user_id, key)):
        raise HTTPException(404, "Not found")
    audit.record(admin, "helper.police_open", "user", user_id, {"picture": which}, request)
    with open(kyc._path(user_id, key), "rb") as f:
        return Response(crypto.decrypt_bytes(f.read()), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


class SendBack(BaseModel):
    seen: str                                    # what the admin was looking at
    reason: str = Field(min_length=3, max_length=300)


@router.post("/admin/helpers/{user_id}/police/send-back")
def send_back(user_id: uuid.UUID, body: SendBack, request: Request, admin: CurrentUser = Depends(require_admin)):
    r = _row(user_id)
    if not r:
        raise HTTPException(404, "This helper hasn't sent these details yet")
    if not body.reason.strip():
        raise HTTPException(400, "Tell the helper what to correct")
    if body.seen != r["updated_at"].isoformat() or not get_store().update(
            "helper_police", {"user_id": user_id}, {"status": "rejected", "reason": body.reason.strip(), "proof_key": None, "photo_key": None, "updated_at": now()},
            if_={"updated_at": r["updated_at"]}):
        raise HTTPException(409, "The helper just changed their details. Open them again and look once more.")
    kyc._drop(user_id, [r.get("proof_key"), r.get("photo_key")])
    audit.record(admin, "helper.police_send_back", "user", user_id, {"reason": body.reason.strip()}, request)
    T._notify(user_id, "police_rejected", {"reason": body.reason.strip()})
    return state(user_id)


def erase(user_id) -> None:
    get_store().delete("helper_police", {"user_id": user_id})
