"""A helper's ID, PAN and bank details: the rules shared by the booking service (collects and checks them) and the
payment service (bank account, withdrawals). See booking_service/kyc.py."""
from __future__ import annotations

import datetime as dt
import re

from fastapi import HTTPException

from . import features
from .store import get_store

TITLES = {"mr", "mrs", "ms", "miss", "shri", "sri", "smt", "kumari", "dr"}


def _words(name: str | None) -> list[str]:
    words = re.sub(r"[^a-z ]+", " ", (name or "").lower()).split()
    return words[1:] if len(words) > 1 and words[0] in TITLES else words


def same_name(a: str | None, b: str | None) -> bool:
    """The same person's name as banks, PAN and Aadhaar write it: any order, capitals, dots and spaces don't matter,
    and an initial may stand for a word (T Kumar = Tarun Kumar). At least one full word must be the same."""
    x, y = _words(a), _words(b)
    if not x or not y:
        return False
    if "".join(x) == "".join(y):
        return True
    if len(x) != len(y):
        return False
    left, rest, full = [], list(y), 0
    for w in x:
        if w in rest:
            rest.remove(w)
            full += len(w) > 1
        else:
            left.append(w)
    for w in left:
        hit = next((r for r in rest if r[0] == w[0] and 1 in (len(r), len(w))), None)
        if hit is None:
            return False
        rest.remove(hit)
    return full > 0


def row(user_id) -> dict | None:
    return get_store().get("helper_kyc", {"user_id": user_id})


def needed(user_id) -> bool:
    """Helpers only: the old companion site has its own checks."""
    return features.on("helper_kyc") and bool(get_store().get("helper_profiles", {"user_id": user_id}))


def require_approved(user_id) -> None:
    """Before any money goes to a helper's bank."""
    if needed(user_id) and (row(user_id) or {}).get("status") != "approved":
        raise HTTPException(409, "Money can be sent only after our team has checked the helper's ID, PAN and bank account "
                                 "(Helper profile → ID and bank details)")


def check_bank_name(user_id, holder: str) -> None:
    if not needed(user_id):
        return
    k = row(user_id)
    if not k or k["status"] == "rejected":
        raise HTTPException(409, "Send your ID and PAN first, then add the bank account")
    if not same_name(holder, k["id_name"]) or not same_name(holder, k["pan_name"]):
        raise HTTPException(400, f"The bank account must be in your own name, the same as on your ID and PAN ({k['id_name']})")


def bank_changed(user_id) -> None:
    """A new bank account is checked again before money goes to it. Called before and after the account is saved, so
    neither a withdrawal nor an admin's approval can slip in between."""
    k = row(user_id)
    if k and k["status"] != "rejected":
        get_store().update("helper_kyc", {"user_id": user_id}, {"status": "submitted", "updated_at": dt.datetime.now(dt.timezone.utc)})
