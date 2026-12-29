"""The addresses behind Admin → Error log. profile-service and auth-service both answer them: when one of the two is
down, nginx asks the other (errors_up in deploy/nginx.conf), so the error log can be read just when it is needed."""
from __future__ import annotations

import datetime as dt
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, Depends, Request
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from . import errorlog, internal
from .security import CurrentUser, require_admin, token_from_request, user_from_token
from .store import get_store
from .web import client_ip, jsonable, now

router = APIRouter()


class ClientErrorIn(BaseModel):
    app: str = Field(max_length=20)
    message: str = Field(min_length=1, max_length=1000)
    stack: str = Field(default="", max_length=8000)
    path: str = Field(default="", max_length=300)
    request_id: str = Field(default="", pattern="^([A-Za-z0-9-]{8,64})?$")   # of the request that got no answer
    kind: str = Field(default="error", max_length=30)   # 'error' | 'unhandledrejection' | 'react' | 'no answer'


CLIENT_ERRORS_PER_HOUR = 60


@router.post("/client-errors")
def client_error(body: ClientErrorIn, request: Request):
    """Public: the website reports its own crashes (a blank or broken page) so they show in Admin → Error log.
    Limited per IP; the page path is kept without its query string."""
    s, t = get_store(), now()
    sender = f"err:{client_ip(request)}"
    if len(s.select("contact_rate", {"sender": sender}, ranges=[("created_at", ">", t - dt.timedelta(hours=1))])) >= CLIENT_ERRORS_PER_HOUR:
        return {"saved": False}
    s.insert("contact_rate", {"sender": sender, "created_at": t}, ttl=7200)
    uid = None
    try:
        auth = request.headers.get("authorization", "")
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=auth[7:]) if auth.lower().startswith("bearer ") else None
        tok = token_from_request(request, creds)
        uid = str(user_from_token(tok).user_id) if tok else None
    except Exception:
        uid = None
    errorlog.record("browser", f"{body.app}-web", f"[{body.kind}] {body.message}", body.stack or None, "error",
                    "PAGE", body.path.split("?")[0][:300] or None, None, uid, request.headers.get("user-agent"), body.request_id or None)
    return {"saved": True}


class ErrorSearchIn(BaseModel):
    days: int = Field(default=3, ge=1, le=30)
    source: str = Field(default="", pattern="^(|server|browser)$")
    q: str = Field(default="", max_length=100)


@router.post("/admin/errors/search")
def admin_errors(body: ErrorSearchIn, admin: CurrentUser = Depends(require_admin)):
    s, today = get_store(), now().date()
    out = []
    for i in range(body.days):
        for r in s.select("error_log", {"day": today - dt.timedelta(days=i)}, limit=500):
            if body.source and r.get("source") != body.source:
                continue
            if body.q and body.q.lower() not in " ".join(str(r.get(k) or "") for k in ("message", "path", "request_id", "service", "user_id")).lower():
                continue
            out.append(jsonable(r))
            if len(out) >= 300:
                return out
    return out


@router.get("/admin/errors/services")
def admin_services(admin: CurrentUser = Depends(require_admin)):
    """Is every service running, and how many errors did each have in the last 24 hours."""
    since = now() - dt.timedelta(hours=24)
    counts: dict = {}
    for day in {since.date(), now().date()}:
        for r in get_store().select("error_log", {"day": day}, limit=5000):
            if r.get("source") == "server" and r.get("level") == "error" and r["created_at"] >= since:
                counts[r.get("service")] = counts.get(r.get("service"), 0) + 1
    with ThreadPoolExecutor(len(internal.SERVICES)) as pool:
        up = dict(zip(internal.SERVICES, pool.map(internal.is_up, internal.SERVICES.values())))
    return [{"service": n, "up": up[n], "errors_24h": counts.get(n, 0)} for n in internal.SERVICES]
