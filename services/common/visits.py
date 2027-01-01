"""Website visits and profile views: profile-service writes them, admin-service shows them (Admin → Website visits, Profile views)."""
from __future__ import annotations

import logging

log = logging.getLogger("visits")
ROBOTS = r"(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit"   # (Cubot is a phone)
_clicks_ready = False


def iso(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


def tuples(conn):
    """A cursor that returns plain tuples (the store's connections return dicts), for the SQL below that reads r[0], r[1]."""
    from psycopg.rows import tuple_row
    return conn.cursor(row_factory=tuple_row)


def ensure_tables(s) -> None:
    global _clicks_ready
    if _clicks_ready or not hasattr(s, "pool"):
        return
    try:
        with s.pool.connection() as c, c.transaction():
            c.execute("""
                CREATE TABLE IF NOT EXISTS profile_clicks (
                  click_id bigserial PRIMARY KEY,
                  app text NOT NULL DEFAULT 'companion',
                  profile_key text NOT NULL,
                  profile_name text,
                  viewer_user_id uuid,
                  viewer_name text,
                  source text DEFAULT 'profile',
                  created_at timestamptz NOT NULL DEFAULT now()
                )
            """)
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_app_key ON profile_clicks (app, profile_key)")
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_viewer ON profile_clicks (viewer_user_id)")
            c.execute("ALTER TABLE profile_clicks ADD COLUMN IF NOT EXISTS viewer_key text")
            c.execute("CREATE INDEX IF NOT EXISTS idx_profile_clicks_dedup ON profile_clicks (app, profile_key, viewer_key, created_at)")
            c.execute("""
                CREATE TABLE IF NOT EXISTS site_visits (
                  visit_id bigserial PRIMARY KEY,
                  app text NOT NULL DEFAULT 'companion',
                  viewer_user_id uuid,
                  viewer_name text,
                  path text,
                  referrer text,
                  ip_address text,
                  country text,
                  region text,
                  city text,
                  timezone text,
                  language text,
                  user_agent text,
                  device_type text,
                  browser text,
                  os_name text,
                  screen text,
                  viewport text,
                  created_at timestamptz NOT NULL DEFAULT now()
                )
            """)
            for col in (
                "viewer_name text", "referrer text", "ip_address text",
                "country text", "region text", "city text", "timezone text",
                "language text", "user_agent text", "device_type text",
                "browser text", "os_name text", "screen text", "viewport text", "details_ok boolean",
            ):
                c.execute(f"ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS {col}")
            c.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_app_created ON site_visits (app, created_at)")
            c.execute("CREATE INDEX IF NOT EXISTS idx_site_visits_dedup ON site_visits (app, ip_address, created_at)")
        _clicks_ready = True
        log.info("profile_clicks and site_visits tables ready")
    except Exception:
        log.exception("Failed to ensure profile_clicks table")
        raise


MEM_CLICKS: list[dict] = []


def clicks_for_profile(s, app_name: str, profile_key: str) -> dict:
    if hasattr(s, "pool"):
        ensure_tables(s)
        with s.pool.connection() as c:
            row = tuples(c).execute(
                """SELECT COUNT(*)::int, COUNT(DISTINCT COALESCE(viewer_user_id::text, 'anonymous'))::int
                   FROM profile_clicks WHERE app = %s AND profile_key = %s""",
                (app_name, profile_key),
            ).fetchone()
            total, unique = (row[0] or 0, row[1] or 0) if row else (0, 0)
            rows = tuples(c).execute(
                """SELECT viewer_user_id, COALESCE(MAX(viewer_name), 'Anonymous'), COUNT(*)::int AS clicks, MAX(created_at) AS last_at
                   FROM profile_clicks
                   WHERE app = %s AND profile_key = %s
                   GROUP BY viewer_user_id
                   ORDER BY clicks DESC, last_at DESC
                   LIMIT 200""",
                (app_name, profile_key),
            ).fetchall()
            viewers = [{
                "viewer_user_id": str(r[0]) if r[0] else None,
                "viewer_name": r[1] or "Anonymous",
                "clicks": r[2],
                "last_clicked_at": iso(r[3]),
            } for r in rows]
            return {"profile_key": profile_key, "total_clicks": total, "unique_viewers": unique, "viewers": viewers}
    items = [x for x in MEM_CLICKS if x["app"] == app_name and x["profile_key"] == profile_key]
    grouped: dict = {}
    for x in items:
        k = x["viewer_user_id"] or "anonymous"
        g = grouped.setdefault(k, {"viewer_user_id": x["viewer_user_id"], "viewer_name": x["viewer_name"], "clicks": 0, "last_clicked_at": x["created_at"]})
        g["clicks"] += 1
        if x["created_at"] > g["last_clicked_at"]:
            g["last_clicked_at"] = x["created_at"]
    viewers = sorted(grouped.values(), key=lambda v: (-v["clicks"], str(v["last_clicked_at"])))
    for v in viewers:
        v["last_clicked_at"] = iso(v["last_clicked_at"])
    return {"profile_key": profile_key, "total_clicks": len(items), "unique_viewers": len(grouped), "viewers": viewers}


MEM_VISITS: list[dict] = []
