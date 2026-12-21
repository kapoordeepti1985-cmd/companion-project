from tests.conftest import H, sign_up


def test_admin_manages_users(clients):
    a = clients["auth_service"]
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    asha = sign_up(clients, "companion", "asha@test.in", "companion", "Asha")
    ravi = sign_up(clients, "companion", "ravi@test.in", "seeker", "Ravi")
    sign_up(clients, "dating", "other@test.in", "member", "Other")
    aid = asha["user"]["user_id"]

    # only admins, and only users of their own app
    assert a.post("/admin/users/search", json={}, headers=H(ravi)).status_code == 403
    r = a.post("/admin/users/search", json={}, headers=H(admin)).json()
    emails = {u["email"] for u in r["users"]}
    assert {"asha@test.in", "ravi@test.in"} <= emails and "other@test.in" not in emails
    assert a.post("/admin/users/search", json={"q": "asha"}, headers=H(admin)).json()["total"] == 1

    # suspend: the person is locked out straight away
    assert a.get("/auth/me", headers=H(asha)).status_code == 200
    assert a.post(f"/admin/users/{aid}/status", json={"status": "suspended"}, headers=H(admin)).status_code == 200
    from common import security
    security._status_cache.clear()
    assert a.get("/auth/me", headers=H(asha)).status_code == 403
    assert p.get("/profiles/me", headers=H(asha)).status_code == 403
    assert a.post("/auth/refresh", json={"refresh_token": asha["refresh_token"]}).status_code == 403
    a.post(f"/admin/users/{aid}/status", json={"status": "active"}, headers=H(admin))
    security._status_cache.clear()
    assert a.get("/auth/me", headers=H(asha)).status_code == 200

    # role change and delete
    r = a.post(f"/admin/users/{aid}/role", json={"role": "seeker"}, headers=H(admin))
    assert r.status_code == 200 and r.json()["role"] == "seeker"
    assert a.post(f"/admin/users/{aid}/role", json={"role": "member"}, headers=H(admin)).status_code == 400
    assert a.delete(f"/admin/users/{aid}", headers=H(admin)).status_code == 200
    assert "asha@test.in" not in {u["email"] for u in a.post("/admin/users/search", json={}, headers=H(admin)).json()["users"]}

    # admin can't lock themselves out
    me = admin["user"]["user_id"]
    assert a.post(f"/admin/users/{me}/status", json={"status": "banned"}, headers=H(admin)).status_code == 400


def test_fake_or_real_accounts(clients, monkeypatch):
    from common.config import settings
    a, p = clients["auth_service"], clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    t = sign_up(clients, "companion", "tester@test.in", "seeker", "Tester")      # before launch: test account
    rows = {u["email"]: u for u in a.post("/admin/users/search", json={}, headers=H(admin)).json()["users"]}
    assert rows["tester@test.in"]["is_fake"] is True
    # going live: SIGNUPS_ARE_TEST=false in .env
    monkeypatch.setattr(settings, "signups_are_test", False)
    r = sign_up(clients, "companion", "realperson@test.in", "seeker", "Real")
    real = a.post("/admin/users/search", json={"kind": "real"}, headers=H(admin)).json()
    assert "realperson@test.in" in {u["email"] for u in real["users"]} and "tester@test.in" not in {u["email"] for u in real["users"]}
    # admin can mark by hand
    uid = t["user"]["user_id"]
    assert a.post(f"/admin/users/{uid}/fake", json={"is_fake": False}, headers=H(admin)).json()["is_fake"] is False
    assert a.post(f"/admin/users/{uid}/fake", json={"is_fake": True}, headers=H(r)).status_code == 403
