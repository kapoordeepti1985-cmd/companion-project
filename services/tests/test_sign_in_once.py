"""Registering is a one-time thing: afterwards the email and its code are enough, and admins never register."""
import re

import pytest

from tests.conftest import H

pytestmark = pytest.mark.default_features   # the real switches: companion listing off

UI = {"X-Requested-With": "fetch"}


def _enter(a, email, app="companion"):
    code = a.post("/auth/otp/request", json={"app": app, "email": email}).json()["dev_code"]
    r = a.post("/auth/otp/verify", json={"app": app, "email": email, "code": code})
    assert r.status_code == 200, r.text
    return r.json()


def _signup(a, first, **values):
    r = a.post("/auth/signup", json={"signup_token": first["signup_token"], **values})
    assert r.status_code == 200, r.text
    return r.json()


def test_customer_registers_once_with_name_and_phone(clients):
    a = clients["auth_service"]
    first = _enter(a, "once@test.in")
    assert first["needs_signup"]
    made = _signup(a, first, role="seeker", adult=True, display_name="Once", phone="98765 43210")
    for typed in ("once@test.in", "  Once@Test.IN "):   # however it is typed, and as often as they like
        again = _enter(a, typed)
        assert not again["needs_signup"] and again["user"]["user_id"] == made["user"]["user_id"]


def test_helper_registers_once(clients):
    a = clients["auth_service"]
    made = _signup(a, _enter(a, "oncehelper@test.in"), role="companion", display_name="Ravi", phone="98765 43211",
                   pincode="201301", date_of_birth="1995-05-05", gender="male")
    again = _enter(a, "oncehelper@test.in")
    assert not again["needs_signup"] and again["user"]["user_id"] == made["user"]["user_id"] and again["user"]["role"] == "companion"


def test_a_new_admin_never_registers(clients, monkeypatch):
    from common.config import settings
    a = clients["auth_service"]
    monkeypatch.setattr(settings, "admin_emails", {*settings.admin_emails, "boss@test.in"})
    first = _enter(a, "Boss@test.in")
    assert not first["needs_signup"] and first["user"]["admin"] and first["user"]["role"] == "seeker"
    assert a.post("/admin/users/search", json={}, headers=H(first)).status_code == 200
    assert clients["profile_service"].get("/profiles/me", headers=H(first)).json()["display_name"] == "Admin"
    assert _enter(a, "boss@test.in")["user"]["user_id"] == first["user"]["user_id"]
    assert _enter(a, "someone-else@test.in")["needs_signup"]   # only the addresses in ADMIN_EMAILS
    assert _enter(a, "boss@test.in", app="dating")["needs_signup"]   # the dating website needs an age and a gender


def test_the_long_sign_in_brings_back_the_short_one(clients):
    """After 30 minutes only the refresh cookie is left; the page then asks /auth/refresh who it is."""
    a = clients["auth_service"]
    a.cookies.clear()
    made = _signup(a, _enter(a, "back@test.in"), role="seeker", adult=True, display_name="Back", phone="98765 43212")
    a.cookies.delete("access_token")
    assert a.get("/auth/me", headers=UI).status_code == 401
    r = a.post("/auth/refresh", headers=UI)
    assert r.status_code == 200 and r.json()["user"]["user_id"] == made["user"]["user_id"]
    assert a.get("/auth/me", headers=UI).json()["email"] == "back@test.in"
    a.cookies.clear()


def test_asking_who_is_signed_in_does_not_use_up_the_sign_in_limit():
    """Every page load asks; the strict limit is for codes and passwords."""
    import pathlib
    conf = (pathlib.Path(__file__).parents[2] / "deploy" / "api_locations.conf").read_text()
    lines = [x for x in conf.splitlines() if x.startswith("location") and "auth_up" in x and "/auth/" in x]
    who = next(x for x in lines if re.search(r"\(me\|refresh\)\$", x))
    assert "zone=api" in who and "zone=auth" in next(x for x in lines if x.startswith("location /auth/ "))
