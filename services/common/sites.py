"""Admin → Websites: several businesses on the same services, each with its OWN data (its own accounts,
bookings, wallets, settings and services) and its own look. One admin panel manages all of them.
Each business's tables are in its own schema of the main database (site_<name>.users, site_<name>.tasks…);
a very big business can have its own database instead.

Which website a request is for:
  * calls between our services: the X-Site header (trusted only with the internal token)
  * the admin panel working on another website: the X-Admin-Site header on /admin/... (only for admins; checked
    in common.security)
  * everything else: the address in the browser (Host), looked up in the sites' domains; unknown addresses are
    the 'main' website.
The registry (this table) lives in the main database. Each other website's database is created by
create_site() and gets all the tables automatically.
"""
from __future__ import annotations

import contextlib
import json
import os
import re
import threading
import time

from fastapi import HTTPException

from . import request_context
from .config import settings

MAIN = "main"
KEY_RE = re.compile(r"^[a-z][a-z0-9_]{1,30}$")
DOMAIN_RE = re.compile(r"^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
COLOR_KEYS = ("brand", "brand2", "bg", "card", "text", "muted", "line")
FONTS = ("System", "Inter", "Poppins", "Nunito", "Lato", "Montserrat", "Open Sans", "Roboto", "DM Sans", "Outfit",
         "Mukta", "Hind", "Noto Sans", "Playfair Display", "Merriweather", "Lora")
MAX_CSS = 20_000
# the designs a website can use (Admin → Websites → Design); blank = Admin → Features decides
LAYOUTS = ("helpers", "care", "companion")
_cache: dict = {"at": 0.0, "rows": {}}
_lock = threading.Lock()


# ---------------- the registry (main database) ----------------

def _main_store():
    from .store import main_store
    return main_store()


def rows(fresh: bool = False) -> dict:
    """site_key → row, cached for 30 seconds."""
    if not fresh and _cache["at"] > time.monotonic():
        return _cache["rows"]
    with _lock:
        out = {r["site_key"]: r for r in _main_store().scan("sites", limit=1000)}
        _cache["rows"], _cache["at"] = out, time.monotonic() + 30
        return out


def clear_cache():
    _cache["at"] = 0.0


def get(site_key: str) -> dict | None:
    return rows().get(site_key)


def keys() -> list[str]:
    """Every website with a database to look after (for background work): 'main' first."""
    return [MAIN] + sorted(k for k, r in rows().items()
                           if k != MAIN and (r.get("schema_name") or r.get("db_name")) and r.get("active") is not False)


def normalise(domain: str) -> str:
    d = (domain or "").strip().lower().rstrip(".")
    d = re.sub(r"^https?://", "", d).split("/")[0].split(":")[0]
    return d[4:] if d.startswith("www.") else d


def site_for_host(host: str) -> str:
    d = normalise(host)
    for k, r in rows().items():
        if r.get("active") is not False and d in (r.get("domains") or ()):
            return k
    return MAIN


def allowed_domain(domain: str) -> bool:
    """For Caddy: HTTPS certificates only for addresses added in Admin, and the main website's own (MAIN_DOMAINS)."""
    d = normalise(domain)
    if d and d in {normalise(x) for x in f"{os.environ.get('MAIN_DOMAINS', '')},{settings.dating_host}".split(",") if x.strip()}:
        return True
    return any(r.get("active") is not False and d in (r.get("domains") or ()) for r in rows().values())


def resolve(headers, path: str, internal_ok: bool) -> str:
    """The website a request is for (see the module text)."""
    if internal_ok and headers.get("x-site"):
        want = headers.get("x-site")
    elif path.startswith("/admin/") and headers.get("x-admin-site"):
        want = headers.get("x-admin-site")
    else:
        return site_for_host(headers.get("x-forwarded-host") or headers.get("host") or "")
    if want == MAIN or (KEY_RE.match(want) and (get(want) or rows(fresh=True).get(want))):   # a website made seconds ago
        return want
    raise HTTPException(404, "Unknown website")


@contextlib.contextmanager
def use(site_key: str):
    """Work on another website's database for a while (background loops, admin set-up)."""
    tok = request_context.site.set(site_key)
    try:
        yield
    finally:
        request_context.site.reset(tok)


def each(fn, *a, **kw):
    """Run fn once for every website, each on its own database (background work)."""
    import logging
    import uuid
    out = {}
    for k in keys():
        # each round gets an id of its own, as a request does: what it logs and the services it calls carry it
        tok = request_context.request_id.set(uuid.uuid4().hex) if request_context.request_id.get() == "-" else None
        with use(k):
            try:
                out[k] = fn(*a, **kw)
            except Exception:
                logging.getLogger("sites").exception("%s failed for website %s", getattr(fn, "__name__", fn), k)
        if tok:
            request_context.request_id.reset(tok)
    return out


# ---------------- creating a website ----------------

def create_database(db_name: str):
    if not re.fullmatch(r"site_[a-z0-9_]{2,40}", db_name):
        raise HTTPException(400, "Bad database name")
    with _main_store().pool.connection() as c:
        if not c.execute("SELECT 1 FROM pg_database WHERE datname = %s", (db_name,)).fetchone():
            c.execute(f'CREATE DATABASE "{db_name}"')   # name checked above; CREATE DATABASE takes no parameters


# ---------------- the look ----------------

def clean_css(css: str) -> str:
    """Extra CSS from the admin. Blocks what could load or run something from elsewhere, or break out of the
    <style> it is put in: <, @import, url() to other sites, old IE expressions, javascript:."""
    css = (css or "").strip()
    if len(css) > MAX_CSS:
        raise HTTPException(400, f"The extra CSS is too long (at most {MAX_CSS:,} characters)")
    low = css.lower()
    if "<" in css:
        raise HTTPException(400, "The extra CSS can't contain <")
    for bad in ("@import", "expression(", "javascript:", "behavior:", "-moz-binding", "@charset"):
        if bad in low:
            raise HTTPException(400, f"The extra CSS can't use {bad}")
    for m in re.finditer(r"url\(\s*(['\"]?)([^)'\"]*)\1\s*\)", css, re.I):
        t = m.group(2).strip().lower()
        if not (t.startswith("/") and not t.startswith("//")) and not t.startswith("data:image/"):
            raise HTTPException(400, "Pictures in the extra CSS must be on this website (url(/…)) or data:image")
    return css


def clean_colors(colors: dict) -> dict:
    out = {}
    for k in COLOR_KEYS:
        v = (colors or {}).get(k)
        if v in (None, ""):
            continue
        if not HEX.match(str(v)):
            raise HTTPException(400, f"Colour '{k}' must look like #d63aa0")
        out[k] = str(v).lower()
    return out


def look(r: dict | None) -> dict | None:
    """What the browser needs to draw a website's look (null: the built-in look)."""
    if not r:
        return None
    try:
        colors = json.loads(r.get("colors") or "{}")
    except ValueError:
        colors = {}
    if not (colors or r.get("custom_css") or r.get("radius") is not None
            or (r.get("font_body") or "System") != "System" or (r.get("font_heading") or "System") != "System"
            or r.get("dark_mode") == "off"):
        return None
    return {"site": r["site_key"], "colors": colors, "font_body": r.get("font_body") or "System",
            "font_heading": r.get("font_heading") or "System", "radius": r.get("radius"),
            "dark_mode": r.get("dark_mode") or "auto", "custom_css": r.get("custom_css") or ""}


def layout(site_key: str) -> str | None:
    """The design of a website (None: the feature switches decide, as before)."""
    return (get(site_key) or {}).get("layout")


def admin_out(r: dict) -> dict:
    out = look(r) or {"colors": {}, "font_body": "System", "font_heading": "System", "radius": None,
                      "dark_mode": "auto", "custom_css": ""}
    return {**out, "site_key": r["site_key"], "label": r.get("label") or r["site_key"],
            "domains": sorted(r.get("domains") or []), "db_name": r.get("db_name"), "schema_name": r.get("schema_name"), "layout": r.get("layout"), "active": r.get("active") is not False,
            "test_site": bool(r.get("test_site")), "created_at": r["created_at"].isoformat() if r.get("created_at") else None}
