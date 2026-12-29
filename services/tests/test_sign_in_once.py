"""Registering is a one-time thing: afterwards the email and its code are enough, and admins never register."""
import re

import pytest

from tests.conftest import H, phone_of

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
    made = _signup(a, first, role="seeker", adult=True, display_name="Once", phone=phone_of("once@test.in"))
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
    lines = [x for x in conf.splitlines() if x.startswith("location") and "/auth/" in x]
    for path in ("/auth/me", "/auth/refresh"):
        assert "zone=api" in next(x for x in lines if x.startswith(f"location = {path} "))
    assert "zone=auth" in next(x for x in lines if x.startswith("location /auth/ "))


# ---------------- one account per email, one account per mobile number ----------------

HELPER = {"role": "companion", "pincode": "201301", "date_of_birth": "1995-05-05", "gender": "male"}


def _customer(a, email, phone, name="Asha"):
    return a.post("/auth/signup", json={"signup_token": _enter(a, email)["signup_token"], "role": "seeker", "adult": True, "display_name": name, "phone": phone})


def _together(jobs):
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(len(jobs)) as pool:
        return [f.result() for f in [pool.submit(j) for j in jobs]]


def _accounts(**same):
    from common.store import get_store
    return [u for u in get_store().scan("users", limit=100000) if all(u.get(k) == v for k, v in same.items())]


def test_two_sign_ups_with_one_email_at_the_same_moment(clients):
    a = clients["auth_service"]
    tokens = [_enter(a, e)["signup_token"] for e in ("race@test.in", "RACE@Test.in", " race@test.in ", "Race@test.IN")]
    out = _together([lambda t=t, n=n: a.post("/auth/signup", json={"signup_token": t, "role": "seeker", "adult": True, "display_name": "R", "phone": f"91000000{n}"})
                     for n, t in enumerate(tokens, 10)])
    assert sorted(r.status_code for r in out) == [200, 409, 409, 409], [r.text for r in out]
    assert len(_accounts(email="race@test.in")) == 1


def test_two_sign_ups_with_one_phone_at_the_same_moment(clients):
    a = clients["auth_service"]
    tokens = [_enter(a, f"phonerace{n}@test.in")["signup_token"] for n in range(4)]
    forms = ("9200000001", "+91 92000 00001", "092000-00001", "919200000001")
    out = _together([lambda t=t, f=f: a.post("/auth/signup", json={"signup_token": t, "role": "seeker", "adult": True, "display_name": "R", "phone": f})
                     for t, f in zip(tokens, forms)])
    assert sorted(r.status_code for r in out) == [200, 409, 409, 409], [r.text for r in out]
    assert sum(len(_accounts(email=f"phonerace{n}@test.in")) for n in range(4)) == 1   # nothing half-made is left


def test_a_used_number_is_refused_everywhere_without_saying_whose(clients):
    a = clients["auth_service"]
    first = _customer(a, "holder@test.in", "93000 00001").json()
    token = _enter(a, "second@test.in")["signup_token"]
    form = {"signup_token": token, "role": "seeker", "adult": True, "display_name": "Second"}
    r = a.post("/auth/signup", json={**form, "phone": "+919300000001"})
    assert r.status_code == 409 and "already has an account" in r.json()["detail"] and "holder" not in r.text
    r = a.post("/auth/signup", json={**HELPER, "signup_token": token, "display_name": "Second", "phone": "9300000001"})
    assert r.status_code == 409                                                             # helpers too
    r = a.post("/auth/signup", json={**form, "phone": "9300000002"})                        # the same code, another number
    assert r.status_code == 200
    second = r.json()
    assert a.put("/auth/me/phone", json={"phone": "9300000001"}, headers=H(second)).status_code == 409
    r = a.post("/auth/me/become-helper", json={"phone": "9300000001", "pincode": "201301", "date_of_birth": "1995-05-05", "gender": "male"}, headers=H(second))
    assert r.status_code == 409
    assert a.get("/auth/me", headers=H(second)).json()["phone"] == "+919300000002"          # unchanged
    assert a.put("/auth/me/phone", json={"phone": "+91 93000 00002"}, headers=H(second)).status_code == 200   # their own again
    # the first moves to a new number: the old one is free
    assert a.put("/auth/me/phone", json={"phone": "9300000003"}, headers=H(first)).status_code == 200
    assert a.put("/auth/me/phone", json={"phone": "9300000001"}, headers=H(second)).status_code == 200


