"""JWT tokens and FastAPI dependencies shared by every service."""
from __future__ import annotations

import dataclasses
import datetime as dt
import hashlib
import hmac
import logging
import secrets
import uuid
from dataclasses import dataclass

import jwt
from fastapi import Depends, Header, HTTPException, Query, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from . import request_context
from .config import settings

ALGO = "HS256"
_bearer = HTTPBearer(auto_error=False)


@dataclass
class CurrentUser:
    user_id: uuid.UUID
    app: str
    role: str
    email: str
    admin: bool = False
    site: str = "main"     # the website (Admin → Websites) the person signed in on; each has its own accounts


def make_access_token(user_id, app, role, email, admin=False, minutes=None) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {
        "sub": str(user_id),
        "app": app,
        "role": role,
        "email": email,
        "admin": bool(admin),
        "site": request_context.site.get(),   # a sign-in is good only on the website it was made on
        "typ": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + dt.timedelta(minutes=minutes or settings.access_minutes)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def make_signup_token(app: str, email: str) -> str:
    now = dt.datetime.now(dt.timezone.utc)
    payload = {"app": app, "email": email, "typ": "signup",
               "exp": int((now + dt.timedelta(minutes=20)).timestamp())}
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def make_ws_ticket(user: "CurrentUser") -> str:
    """A one-minute pass for opening the live-chat socket on another address (Netlify can't pass sockets on,
    so the browser connects straight to the backend, where our sign-in cookie isn't sent)."""
    now = dt.datetime.now(dt.timezone.utc)
    payload = {"sub": str(user.user_id), "app": user.app, "role": user.role, "email": user.email,
               "admin": bool(user.admin), "site": user.site, "typ": "ws", "exp": int((now + dt.timedelta(seconds=60)).timestamp())}
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGO)


def user_from_ws_ticket(ticket: str) -> "CurrentUser":
    data = decode(ticket, "ws")
    return _same_site(CurrentUser(uuid.UUID(data["sub"]), data["app"], data["role"], data["email"], bool(data.get("admin")),
                                  data.get("site") or "main"))


def decode(token: str, typ: str) -> dict:
    try:
        data = jwt.decode(token, settings.jwt_secret, algorithms=[ALGO])
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    if data.get("typ") != typ:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong token type")
    return data


def user_from_token(token: str) -> CurrentUser:
    d = decode(token, "access")
    return CurrentUser(uuid.UUID(d["sub"]), d["app"], d["role"], d.get("email", ""), d.get("admin", False),
                       d.get("site") or "main")


def _same_site(user: CurrentUser, admin_path: bool = False) -> CurrentUser:
    """Each website has its own accounts: a sign-in from one website doesn't work on another. The one exception
    is an admin using the admin panel on another website (Admin → website switcher)."""
    here = request_context.site.get()
    if user.site != here and not (admin_path and user.admin):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "You're signed in on another website. Sign in here.")
    return user


_status_cache: dict = {}
STATUS_CHECK_SECONDS = 30
# 'deactivated': the person asked to delete the account; it is closed while an admin reviews the request.
BLOCKED_STATUSES = ("suspended", "banned", "deleted", "deactivated")


def _blocked(user_id: uuid.UUID) -> bool:
    """True if an admin has suspended, banned or deleted this account. Cached briefly so
    a block takes effect within about 30 seconds without a database read on every request."""
    import time
    hit = _status_cache.get(user_id)
    if hit and time.monotonic() - hit[1] < STATUS_CHECK_SECONDS:
        return hit[0]
    from common.store import get_store
    try:
        row = get_store().get("users", {"user_id": user_id})
    except Exception as e:
        logging.getLogger("security").warning("could not check if account %s is blocked: %s", user_id, type(e).__name__)
        return hit[0] if hit else False
    blocked = bool(row) and row.get("status") in BLOCKED_STATUSES
    _status_cache[user_id] = (blocked, time.monotonic())
    return blocked


ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"
CSRF_HEADER = "x-requested-with"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def set_auth_cookies(response: Response, access: str, refresh: str) -> None:
    """Sign-in tokens live in httpOnly cookies: page scripts can't read them, other sites can't send them."""
    common = {"httponly": True, "secure": settings.cookie_secure, "samesite": "strict"}
    response.set_cookie(ACCESS_COOKIE, access, max_age=settings.access_minutes * 60, path="/", **common)
    response.set_cookie(REFRESH_COOKIE, refresh, max_age=settings.refresh_days * 86400, path="/auth", **common)


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path="/auth")


