"""Admin → Features: every part of the companion website with an on/off switch. Nothing is deleted when a part
is switched off: its pages, links and API calls are just hidden or refused until it is switched on again.

    "old"    the companion-booking site (paid company by the hour, paid chat…): off by default
    "new"    the helper marketplace (verified helpers for everyday tasks): on by default
    "core"   used by both (sign-in, wallet, payments…): always on, shown for completeness
"""
from __future__ import annotations

import time

from fastapi import HTTPException

from . import request_context, sites
from .store import get_store

FEATURES = [
    # key, group, label, what it is
    ("companion_listing", "old", "Browse companions", "Explore page, companion profiles and search by activity and city."),
    ("companion_booking", "old", "Book a companion by the hour", "Hourly companion bookings with wallet hold, accept, check-in and payout."),
    ("paid_chat", "old", "Paid per-minute chat", "Chat with a companion, charged per minute from the wallet."),
    ("live_chat_requests", "old", "Online switch and live chat requests", "Companions go online; people send chat requests that ring for 60 seconds."),
    ("saved_companions", "old", "Saved companions", "The heart button and the Saved page."),
    ("companion_pages", "old", "Companion website pages", "The old home page, activity and city pages, sample companion cards."),
    ("ai_saathi", "old", "AI Saathi", "Chat with AI characters (always labelled as AI)."),
    ("companion_dashboard", "old", "Companion dashboard", "Companion earnings, availability, rate and chat settings."),
    ("membership_plans", "old", "Membership plans", "Paid plans (already off: sign-up is free)."),

    ("helper_home", "new", "New home page", "The services marketplace home page: services, for individuals, for business, become a helper."),
    ("service_catalogue", "new", "Services and prices", "Services with a fixed price or an hourly rate, set in Admin."),
    ("task_booking", "new", "Book a service", "Customers book a service and follow it to the end."),
    ("online_payment", "new", "Online payment for bookings",
     "On: the customer pays on the website when booking. The helper sees their share, minus your margin, locked in their "
     "wallet, and can withdraw it once the customer's happy code is entered. Needs Razorpay in live mode. "
     "Off: the customer pays the helper directly after the job, the platform takes no money or margin, and helpers aren't asked for a bank account. "
     "Bookings already made keep the way they were booked."),
    ("business_shifts", "new", "Business shifts", "Businesses book several helpers for a shift, with company name and GSTIN on the booking."),
    ("helper_signup", "new", "Become a helper", "Sign-up for helpers: skills, area, college, selfie check, admin approval."),
    ("helper_jobs", "new", "Job board for helpers", "Approved helpers see tasks near them that match their skills, and take them."),
    ("task_otp", "new", "Start code", "The helper starts with the customer's 4-digit code. (The happy code at the end always stays on: it releases the money.)"),
    ("trust_score", "new", "Trust score and badges", "Ratings, tasks done and care badges on every helper."),

    ("helper_browse", "new", "Browse helpers page",
     "A public page with every approved helper: first name, city, rating, services, and their photo if they agreed to show it. "
     "Off: customers still get the best rated helper nearby and can choose another one while booking."),

    ("background_checks", "new", "Background checks for care work",
     "On: care tasks (elders, children, pets) go only to helpers with an ID check and a police check recorded and in date "
     "in Admin → Helper approvals. Off: your care clearance alone is enough, so take the claim off the website too."),
    ("helper_kyc", "new", "ID and PAN from helpers",
     "On: a helper sends an ID (Aadhaar with the first 8 digits covered), a PAN card in the same name, and a bank account too while online payment is on. "
     "New helpers can be approved, and any helper can withdraw money, only after you checked them in Admin → Helper approvals. "
     "Off: nothing is asked and nothing is held back."),
    ("helper_police", "new", "Police check details from helpers",
     "On: a helper gives their father's or husband's name, both addresses, a proof of address and their consent at registration, so that "
     "your team can apply for the police check. You see them in Admin → Helper approvals. Off: nothing is asked."),
    ("approval_checks", "new", "Checks before approving a helper",
     "On: a helper can be approved only after the selfie check and the check of their ID and PAN. "
     "Off: you can approve any helper, and Admin shows what is missing. Nobody is shown as checked who isn't, and care work still "
     "needs the recorded checks. The customer website says that every helper is checked, so finish the checks before you open booking."),
    ("visit_photos", "new", "Photos from visits", "The helper sends photos during a visit, when the customer agreed to it."),
    ("family_sharing", "new", "Family sharing", "A customer invites family to follow a parent's visits and read the reports."),
    ("visit_plans", "new", "Regular visits", "The same helper on the same days every week. Works while online payment is off: the customer pays after each visit."),

    ("signin", "core", "Sign-in and accounts", "Email code sign-in, profiles, selfie check, account deletion requests."),
    ("wallet", "core", "Wallet and Razorpay", "Recharge, held money, refunds, transaction history."),
    ("payouts", "core", "Payouts to bank", "Helpers' and companions' earnings sent to their bank through RazorpayX."),
    ("booking_chat", "core", "Chat inside a booking", "Customer and helper (or companion) talk about a booking."),
    ("safety", "core", "Safety and support", "Report, block, SOS, grievance page, WhatsApp/Telegram help."),
    ("admin", "core", "Admin", "This admin panel."),
]
# Parts that can earn money but carry a real legal or app-store risk. They stay off; Admin shows them with the
# reason, and switching one on needs an explicit "I understand" (confirm_risk). Get legal advice first.
RISKS = {
    "companion_booking": "Paying a person by the hour for their company can be treated as an escort service under "
                         "Indian law (Immoral Traffic (Prevention) Act, IT Rules) and breaks Google Play and App Store "
                         "rules for apps, whatever the 'platonic' wording. Police complaints and account bans are likely.",
    "paid_chat": "Charging per minute to chat with a (usually opposite-sex) companion is treated by payment gateways and "
                 "app stores as adult or dating monetisation; Razorpay can freeze the account.",
    "live_chat_requests": "Part of paid chat with companions (same risk as paid per-minute chat).",
    "companion_listing": "A public catalogue of people for hire for company invites the same escort-service reading "
                         "and misuse (solicitation).",
    "companion_pages": "Shows sample companion profiles and counts that are not real people. Presenting them as real "
                       "is a deceptive 'dark pattern' under the Consumer Protection Act and CCPA guidelines (2023).",
    "ai_saathi": "Allowed only while every AI character is clearly labelled as AI. Letting an AI pose as a real person "
                 "(e.g. a sample profile) is impersonation and misleading under the IT Rules.",
}
# "Hiring helpers": the whole website invites helpers and nobody can book yet. Not in the list above, because it is ended in
# Admin → Helpers by area, together with choosing the areas where booking opens (booking_service/launch.py).
HIRING = "helper_hiring"
KEYS = {k for k, *_ in FEATURES} | {HIRING}
OFF_UNTIL_READY = {"online_payment", "approval_checks"}   # new parts that start switched off
DEFAULT = {k: g != "old" and k not in OFF_UNTIL_READY for k, g, *_ in FEATURES} | {HIRING: True}
_cache: dict = {}


