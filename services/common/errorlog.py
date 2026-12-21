"""Error log: keeps server errors and browser errors in PostgreSQL for Admin → Error log (30 days),
and writes them to the service log (docker compose logs <service>). Never raises: logging must not break a request."""
from __future__ import annotations

import logging

from . import request_context
from .store import get_store
from .web import now, time_id

log = logging.getLogger("errors")


def _cut(v, n):
    if v is None:
        return None
    v = str(v)
    return v if len(v) <= n else v[:n] + "…"


def record(source: str, service: str, message: str, detail: str | None = None, level: str = "error",
           method: str | None = None, path: str | None = None, status: int | None = None,
           user_id: str | None = None, user_agent: str | None = None, request_id: str | None = None) -> None:
    rid = request_id or request_context.request_id.get()
    uid = user_id or request_context.user_id.get()
    (log.error if level == "error" else log.warning)(
        '{"error":"%s","source":"%s","svc":"%s","rid":"%s","path":"%s","status":%s}',
        _cut(message, 300).replace('"', "'"), source, service, rid, path or "-", status or "null")
    try:
        t = now()
        get_store().insert("error_log", {
            "day": t.date(), "error_id": time_id(), "source": source, "service": _cut(service, 60), "level": level,
            "request_id": _cut(rid, 64), "user_id": _cut(uid if uid != "-" else None, 64), "method": _cut(method, 10),
            "path": _cut(path, 300), "status": status, "message": _cut(message, 1000), "detail": _cut(detail, 8000),
            "user_agent": _cut(user_agent, 300), "created_at": t})
    except Exception:  # database down: the log line above is still written
        log.warning("could not save error to the error log")
