"""Admin service: the admin pages that are about the website itself, apart from the customer side. Port 8008.

Website visits, profile views, growth, reports, messages, audit log, error log, website settings, features and websites.
Bookings, payments, users and AI have their admin pages in their own services."""
from __future__ import annotations

import datetime as dt
import json
import logging
import re
import uuid

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field

from admin_service import growth
from common import audit, internal, pincodes, test_site
from common.config import settings
from common.security import CurrentUser, require_admin
from common.site_settings import SITE_FIELDS, site_settings
from common.store import get_store
from common.visits import MEM_CLICKS, MEM_VISITS, clicks_for_profile, ensure_tables, iso, tuples
from common.web import create_app, jsonable, new_id, now

app = create_app("admin-service")
app.include_router(growth.router)
log = logging.getLogger("admin")


def _app_of(user_id) -> str | None:
    return (get_store().get("users", {"user_id": user_id}) or {}).get("app")


@app.get("/admin/reports")
def admin_reports(admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    # every open report, however old, newest first
    for r in sorted((r for r in s.scan("reports_by_status", limit=100000) if r["status"] == "open"), key=lambda r: r["created_at"], reverse=True):
        if (_app_of(r["reported_id"]) or admin.app) != admin.app:
            continue
        full = s.get("reports", {"report_id": r["report_id"]})
        p = s.get("profiles", {"user_id": r["reported_id"]})
        prior = len(s.select("reports_by_reported", {"reported_id": r["reported_id"]}))
        out.append({**jsonable(full), "reported_name": p and p["display_name"], "reports_against_user": prior})
    return out


class CloseReport(BaseModel):
    action: str  # 'dismiss' | 'warn' | 'suspend' | 'ban'
    note: str | None = None


@app.post("/admin/reports/{report_id}/close")
def close_report(report_id: uuid.UUID, body: CloseReport, admin: CurrentUser = Depends(require_admin)):
    if body.action not in ("dismiss", "warn", "suspend", "ban"):
        raise HTTPException(400, "Bad action")
    s = get_store()
    r = s.get("reports", {"report_id": report_id})
    if not r or (_app_of(r["reported_id"]) or admin.app) != admin.app:
        raise HTTPException(404, "Not found")
    audit.record(admin, "report.close", "report", report_id, body.model_dump())
    status = "dismissed" if body.action == "dismiss" else "actioned"
    s.update("reports", {"report_id": report_id}, {"status": status, "handled_by": admin.user_id, "closed_at": now()})
    s.delete("reports_by_status", {"status": "open", "day": r["created_at"].date(),
                                   "created_at": r["created_at"], "report_id": report_id})
    if body.action != "dismiss":
        s.insert("moderation_actions_by_user", {"user_id": r["reported_id"], "created_at": now(), "action_id": new_id(),
                                                "action": body.action, "reason": body.note, "admin_id": admin.user_id,
                                                "report_id": report_id})
    if body.action in ("suspend", "ban"):
        internal.post(settings.auth_url, f"/internal/users/{r['reported_id']}/status",
                      {"status": "suspended" if body.action == "suspend" else "banned"})
        internal.post(settings.profile_url, f"/internal/profiles/{r['reported_id']}/hide")   # out of discovery
    return {"status": status}


@app.get("/admin/contact")
def admin_contact(days: int = 30, admin: CurrentUser = Depends(require_admin)):
    s, out = get_store(), []
    for i in range(min(days, 90)):
        day = (now() - dt.timedelta(days=i)).date()
        for r in s.select("contact_by_status", {"status": "open", "day": day}):
            full = s.get("contact_messages", {"message_id": r["message_id"]})
            if full and (full.get("app") or admin.app) == admin.app:
                out.append(jsonable(full))
    out.sort(key=lambda m: m["created_at"], reverse=True)
    return out


@app.post("/admin/contact/{message_id}/close")
def close_contact(message_id: uuid.UUID, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    m = s.get("contact_messages", {"message_id": message_id})
    if not m:
        raise HTTPException(404, "Not found")
    s.update("contact_messages", {"message_id": message_id},
             {"status": "closed", "handled_by": admin.user_id, "closed_at": now()})
    s.delete("contact_by_status", {"status": "open", "day": m["created_at"].date(),
                                   "created_at": m["created_at"], "message_id": message_id})
    return {"status": "closed"}


class SiteSettingsIn(BaseModel):
    brand_name: str = Field("", max_length=40)
    company_name: str = Field("", max_length=120)
    support_email: str = Field("", max_length=120)
    support_phone: str = Field("", max_length=30)
    registered_address: str = Field("", max_length=300)
    registered_pincode: str = Field("", max_length=6)
    registered_state: str = Field("", max_length=60)
    postal_address: str = Field("", max_length=300)
    jurisdiction_city: str = Field("", max_length=60)
    privacy_email: str = Field("", max_length=120)
    grievance_officer: str = Field("", max_length=80)
    grievance_designation: str = Field("", max_length=80)
    grievance_email: str = Field("", max_length=120)
    support_whatsapp: str = Field("", max_length=20)
    support_telegram: str = Field("", max_length=40)


@app.get("/admin/site-settings")
def adminsite_settings(admin: CurrentUser = Depends(require_admin)):
    return site_settings(admin.app, admin=True)


@app.put("/admin/site-settings")
def save_site_settings(body: SiteSettingsIn, admin: CurrentUser = Depends(require_admin)):
    audit.record(admin, "site.settings", "app", admin.app, {"brand_name": body.brand_name, "company_name": body.company_name})
    values = {f: getattr(body, f).strip() for f in SITE_FIELDS}
    if values["registered_pincode"]:
        found = pincodes.lookup(values["registered_pincode"])
        if not found:
            raise HTTPException(400, "Registered pincode not found")
        values["registered_state"] = values["registered_state"] or found["state"]
    wa = re.sub(r"[^\d]", "", values["support_whatsapp"])
    if wa and len(wa) == 10:
        wa = "91" + wa   # an Indian mobile number without the country code
    if wa and not 11 <= len(wa) <= 15:
        raise HTTPException(400, "WhatsApp number: enter the mobile number with country code, e.g. 919876543210")
    values["support_whatsapp"] = wa
    tg = values["support_telegram"].lstrip("@")
    if tg and not re.fullmatch(r"[A-Za-z0-9_]{5,32}", tg):
        raise HTTPException(400, "Telegram: enter the username, e.g. saathi_support")
    values["support_telegram"] = tg
    for f in ("support_email", "privacy_email", "grievance_email"):
        v = values[f]
        if v and ("@" not in v or "." not in v.split("@")[-1]):
            raise HTTPException(400, f"{f.replace('_', ' ').capitalize()} is not a valid email")
    get_store().insert("site_settings", {"app": admin.app, **values, "updated_by": admin.user_id, "updated_at": now()})
    return site_settings(admin.app, admin=True)


@app.get("/admin/features")
def admin_features(admin: CurrentUser = Depends(require_admin)):
    from common import features
    return features.listing(admin.app)


class FeatureIn(BaseModel):
    key: str = Field(max_length=40)
    enabled: bool
    confirm_risk: bool = False   # needed to switch on a part marked as a legal risk


@app.put("/admin/features")
def set_feature(body: FeatureIn, admin: CurrentUser = Depends(require_admin)):
    """Switch a part of the companion website on or off. Nothing is deleted; switched-off parts are hidden."""
    from common import features
    if admin.app != "companion":
        raise HTTPException(400, "Feature switches are for the companion website")
    item = next((f for f in features.FEATURES if f[0] == body.key), None)
    if not item:
        raise HTTPException(404, "Unknown feature")
    if item[1] == "core":
        raise HTTPException(400, "This part is used by the whole website and stays on")
    if body.enabled and body.key in features.RISKS and not body.confirm_risk:
        raise HTTPException(409, "This part carries a legal risk: " + features.RISKS[body.key])
    if body.enabled and body.key == "online_payment" and settings.production and not test_site.on():
        st = get_store().get("payment_settings", {"app": admin.app}) or {}
        if not st.get("razorpay_enabled") or st.get("razorpay_mode") != "live":
            raise HTTPException(409, "Turn on Razorpay in live mode first (Admin → Payments & Razorpay). Without it nobody could pay, so nobody could book.")
    audit.record(admin, "feature.set", "feature", body.key, {"enabled": body.enabled, "confirmed_risk": body.confirm_risk})
    get_store().insert("feature_flags", {"app": admin.app, "key": body.key, "enabled": body.enabled,
                                         "updated_by": admin.user_id, "updated_at": now()})
    features.clear_cache()
    return features.listing(admin.app)


def _ensure_main_site():
    from common import sites
    from common.store import main_store
    if not sites.rows().get(sites.MAIN):
        main_store().insert("sites", {"site_key": sites.MAIN, "label": "Main website", "domains": set(), "active": True,
                                      "created_at": now(), "updated_at": now()}, if_not_exists=True)
        sites.clear_cache()


@app.get("/admin/sites")
def admin_sites(admin: CurrentUser = Depends(require_admin)):
    from common import sites
    _ensure_main_site()
    rows = [sites.admin_out(r) for r in sites.rows(fresh=True).values()]
    rows.sort(key=lambda r: (r["site_key"] != sites.MAIN, r["label"].lower()))
    return {"sites": rows, "fonts": sites.FONTS, "color_keys": sites.COLOR_KEYS}


def _check_domains(domains: list[str], site_key: str) -> set:
    from common import sites
    out = set()
    for d in domains:
        d = sites.normalise(d)
        if not d:
            continue
        if not sites.DOMAIN_RE.match(d):
            raise HTTPException(400, f"'{d}' isn't a domain like helpnoida.in")
        for k, r in sites.rows(fresh=True).items():
            if k != site_key and d in (r.get("domains") or ()):
                raise HTTPException(409, f"{d} is already used by the website '{r.get('label') or k}'")
        out.add(d)
    return out


class NewSiteIn(BaseModel):
    site_key: str = Field(pattern=r"^[a-z][a-z0-9_]{1,30}$")
    label: str = Field(min_length=2, max_length=60)
    domains: list[str] = Field(default_factory=list, max_length=10)
    own_database: bool = False    # usually its own schema in the main database; True only for a very big business
    layout: str | None = Field(None, pattern="^(helpers|care|companion)$")
    test_site: bool = False       # private, with pretend payments (common/test_site.py)


@app.post("/admin/sites")
def create_site(body: NewSiteIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    """A new business website with its own, empty data (own accounts, services, wallets, settings): a new schema in
    the main database (site_<name>.table_name), or its own database for a very big business."""
    from common import sites
    from common.store import get_store as site_store, main_store
    _ensure_main_site()
    if body.site_key == sites.MAIN or sites.rows(fresh=True).get(body.site_key):
        raise HTTPException(409, "That short name is taken")
    domains = _check_domains(body.domains, body.site_key)
    name = f"site_{body.site_key}"
    if body.own_database:
        sites.create_database(name)
    audit.record(admin, "site.create", "site", body.site_key, {"label": body.label, "domains": sorted(domains),
                                                               "own_database": body.own_database, "test_site": body.test_site}, request)
    main_store().insert("sites", {"site_key": body.site_key, "label": body.label.strip(), "domains": domains,
                                  "schema_name": None if body.own_database else name,
                                  "db_name": name if body.own_database else None,
                                  "layout": body.layout, "active": True, "test_site": body.test_site, "dark_mode": "auto", "created_at": now(),
                                  "updated_by": admin.user_id, "updated_at": now()}, if_not_exists=True)
    sites.clear_cache()
    with sites.use(body.site_key):      # the new database: tables, cities, services, brand name
        require_admin(admin)            # this admin's account row in the new database ("changed by")
        internal.post(settings.profile_url, "/internal/site-setup")
        site_store().insert("site_settings", {"app": "companion", "brand_name": body.label.strip(),
                                              "updated_by": admin.user_id, "updated_at": now()})
        internal.post(settings.booking_url, "/internal/site-setup")
        if body.test_site:
            test_site.set_up(admin)
    return sites.admin_out(sites.rows(fresh=True)[body.site_key])


class SiteIn(BaseModel):
    label: str = Field(min_length=2, max_length=60)
    domains: list[str] = Field(default_factory=list, max_length=10)
    colors: dict = {}
    font_body: str = "System"
    font_heading: str = "System"
    radius: int | None = Field(None, ge=0, le=40)
    dark_mode: str = Field("auto", pattern="^(auto|off)$")
    custom_css: str = ""
    layout: str | None = Field(None, pattern="^(helpers|care|companion)$")
    active: bool = True


@app.put("/admin/sites/{site_key}")
def save_site(site_key: str, body: SiteIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    from common import sites
    from common.store import main_store
    _ensure_main_site()
    row = sites.rows(fresh=True).get(site_key)
    if not row:
        raise HTTPException(404, "Unknown website")
    if body.font_body not in sites.FONTS or body.font_heading not in sites.FONTS:
        raise HTTPException(400, "Pick a font from the list")
    if site_key == sites.MAIN and not body.active:
        raise HTTPException(400, "The main website can't be switched off")
    vals = {"label": body.label.strip(), "domains": _check_domains(body.domains, site_key),
            "colors": json.dumps(sites.clean_colors(body.colors)), "font_body": body.font_body,
            "font_heading": body.font_heading, "radius": body.radius, "dark_mode": body.dark_mode,
            "custom_css": sites.clean_css(body.custom_css) or None, "layout": body.layout, "active": body.active,
            "updated_by": admin.user_id, "updated_at": now()}
    audit.record(admin, "site.save", "site", site_key, {k: v for k, v in vals.items() if k in ("label", "active", "layout")}
                 | {"domains": sorted(vals["domains"])}, request)
    main_store().update("sites", {"site_key": site_key}, vals)
    sites.clear_cache()
    return sites.admin_out(sites.rows(fresh=True)[site_key])


@app.get("/admin/audit")
def admin_audit(limit: int = 300, admin: CurrentUser = Depends(require_admin)):
    s = get_store()
    rows = s.select("admin_audit", {"app": admin.app}, limit=min(limit, 1000))
    names = {}
    out = []
    for r in rows:
        aid = r["admin_id"]
        if aid not in names:
            u = s.get("users", {"user_id": aid}) or {}
            names[aid] = u.get("email") or ""
        out.append({**jsonable(r), "admin_email": names[aid]})
    return out


def _range_bounds(range_key: str) -> tuple[dt.datetime | None, dt.datetime | None]:
    """Returns (start_utc, end_utc) for 'today', 'yesterday', 'month' (30d), or 'all'."""
    from zoneinfo import ZoneInfo
    tz = ZoneInfo(settings.app_tz)
    now_local = dt.datetime.now(tz)
    start_today = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    if range_key == "today":
        return start_today.astimezone(dt.timezone.utc), None
    if range_key == "yesterday":
        return (start_today - dt.timedelta(days=1)).astimezone(dt.timezone.utc), start_today.astimezone(dt.timezone.utc)
    if range_key == "month":
        return (start_today - dt.timedelta(days=30)).astimezone(dt.timezone.utc), None
    return None, None


def _in_range(ts, start, end) -> bool:
    if ts is None:
        return start is None
    if start is not None and ts < start:
        return False
    if end is not None and ts >= end:
        return False
    return True


@app.get("/admin/profile-clicks")
def admin_profile_clicks(range: str = "all", admin: CurrentUser = Depends(require_admin)):
    """Admin: all profiles ranked by total clicks (Most viewed / Top star), filterable by date range."""
    rkey = range if range in ("today", "yesterday", "month", "all") else "all"
    start, end = _range_bounds(rkey)
    s = get_store()
    log.info("profile_clicks read admin app=%s range=%s admin=%s", admin.app, rkey, admin.user_id)
    if hasattr(s, "pool"):
        ensure_tables(s)
        clauses, params = ["app = %s"], [admin.app]
        if start is not None:
            clauses.append("created_at >= %s"); params.append(start)
        if end is not None:
            clauses.append("created_at < %s"); params.append(end)
        where = " AND ".join(clauses)
        with s.pool.connection() as c:
            rows = tuples(c).execute(
                f"""SELECT profile_key, COALESCE(MAX(NULLIF(profile_name, '')), profile_key) AS pname,
                           COUNT(*)::int AS total_clicks,
                           COUNT(DISTINCT COALESCE(viewer_user_id::text, 'anonymous'))::int AS unique_viewers,
                           MAX(created_at) AS last_at
                    FROM profile_clicks
                    WHERE {where}
                    GROUP BY profile_key
                    ORDER BY total_clicks DESC, last_at DESC
                    LIMIT 300""",
                tuple(params),
            ).fetchall()
            profiles = [{
                "profile_key": r[0],
                "profile_name": r[1],
                "total_clicks": r[2],
                "unique_viewers": r[3],
                "last_clicked_at": iso(r[4]),
            } for r in rows]
            return {"range": rkey, "total_clicks": sum(p["total_clicks"] for p in profiles), "profiles": profiles}
    items = [x for x in MEM_CLICKS if x["app"] == admin.app and _in_range(x["created_at"], start, end)]
    grouped: dict = {}
    for x in items:
        k = x["profile_key"]
        g = grouped.setdefault(k, {"profile_key": k, "profile_name": x["profile_name"] or k, "total_clicks": 0, "viewers": set(), "last_clicked_at": x["created_at"]})
        g["total_clicks"] += 1
        g["viewers"].add(x["viewer_user_id"] or "anonymous")
        if x["created_at"] > g["last_clicked_at"]:
            g["last_clicked_at"] = x["created_at"]
    profiles = [{
        "profile_key": g["profile_key"], "profile_name": g["profile_name"],
        "total_clicks": g["total_clicks"], "unique_viewers": len(g["viewers"]),
        "last_clicked_at": jsonable(g["last_clicked_at"]),
    } for g in sorted(grouped.values(), key=lambda z: -z["total_clicks"])]
    return {"range": rkey, "total_clicks": len(items), "profiles": profiles}


@app.get("/admin/site-visits")
def admin_site_visits(range: str = "today", admin: CurrentUser = Depends(require_admin)):
    """Admin: how many times the website has been opened, plus detailed recent visitor logs."""
    rkey = range if range in ("today", "yesterday", "month", "all") else "today"
    s_today, _ = _range_bounds("today")
    s_yest, e_yest = _range_bounds("yesterday")
    s_month, _ = _range_bounds("month")
    start, end = _range_bounds(rkey)
    s = get_store()
    log.info("site_visits read admin app=%s range=%s admin=%s", admin.app, rkey, admin.user_id)
    if hasattr(s, "pool"):
        ensure_tables(s)
        with s.pool.connection() as c:
            def _count(st, en=None):
                q = "SELECT COUNT(*)::int, COUNT(*) FILTER (WHERE viewer_user_id IS NOT NULL)::int, COUNT(*) FILTER (WHERE viewer_user_id IS NULL)::int FROM site_visits WHERE app = %s"
                p: list = [admin.app]
                if st is not None:
                    q += " AND created_at >= %s"; p.append(st)
                if en is not None:
                    q += " AND created_at < %s"; p.append(en)
                r = tuples(c).execute(q, tuple(p)).fetchone()
                return (r[0] or 0, r[1] or 0, r[2] or 0) if r else (0, 0, 0)
            total, signed_in, anon = _count(start, end)
            dq = """SELECT visit_id, viewer_user_id, viewer_name, path, referrer, ip_address,
                           country, region, city, timezone, language, device_type, browser, os_name,
                           screen, viewport, created_at
                    FROM site_visits WHERE app = %s"""
            dp: list = [admin.app]
            if start is not None:
                dq += " AND created_at >= %s"; dp.append(start)
            if end is not None:
                dq += " AND created_at < %s"; dp.append(end)
            dq += " ORDER BY created_at DESC LIMIT 100"
            rows = tuples(c).execute(dq, tuple(dp)).fetchall()
            recent = [{
                "visit_id": r[0],
                "viewer_user_id": str(r[1]) if r[1] else None,
                "viewer_name": r[2] or ("Member" if r[1] else "Anonymous"),
                "path": r[3] or "/",
                "referrer": r[4] or "",
                "ip_address": r[5] or "",
                "country": r[6] or "",
                "region": r[7] or "",
                "city": r[8] or "",
                "timezone": r[9] or "",
                "language": r[10] or "",
                "device_type": r[11] or "",
                "browser": r[12] or "",
                "os_name": r[13] or "",
                "screen": r[14] or "",
                "viewport": r[15] or "",
                "created_at": iso(r[16]),
            } for r in rows]
            return {
                "range": rkey,
                "total_visits": total,
                "signed_in_visits": signed_in,
                "anonymous_visits": anon,
                "today": _count(s_today)[0],
                "yesterday": _count(s_yest, e_yest)[0],
                "month": _count(s_month)[0],
                "all": _count(None)[0],
                "recent": recent,
            }
    all_rows = [x for x in MEM_VISITS if x["app"] == admin.app]
    in_r = [x for x in all_rows if _in_range(x["created_at"], start, end)]
    signed_in = sum(1 for x in in_r if x["viewer_user_id"])
    recent = [{
        **{k: v for k, v in x.items() if k != "app" and k != "user_agent"},
        "visit_id": idx + 1,
        "created_at": iso(x["created_at"]),
    } for idx, x in enumerate(sorted(in_r, key=lambda r: r["created_at"], reverse=True)[:100])]
    return {
        "range": rkey,
        "total_visits": len(in_r),
        "signed_in_visits": signed_in,
        "anonymous_visits": len(in_r) - signed_in,
        "today": sum(1 for x in all_rows if _in_range(x["created_at"], s_today, None)),
        "yesterday": sum(1 for x in all_rows if _in_range(x["created_at"], s_yest, e_yest)),
        "month": sum(1 for x in all_rows if _in_range(x["created_at"], s_month, None)),
        "all": len(all_rows),
        "recent": recent,
    }


@app.get("/admin/profile-clicks/{profile_key}")
def admin_profile_click_detail(profile_key: str, admin: CurrentUser = Depends(require_admin)):
    """Admin: drill down into who clicked a specific profile and how many times."""
    log.info("profile_clicks detail admin app=%s key=%s admin=%s", admin.app, profile_key, admin.user_id)
    return clicks_for_profile(get_store(), admin.app, profile_key)
