"""Knowing an API address must not be enough. Every route is called here without signing in,
as an ordinary user against admin routes, and without the internal token against internal routes.
New routes are picked up automatically, so a forgotten check fails this test."""
import importlib
import re
import uuid

from fastapi.routing import APIRoute

from tests.conftest import H, PORTS, sign_up

# Public on purpose: catalogue data, the list of AI characters, sign-in steps, contact form, plans, signed Razorpay webhook.
PUBLIC = {
    ("POST", "/auth/otp/request"), ("POST", "/auth/otp/verify"), ("POST", "/auth/signup"),
    ("POST", "/auth/refresh"), ("POST", "/auth/logout"), ("POST", "/auth/password/login"),
    ("GET", "/helpers/for/{slug}"),              # choosing a helper before signing in: first name, rating and price only
    ("GET", "/helpers/browse"),                  # the Browse helpers page: first name, city, rating and services
    ("GET", "/helpers/card/{user_id}"),          # one of them
    ("GET", "/helpers/photo/{user_id}"),         # their photo, only when they agreed and our team looked at it
    ("GET", "/activities"), ("GET", "/cities"), ("GET", "/services"), ("GET", "/site/settings"),
    ("GET", "/site/states"), ("POST", "/site/pincode"), ("POST", "/site/contact"),
    ("GET", "/membership-plans"), ("POST", "/payments/razorpay/webhook"), ("GET", "/health"),
    ("GET", "/ai/personas"), ("GET", "/ai/personas/{persona_id}"), ("POST", "/client-errors"),
    ("POST", "/chat/presence"),
    ("GET", "/service-status"),                  # what runs, and the type and place of errors; no texts, no people
    ("POST", "/profiles/{profile_key}/click"),   # profile view counter: anyone can open a profile
    ("GET", "/site/profile-clicks"),             # view counts only, no viewer details
    ("POST", "/site/visit"),                     # website visit counter: anyone opening the site
    ("GET", "/site/theme"),                      # the look of the domain the visitor is on
    ("GET", "/site/domain-allowed"),             # Caddy asks this before getting an HTTPS certificate
}


def _routes():
    for name in PORTS.values():
        app = importlib.import_module(f"{name}.main").app
        for r in app.routes:
            if isinstance(r, APIRoute):
                for m in r.methods - {"HEAD", "OPTIONS"}:
                    yield name, m, r.path


def _fill(path):
    return re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path)


def test_every_route_needs_sign_in(clients):
    open_routes = []
    for svc, method, path in _routes():
        if (method, path) in PUBLIC:
            continue
        r = clients[svc].request(method, _fill(path), json={})
        if r.status_code not in (401, 403):
            open_routes.append(f"{method} {path} -> {r.status_code}")
    assert not open_routes, "Reachable without signing in: " + ", ".join(open_routes)


def test_admin_routes_refuse_normal_users(clients):
    user = sign_up(clients, "companion", "normal@test.in", "seeker", "Normal")
    leaks = []
    for svc, method, path in _routes():
        if path.startswith("/admin/"):
            r = clients[svc].request(method, _fill(path), json={}, headers=H(user))
            if r.status_code != 403:
                leaks.append(f"{method} {path} -> {r.status_code}")
    assert not leaks, "Admin routes open to normal users: " + ", ".join(leaks)


def test_internal_routes_refuse_everyone_without_the_token(clients):
    user = sign_up(clients, "companion", "normal2@test.in", "seeker", "Normal")
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    leaks = []
    for svc, method, path in _routes():
        if path.startswith("/internal/"):
            for who in (None, H(user), H(admin), {"X-Internal-Token": "guess"}):
                r = clients[svc].request(method, _fill(path), json={}, headers=who)
                if r.status_code != 403:
                    leaks.append(f"{method} {path} -> {r.status_code}")
    assert not leaks, "Internal routes reachable: " + ", ".join(leaks)


def test_other_websites_and_direct_browser_visits_get_nothing(clients):
    a, b = clients["auth_service"], clients["booking_service"]
    # a page on another site calling us (browser says cross-site): refused even for public data
    assert b.get("/services", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    # someone signed in opening an API address in the address bar (cookie, but not our page's header)
    sign_up(clients, "companion", "browser@test.in", "seeker", "Browser")
    from common.config import settings
    old = settings.tokens_in_body
    settings.tokens_in_body = False
    try:
        a.cookies.clear()
        code = a.post("/auth/otp/request", json={"app": "companion", "email": "browser@test.in"}).json()["dev_code"]
        a.post("/auth/otp/verify", json={"app": "companion", "email": "browser@test.in", "code": code})
        assert a.get("/auth/me").status_code == 403
        assert a.get("/auth/me", headers={"X-Requested-With": "fetch"}).status_code == 200
    finally:
        settings.tokens_in_body = old
        a.cookies.clear()


def test_people_cannot_see_each_others_data(clients):
    pay, chat, b, p = clients["payment_service"], clients["chat_service"], clients["booking_service"], clients["profile_service"]
    alice = sign_up(clients, "companion", "alice@test.in", "seeker", "Alice")
    bob = sign_up(clients, "companion", "bob@test.in", "seeker", "Bob")
    comp = sign_up(clients, "companion", "kiran@test.in", "companion", "Kiran")
    plan = pay.get("/membership-plans").json()["plans"][0]["plan_id"]
    pay.post("/memberships/checkout", json={"plan_id": plan, "billing_name": "Alice", "pincode": "201301"}, headers=H(alice))
    conv = chat.post("/conversations/direct", json={"user_id": comp["user"]["user_id"]}, headers=H(alice)).json()["conversation_id"]
    chat.post(f"/conversations/{conv}/messages", json={"body": "private hello"}, headers=H(alice))
    # Bob can't read Alice's chat or messages, or post into it
    assert chat.get(f"/conversations/{conv}", headers=H(bob)).status_code in (403, 404)
    assert chat.get(f"/conversations/{conv}/messages", headers=H(bob)).status_code in (403, 404)
    assert chat.post(f"/conversations/{conv}/messages", json={"body": "hi"}, headers=H(bob)).status_code in (403, 404)
    assert all(c["conversation_id"] != conv for c in chat.get("/conversations", headers=H(bob)).json())
    # Bob's own membership page shows nothing of Alice's
    me = pay.get("/memberships/me", headers=H(bob)).json()
    assert me["active"] is False and me["orders"] == [] and me["credits"] == 0
    # Bob can't open someone else's booking or its payment
    fake = uuid.uuid4()
    assert b.get(f"/bookings/{fake}", headers=H(bob)).status_code in (403, 404)
    # profile photos need sign-in
    assert p.get(f"/media/{alice['user']['user_id']}/x.png").status_code == 401
