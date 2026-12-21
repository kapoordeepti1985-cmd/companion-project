"""Razorpay: create orders, check signatures, refunds.

Keys live in .env (RAZORPAY_TEST_KEY_ID / _SECRET, RAZORPAY_LIVE_KEY_ID / _SECRET, RAZORPAY_WEBHOOK_SECRET).
Admins choose test or live mode and turn Razorpay on or off from the Admin page.
"""
from __future__ import annotations

import hashlib
import hmac

import httpx
from fastapi import HTTPException

from common.config import settings

# Tests swap this for a fake Razorpay.
transport: httpx.BaseTransport | None = None


def keys(mode: str) -> tuple[str, str]:
    if mode == "live":
        return settings.razorpay_live_key_id, settings.razorpay_live_key_secret
    return settings.razorpay_test_key_id, settings.razorpay_test_key_secret


def configured(mode: str) -> bool:
    kid, sec = keys(mode)
    return bool(kid and sec)


def masked_key(mode: str) -> str:
    kid, _ = keys(mode)
    return (kid[:12] + "…" + kid[-4:]) if len(kid) > 16 else kid


def _call(mode: str, method: str, path: str, json=None) -> dict:
    kid, sec = keys(mode)
    if not (kid and sec):
        raise HTTPException(503, f"Razorpay {mode} keys are not set in .env")
    try:
        with httpx.Client(timeout=15, transport=transport, auth=(kid, sec)) as c:
            r = c.request(method, settings.razorpay_api.rstrip("/") + path, json=json)
    except httpx.HTTPError as e:
        raise HTTPException(503, f"Razorpay is not reachable: {e.__class__.__name__}")
    if r.status_code >= 400:
        try:
            msg = r.json().get("error", {}).get("description") or r.text
        except Exception:
            msg = r.text
        raise HTTPException(502, f"Razorpay: {msg}")
    return r.json()


def create_order(mode: str, amount_paise: int, receipt: str, notes: dict | None = None) -> dict:
    return _call(mode, "POST", "/orders", {"amount": int(amount_paise), "currency": "INR",
                                           "receipt": receipt[:40], "notes": notes or {}})


def fetch_payment(mode: str, payment_id: str) -> dict:
    return _call(mode, "GET", f"/payments/{payment_id}")


def refund(mode: str, payment_id: str, amount_paise: int | None = None, note: str = "") -> dict:
    body = {"notes": {"reason": note[:200]}} if note else {}
    if amount_paise:
        body["amount"] = int(amount_paise)
    return _call(mode, "POST", f"/payments/{payment_id}/refund", body)


def signature_ok(mode: str, order_id: str, payment_id: str, signature: str) -> bool:
    _, sec = keys(mode)
    if not sec or not signature:
        return False
    want = hmac.new(sec.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, signature)


def webhook_ok(body: bytes, signature: str) -> bool:
    sec = settings.razorpay_webhook_secret
    if not sec or not signature:
        return False
    want = hmac.new(sec.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(want, signature)
