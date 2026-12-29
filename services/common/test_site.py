"""Test websites (Admin → Websites → "Test website"): a private copy to try everything on, next to the real one.

* Its own data, like every added website, so nothing done there reaches real customers, helpers, wallets or income.
* Paying is always pretend: any card number works, and Razorpay is never used, also when it is on for the real website.
* Only admins can sign in, with their own email or a +name version of it (owner+helper@example.com reaches the same
  mailbox). A ready, approved helper account waits at the "+helper" address.
A website is made as a test website and stays one: it can't be changed into a real one, or the other way round.
"""
from __future__ import annotations

import datetime as dt

from . import crypto, request_context, sites
from .config import settings
from .store import get_store
from .web import new_id

HELPER_TAG = "helper"
HELPER_NAME = "Ravi Test"
HELPER_PINCODE = {"pincode": "201301", "city": "Gautam Buddha Nagar", "state": "Uttar Pradesh"}


def on() -> bool:
    """Is this request for a test website?"""
    key = request_context.site.get()
    return key != sites.MAIN and bool((sites.get(key) or {}).get("test_site"))


def may_sign_in(email: str) -> bool:
    name, _, domain = email.partition("@")
    return f"{name.split('+')[0]}@{domain}" in settings.admin_emails


def helper_email(admin_email: str) -> str:
    name, _, domain = admin_email.partition("@")
    return f"{name}+{HELPER_TAG}@{domain}"


def set_up(admin) -> None:
    """Switches on online payment, and adds an approved helper who does every service. Run inside sites.use(...)."""
    s, now, email = get_store(), dt.datetime.now(dt.timezone.utc), helper_email(admin.email)
    s.insert("feature_flags", {"app": "companion", "key": "online_payment", "enabled": True, "updated_by": admin.user_id, "updated_at": now})
    services = [r for r in s.scan("service_items", limit=1000)]
    uid, birth = new_id(), dt.date(1995, 1, 1)
    s.insert("users", {"user_id": uid, "app": "companion", "role": "companion", "email": email, "email_verified_at": now,
                       "date_of_birth": birth, "is_fake": False, "phone": crypto.encrypt("+919999900000"), "status": "active",
                       "pincode": HELPER_PINCODE["pincode"], "state": HELPER_PINCODE["state"], "district": HELPER_PINCODE["city"],
                       "created_at": now, "last_active_at": now})
    s.insert("users_by_email", {"app": "companion", "email": email, "user_id": uid}, if_not_exists=True)
    s.insert("profiles", {"user_id": uid, "app": "companion", "display_name": HELPER_NAME, "birth_year": birth.year,
                          "is_verified": True, "updated_at": now})
    s.insert("helper_profiles", {"user_id": uid, "status": "approved", "skills": {r["slug"] for r in services},
                                 "badges": {r["slug"] for r in services if r.get("needs_badge")}, **HELPER_PINCODE,
                                 "about": "A test helper. Not a real person.", "tasks_done": 0, "rating_sum": 0, "rating_count": 0,
                                 "applied_at": now, "decided_by": admin.user_id, "decided_at": now})
    for kind in ("id", "police"):
        s.insert("helper_checks", {"user_id": uid, "kind": kind, "status": "passed", "checked_on": now.date(),
                                   "valid_until": now.date() + dt.timedelta(days=3650), "checked_by": admin.user_id, "updated_at": now})
    s.insert("payout_accounts", {"companion_id": uid, "holder_name": HELPER_NAME, "account_number": crypto.encrypt("000000000000"),
                                 "account_last4": "0000", "ifsc": "TEST0000000", "updated_at": now})
    # as if their ID and PAN were checked already, so a withdrawal can be tried (no pictures, and no real numbers)
    s.insert("helper_kyc", {"user_id": uid, "status": "approved", "id_type": "aadhaar", "id_name": HELPER_NAME, "id_last4": "0000",
                            "pan_name": HELPER_NAME, "updated_at": now, "decided_by": admin.user_id, "decided_at": now})
