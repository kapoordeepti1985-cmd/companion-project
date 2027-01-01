"""A helper's ID and PAN, checked by our team before the helper is approved and before money goes to their bank.

Aadhaar: UIDAI doesn't let a private company collect or store the Aadhaar number (Aadhaar (Authentication and Offline
Verification) Regulations 2021, 14A(1)(b)). So only the last 4 digits are asked for, and the picture must have the first
8 digits covered; the page covers them on the helper's own phone before anything is sent. A picture that still shows
the number must be refused by the admin, which deletes it. Another ID can be given instead of Aadhaar.

The PAN is stored encrypted, and so are the pictures (MEDIA_DIR/kyc). Only admins can open them, and each look is in the
audit log. The bank account is in the payment service (/payments/payout-account). It is asked for only while
online payment is on (bank_needed in common/kyc.py); helpers approved before that are asked when it is switched on."""
from __future__ import annotations

import os
import re
import shutil
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field

from common import audit, crypto, features, kyc as K
from common.config import settings
from common.security import CurrentUser, require_admin
from common.store import get_store
from common.web import new_id, now

from . import tasks as T, visits
from .clock import today

router = APIRouter()
ID_TYPES = {"aadhaar": "Aadhaar", "voter_id": "Voter ID", "driving_licence": "Driving licence", "passport": "Passport"}
PAN_RE = re.compile(r"[A-Z]{3}P[A-Z]\d{4}[A-Z]")   # the 4th letter P: a person's PAN, not a company's
NAME_RE = re.compile(r"[A-Za-z][A-Za-z .'\-]{1,118}")
FILES = ("id", "pan")


def _dir(user_id) -> str:
    return os.path.join(settings.media_dir, "kyc", str(user_id))


def _path(user_id, key) -> str:
    return os.path.join(_dir(user_id), f"{key}.bin")


def _drop(user_id, keys) -> None:
    for key in keys:
        if key:
            try:
                os.remove(_path(user_id, key))
            except FileNotFoundError:
                pass


def _bank(user_id) -> dict | None:
    b = get_store().get("payout_accounts", {"companion_id": user_id})
    return b if b and b.get("account_number") else None


def _problems(k: dict | None, bank: dict | None) -> list[str]:
    """What is still missing before our team can approve it."""
    out = []
    if not k or k["status"] == "rejected":
        out.append("ID and PAN")
    if not K.bank_needed():
        return out
    if not bank:
        out.append("Bank account")
    elif k and not K.bank_matches(k, bank):
        out.append("A bank account in the same name as the ID and PAN")
    return out


def state(user_id) -> dict:
    """Safe for lists: no numbers."""
    k, bank = K.row(user_id), _bank(user_id)
    return {"status": k["status"] if k else "none", "missing": _problems(k, bank), "reason": (k or {}).get("reason")}


def _mine(user_id) -> dict:
    k = K.row(user_id) or {}
    pan = crypto.decrypt(k.get("pan_number")) or ""
    return {"required": features.on("helper_kyc"), **state(user_id), "id_types": ID_TYPES, "id_type": k.get("id_type"),
            "id_name": k.get("id_name"), "id_last4": k.get("id_last4"), "pan_name": k.get("pan_name"),
            "pan_hint": f"••••••{pan[-4:]}" if pan else None}


@router.get("/helpers/me/kyc")
def my_kyc(user: CurrentUser = Depends(T._helper_app)):
    return _mine(user.user_id)


def _name(text: str, what: str) -> str:
    name = " ".join(text.split())
    if not NAME_RE.fullmatch(name):
        raise HTTPException(400, f"Write the name on your {what} in English letters, as it is printed")
    return name


def _picture(f: UploadFile, what: str) -> bytes:
    data = f.file.read(visits.MAX_BYTES + 1)
    if len(data) > visits.MAX_BYTES:
        raise HTTPException(400, f"The photo of your {what} must be under 8 MB")
    return crypto.encrypt_bytes(visits._clean(data))


@router.post("/helpers/me/kyc", dependencies=[Depends(features.needs("helper_kyc"))])
def send_kyc(id_type: str = Form(...), id_name: str = Form(..., max_length=120), id_last4: str = Form(..., max_length=30),
             pan_name: str = Form(..., max_length=120), pan_number: str = Form(..., max_length=20),
             covered: bool = Form(False), agree: bool = Form(False),
             id_file: UploadFile = File(...), pan_file: UploadFile = File(...), user: CurrentUser = Depends(T._helper_app)):
    s, uid = get_store(), user.user_id
    if not T._helper(uid):
        raise HTTPException(409, "Choose your services first")
    old = K.row(uid)
    if old and old["status"] == "approved":
        raise HTTPException(409, "Your ID and PAN are already checked. Write to us through the Contact page to change them.")
    if id_type not in ID_TYPES:
        raise HTTPException(400, "Choose which ID you are giving")
    label = ID_TYPES[id_type]
    if not agree:
        raise HTTPException(400, "Tick the box to let us keep these details")
    last4 = id_last4.strip().upper()
    if id_type == "aadhaar":
        if not re.fullmatch(r"\d{4}", last4):
            raise HTTPException(400, "Enter only the last 4 digits of your Aadhaar number")
        if not covered:
            raise HTTPException(400, "Cover the first 8 digits of the Aadhaar number on the photo first")
    elif not re.fullmatch(r"[A-Z0-9]{4}", last4):
        raise HTTPException(400, f"Enter only the last 4 characters of your {label} number")
    idn, pann = _name(id_name, label), _name(pan_name, "PAN card")
    pan = re.sub(r"\s", "", pan_number).upper()
    if not PAN_RE.fullmatch(pan):
        raise HTTPException(400, "That doesn't look like a personal PAN (for example ABCPK1234F)")
    if not K.same_name(idn, pann):
        raise HTTPException(400, f"The names on your {label} and PAN must be the same. If they really differ, write to us through the Contact page.")
    pictures = {"id": _picture(id_file, label), "pan": _picture(pan_file, "PAN card")}
    keys = {k: str(new_id()) for k in FILES}
    os.makedirs(_dir(uid), mode=0o700, exist_ok=True)
    for k, data in pictures.items():
        with open(_path(uid, keys[k]), "wb") as f:
            f.write(data)
    t = now()
    s.insert("helper_kyc", {"user_id": uid, "status": "submitted", "id_type": id_type, "id_name": idn, "id_last4": last4,
                            "pan_name": pann, "pan_number": crypto.encrypt(pan), "id_key": keys["id"], "pan_key": keys["pan"],
                            "reason": None, "agreed_at": t, "updated_at": t, "decided_by": None, "decided_at": None})
    if old:
        _drop(uid, [old.get("id_key"), old.get("pan_key")])
    return _mine(uid)


