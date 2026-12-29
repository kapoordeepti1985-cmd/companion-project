"""Sign-in cookies, CSRF header, lockout, encryption at rest, audit log, internal-only routes."""
import uuid

from common.config import settings
from common.security import check_secrets
from tests.conftest import H, sign_up


def _code(a, app, email):
    return a.post("/auth/otp/request", json={"app": app, "email": email}).json()["dev_code"]


def test_cookie_sign_in_and_csrf(clients, monkeypatch):
    a, p = clients["auth_service"], clients["profile_service"]
    sign_up(clients, "companion", "cookie@test.in", "seeker", "Cookie")
    monkeypatch.setattr(settings, "tokens_in_body", False)   # like a browser
    a.cookies.clear()
    r = a.post("/auth/otp/verify", json={"app": "companion", "email": "cookie@test.in", "code": _code(a, "companion", "cookie@test.in")})
    assert r.status_code == 200 and "access_token" not in r.json()           # tokens never in the body
    raw = r.headers.get_list("set-cookie")
    assert any(c.startswith("access_token=") and "HttpOnly" in c and "SameSite=strict" in c for c in raw)
    assert any(c.startswith("refresh_token=") and "Path=/auth" in c for c in raw)
    access = a.cookies.get("access_token")
    assert a.get("/auth/me").status_code == 403                             # API address opened directly: nothing
    assert a.get("/auth/me", headers={"X-Requested-With": "fetch"}).json()["email"] == "cookie@test.in"
    # a change sent with the cookie but without our header is refused (CSRF)
    p.cookies.set("access_token", access)
    assert p.put("/profiles/me", json={"bio": "x"}).status_code == 403
    assert p.put("/profiles/me", json={"bio": "x"}, headers={"X-Requested-With": "fetch"}).status_code == 200
    # refresh with the cookie rotates it; logout clears it
    assert a.post("/auth/refresh").status_code == 200
    a.post("/auth/logout", headers={"X-Requested-With": "fetch"})
    assert a.post("/auth/refresh").status_code == 401
    a.cookies.clear(); p.cookies.clear()


def test_lockout_after_wrong_codes(clients, monkeypatch):
    a = clients["auth_service"]
    monkeypatch.setattr(settings, "login_fail_limit", 3)
    email = "lock@test.in"
    for i in range(3):
        _code(a, "companion", email)
        assert a.post("/auth/otp/verify", json={"app": "companion", "email": email, "code": "000000"}).status_code == 400
    r = a.post("/auth/otp/verify", json={"app": "companion", "email": email, "code": "123456"})
    assert r.status_code == 429 and "locked" in r.json()["detail"]
    assert a.post("/auth/otp/request", json={"app": "companion", "email": email}).status_code == 429


def test_address_encrypted_and_admin_audit(clients):
    from common.store import get_store
    a, p, pay = clients["auth_service"], clients["profile_service"], clients["payment_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    u = sign_up(clients, "companion", "enc@test.in", "seeker", "Enc")
    r = a.put("/auth/me/address", json={"pincode": "560001", "address_line": "12 MG Road"}, headers=H(u)).json()
    assert r["address_line"] == "12 MG Road"
    stored = get_store().get("users", {"user_id": uuid.UUID(u["user"]["user_id"])})["address_line"]
    assert stored.startswith("enc:v1:") and "MG Road" not in stored        # unreadable in the database
    pay.post(f"/admin/members/{u['user']['user_id']}/credits", json={"delta": 2, "note": "thanks"}, headers=H(admin))
    a.post(f"/admin/users/{u['user']['user_id']}/status", json={"status": "suspended"}, headers=H(admin))
    log = clients["admin_service"].get("/admin/audit", headers=H(admin)).json()
    actions = [x["action"] for x in log]
    assert "user.status" in actions and "member.credits" in actions
    assert log[0]["admin_email"] == "admin@test.in"
    assert clients["admin_service"].get("/admin/audit", headers=H(u)).status_code in (401, 403)


def test_weak_secrets_are_reported(monkeypatch):
    monkeypatch.setattr(settings, "jwt_secret", "dev-only-change-me")
    assert any("JWT_SECRET" in x for x in check_secrets())
    monkeypatch.setattr(settings, "jwt_secret", "x" * 48)
    monkeypatch.setattr(settings, "internal_token", "y" * 48)
    assert check_secrets() == []


def test_internal_routes_need_the_token(clients):
    pay = clients["payment_service"]
    assert pay.get(f"/internal/membership/{uuid.uuid4()}").status_code == 403
    assert pay.get(f"/internal/membership/{uuid.uuid4()}", headers={"X-Internal-Token": "guess"}).status_code == 403


def test_every_response_has_a_request_id(clients):
    p, pay = clients["profile_service"], clients["payment_service"]
    r = p.get("/cities")
    rid = r.headers["x-request-id"]
    assert len(rid) == 32
    assert p.get("/cities").headers["x-request-id"] != rid                    # unique per request
    given = "abc123def456ghi789"
    assert p.get("/cities", headers={"X-Request-ID": given}).headers["x-request-id"] == given   # kept from nginx
    assert len(p.get("/cities", headers={"X-Request-ID": "bad id!"}).headers["x-request-id"]) == 32  # junk replaced
    assert pay.get("/membership-plans").headers["x-request-id"]


def test_request_id_travels_to_other_services_and_audit_log(clients):
    from common.store import get_store
    a, p = clients["auth_service"], clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    u = sign_up(clients, "companion", "traced@test.in", "seeker", "Traced")
    r = a.post(f"/admin/users/{u['user']['user_id']}/fake", json={"is_fake": False}, headers={**H(admin), "X-Request-ID": "trace-me-0001"})
    assert r.headers["x-request-id"] == "trace-me-0001"
    log = clients["admin_service"].get("/admin/audit", headers=H(admin)).json()
    assert any(x["request_id"] == "trace-me-0001" and x["action"] == "user.fake" for x in log)
