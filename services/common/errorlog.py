"""Error log: keeps errors in PostgreSQL for Admin → Error log (30 days), and writes them to the service log
(docker compose logs <service>). Never raises: logging must not break a request.

What reaches it:
* requests that failed on the server, and crashes in people's browsers (record);
* a service that could not reach another service (common/internal.py) and background jobs that failed (common/jobs.py);
* anything any service logs with log.error or log.exception, also in background work: install() adds that to every service.
Errors that can't be saved because the database is down wait in memory and are saved when it is back."""
from __future__ import annotations

import collections
import logging
import re
import threading
import time
import traceback

from . import alerts, request_context
from .store import get_store
from .web import now, time_id

log = logging.getLogger("errors")

_EMAIL = re.compile(r"[\w.+%-]+@[\w-]+(?:\.[\w-]+)+")
_NUMBER = re.compile(r"(?<![\w-])\+?\d{10,16}(?![\w-])")   # phone, Aadhaar, bank account and card numbers


def scrub(text: str) -> str:
    """Error texts can quote what a person typed: take emails and long numbers out before they are kept."""
    return _NUMBER.sub("[number]", _EMAIL.sub("[email]", text))


def _cut(v, n):
    if v is None:
        return None
    v = scrub(str(v))
    return v if len(v) <= n else v[:n] + "…"


def record(source: str, service: str, message: str, detail: str | None = None, level: str = "error",
           method: str | None = None, path: str | None = None, status: int | None = None,
           user_id: str | None = None, user_agent: str | None = None, request_id: str | None = None,
           later: bool = False, quiet: bool = False, about: str | None = None, alert: bool = True) -> None:
    """later: saved by a background thread, at most once a minute for the same error (for errors that can come in
    floods, or while the database itself is the problem). quiet: it is already in the service log.
    Errors (not warnings) are also emailed to us (common/alerts.py); about: the service that is down, when that is the reason."""
    try:
        rid = request_id or request_context.request_id.get()
        uid = user_id or request_context.user_id.get()
        if not quiet:
            (log.error if level == "error" else log.warning)(
                '{"error":"%s","source":"%s","svc":"%s","rid":"%s","path":"%s","status":%s}',
                _cut(message, 300).replace('"', "'"), source, service, rid, path or "-", status or "null")
        if alert and level == "error":   # first: saving can take long when the database is the problem
            alerts.report(source, service, message, detail, method, path, rid, about)
        t = now()
        row = {
            "day": t.date(), "error_id": time_id(), "source": source, "service": _cut(service, 60), "level": level,
            "request_id": str(rid)[:64], "user_id": str(uid)[:64] if uid and uid != "-" else None, "method": _cut(method, 10),
            "path": _cut(path, 300), "status": status, "message": _cut(message, 1000), "detail": _cut(detail, 8000),
            "user_agent": _cut(user_agent, 300), "created_at": t}
        site = request_context.site.get()
        if later:
            if _first_this_minute((site, service, path, row["message"][:80])):
                _keep(site, row)
        elif time.monotonic() < _down_until or not _save(site, row):   # just failed to save: don't make this request wait too
            _keep(site, row)
    except Exception:
        log.warning("could not record an error", exc_info=True)


# ---------------- saving, also after the database was away ----------------

_waiting: collections.deque = collections.deque(maxlen=500)   # the oldest are dropped; the service log has them all
_wake = threading.Event()
_drain_lock = threading.Lock()
_thread: threading.Thread | None = None
_down_until = 0.0
_seen: dict = {}


def _first_this_minute(key) -> bool:
    t = time.monotonic()
    if t - _seen.get(key, -60) < 60:
        return False
    if len(_seen) > 1000:
        _seen.clear()
    _seen[key] = t
    return True


def _save(site: str, row: dict) -> bool:
    global _down_until
    tok = request_context.site.set(site)   # every website has its own database
    try:
        get_store().insert("error_log", row)
        return True
    except Exception as e:
        _down_until = time.monotonic() + 15
        log.warning("could not save error %s yet: %s", row["error_id"], type(e).__name__)
        return False
    finally:
        request_context.site.reset(tok)


def _keep(site: str, row: dict) -> None:
    global _thread
    _waiting.append((site, row))
    if _thread is None or not _thread.is_alive():
        _thread = threading.Thread(target=_loop, name="error-log", daemon=True)
        _thread.start()
    _wake.set()


def flush() -> bool:
    """Save everything that waits. False: the database is still away, the rest keeps waiting."""
    with _drain_lock:
        while _waiting:
            site, row = _waiting.popleft()
            if not _save(site, row):
                _waiting.appendleft((site, row))
                return False
    return True


def _loop():
    while True:
        _wake.wait()
        _wake.clear()
        while not flush():
            time.sleep(5)


# ---------------- everything the services log as an error ----------------

class _Lines(logging.Formatter):
    """Every line carries the request's id, so one search finds the whole story; emails and long numbers are left out."""

    def format(self, record):
        record.rid = request_context.request_id.get()
        return scrub(super().format(record))


class _ToErrorLog(logging.Handler):
    def __init__(self, service: str):
        super().__init__(logging.ERROR)
        self.service = service

    def emit(self, r):
        if r.name == log.name or getattr(r, "recorded", False):   # record() already has it
            return
        r.recorded = True
        try:
            message, detail = r.getMessage(), f'File "{r.pathname}", line {r.lineno}, in {r.funcName}'
            if r.exc_info and r.exc_info[0]:
                message = f"{message}: {r.exc_info[0].__name__}: {r.exc_info[1]}"
                detail = "".join(traceback.format_exception(*r.exc_info))
            record("server", self.service, message, detail, path=f"background: {r.name}" if request_context.user_id.get() == "-" else r.name,
                   later=True, quiet=True)
        except Exception:
            self.handleError(r)


def install(service: str) -> None:
    """Called once by every service when it starts (create_app)."""
    request_context.service_name = service
    root = logging.getLogger()
    for h in root.handlers:
        if type(h) is logging.StreamHandler:
            h.setFormatter(_Lines("%(asctime)s %(levelname)s %(name)s [%(rid)s] %(message)s"))
    for lg in (root, logging.getLogger("uvicorn")):   # uvicorn keeps its own log (live chat crashes land there)
        for h in [h for h in lg.handlers if isinstance(h, _ToErrorLog)]:
            lg.removeHandler(h)
        lg.addHandler(_ToErrorLog(service))
