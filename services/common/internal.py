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


def _client() -> httpx.Client:
    """One client per process, reused: keeps connections to the other services open (much faster under load)."""
    global _shared
    if _shared is None:
        with _lock:
            if _shared is None:
                _shared = httpx.Client(timeout=10, transport=_transport,
                                       limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
                                       headers={"X-Internal-Token": settings.internal_token})
    return _shared


log = logging.getLogger("internal")


def call(method: str, base: str, path: str, json=None, params=None, ok_404=False):
    started = time.perf_counter()
    try:
        r = _client().request(method, base.rstrip("/") + path, json=json, params=params,
                              headers={"X-Request-ID": request_context.request_id.get(),
                                       "X-Site": request_context.site.get()})   # the other service uses the same website's database
    except httpx.HTTPError as e:
        log.warning('{"rid":"%s","call":"%s %s%s","error":"%s","ms":%.0f}', request_context.request_id.get(), method,
                    base, path, e.__class__.__name__, (time.perf_counter() - started) * 1000)
        raise HTTPException(503, f"A service is not reachable: {e.__class__.__name__}")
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
