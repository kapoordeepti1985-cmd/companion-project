"""FastAPI app factory used by every service."""
from __future__ import annotations

import datetime as dt
import secrets
import threading
import uuid

import logging
import time

import asyncio
import hmac

from fastapi import FastAPI
from psycopg import OperationalError
from psycopg_pool import PoolTimeout
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from . import request_context
from .config import settings

import os
import traceback

logging.basicConfig(level=getattr(logging, os.environ.get("LOG_LEVEL", "INFO").upper(), logging.INFO),
                    format="%(asctime)s %(levelname)s %(name)s %(message)s")


def create_app(name: str) -> FastAPI:
    from .security import check_secrets
    problems = check_secrets()
    if problems:  # always: weak secrets mean anyone could forge a sign-in
        raise RuntimeError("Fix .env before starting: " + "; ".join(problems))
    from . import errorlog
    errorlog.install(name)
    docs = {} if not settings.production else {"docs_url": None, "redoc_url": None, "openapi_url": None}
    app = FastAPI(title=name, version="0.1.0", **docs)

    log = logging.getLogger(f"access.{name}")
    gate = _Gate(settings.max_inflight, settings.max_queue, settings.queue_wait_seconds)
    log.info("starting %s (APP_ENV=%s)", name, settings.app_env)

    from fastapi.exceptions import RequestValidationError
    from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
    from starlette.exceptions import HTTPException as StarletteHTTPException

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request, exc):
        """Every refused request is logged with its reason, so problems can be traced (no bodies, no emails)."""
        level = logging.WARNING if exc.status_code >= 500 else logging.INFO
        log.log(level, '{"rid":"%s","svc":"%s","refused":%d,"path":"%s","reason":"%s"}', request_context.request_id.get(),
                name, exc.status_code, request.url.path, str(exc.detail)[:300].replace('"', "'"))
        if exc.status_code >= 500:
            await asyncio.to_thread(errorlog.record, "server", name, str(exc.detail), None, "error",
                                    request.method, request.url.path, exc.status_code)
        return await http_exception_handler(request, exc)

    @app.exception_handler(RequestValidationError)
    async def _bad_input(request, exc):
        fields = ", ".join(".".join(str(x) for x in e.get("loc", [])[1:]) for e in exc.errors()[:5])
        log.info('{"rid":"%s","svc":"%s","refused":422,"path":"%s","fields":"%s"}', request_context.request_id.get(),
                 name, request.url.path, fields)
        return await request_validation_exception_handler(request, exc)

    @app.middleware("http")
    async def request_guard(request, call_next):
        """Every request gets an id (X-Request-ID): returned to the browser, passed to other services,
        written in every log line and in the admin audit log, so one request can be followed end to end.
        Browsers say where a request comes from: anything started by another website is refused,
        even for public data. Server-to-server calls (Razorpay webhooks, our own services) send no such header."""
        rid = request_context.new_or_given(request.headers.get("x-request-id"))
        t_rid = request_context.request_id.set(rid)
        t_uid = request_context.user_id.set("-")
        # which website (and database) this is for: Admin → Websites
        from . import sites
        tok = request.headers.get("x-internal-token")
        internal_ok = bool(tok) and hmac.compare_digest(tok, settings.internal_token)
        try:
            site_key = sites.resolve(request.headers, request.url.path, internal_ok) if request.url.path != "/health" else sites.MAIN
        except StarletteHTTPException as e:
            request_context.user_id.reset(t_uid)
            request_context.request_id.reset(t_rid)
            return JSONResponse({"detail": e.detail}, status_code=e.status_code)
        t_site = request_context.site.set(site_key)
        start = time.perf_counter()
        status = 500
        try:
            if request.headers.get("sec-fetch-site") == "cross-site":
                response = JSONResponse({"detail": "Not allowed"}, status_code=403)
            elif request.url.path == "/health":
                response = await call_next(request)
            elif not await gate.enter():
                # too busy: the request was NOT started, so the page can safely send it again
                log.warning("too many requests at once: turned away svc=%s path=%s running=%d waiting=%d", name, request.url.path,
                            gate.limit, gate.waiting)
                errorlog.record("server", name, "Too many requests at once: this one was turned away and the page tries again",
                                None, "warning", request.method, request.url.path, 503, later=True, quiet=True)
                response = _busy(rid, processed=False)
            else:
                try:
                    response = await call_next(request)
                except (PoolTimeout, OperationalError) as e:   # busy, restarting or away: pages wait a moment and ask again
                    # the numbers tell why: no free connection (many waiting) or the server too slow to open one
                    log.warning("database busy or away request_id=%s svc=%s path=%s ms=%.0f pool=%s", rid, name, request.url.path,
                                (time.perf_counter() - start) * 1000, _pool_numbers())
                    errorlog.record("server", name, "The database did not answer", f"{type(e).__name__}: {e}\nConnections: {_pool_numbers()}", "error",
                                    request.method, request.url.path, 503, later=True, quiet=True)
                    response = _busy(rid, processed=request.method not in ("GET", "HEAD"))
                except Exception as e:
                    log.exception("unhandled error request_id=%s", rid, extra={"recorded": True})
                    await asyncio.to_thread(errorlog.record, "server", name, f"{type(e).__name__}: {e}",
                                            traceback.format_exc(), "error", request.method, request.url.path, 500,
                                            getattr(request.state, "user_id", None))
                    response = JSONResponse({"detail": f"Something went wrong. Reference: {rid[:12]}"}, status_code=500)
                finally:
                    gate.leave()
            status = response.status_code
            response.headers["X-Request-ID"] = rid
            response.headers.setdefault("Cache-Control", "no-store")   # API answers never cached by browsers or proxies
            response.headers.setdefault("X-Content-Type-Options", "nosniff")
            return response
        finally:
            # no query strings, bodies or emails in logs: only what is needed to trace a request
            log.info('{"rid":"%s","svc":"%s","user":"%s","method":"%s","path":"%s","status":%d,"ms":%.1f}',
                     rid, name + ("@" + site_key if site_key != "main" else ""), getattr(request.state, "user_id", "-"), request.method, request.url.path, status,
                     (time.perf_counter() - start) * 1000)
            request_context.site.reset(t_site)
            request_context.user_id.reset(t_uid)
            request_context.request_id.reset(t_rid)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "Authorization", "X-Requested-With", "X-Request-ID", "X-Admin-Site", "X-Admin-App"],
        expose_headers=["X-Request-ID"],
    )

    # two services answer each of these, so they work while one of the two is down
    if name in ("admin-service", "auth-service"):
        from . import error_api
        app.include_router(error_api.router)
    if name in ("auth-service", "profile-service"):
        from . import me_api
        app.include_router(me_api.router)

    @app.on_event("startup")
    def _watch():
        from . import alerts, watch
        watch.start(name)
        alerts.start(name)

    @app.get("/health", tags=["ops"])
    async def health():   # async: answers also while every thread waits for a slow database
        return {"service": name, "ok": True}

    return app


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def new_id() -> uuid.UUID:
    return uuid.uuid4()