def flags(app: str = "companion") -> dict:
    """{key: on/off} for the app on this website, cached for 30 seconds."""
    site = request_context.site.get()
    hit = _cache.get((site, app))
    if hit and hit[0] > time.monotonic():
        return hit[1]
    out = dict(DEFAULT)
    if app == "companion":
        if site != sites.MAIN:
            out[HIRING] = False   # only the main website starts with hiring; a test website is for trying bookings
        for r in get_store().select("feature_flags", {"app": app}):
            if r["key"] in KEYS and r["enabled"] is not None:
                out[r["key"]] = bool(r["enabled"])
        for k, g, *_ in FEATURES:
            if g == "core":
                out[k] = True
    else:
        out = {k: k != HIRING for k in KEYS}   # Spark has no switches
    _cache[(site, app)] = (time.monotonic() + 30, out)
    return out


def clear_cache():
    _cache.clear()


def on(key: str, app: str = "companion") -> bool:
    return flags(app).get(key, True)


def require(key: str, app: str = "companion"):
    """For API endpoints of a part that can be switched off."""
    if app == "companion" and not on(key, app):
        raise HTTPException(404, "This part of the website is switched off")


def listing(app: str = "companion") -> list[dict]:
    f = flags(app)
    return [{"key": k, "group": g, "label": label, "about": about, "enabled": f[k], "locked": g == "core",
             "risk": RISKS.get(k)} for k, g, label, about in FEATURES]


def needs(key: str, app: str = "companion"):
    """FastAPI dependency: refuses the call while the part is switched off, before anything else is checked."""
    def check():
        require(key, app)
    return check
