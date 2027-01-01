"""Admin → Growth counts real people and bookings only, on the right day (India time)."""
import datetime as dt
import uuid
from zoneinfo import ZoneInfo

import pytest

from common.store import get_store
from admin_service import growth
from tests.conftest import H, sign_up

IST = ZoneInfo("Asia/Kolkata")
PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126 Mobile"


@pytest.fixture(autouse=True)
def _tidy(clients):
    """These bookings are bare rows; the tests after this file must not meet them."""
    yield
    with get_store().pool.connection() as c, c.transaction():
        c.execute("DELETE FROM tasks WHERE service_slug = 'growth_test'")


def _ago(days):
    """Noon in India, some days ago."""
    return dt.datetime.combine(dt.datetime.now(IST).date() - dt.timedelta(days=days), dt.time(12), IST)


def _person(role, created, **more):
    uid = uuid.uuid4()
    get_store().insert("users", {"user_id": uid, "app": "companion", "role": role, "email": f"{uid.hex}@growth.in", "is_fake": False,
                                 "status": "active", "created_at": created, **more})
    return uid


def _booking(customer, created, status="open", completed=None):
    get_store().insert("tasks", {"task_id": uuid.uuid4(), "customer_id": customer, "kind": "task", "service_slug": "growth_test", "service_name": "Growth test",
                                 "status": status, "starts_at": created, "created_at": created, "completed_at": completed})


def test_growth_numbers(clients):
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    see = lambda by="day": clients["admin_service"].get(f"/admin/growth?by={by}", headers=H(admin)).json()   # noqa: E731
    before, months = see(), see("month")

    def visit(ip, ua=PHONE, path="/growth", details=False, **h):
        r = p.post("/site/visit", json={"app": "companion", "path": path, "details": details}, headers={"X-Real-IP": ip, "User-Agent": ua, **h})
        return r.json()["recorded"]
    assert visit("10.7.0.1") and visit("10.7.0.1", path="/pricing")       # one person, two visits
    assert not visit("10.7.0.1")                                         # a reload
    assert visit("10.7.0.1", ua=PHONE.replace("Pixel 8", "Cubot X70"))   # another phone behind the same address
    assert visit("10.7.0.2", ua="Mozilla/5.0 (compatible; Googlebot/2.1)")   # a robot: kept, not counted
    assert visit("10.7.0.3", details=True, **H(admin))                   # the admin: kept, not counted
    assert not visit("10.7.0.4", **H(admin))                             # without the cookie OK it isn't even kept

    c1, c2 = _person("seeker", _ago(3)), _person("seeker", _ago(1))
    test = _person("seeker", _ago(1), is_fake=True)
    _person("seeker", _ago(1), status="deleted")
    helper = _person("companion", _ago(1))
    get_store().insert("helper_profiles", {"user_id": helper, "status": "approved", "applied_at": _ago(1)})
    for _ in range(2):                                                   # one customer, two completed bookings
        _booking(c1, _ago(3), "completed", _ago(1))
    _booking(c2, _ago(1))
    _booking(c2, _ago(1), "cancelled")
    _booking(test, _ago(1), "completed", _ago(1))
    _booking(uuid.UUID(admin["user"]["user_id"]), _ago(1))

    after = see()
    new = lambda k, when: after["totals"][k][when] - before["totals"][k][when]   # noqa: E731
    assert (new("visitors", "today"), new("visits", "today")) == (2, 3)
    assert (new("customers", "yesterday"), new("customers", "week"), new("customers", "all")) == (1, 2, 2)
    assert (new("helpers", "yesterday"), after["helpers_approved"] - before["helpers_approved"]) == (1, 1)
    assert (new("bookings", "yesterday"), new("bookings", "all")) == (2, 4)
    assert (new("completed", "yesterday"), new("served", "yesterday"), new("served", "all")) == (2, 1, 1)
    assert after["test_bookings"] - before["test_bookings"] == 2

    assert len(after["points"]) == 30 and after["points"][-1]["start"] == dt.datetime.now(IST).date().isoformat()
    day = lambda d, i, k: d["points"][i][k]   # noqa: E731
    assert day(after, -4, "bookings") - day(before, -4, "bookings") == 2 and day(after, -2, "completed") - day(before, -2, "completed") == 2
    m = see("month")
    assert len(m["points"]) == 12 and len(see("week")["points"]) == 12
    assert sum(x["customers"] for x in m["points"]) - sum(x["customers"] for x in months["points"]) == 2


def test_a_customer_who_becomes_a_helper_counts_from_that_day(clients):
    p, s = clients["profile_service"], get_store()
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    see = lambda: clients["admin_service"].get("/admin/growth", headers=H(admin)).json()["totals"]["helpers"]   # noqa: E731
    before = see()
    uid = _person("companion", _ago(20))
    assert see()["today"] == before["today"]
    from common.web import now, time_id
    s.insert("admin_audit", {"app": "companion", "audit_id": time_id(), "admin_id": uid, "action": "account.become_helper",
                             "target_type": "user", "target_id": str(uid), "created_at": now()})
    assert see()["today"] == before["today"] + 1


def test_growth_is_for_admins_only(clients):
    p = clients["profile_service"]
    assert clients["admin_service"].get("/admin/growth").status_code == 401
    assert clients["admin_service"].get("/admin/growth", headers=H(sign_up(clients, "companion", "growth-c@test.in", "seeker", "C"))).status_code == 403


def test_periods():
    d = dt.date(2027, 1, 13)   # a Wednesday
    assert growth.periods("week", d)[-1] == dt.date(2027, 1, 11) and growth.periods("week", d)[0].weekday() == 0
    assert growth.periods("month", d)[0] == dt.date(2026, 2, 1) and growth.periods("month", d)[-1] == dt.date(2027, 1, 1)