_id_lock = threading.Lock()
_id_node = secrets.randbits(48) | (1 << 40)   # a random "computer number" for this process (the marked bit says it is random)
_id_last = 0


def time_id() -> uuid.UUID:
    """An id that sorts by the time it was made, always after the ones this process made before.
    Not uuid.uuid1(): on some computers that hands each thread ids reserved earlier, so a later event could sort first."""
    global _id_last
    with _id_lock:
        t = _id_last = max(time.time_ns() // 100 + 0x01B21DD213814000, _id_last + 1)   # 100 ns steps since 1582, as in uuid1
    seq = secrets.randbits(14)
    return uuid.UUID(fields=(t & 0xFFFFFFFF, (t >> 32) & 0xFFFF, (t >> 48) & 0x0FFF, seq >> 8, seq & 0xFF, _id_node), version=1)


def jsonable(row: dict | None, drop: tuple = ()) -> dict | None:
    """Turn a stored row into plain JSON values."""
    if row is None:
        return None
    out = {}
    for k, v in row.items():
        if k in drop:
            continue
        if isinstance(v, uuid.UUID):
            v = str(v)
        elif isinstance(v, (dt.datetime, dt.date, dt.time)):
            v = v.isoformat()
        elif isinstance(v, set):
            v = sorted(str(x) if isinstance(x, uuid.UUID) else x for x in v)
        out[k] = v
    return out


def age_on(dob: dt.date, today: dt.date | None = None) -> int:
    today = today or dt.date.today()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def client_ip(request) -> str:
    """The visitor's address as nginx saw it (services are only reachable through nginx)."""
    if settings.edge_sign_secret and request.headers.get("x-nf-sign"):
        ip = _netlify_ip(request.headers)
        if ip:
            return ip[:64]
    ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
    return (ip or "unknown")[:64]


def _netlify_ip(headers) -> str | None:
    """Behind Netlify every visitor seems to come from Netlify's own servers. Netlify passes the real address,
    and signs the request, so a header is trusted only when the signature checks out."""
    import jwt
    try:
        claims = jwt.decode(headers.get("x-nf-sign", ""), settings.edge_sign_secret, algorithms=["HS256"],
                            options={"verify_aud": False})
    except jwt.PyJWTError:
        return None
    if claims.get("iss") != "netlify":
        return None
    return headers.get("x-nf-client-connection-ip") or None


class _Gate:
    """Overload protection. At most `limit` requests run at once in this process; the rest wait in
    line (first come, first served) for up to `wait` seconds. If the line is longer than `queue`,
    or the wait runs out, the request is turned away with 503 instead of piling up until the
    process runs out of memory and crashes."""

    def __init__(self, limit: int, queue: int, wait: float):
        self.limit, self.queue, self.wait = limit, queue, wait
        self.sem: asyncio.Semaphore | None = None
        self.waiting = 0

    async def enter(self) -> bool:
        if self.sem is None:
            self.sem = asyncio.Semaphore(self.limit)
        if self.waiting >= self.queue:
            return False
        self.waiting += 1
        try:
            await asyncio.wait_for(self.sem.acquire(), timeout=self.wait)
            return True
        except asyncio.TimeoutError:
            return False
        finally:
            self.waiting -= 1

    def leave(self):
        self.sem.release()


def _pool_numbers() -> dict:
    try:
        from .store import get_store
        s = get_store().raw_pool.get_stats()
        return {k: s.get(k, 0) for k in ("pool_size", "pool_available", "requests_waiting", "requests_errors", "connections_errors")}
    except Exception:
        return {}


def _busy(rid: str, processed: bool) -> JSONResponse:
    return JSONResponse({"detail": "We're very busy right now. Please try again in a moment."}, status_code=503,
                        headers={"Retry-After": "2", "X-Request-ID": rid,
                                 **({} if processed else {"X-Not-Processed": "1"})})
