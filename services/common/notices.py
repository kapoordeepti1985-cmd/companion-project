"""Emails for in-app notifications: booking requested, accepted, turned down after 24 hours, money held or
returned, wallet running out, payouts… Every notification also goes by email (sent by the job queue).
Sample/test accounts (emails ending in .test) get no email."""
from __future__ import annotations

import datetime as dt
import uuid
from zoneinfo import ZoneInfo

from .config import settings
from .store import get_store

SITE = {"companion": "PUBLIC_URL_COMPANION", "dating": "PUBLIC_URL_DATING"}


def _site_url(app: str) -> str:
    import os
    return (os.environ.get(SITE.get(app, "")) or ("http://companion.localhost" if app == "companion" else "http://dating.localhost")).rstrip("/")


def _brand(app: str) -> str:
    r = get_store().get("site_settings", {"app": app}) or {}
    return r.get("brand_name") or ("Saathi" if app == "companion" else "Spark")


def _rs(paise) -> str:
    return f"₹{(paise or 0) / 100:,.0f}"


def _when(t: dt.datetime | None) -> str:
    if not t:
        return ""
    return t.astimezone(ZoneInfo(settings.app_tz)).strftime("%a %d %b %Y, %I:%M %p")


def _name(user_id) -> str:
    p = get_store().get("profiles", {"user_id": user_id}) or {}
    return p.get("display_name") or "Someone"


def render(kind: str, payload: dict, user: dict) -> tuple[str, str] | None:
    """Returns (subject, body) for this notification, or None to skip the email."""
    s, app = get_store(), user.get("app") or "companion"
    url, brand = _site_url(app), _brand(app)
    b = None
    if payload.get("booking_id"):
        try:
            b = s.get("bookings", {"booking_id": uuid.UUID(str(payload["booking_id"]))})
        except ValueError:
            b = None
    link = f"{url}/my-bookings/{payload['booking_id']}" if b else url
    what = ""
    if b:
        from .catalogue import get as service
        act = (service(b["activity_slug"]) or {}).get("name", b["activity_slug"])
        what = f"{act} on {_when(b['starts_at'])} at {b.get('place_name') or 'the chosen place'}"
        seeker, companion = _name(b["seeker_id"]), _name(b["companion_id"])
        amount = _rs(b["amount_paise"])
        accept_by = min(b["created_at"] + dt.timedelta(hours=settings.booking_accept_hours), b["starts_at"])
    t = {
        "booking_requested": lambda: (f"New booking request from {seeker}: please accept",
            f"{seeker} has asked to book you for {what}.\nYou'll earn {_rs(b['amount_paise'] - (b['commission_paise'] or 0))}.\n\n"
            f"Please accept or decline by {_when(accept_by)}. If you don't answer by then, the request is turned down automatically."),
        "booking_request_sent": lambda: (f"Booking request sent to {companion}: {amount} held",
            f"Your request for {what} has been sent to {companion}.\n{amount} is held from your wallet.\n\n"
            f"If {companion} doesn't accept by {_when(accept_by)}, the request is turned down automatically and {amount} returns to your wallet."),
        "booking_paid": lambda: (f"Booking confirmed with {companion}",
            f"{companion} accepted your request for {what}.\nThe {amount} held in your wallet has been paid. Your booking is confirmed."),
        "booking_accepted": lambda: (f"{companion} accepted your booking",
            f"{companion} accepted your request for {what}. Pay {amount} on the booking page to confirm it."),
        "booking_declined": lambda: (f"Booking request declined by {companion}",
            f"{companion} couldn't take your request for {what}.\n{amount} held for it has been returned to your wallet."),
        "booking_expired": lambda: ("Booking request turned down automatically",
            f"{companion} didn't accept your request for {what} within {settings.booking_accept_hours} hours, so it was turned down automatically.\n"
            f"{amount} held for it has been returned to your wallet."),
        "booking_expired_companion": lambda: ("A booking request expired",
            f"The request from {seeker} for {what} wasn't answered within {settings.booking_accept_hours} hours, so it was turned down automatically."),
        "booking_cancelled": lambda: ("A booking was cancelled", f"The booking for {what} was cancelled. Any refund goes back to the wallet."),
        "booking_completed": lambda: ("Booking completed", f"The booking for {what} is complete. Thank you!"),
    }
    simple = {
        "low_balance": ("Your wallet is about to run out", "Your paid chat has about a minute left. Recharge your wallet to keep chatting.", "/wallet"),
        "chat_ended_balance": ("Your chat ended: wallet empty", "Your paid chat stopped because your wallet ran out. Recharge to continue.", "/wallet"),
        "wallet_recharged": ("Wallet recharged", f"{_rs(payload.get('amount_paise'))} was added to your wallet.", "/wallet"),
        "payout_sent": ("Payout sent", "Your earnings were sent to your UPI ID.", "/"),
        "refund_sent": ("Refund sent", "Your refund was sent.", "/transactions"),
        "companion_approved": ("You're approved and listed", "Your companion profile is approved and now listed. Keep your free hours up to date.", "/"),
        "companion_rejected": ("Your profile wasn't approved", "Your companion profile wasn't approved. Open the app to see what to change.", "/"),
        "payment_not_found": ("We couldn't find your payment", "Please check the payment on the booking page.", "/my-bookings"),
        "new_match": ("You have a new match", "Someone you liked liked you back. Say hello!", "/matches"),
        "new_like": ("Someone liked you", "Open the app to see who.", "/likes"),
    }
    if kind in t and b:
        subject, body = t[kind]()
    elif kind in simple:
        subject, body, path = simple[kind]
        link = url + path
    else:
        return None
    return (f"{subject} · {brand}",
            f"Hi {_name(user['user_id'])},\n\n{body}\n\nOpen {brand}: {link}\n\n"
            f"You get this email because of activity on your {brand} account.\n")
