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
    assert clients["admin_service"].get("/admin/profile-clicks", headers=H(admin)).status_code == 200
    assert clients["admin_service"].get("/admin/profile-clicks/demo-view-test-2", headers=H(admin)).status_code == 200
    r = clients["admin_service"].get("/admin/site-visits", headers=H(admin))
    assert r.status_code == 200, r.text
