"""Errors are logged: server crashes with their stack trace, and crashes reported by the browser."""
from tests.conftest import H, sign_up


def test_server_crash_and_browser_error_reach_the_error_log(clients):
    prof = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    user = sign_up(clients, "companion", "errs@test.in", "seeker", "Errs")

    app = prof.app

    @app.get("/boom-for-test")
    def boom():
        raise ValueError("kaboom in a test")
    try:
        r = prof.get("/boom-for-test")
        assert r.status_code == 500 and "Reference" in r.json()["detail"]
    finally:
        app.router.routes[:] = [x for x in app.router.routes if getattr(x, "path", "") != "/boom-for-test"]

    r = prof.post("/client-errors", json={"app": "companion", "message": "Cannot read properties of undefined", "stack": "at Room (Chat.jsx:12)",
                                          "path": "/chats/abc?x=secret", "kind": "react"}, headers=H(user))
    assert r.json() == {"saved": True}

    assert prof.post("/admin/errors/search", json={}, headers=H(user)).status_code == 403
    rows = prof.post("/admin/errors/search", json={"days": 1}, headers=H(admin)).json()
    server = next(x for x in rows if "kaboom" in x["message"])
    assert server["source"] == "server" and "ValueError" in server["detail"] and server["status"] == 500 and server["request_id"]
    browser = next(x for x in rows if "Cannot read" in x["message"])
    assert browser["source"] == "browser" and browser["path"] == "/chats/abc" and browser["user_id"] == user["user"]["user_id"]
    only = prof.post("/admin/errors/search", json={"days": 1, "source": "browser", "q": "cannot read"}, headers=H(admin)).json()
    assert only and all(x["source"] == "browser" for x in only)
