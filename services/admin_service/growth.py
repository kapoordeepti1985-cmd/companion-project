"""Admin → Growth: visitors, new customers and helpers, bookings, and people who used the service, over time.

Counted from the real records each time it is opened. Left out, so the numbers show real growth: test accounts
(users.is_fake), the admins' own accounts and bookings, deleted accounts, and search engines' robots.
"""
from __future__ import annotations

import datetime as dt
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from psycopg.rows import tuple_row

from common.config import settings
from common.security import CurrentUser, require_admin
from common.store import get_store

router = APIRouter()

STEPS = {"day": 30, "week": 12, "month": 12}   # how many days, weeks or months the charts show
ROBOTS = r"(?<!cu)bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit"   # (Cubot is a phone)

# Every number is a list of (when, who); counting "who" once gives people, counting rows gives bookings and visits.
# A visitor is one browser at one internet address: nothing extra is stored on people's phones to tell them apart.
_REAL = "u.app = %(app)s AND u.is_fake IS NOT TRUE AND NOT lower(COALESCE(u.email, '')) = ANY(%(admins)s)"
_VISITS = f"""SELECT v.created_at AS at, md5(COALESCE(v.ip_address, '') || '|' || COALESCE(v.user_agent, '')) AS who
              FROM site_visits v LEFT JOIN users u ON u.user_id = v.viewer_user_id
              WHERE v.app = %(app)s AND COALESCE(v.user_agent, '') !~* %(robots)s AND (u.user_id IS NULL OR {_REAL})"""
_CUSTOMERS = f"SELECT u.created_at AS at, u.user_id::text AS who FROM users u WHERE {_REAL} AND u.status <> 'deleted' AND u.role = 'seeker'"
# a customer who became a helper later counts from that day
_HELPERS = f"""SELECT COALESCE((SELECT max(a.created_at) FROM admin_audit a WHERE a.app = u.app
                                AND a.action = 'account.become_helper' AND a.target_id = u.user_id::text), u.created_at) AS at,
                      u.user_id::text AS who
               FROM users u WHERE {_REAL} AND u.status <> 'deleted' AND u.role = 'companion'"""
_BOOKED = f"SELECT t.created_at AS at, t.customer_id::text AS who FROM tasks t JOIN users u ON u.user_id = t.customer_id WHERE {_REAL}"
_COMPLETED = f"""SELECT t.completed_at AS at, t.customer_id::text AS who FROM tasks t JOIN users u ON u.user_id = t.customer_id
                 WHERE {_REAL} AND t.status = 'completed'"""
SERIES = {   # name: (rows, count people or rows)
    "visitors": (_VISITS, "count(DISTINCT who)"),
    "visits": (_VISITS, "count(*)"),
    "customers": (_CUSTOMERS, "count(*)"),
    "helpers": (_HELPERS, "count(*)"),
    "bookings": (_BOOKED, "count(*)"),
    "completed": (_COMPLETED, "count(*)"),
    "served": (_COMPLETED, "count(DISTINCT who)"),
}


def periods(by: str, today: dt.date) -> list[dt.date]:
    """The first day of each day, week (from Monday) or month shown, oldest first; the last one is still running."""
    n = STEPS[by]
    if by == "day":
        return [today - dt.timedelta(days=i) for i in range(n - 1, -1, -1)]
    if by == "week":
        monday = today - dt.timedelta(days=today.weekday())
        return [monday - dt.timedelta(weeks=i) for i in range(n - 1, -1, -1)]
    months = today.year * 12 + today.month - 1
    return [dt.date(m // 12, m % 12 + 1, 1) for m in range(months - n + 1, months + 1)]


@router.get("/admin/growth")
def growth(by: str = "day", admin: CurrentUser = Depends(require_admin)):
    by = by if by in STEPS else "day"
    tz = ZoneInfo(settings.app_tz)
    today = dt.datetime.now(tz).date()
    starts = periods(by, today)
    midnight = lambda d: dt.datetime.combine(d, dt.time(), tz)   # noqa: E731
    p = {"app": admin.app, "admins": sorted(settings.admin_emails), "robots": ROBOTS, "by": by, "tz": settings.app_tz,
         "first": midnight(starts[0]), "today": midnight(today), "yesterday": midnight(today - dt.timedelta(days=1)),
         "week": midnight(today - dt.timedelta(days=6)), "week_before": midnight(today - dt.timedelta(days=13))}
    totals, points = {}, [{"start": d.isoformat()} for d in starts]
    with get_store().pool.connection() as c:
        cur = c.cursor(row_factory=tuple_row)
        for name, (rows, count) in SERIES.items():
            r = cur.execute(f"""SELECT {count} FILTER (WHERE at >= %(today)s),
                                       {count} FILTER (WHERE at >= %(yesterday)s AND at < %(today)s),
                                       {count} FILTER (WHERE at >= %(week)s),
                                       {count} FILTER (WHERE at >= %(week_before)s AND at < %(week)s),
                                       {count} FROM ({rows}) x""", p).fetchone()
            totals[name] = dict(zip(("today", "yesterday", "week", "week_before", "all"), r))
            got = dict(cur.execute(f"""SELECT date_trunc(%(by)s, at AT TIME ZONE %(tz)s)::date, {count}
                                       FROM ({rows}) x WHERE at >= %(first)s GROUP BY 1""", p).fetchall())
            for point, d in zip(points, starts):
                point[name] = got.get(d, 0)
        approved = cur.execute(f"""SELECT count(*) FROM users u JOIN helper_profiles h ON h.user_id = u.user_id
                                   WHERE {_REAL} AND u.status <> 'deleted' AND u.role = 'companion' AND h.status = 'approved'""", p).fetchone()[0]
        test_bookings = cur.execute(f"""SELECT count(*) FROM tasks t JOIN users u ON u.user_id = t.customer_id
                                        WHERE u.app = %(app)s AND NOT ({_REAL})""", p).fetchone()[0]
        since = cur.execute("SELECT min(created_at) FROM site_visits WHERE app = %(app)s", p).fetchone()[0]
    return {"by": by, "totals": totals, "points": points, "helpers_approved": approved, "test_bookings": test_bookings,
            "visits_since": since.isoformat() if since else None}
