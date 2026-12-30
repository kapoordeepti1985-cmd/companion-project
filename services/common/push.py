"""Alerts on helpers' phones for new requests, also while the website or app is closed.

Two ways, both free:
* web    browsers and the website on the home screen (Web Push, RFC 8030/8291/8292). Needs no account: our key is made
         from JWT_SECRET. When that changes, each phone signs up again by itself the next time the website is opened.
* android  the app from the Play Store (Firebase Cloud Messaging). Needs FCM_SERVICE_ACCOUNT in .env; without it the
         app says that alerts aren't there yet.

alert() is called by chat-service with every notice and only queues jobs; auth-service, which may reach the internet, sends
them from a queue of their own, so that slow emails never hold them up."""
from __future__ import annotations

import base64
import datetime as dt
import json
import logging
import threading
import time
import urllib.parse
import uuid
from zoneinfo import ZoneInfo

import httpx
import jwt
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from . import jobs
from .config import settings
from .store import get_store
from .web import now

log = logging.getLogger("push")
KINDS = {"task_open", "task_request", "plan_request"}   # what a helper has to answer
OVER = "over"         # someone else took the job, or it was cancelled: the phone stops ringing
TEST = "test"
DAY_FROM, DAY_TO = 8, 22   # outside these hours a phone doesn't ring (booking_service.tasks has the same)
MAX_DEVICES = 5
# only the browsers' own push services: a made-up address must not make our server call somebody else
PUSH_HOSTS = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
_N = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551   # the order of the P-256 curve
_transport: httpx.BaseTransport | None = None   # tests put a pretend internet here


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _hkdf(salt: bytes | None, key: bytes, info: bytes, size: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=size, salt=salt, info=info).derive(key)


def _raw(public) -> bytes:
    return public.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def _our_key() -> ec.EllipticCurvePrivateKey:
    n = int.from_bytes(_hkdf(None, settings.jwt_secret.encode(), b"web-push-key", 48), "big")
    return ec.derive_private_key(n % (_N - 1) + 1, ec.SECP256R1())


def public_key() -> str:
    return _b64(_raw(_our_key().public_key()))


# ---------------- the phones ----------------

def allowed(endpoint: str) -> bool:
    try:
        u = urllib.parse.urlsplit(endpoint)
        port = u.port
    except ValueError:
        return False
    host = u.hostname or ""
    return u.scheme == "https" and port in (None, 443) and not u.username and \
        any(host == h or (h[0] == "." and host.endswith(h)) for h in PUSH_HOSTS)


def web_token(endpoint: str, p256dh: str, auth: str) -> str:
    """One browser as text for the database. ValueError when it can't be a real one."""
    if not allowed(endpoint) or len(_unb64(auth)) != 16:
        raise ValueError("not a browser we can send to")
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), _unb64(p256dh))
    return json.dumps({"e": endpoint, "p": p256dh, "a": auth}, separators=(",", ":"))


def add_device(user_id: uuid.UUID, platform: str, token: str, lang: str) -> None:
    s = get_store()
    with s.pool.connection() as c:   # the phone belongs to whoever signed in on it last
        c.execute("DELETE FROM devices_by_user WHERE push_token = %s AND user_id <> %s", (token, user_id))
    s.insert("devices_by_user", {"user_id": user_id, "push_token": token, "platform": f"{platform}:{lang}", "updated_at": now()})
    rows = sorted(s.select("devices_by_user", {"user_id": user_id}), key=lambda r: r["updated_at"], reverse=True)
    for r in rows[MAX_DEVICES:]:
        remove_device(user_id, r["push_token"])


def remove_device(user_id, token: str) -> None:
    get_store().delete("devices_by_user", {"user_id": user_id, "push_token": token})


# ---------------- queueing ----------------

def _morning() -> dt.datetime | None:
    """None by day; at night, when the phone may ring again."""
    t = now().astimezone(ZoneInfo(settings.app_tz))
    if DAY_FROM <= t.hour < DAY_TO:
        return None
    return (t + dt.timedelta(days=t.hour >= DAY_TO)).replace(hour=DAY_FROM, minute=0, second=0, microsecond=0).astimezone(dt.timezone.utc)