# ---------------- admin ----------------

def _seen(k: dict) -> str:
    return k["updated_at"].isoformat()


@router.get("/admin/helpers/{user_id}/kyc")
def admin_kyc(user_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    k, b = K.row(user_id), _bank(user_id)
    if not k:
        raise HTTPException(404, "This helper hasn't sent an ID yet")
    audit.record(admin, "helper.kyc_view", "user", user_id, {}, request)
    base = f"/admin/helpers/{user_id}/kyc/"
    return {**state(user_id), "seen": _seen(k), "id_type": k["id_type"], "id_label": ID_TYPES.get(k["id_type"], "ID"),
            "id_name": k["id_name"], "id_last4": k["id_last4"], "pan_name": k["pan_name"],
            "pan_number": crypto.decrypt(k.get("pan_number")), "id_url": k.get("id_key") and base + "id",
            "pan_url": k.get("pan_key") and base + "pan",
            "bank": b and {"holder_name": b.get("holder_name"), "account_last4": b.get("account_last4"), "ifsc": b.get("ifsc")}}


@router.get("/admin/helpers/{user_id}/kyc/{which}")
def admin_kyc_file(user_id: uuid.UUID, which: str, request: Request, admin: CurrentUser = Depends(require_admin)):
    key = (K.row(user_id) or {}).get(f"{which}_key") if which in FILES else None
    if not key or not os.path.isfile(_path(user_id, key)):
        raise HTTPException(404, "Not found")
    audit.record(admin, "helper.kyc_open", "user", user_id, {"picture": which}, request)
    with open(_path(user_id, key), "rb") as f:
        return Response(crypto.decrypt_bytes(f.read()), media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


class KycDecision(BaseModel):
    approve: bool
    seen: str                                    # what the admin was looking at: a change since then must be looked at again
    reason: str = Field("", max_length=300)


@router.post("/admin/helpers/{user_id}/kyc/decide")
def decide_kyc(user_id: uuid.UUID, body: KycDecision, request: Request, admin: CurrentUser = Depends(require_admin)):
    s, k = get_store(), K.row(user_id)
    if not k:
        raise HTTPException(404, "This helper hasn't sent an ID yet")
    if body.seen != _seen(k):
        raise HTTPException(409, "The helper just changed their details. Open them again and look once more.")
    if body.approve:
        lacking = _problems(k, _bank(user_id))
        if lacking:
            raise HTTPException(409, f"Still missing: {', '.join(lacking)}")
    elif not body.reason.strip():
        raise HTTPException(400, "Tell the helper what to correct")
    t = now()
    values = {"status": "approved", "reason": None} if body.approve else \
        {"status": "rejected", "reason": body.reason.strip(), "id_key": None, "pan_key": None}
    if not s.update("helper_kyc", {"user_id": user_id}, {**values, "updated_at": t, "decided_by": admin.user_id, "decided_at": t},
                    if_={"updated_at": k["updated_at"]}):
        raise HTTPException(409, "The helper just changed their details. Open them again and look once more.")
    audit.record(admin, "helper.kyc_decide", "user", user_id, {"approve": body.approve, "reason": body.reason.strip()}, request)
    if body.approve:
        # the ID was looked at, so the "ID check" that care work needs is done too
        s.insert("helper_checks", {"user_id": user_id, "kind": "id", "status": "passed", "checked_on": today(), "valid_until": None,
                                   "note": crypto.encrypt(ID_TYPES.get(k["id_type"], "ID") + (", PAN and bank name compared" if K.bank_needed() else " and PAN name compared")),
                                   "checked_by": admin.user_id, "updated_at": t})
    else:
        _drop(user_id, [k.get("id_key"), k.get("pan_key")])
    T._notify(user_id, "kyc_approved" if body.approve else "kyc_rejected", {"reason": body.reason.strip(), "bank": K.bank_needed()})
    return state(user_id)


def erase(user_id) -> None:
    """The account is deleted for good."""
    s = get_store()
    shutil.rmtree(_dir(user_id), ignore_errors=True)
    s.delete("helper_kyc", {"user_id": user_id})
    s.delete("payout_accounts", {"companion_id": user_id})