def token_from_request(request: Request, creds: HTTPAuthorizationCredentials | None, files: bool = False) -> str | None:
    if creds is not None:
        return creds.credentials
    tok = request.cookies.get(ACCESS_COOKIE)
    if tok and not files and request.headers.get(CSRF_HEADER) != "fetch":
        # Cookie sign-in works only for requests made by our own pages (they add this header).
        # Opening an API address in the browser, or another site calling it, gets nothing.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not allowed")
    return tok


def _user(request: Request, creds, files: bool) -> CurrentUser:
    tok = token_from_request(request, creds, files)
    if not tok:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    user = _same_site(user_from_token(tok), admin_path=request.url.path.startswith("/admin/"))
    request.state.user_id = str(user.user_id)   # for the access log line
    if not user.admin and _blocked(user.user_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account has been blocked. Contact support.")
    return user


def current_user(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> CurrentUser:
    return _user(request, creds, files=False)


def visitor_or_user(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> CurrentUser | None:
    """None for a visitor who isn't signed in. A sign-in that has run out is still refused, so the browser renews it."""
    if not creds and not request.cookies.get(ACCESS_COOKIE):
        return None
    return current_user(request, creds)


def current_user_for_files(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> CurrentUser:
    """For <img src="/media/..."> (a browser can't add headers to images). Read-only, signed-in only."""
    if request.method not in SAFE_METHODS:
        raise HTTPException(status.HTTP_405_METHOD_NOT_ALLOWED, "Read only")
    return _user(request, creds, files=True)


_mirrored: set = set()


def require_admin(user: CurrentUser = Depends(current_user), x_admin_app: str | None = Header(default=None)) -> CurrentUser:
    if not user.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only")
    if x_admin_app == "dating" and user.app != "dating":
        # Admin → "Managing: Dating website": the same admin account works on the dating site's people
        user = dataclasses.replace(user, app="dating")
    here = request_context.site.get()
    if user.site != here and (here, user.user_id) not in _mirrored:
        # the admin is working on another website (each has its own database): give them an admin account row
        # there with the same id, so "changed by" and the audit log point at a real account
        import datetime as _dt
        from common.store import get_store
        get_store().insert("users", {"user_id": user.user_id, "app": user.app, "role": "seeker", "email": user.email,
                                     "status": "active", "is_fake": False,
                                     "created_at": _dt.datetime.now(_dt.timezone.utc)}, if_not_exists=True)
        _mirrored.add((here, user.user_id))
    return user


def require_internal(x_internal_token: str | None = Header(default=None)) -> None:
    if not x_internal_token or not hmac.compare_digest(x_internal_token, settings.internal_token):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Internal only")


def hash_secret(value: str) -> str:
    return hashlib.sha256((settings.jwt_secret + ":" + value).encode()).hexdigest()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${salt.hex()}${_scrypt(password, salt).hex()}"


def check_password(password: str, stored: str | None) -> bool:
    """Takes as long when there is no password to compare with, so the time taken tells nothing about the account."""
    _, salt, want = (stored or f"scrypt${'00' * 16}$").split("$")
    return hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)).hex(), want)


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=5, maxmem=64 * 1024 * 1024, dklen=32)


def new_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


WEAK = ("change-me", "changeme", "secret", "password")


def check_secrets() -> list[str]:
    """Problems that must be fixed before running anywhere but a developer's laptop."""
    bad = []
    for name, val in (("JWT_SECRET", settings.jwt_secret), ("INTERNAL_TOKEN", settings.internal_token)):
        if len(val) < 32 or any(w in val.lower() for w in WEAK):
            bad.append(f"{name} must be a random value of 32+ characters")
    if settings.production:
        if not settings.cookie_secure:
            bad.append("COOKIE_SECURE must be on in production (needs HTTPS)")
        if settings.mail_mode != "smtp":
            bad.append("MAIL_MODE must be smtp in production")
        if len(settings.data_encryption_key) < 32:
            bad.append("DATA_ENCRYPTION_KEY must be set in production")
    return bad