def alert(user_id, kind: str, payload: dict, after: dt.datetime | None = None) -> int:
    """Queues this for every phone of this person. At night it arrives without a sound, and rings at 8 if still open."""
    if kind not in KINDS | {OVER, TEST}:
        return 0
    rows = get_store().select("devices_by_user", {"user_id": user_id if isinstance(user_id, uuid.UUID) else uuid.UUID(str(user_id))})
    morning = _morning() if kind in KINDS else None
    for r in rows:
        job = {"user_id": str(user_id), "token": r["push_token"], "platform": r["platform"] or "", "kind": kind, "payload": payload}
        jobs.enqueue("push.send", {**job, "ring": morning is None}, after=after)
        if morning:
            jobs.enqueue("push.send", {**job, "ring": True}, after=morning)
    return len(rows)


# ---------------- what it says ----------------

def _text(kind: str, p: dict, hindi: bool) -> tuple[str, str]:
    s = get_store()
    name, t = p.get("title") or "", None
    if p.get("task_id"):
        t = s.get("tasks", {"task_id": uuid.UUID(str(p["task_id"]))}) or {}
        if hindi and t.get("service_slug"):
            name = (s.get("service_names", {"slug": t["service_slug"]}) or {}).get("name_hi") or name
    if kind == TEST:
        return ("आपके अलर्ट चालू हैं", "नया काम आने पर आपका फ़ोन ऐसे ही बताएगा।") if hindi else \
            ("Your job alerts work", "Your phone tells you like this when a new request comes.")
    pay = f"₹{p['amount_paise'] / 100:,.0f}" if p.get("amount_paise") else ""
    when = t["starts_at"].astimezone(ZoneInfo(settings.app_tz)).strftime("%d %b, %I:%M %p") if t and t.get("starts_at") else ""
    line = " · ".join(x for x in (pay, when, (t or {}).get("area") or (t or {}).get("city") or "") if x)
    if hindi:
        end = {"task_open": "जो पहले हाँ कहे, काम उसका।", "task_request": "ग्राहक ने आपको चुना है।"}.get(kind, "ग्राहक चाहते हैं कि आप हर हफ़्ते आएँ।")
        return f"नया काम: {name}", f"{line}\n{end}".strip()
    end = {"task_open": "The first helper to accept gets it.", "task_request": "The customer picked you."}.get(kind, "A customer would like you to come every week.")
    return f"New request: {name}", f"{line}\n{end}".strip()


def message(job: dict) -> tuple[dict, int] | None:
    """(what the phone gets, for how many seconds it is worth delivering), or None when there is nothing to say any more."""
    s, p, kind = get_store(), job.get("payload") or {}, job["kind"]
    u = s.get("users", {"user_id": uuid.UUID(job["user_id"])})
    if not u or u.get("status") in ("deleted", "banned", "suspended", "deactivated"):
        return None
    tag = p.get("task_id") or kind
    if kind == OVER:
        return {"over": True, "tag": tag}, 3600
    left = 6 * 3600
    if kind in ("task_open", "task_request"):
        t = s.get("tasks", {"task_id": uuid.UUID(p["task_id"])})
        until = t and (t.get("respond_by") or t["starts_at"])
        if not t or t["status"] != "open" or until <= now() or \
                s.get("task_assignments", {"task_id": t["task_id"], "helper_id": u["user_id"]}):   # answered already
            return None
        left = int((until - now()).total_seconds())
    title, body = _text(kind, p, job["platform"].endswith(":hi"))
    return {"title": title, "body": body, "tag": tag, "ring": bool(job.get("ring"))}, max(30, min(left, 86400))


# ---------------- sending (auth-service) ----------------

class Gone(Exception):
    """This phone doesn't take our messages any more."""


def _http() -> httpx.Client:
    return httpx.Client(timeout=10, transport=_transport, follow_redirects=False)


def encrypt(token: dict, data: bytes, salt: bytes, key: ec.EllipticCurvePrivateKey) -> bytes:
    """RFC 8291: only this browser can read it, not the company that delivers it."""
    theirs, ours = _unb64(token["p"]), _raw(key.public_key())
    shared = key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs))
    secret = _hkdf(_unb64(token["a"]), shared, b"WebPush: info\0" + theirs + ours, 32)
    cek, nonce = _hkdf(salt, secret, b"Content-Encoding: aes128gcm\0", 16), _hkdf(salt, secret, b"Content-Encoding: nonce\0", 12)
    return salt + (4096).to_bytes(4, "big") + bytes([len(ours)]) + ours + AESGCM(cek).encrypt(nonce, data + b"\x02", None)


