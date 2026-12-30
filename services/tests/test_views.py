"""Profile views and site visits can't be pumped up by repeating requests or faking X-Forwarded-For."""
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
    assert p.get("/admin/profile-clicks", headers=H(admin)).status_code == 200
    assert p.get("/admin/profile-clicks/demo-view-test-2", headers=H(admin)).status_code == 200
    r = p.get("/admin/site-visits", headers=H(admin))
    assert r.status_code == 200, r.text


def test_visit_records_forget_deleted_people_and_old_visits(clients):
    """What the privacy policy says: name, address and area go with the account; everything goes after 13 months."""
    import uuid
    from common.store import get_store
    from profile_service import main as profiles
    p = clients["profile_service"]
    u = sign_up(clients, "companion", "forget1@test.in", "seeker", "Forgetme")
    h = {"X-Real-IP": "10.7.0.1", "X-Geo-City": "Noida", **H(u)}
    assert p.post("/site/visit", json={"app": "companion", "path": "/forget"}, headers=h).json()["recorded"] is True
    assert p.post("/profiles/demo-forget/click", json={"app": "companion"}, headers=h).json()["recorded"] is True
    assert p.post("/site/visit", json={"app": "companion", "path": "/forget"}, headers={"X-Real-IP": "10.7.0.2"}).json()["recorded"] is True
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