def test_the_number_of_a_deleted_account_is_free_again(clients):
    a = clients["auth_service"]
    u = _customer(a, "gone@test.in", "9400000001").json()
    from tests.conftest import sign_up
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    assert _customer(a, "after@test.in", "9400000001").status_code == 409
    assert a.delete(f"/admin/users/{u['user']['user_id']}", headers=H(admin)).status_code == 200
    assert _customer(a, "after@test.in", "9400000001").status_code == 200


def test_accounts_that_shared_a_number_before_the_rule_keep_working(clients):
    import auth_service.main as auth_main
    from common.store import get_store
    from tests.conftest import sign_up
    a, s = clients["auth_service"], get_store()
    old = _customer(a, "older@test.in", "9500000001").json()
    new = _customer(a, "newer@test.in", "9500000002").json()
    one, two = _accounts(email="older@test.in")[0], _accounts(email="newer@test.in")[0]
    s.update("users", {"user_id": two["user_id"]}, {"phone": one["phone"]})      # as if saved before the rule
    for n in ("+919500000001", "+919500000002"):
        s.delete("users_by_phone", auth_main._phone_key("companion", n))
    auth_main._claim_known_phones()
    auth_main._claim_known_phones()                                               # every start does this again
    assert s.get("users_by_phone", auth_main._phone_key("companion", "+919500000001"))["user_id"] == one["user_id"]
    for email in ("older@test.in", "newer@test.in"):
        assert not _enter(a, email)["needs_signup"]
    assert a.get("/auth/me", headers=H(new)).json()["phone"] == "+919500000001"   # nothing was changed
    assert a.put("/auth/me/phone", json={"phone": "9500000001"}, headers=H(new)).status_code == 200   # keeping it is fine
    assert _customer(a, "third@test.in", "9500000001").status_code == 409         # but no new account gets it
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    rows = {u["email"]: u["phone_repeated"] for u in a.post("/admin/users/search", json={"q": "er@test.in"}, headers=H(admin)).json()["users"]}
    assert rows["newer@test.in"] and not rows["older@test.in"]
    assert old["user"]["user_id"] == str(one["user_id"])


# ---------------- email and code are enough, also the first time ----------------

def _code_only(a, email, app="companion"):
    code = a.post("/auth/otp/request", json={"app": app, "email": email}).json()["dev_code"]
    return a.post("/auth/otp/verify", json={"app": app, "email": email, "code": code, "adult": True}).json()


def test_a_new_email_is_signed_in_by_the_code_alone(clients):
    a, p = clients["auth_service"], clients["profile_service"]
    first = _code_only(a, "justemail@test.in")
    assert not first["needs_signup"] and first["user"]["role"] == "seeker" and first["user"]["display_name"] == "" and not first["user"]["admin"]
    assert _code_only(a, "JustEmail@test.in")["user"]["user_id"] == first["user"]["user_id"]
    assert p.put("/profiles/me", json={"display_name": "Asha"}, headers=H(first)).status_code == 200
    assert a.get("/auth/me", headers=H(first)).json()["display_name"] == "Asha"
    # a page that didn't show the 18+ sentence, and the dating website, still ask
    assert _enter(a, "nosentence@test.in")["needs_signup"]
    assert _code_only(a, "justemail@test.in", app="dating")["needs_signup"]


def test_the_first_booking_needs_a_name_and_a_number(clients):
    from tests.test_direct_booking import ORDER
    a, b, p = clients["auth_service"], clients["booking_service"], clients["profile_service"]
    u = _code_only(a, "firstbooking@test.in")
    r = b.post("/tasks", headers=H(u), json=ORDER)
    assert r.status_code == 400 and "phone" in r.json()["detail"]
    a.put("/auth/me/phone", json={"phone": phone_of("firstbooking@test.in")}, headers=H(u))
    r = b.post("/tasks", headers=H(u), json=ORDER)
    assert r.status_code == 400 and "name" in r.json()["detail"]
    p.put("/profiles/me", json={"display_name": "Asha"}, headers=H(u))
    r = b.post("/tasks", headers=H(u), json=ORDER)
    assert "Add your" not in r.text


def test_someone_new_becomes_a_helper_with_the_same_sign_in(clients):
    a = clients["auth_service"]
    u = _code_only(a, "newhelper@test.in")
    r = a.post("/auth/me/become-helper", headers=H(u), json={"pincode": "201301", "phone": phone_of("newhelper@test.in"), "date_of_birth": "1995-05-05", "gender": "man"})
    assert r.status_code == 200 and r.json()["user"]["role"] == "companion"
    assert _code_only(a, "newhelper@test.in")["user"]["role"] == "companion"