def _send_web(token: str, msg: dict, ttl: int) -> None:
    import os
    t = json.loads(token)
    if not allowed(t["e"]):
        raise Gone
    u = urllib.parse.urlsplit(t["e"])
    who = os.environ.get("PUBLIC_URL_COMPANION") or ""
    claims = {"aud": f"https://{u.netloc}", "exp": int(time.time()) + 12 * 3600,
              "sub": who if who.startswith("https://") else f"mailto:{settings.contact_email or 'admin@example.com'}"}
    key = _our_key()
    signed = jwt.encode(claims, key, algorithm="ES256")
    body = encrypt(t, json.dumps(msg).encode(), os.urandom(16), ec.generate_private_key(ec.SECP256R1()))
    with _http() as c:
        r = c.post(t["e"], content=body, headers={
            "Authorization": f"vapid t={signed}, k={public_key()}", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
            "TTL": str(ttl), "Urgency": "high"})
    if r.status_code in (403, 404, 410):   # switched off in the browser, or signed up with an older key of ours
        raise Gone
    if r.status_code >= 400:
        raise RuntimeError(f"push service {u.hostname} answered {r.status_code}: {r.text[:200]}")


def fcm_account() -> dict | None:
    if not settings.fcm_service_account:
        return None
    try:
        a = json.loads(base64.b64decode(settings.fcm_service_account))
        return a if a.get("private_key") and a.get("project_id") and a.get("client_email") else None
    except ValueError:
        log.error("FCM_SERVICE_ACCOUNT isn't the base64 of the Firebase key file")
        return None


_google: dict = {}
_google_lock = threading.Lock()


def _google_token(a: dict) -> str:
    with _google_lock:
        if _google.get("until", 0) > time.time():
            return _google["token"]
        t, url = int(time.time()), "https://oauth2.googleapis.com/token"
        ask = jwt.encode({"iss": a["client_email"], "scope": "https://www.googleapis.com/auth/firebase.messaging", "aud": url, "iat": t, "exp": t + 3600},
                         a["private_key"], algorithm="RS256")
        with _http() as c:
            r = c.post(url, data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer", "assertion": ask})
        r.raise_for_status()
        _google.update(token=r.json()["access_token"], until=time.time() + r.json().get("expires_in", 3600) - 300)
        return _google["token"]


def _send_android(token: str, msg: dict, ttl: int) -> None:
    a = fcm_account()
    if not a:
        return
    data = {k: v if isinstance(v, str) else json.dumps(v) for k, v in msg.items()}
    # what stops a ringing phone shows nothing itself: Google wants "high" only for messages that people see
    with _http() as c:
        r = c.post(f"https://fcm.googleapis.com/v1/projects/{a['project_id']}/messages:send", headers={"Authorization": f"Bearer {_google_token(a)}"},
                   json={"message": {"token": token, "data": data, "android": {"priority": "NORMAL" if msg.get("over") else "HIGH", "ttl": f"{ttl}s"}}})
    if r.status_code == 404 or (r.status_code == 400 and "registration token" in r.text):
        raise Gone
    if r.status_code >= 400:
        raise RuntimeError(f"Firebase answered {r.status_code}: {r.text[:200]}")


@jobs.handler("push.send")
def _send(job: dict) -> None:
    # signed out, or switched off, since this was queued
    phone = get_store().get("devices_by_user", {"user_id": uuid.UUID(job["user_id"]), "push_token": job["token"]})
    if not phone:
        return
    got = message(job)
    if not got:
        return
    try:
        (_send_android if job["platform"].startswith("android") else _send_web)(job["token"], *got)
    except Gone:
        if phone["updated_at"] > now() - dt.timedelta(minutes=2):   # Google says so for the first seconds of a new one: the job tries again
            raise RuntimeError("the push service doesn't know this new phone yet")
        remove_device(uuid.UUID(job["user_id"]), job["token"])
