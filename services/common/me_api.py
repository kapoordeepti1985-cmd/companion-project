"""Who is signed in. Every page asks this when it opens. auth-service answers; while it is down, nginx asks
profile-service instead (me_up in deploy/nginx.conf), so people who are signed in stay signed in and go on."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from . import crypto
from .security import CurrentUser, current_user
from .store import get_store
from .web import jsonable

router = APIRouter()


def public_user(u: dict, admin: bool = False) -> dict:
    out = jsonable(u, drop=("password_hash",))
    out["has_password"] = bool(u.get("password_hash"))
    out["address_line"] = crypto.decrypt(u.get("address_line"))
    out["phone"] = crypto.decrypt(u.get("phone"))
    out["admin"] = admin
    # empty for someone who signed in with only an email: the first booking asks for it
    out["display_name"] = (get_store().get("profiles", {"user_id": u["user_id"]}) or {}).get("display_name") or ""
    return out


@router.get("/auth/me")
def me(user: CurrentUser = Depends(current_user)):
    u = get_store().get("users", {"user_id": user.user_id})
    if not u:
        raise HTTPException(404, "Account not found")
    return public_user(u, user.admin)
