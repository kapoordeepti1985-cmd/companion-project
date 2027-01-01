"""The brand name, company name and contact details shown all over the website (saved in Admin → Website settings).
Blank fields fall back to what is written in the website's own text."""
from __future__ import annotations

from . import test_site
from .config import settings
from .store import get_store

SITE_FIELDS = ("brand_name", "company_name", "support_email", "support_phone", "registered_address",
               "registered_pincode", "registered_state",
               "postal_address", "jurisdiction_city", "privacy_email", "grievance_officer",
               "grievance_designation", "grievance_email", "support_whatsapp", "support_telegram")
APPS = ("dating", "companion")


def site_settings(app_name: str, admin: bool = False) -> dict:
    row = get_store().get("site_settings", {"app": app_name}) or {}
    out = {f: (row.get(f) or "") for f in SITE_FIELDS}
    if app_name == "companion":
        out["maps_key"] = settings.google_maps_api_key  # browser key, locked to the website's addresses in Google Cloud
    ai = get_store().get("ai_settings", {"app": app_name}) or {}
    out["hide_sample_profiles"] = bool(ai.get("hide_ai_profiles"))   # Admin → AI: "Hide AI profiles" also hides the sample profiles
    out["hide_ai_chat"] = bool(ai.get("hide_ai_chat"))
    from common import features
    out["features"] = features.flags(app_name)   # Admin → Features
    if app_name == "companion":
        from common import request_context, sites
        out["layout"] = sites.layout(request_context.site.get())   # Admin → Websites → Design
        out["test_site"] = test_site.on()
        off = (get_store().get("task_settings", {"app": app_name}) or {}).get("categories_off") or ""
        out["hire_staff"] = "business" not in off.split()   # Admin → Services & prices: no menu link while hidden
    if admin:
        out["signups_are_test"] = settings.signups_are_test   # from .env (SIGNUPS_ARE_TEST)
        out["production"] = settings.production
    return out
