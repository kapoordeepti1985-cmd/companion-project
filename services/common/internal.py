"""Calls between services, signed with the shared internal token."""
from __future__ import annotations

import logging
import threading
import time

import httpx
from fastapi import HTTPException

from . import request_context
from .config import settings

# Tests replace this with a function that routes to in-process apps.
_transport: httpx.BaseTransport | None = None


_shared: httpx.Client | None = None
_lock = threading.Lock()


def set_transport(t: httpx.BaseTransport | None) -> None:
    global _transport, _shared
    _transport = t
    _shared = None
    _resting.clear()


def _client() -> httpx.Client:
    """One client per process, reused: keeps connections to the other services open (much faster under load)."""
    global _shared
    if _shared is None:
        with _lock:
            if _shared is None:
                _shared = httpx.Client(timeout=httpx.Timeout(10, connect=2), transport=_transport,
                                       limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
                                       headers={"X-Internal-Token": settings.internal_token})
    return _shared


log = logging.getLogger("internal")

SERVICES = {"auth-service": settings.auth_url, "profile-service": settings.profile_url, "match-service": settings.match_url,
            "chat-service": settings.chat_url, "booking-service": settings.booking_url,
            "payment-service": settings.payment_url, "ai-service": settings.ai_url,
            "admin-service": settings.admin_url}


def _unreachable(method: str, base: str, path: str, e: Exception, ms: float) -> None:
    """Which service could not reach which, and why. Kept here and not by the callers: some of them carry on without
    the answer (a notice that can't be sent), and then nobody would know."""
    from . import errorlog
    other = next((n for n, u in SERVICES.items() if u.rstrip("/") == base.rstrip("/")), base)
    why = (f"it did not answer within {ms / 1000:.0f} seconds" if isinstance(e, httpx.TimeoutException) and not isinstance(e, httpx.ConnectTimeout)
           else "it is not running or can't be reached" if isinstance(e, (httpx.ConnectError, httpx.ConnectTimeout))
           else "the connection broke off")
    errorlog.record("server", request_context.service_name, f"{request_context.service_name} asked {other}, but {why}",
                    f"{method} {path}\n{type(e).__name__}: {e}", "error", method, path, 503, about=other)


# A service that is down must not slow the others: after 3 failed calls in a row the next ones are refused at once,
# and every few seconds one is let through to see if it is back. {address: [failures in a row, rest until]}
_resting: dict[str, list] = {}
REST_AFTER, REST_SECONDS = 3, 5
NOT_NOW = "Part of our website isn't answering right now. Please try again in a minute."


def _may_call(base: str) -> bool:
    s = _resting.get(base)
    if not s or s[0] < REST_AFTER:
        return True
    if time.monotonic() < s[1]:
        return False
    s[1] = time.monotonic() + REST_SECONDS   # this call tries; the others keep waiting
    return True


def _failed(base: str) -> None:
    s = _resting.setdefault(base, [0, 0.0])
    s[0] += 1
    s[1] = time.monotonic() + REST_SECONDS


def _send(method: str, url: str, **kw) -> httpx.Response:
    """Tries a second time when that is safe: the first copy was just replaced (an update), another one is there."""
    try:
        return _client().request(method, url, **kw)
    except httpx.ConnectError:   # never arrived
        return _client().request(method, url, **kw)
    except (httpx.ReadError, httpx.RemoteProtocolError):
        if method != "GET":
            raise
        return _client().request(method, url, **kw)


def call(method: str, base: str, path: str, json=None, params=None, ok_404=False):
    started = time.perf_counter()
    if not _may_call(base):
        from . import errorlog
        other = next((n for n, u in SERVICES.items() if u == base), base)
        errorlog.record("server", request_context.service_name,
                        f"{request_context.service_name} did not ask {other}: it is down (see the earlier errors)",
                        f"{method} {path}", "error", method, path, 503, later=True, about=other)
        raise HTTPException(503, NOT_NOW)
    try:
        r = _send(method, base.rstrip("/") + path, json=json, params=params,
                              headers={"X-Request-ID": request_context.request_id.get(),
                                       "X-Site": request_context.site.get()})   # the other service uses the same website's database
    except httpx.HTTPError as e:
        log.warning('{"rid":"%s","call":"%s %s%s","error":"%s","ms":%.0f}', request_context.request_id.get(), method,
                    base, path, e.__class__.__name__, (time.perf_counter() - started) * 1000)
        _failed(base)
        _unreachable(method, base, path, e, (time.perf_counter() - started) * 1000)
        raise HTTPException(503, NOT_NOW)
    _resting.pop(base, None)
    if r.status_code >= 400 and not (r.status_code == 404 and ok_404):
        log.info('{"rid":"%s","call":"%s %s%s","status":%d,"ms":%.0f}', request_context.request_id.get(), method,
                 base, path, r.status_code, (time.perf_counter() - started) * 1000)
    if r.status_code == 404 and ok_404:
        return None
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail", r.text)
        except Exception:
            detail = r.text
        raise HTTPException(r.status_code, detail)
    return r.json() if r.content else None


def get(base, path, **kw):
    return call("GET", base, path, **kw)


def post(base, path, json=None, **kw):
    return call("POST", base, path, json=json, **kw)


def is_up(base: str) -> bool:
    try:
        return _client().get(base.rstrip("/") + "/health", timeout=3).status_code == 200
    except httpx.HTTPError:
        return False


def answers(url: str) -> bool:
    """Any answer at all counts. For the web server: not one of our services, so without the internal token."""
    try:
        httpx.get(url, timeout=3)
        return True
    except httpx.HTTPError:
        return False
