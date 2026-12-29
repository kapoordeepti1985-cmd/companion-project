"""The addresses behind Admin → Error log. profile-service and auth-service both answer them: when one of the two is
down, nginx asks the other (errors_up in deploy/nginx.conf), so the error log can be read just when it is needed."""
from __future__ import annotations

import datetime as dt
import hashlib
import re
import threading
import time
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


# ---------------- the status address: read by the regular check from outside ----------------

STATUS_HOURS = 48
STATUS_SECONDS = 30   # one answer is kept this long, however often the address is opened
_status: dict = {"at": None, "answer": None}
_status_lock = threading.Lock()

_FRAME = re.compile(r'File "[^"\n]*?((?:\w+_service|common)/\w+\.py)", line (\d+), in (\w+)')
_TYPE = re.compile(r"^((?:[a-z_]+\.)*[A-Z]\w{0,60}(?:Error|Exception|Timeout|Violation|Shutdown|Canceled))(?::|$)", re.M)   # real types only
_WORD = re.compile(r"[a-z][a-z-]{0,24}")


def _public_path(path: str | None) -> str | None:
    """/bookings/0b0c.../cancel -> /bookings/*/cancel: ids, codes and names never leave."""
    if not path:
        return None
    if path.startswith("background: "):
        name = path[12:]
        return "background: " + (name if re.fullmatch(r"[\w.-]{1,40}", name) else "*")
    return "/".join(p if not p or _WORD.fullmatch(p) else "*" for p in path.split("/")[:7])


def _public_error(r: dict) -> dict:
    """What may be public about an error: which service, what type, and where in our (public) code. Never the message
    or the stack: they can quote what a person typed. Anyone can send a browser report, so of those only the kind."""
    detail, browser = r.get("detail") or "", r.get("source") == "browser"
    where = kind = None
    if browser:
        m = re.match(r"\[(error|unhandledrejection|react|no answer)\]", r.get("message") or "")
        kind, service = m.group(1) if m else "error", "website"
    else:
        service = r.get("service") if r.get("service") in internal.SERVICES else "other"
        frames = _FRAME.findall(detail)
        if frames:
            where = "{}:{} {}".format(*frames[-1])
        types = _TYPE.findall(detail)
        if r.get("method") == "CHECK":
            kind = "service down"
        elif types and (frames or "Connections:" in detail):
            kind = types[0] if not frames else types[-1]
        else:
            kind = f"HTTP {r['status']}" if r.get("status") else "logged error"
    return {"service": service, "kind": kind, "where": where, "path": None if browser else _public_path(r.get("path"))}


def _make_status() -> dict:
    t = now()
    since, groups, database = t - dt.timedelta(hours=STATUS_HOURS), {}, True
    try:
        for i in range(STATUS_HOURS // 24 + 1):
            for r in get_store().select("error_log", {"day": t.date() - dt.timedelta(days=i)}, limit=5000):
                if r.get("level") != "error" or r["created_at"] < since:
                    continue
                e = _public_error(r)
                g = groups.setdefault(tuple(e.values()), {
                    "id": hashlib.sha256(repr(tuple(e.values())).encode()).hexdigest()[:10], **e, "count": 0,
                    "first": r["created_at"], "last": r["created_at"]})
                g["count"] += 1
                g["first"], g["last"] = min(g["first"], r["created_at"]), max(g["last"], r["created_at"])
    except Exception:   # the answer is needed most when something is broken
        database = False
    with ThreadPoolExecutor(len(internal.SERVICES)) as pool:
        up = dict(zip(internal.SERVICES, pool.map(internal.is_up, internal.SERVICES.values())))
    errors = sorted(groups.values(), key=lambda g: g["last"], reverse=True)
    return {"checked_at": t.isoformat(), "ok": database and all(up.values()), "database": database, "services": up,
            "hours": STATUS_HOURS, "kinds_of_errors": len(errors), "errors": [jsonable(g) for g in errors[:50]]}


@router.get("/service-status")
def service_status():
    """Public and read-only: which services run, and which kinds of errors there were. See _public_error."""
    if _status_lock.acquire(blocking=_status["at"] is None):   # one at a time makes a new answer, the others get the last one
        try:
            if _status["at"] is None or time.monotonic() - _status["at"] > STATUS_SECONDS:
                _status["answer"], _status["at"] = _make_status(), time.monotonic()
        finally:
            _status_lock.release()
    return _status["answer"]
