"""Profile views and site visits can't be pumped up by repeating requests or faking X-Forwarded-For."""
import uuid

from tests.conftest import H, sign_up


def test_views_count_once_per_person_and_address(clients):
    p = clients["profile_service"]
    key = "demo-view-test-1"
    def click(ip, fake=None, user=None):
        h = {"X-Real-IP": ip, **({"X-Forwarded-For": fake} if fake else {}), **(H(user) if user else {})}
        return p.post(f"/profiles/{key}/click", json={"app": "companion", "source": "profile"}, headers=h).json()
    assert click("10.0.0.1")["recorded"] is True
    assert click("10.0.0.1")["recorded"] is False                       # the same address again
    for i in range(5):                                                   # faking X-Forwarded-For doesn't help
        assert click("10.0.0.1", fake=f"1.2.3.{i}")["recorded"] is False
    assert click("10.0.0.2")["recorded"] is True                         # a different visitor counts
    u = sign_up(clients, "companion", "viewer1@test.in", "seeker", "Viewer")
    assert click("10.0.0.3", user=u)["recorded"] is True
    assert click("10.0.0.4", user=u)["recorded"] is False                # same person from another address
    got = p.get("/site/profile-clicks?app=companion").json()
    assert got.get(key) == 3, got

    def visit(ip):
        return p.post("/site/visit", json={"app": "companion", "path": "/pricing"}, headers={"X-Real-IP": ip}).json()
    assert visit("10.1.0.1")["recorded"] is True
    assert visit("10.1.0.1")["recorded"] is False


def test_admin_view_pages_load(clients):
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    p.post("/profiles/demo-view-test-2/click", json={"app": "companion"}, headers={"X-Real-IP": "10.9.0.1"})
    p.post("/site/visit", json={"app": "companion", "path": "/"}, headers={"X-Real-IP": "10.9.0.1"})
    assert clients["admin_service"].get("/admin/profile-clicks", headers=H(admin)).status_code == 200
    assert clients["admin_service"].get("/admin/profile-clicks/demo-view-test-2", headers=H(admin)).status_code == 200
    r = clients["admin_service"].get("/admin/site-visits", headers=H(admin))
    assert r.status_code == 200, r.text


def test_without_the_cookie_ok_nobody_can_tell_who_visited(clients):
    from common.store import get_store
    p = clients["profile_service"]
    u = sign_up(clients, "companion", "nocookie@test.in", "seeker", "Nocookie")
    get_store().update("users", {"user_id": uuid.UUID(u["user"]["user_id"])}, {"is_fake": False})   # test accounts' visits aren't kept
    h = {"X-Real-IP": "10.6.0.1", "X-Geo-City": "Noida", "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile", **H(u)}
    # even if the page sends details, they are dropped without the OK
    extra = {"referrer": "https://x.in/?me=1", "timezone": "Asia/Kolkata", "language": "hi", "screen": "1x1", "viewport": "1x1"}
    def visit(**more):
        return p.post("/site/visit", json={"app": "companion", "path": "/nocookie", **extra, **more}, headers=h).json()["recorded"]
    assert visit() and not visit()        # counted, once
    assert p.post("/profiles/demo-nocookie/click", json={"app": "companion"}, headers=h).json()["recorded"] is True
    with get_store().pool.connection() as c:
        (v,) = c.execute("SELECT * FROM site_visits WHERE path = '/nocookie'").fetchall()
        (k,) = c.execute("SELECT * FROM profile_clicks WHERE profile_key = 'demo-nocookie'").fetchall()
    kept = {n for n, x in v.items() if x not in (None, "")}
    assert kept == {"visit_id", "app", "path", "viewer_name", "ip_address", "device_type", "created_at", "details_ok"}, v
    assert v["viewer_name"] == "Anonymous" and v["ip_address"].startswith("anon-") and v["device_type"]
    assert k["viewer_user_id"] is None and k["viewer_name"] == "Anonymous" and k["viewer_key"].startswith("anon-")
    for secret in ("10.6.0.1", u["user"]["user_id"], "Nocookie"):
        assert secret not in f"{v}{k}"
    assert visit(details=True)            # with the OK
    with get_store().pool.connection() as c:
        v = c.execute("SELECT * FROM site_visits WHERE path = '/nocookie' ORDER BY visit_id DESC LIMIT 1").fetchone()
    assert (v["viewer_name"], v["ip_address"], v["city"]) == ("Nocookie", "10.6.0.1", "Noida")


