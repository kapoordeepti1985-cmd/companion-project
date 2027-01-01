"""Admin → Websites → "Test website": the whole paid booking with a pretend card, apart from the real website."""
import uuid

import pytest

from common import features, sites
from common.config import settings
from common.store import get_store
from payment_service import razorpay
from tests.conftest import H, sign_up
from tests.test_tasks import ORDER


@pytest.fixture()
def site(clients, monkeypatch):
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    key = "try" + uuid.uuid4().hex[:6]
    monkeypatch.setattr(settings, "production", True)   # as on the live server
    features.clear_cache()
    r = clients["admin_service"].post("/admin/sites", headers=H(admin), json={"site_key": key, "label": "Saathi Test", "domains": [f"{key}.in"], "test_site": True})
    assert r.status_code == 200, r.text
    assert r.json()["test_site"] is True
    yield {"key": key, "host": {"host": f"{key}.in"}, "admin": admin}
    monkeypatch.undo()
    features.clear_cache()
    from common import store
    store._site_stores.pop(key, None)
    with store.main_store().pool.connection() as c:
        c.execute(f'DROP SCHEMA IF EXISTS "site_{key}" CASCADE')
        c.execute("DELETE FROM sites WHERE site_key = %s", (key,))
    sites.clear_cache()


def _in(clients, site, email, name="Owner"):
    settings.production = False          # only so that the sign-in code is shown to the test
    try:
        return sign_up(clients, "companion", email, "seeker", name, host=site["host"]["host"])
    finally:
        settings.production = True


def test_a_whole_booking_with_a_pretend_card(clients, site, monkeypatch):
    b, pay = clients["booking_service"], clients["payment_service"]
    # Razorpay in live mode must not matter here
    monkeypatch.setattr(razorpay, "configured", lambda mode: True)
    with sites.use(site["key"]):
        get_store().insert("payment_settings", {"app": "companion", "razorpay_enabled": True, "razorpay_mode": "live", "test_payments": False})
    host = site["host"]
    c = _in(clients, site, "admin@test.in")
    h = _in(clients, site, "admin+helper@test.in")
    assert h["user"]["role"] == "companion" and not h["user"]["admin"]
    C, W = {**H(c), **host}, {**H(h), **host}
    assert clients["profile_service"].get("/site/settings?app=companion", headers=host).json()["test_site"] is True
    assert b.get("/service-catalogue", headers=host).json()["online_payment"] is True

    # any pincode, also for a care service
    order = {**ORDER, "service_slug": "errands", "pincode": "560001"}
    care = next(x["slug"] for x in b.get("/service-catalogue", headers=host).json()["services"] if x["category"] == "care")
    assert [x["helper_id"] for x in b.get(f"/helpers/for/{care}?pincode=560001", headers=C).json()] == [h["user"]["user_id"]]
    order["helper_id"] = b.get("/helpers/for/errands?pincode=560001", headers=C).json()[0]["helper_id"]
    assert b.post("/tasks", headers=C, json=order).status_code == 402
    r = pay.post("/wallet/recharge", headers=C, json={"amount_paise": 39800, "test_card_last4": "4242"})
    assert r.status_code == 200 and r.json()["test_mode"], r.text
    tid = b.post("/tasks", headers=C, json=order).json()["task_id"]

    assert b.post(f"/tasks/{tid}/take", headers=W).status_code == 200
    assert pay.get("/wallet/me", headers=W).json()["locked_paise"] == 31840
    start = b.get(f"/tasks/{tid}", headers=C).json()["helpers"][0]["start_otp"]
    assert b.post(f"/tasks/{tid}/start", headers=W, json={"otp": start}).status_code == 200     # days before the visit
    assert b.post(f"/tasks/{tid}/finish", headers=W, json={"note": "Done"}).status_code == 200
    happy = b.get(f"/tasks/{tid}", headers=C).json()["helpers"][0]["finish_otp"]
    assert b.post(f"/tasks/{tid}/finish-code", headers=W, json={"otp": happy}).json()["status"] == "completed"
    w = pay.get("/wallet/me", headers=W).json()
    assert w["available_paise"] == 31840 and w["locked_paise"] == 0
    r = pay.post("/wallet/withdraw", headers=W, json={"amount_paise": 31840})
    assert r.status_code == 200 and r.json()["payout_id"].startswith("test_"), r.text      # nothing sent to a bank

    # none of it is on the main website
    assert get_store().get("tasks", {"task_id": uuid.UUID(tid)}) is None
    assert get_store().get("users_by_email", {"app": "companion", "email": "admin+helper@test.in"}) is None


def test_only_admins_get_in_and_the_real_website_stays_strict(clients, site):
    a, p = clients["auth_service"], clients["profile_service"]
    for email in ("someone@test.in", "admin+x@other.in", "xadmin@test.in"):
        assert a.post("/auth/otp/request", headers=site["host"], json={"app": "companion", "email": email}).status_code == 403
    assert a.post("/auth/otp/request", json={"app": "companion", "email": "someone@test.in"}).status_code == 200    # main: as before
    # a sign-up started on the main website can't be finished here
    settings.production = False
    code = a.post("/auth/otp/request", json={"app": "companion", "email": "sneak@test.in"}).json()["dev_code"]
    settings.production = True
    tok = a.post("/auth/otp/verify", json={"app": "companion", "email": "sneak@test.in", "code": code}).json()["signup_token"]
    assert a.post("/auth/signup", headers=site["host"], json={"signup_token": tok, "role": "seeker", "display_name": "S", "adult": True, "phone": "9876543210"}).status_code == 403
    # pretend payments still can't be switched on for the real website, and a test website can't become a real one
    r = clients["admin_service"].put("/admin/features", headers=H(site["admin"]), json={"key": "online_payment", "enabled": True})
    assert r.status_code == 409
    r = clients["admin_service"].put(f"/admin/sites/{site['key']}", headers=H(site["admin"]), json={"label": "Saathi Test", "domains": [], "test_site": False})
    assert r.status_code == 200 and r.json()["test_site"] is True


def test_email_links_go_to_the_website_they_are_from(clients, site):
    from common.notices import _site_url
    main = _site_url("companion")
    with sites.use(site["key"]):
        assert _site_url("companion") == f"https://{site['key']}.in"
    assert _site_url("companion") == main