def test_visit_records_forget_deleted_people_and_old_visits(clients):
    """What the privacy policy says: name, address and area go with the account; everything goes after 13 months."""
    from common.store import get_store
    from profile_service import main as profiles
    p = clients["profile_service"]
    u = sign_up(clients, "companion", "forget1@test.in", "seeker", "Forgetme")
    h = {"X-Real-IP": "10.7.0.1", "X-Geo-City": "Noida", **H(u)}
    assert p.post("/site/visit", json={"app": "companion", "path": "/forget", "details": True}, headers=h).json()["recorded"] is True
    assert p.post("/profiles/demo-forget/click", json={"app": "companion", "details": True}, headers=h).json()["recorded"] is True
    assert p.post("/site/visit", json={"app": "companion", "path": "/forget", "details": True}, headers={"X-Real-IP": "10.7.0.2"}).json()["recorded"] is True
    s = get_store()

    def sql(q, *args):
        with s.pool.connection() as c:
            return [tuple(r.values()) for r in c.execute(q, args).fetchall()]
    visits = "SELECT viewer_name, city, viewer_user_id IS NULL AS gone, ip_address FROM site_visits WHERE path = '/forget' ORDER BY visit_id"
    assert sql(visits)[0] == ("Forgetme", "Noida", False, "10.7.0.1")

    profiles._forget_visitor(s, uuid.UUID(u["user"]["user_id"]))
    mine, other = sql(visits)   # still counted, but nobody can tell who it was; the other visitor is untouched
    assert mine[:3] == (None, None, True) and mine[3].startswith("deleted-")
    assert other[3] == "10.7.0.2"
    (click,) = sql("SELECT viewer_name, viewer_user_id, viewer_key FROM profile_clicks WHERE profile_key = 'demo-forget'")
    assert click[:2] == (None, None) and click[2].startswith("deleted-")

    with s.pool.connection() as c:
        c.execute("UPDATE site_visits SET created_at = now() - interval '397 days' WHERE ip_address = '10.7.0.2'")
        c.execute("UPDATE site_visits SET created_at = now() - interval '390 days' WHERE ip_address = %s", (mine[3],))
    profiles._visits_cleared = None   # as on the next day
    p.post("/site/visit", json={"app": "companion", "path": "/other"}, headers={"X-Real-IP": "10.7.0.3"})
    assert [v[3] for v in sql(visits)] == [mine[3]]


def test_visits_from_before_the_question_lose_name_address_and_place(clients):
    """One clean-up of the older records: the counts and the number of visitors stay the same."""
    from common.store import get_store
    from admin_service import growth
    from profile_service import main as profiles
    from common.config import settings
    p = clients["profile_service"]
    real, test = (sign_up(clients, "companion", f"{n}@old.in", "seeker", n) for n in ("Oldreal", "Oldtest"))
    s = get_store()
    s.update("users", {"user_id": uuid.UUID(real["user"]["user_id"])}, {"is_fake": False})
    s.update("users", {"user_id": uuid.UUID(test["user"]["user_id"])}, {"is_fake": True})

    def visit(ip, path, user=None):
        r = p.post("/site/visit", json={"app": "companion", "path": f"/old{path}", "details": True},
                   headers={"X-Real-IP": ip, "X-Geo-City": "Noida", "CF-IPCountry": "IN", "User-Agent": "Mozilla/5.0 (Pixel 8)", **(H(user) if user else {})})
        assert r.json()["recorded"] is True
    visit("10.5.0.1", "", real); visit("10.5.0.1", "/2"); visit("10.5.0.2", ""); visit("10.5.0.3", "", test)

    def rows():
        with s.pool.connection() as c:
            return c.execute("SELECT * FROM site_visits WHERE path LIKE '/old%%' ORDER BY visit_id").fetchall()

    def chart():
        q = {"app": "companion", "robots": growth.ROBOTS, "admins": sorted(settings.admin_emails)}
        with s.pool.connection() as c:
            return tuple(c.execute(f"SELECT count(*) AS n, count(DISTINCT who) AS people FROM ({growth._VISITS}) x", q).fetchone().values())
    before = chart()
    with s.pool.connection() as c:   # as the version before this one wrote them; the last one is a visitor who said yes
        c.execute("UPDATE site_visits SET details_ok = NULL WHERE path LIKE '/old%%'")
    visit("10.5.0.4", "/yes", real)
    profiles._visits_cleared = None
    assert p.post("/site/visit", json={"app": "companion", "path": "/after"}, headers={"X-Real-IP": "10.5.0.9"}).json()["recorded"] is True
    *old, yes = rows()
    assert len(old) == 4
    for v in old:
        assert (v["viewer_user_id"], v["viewer_name"], v["country"], v["region"], v["city"]) == (None, "Anonymous", None, None, None)
        assert v["ip_address"].startswith("anon-") and "10.5" not in str(v)
    assert old[0]["ip_address"] == old[1]["ip_address"] != old[2]["ip_address"]
    assert (yes["viewer_name"], yes["ip_address"], yes["city"]) == ("Oldreal", "10.5.0.4", "Noida")
    assert chart() == (before[0] + 2, before[1] + 2)   # only the two new visits were added
