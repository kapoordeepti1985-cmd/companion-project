"""Admin → Websites: each brand website has its own database (accounts, services, wallets, settings) and look;
one admin panel manages them all."""
import uuid

import pytest

from tests.conftest import H, sign_up


@pytest.fixture()
def site(clients):
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    key = "pets" + uuid.uuid4().hex[:6]
    domain = f"{key}.in"
    r = clients["admin_service"].post("/admin/sites", headers=H(admin), json={"site_key": key, "label": "Pet Pals", "domains": [domain, "www." + domain]})
    assert r.status_code == 200, r.text
    assert r.json()["domains"] == [domain] and r.json()["schema_name"] == f"site_{key}" and not r.json()["db_name"]
    yield {"key": key, "domain": domain, "admin": admin}
    # clean up the test schema of this website
    from common import store
    store._site_stores.pop(key, None)
    with store.main_store().pool.connection() as c:
        c.execute(f'DROP SCHEMA IF EXISTS "site_{key}" CASCADE')


def test_each_website_has_its_own_accounts_data_and_look(clients, site):
    p, b, pay = clients["profile_service"], clients["booking_service"], clients["payment_service"]
    host = {"host": site["domain"]}
    main_user = sign_up(clients, "companion", "same@test.in", "seeker", "On main")
    pet_user = sign_up(clients, "companion", "same@test.in", "seeker", "On pets", host=site["domain"])
    assert main_user["user"]["user_id"] != pet_user["user"]["user_id"]          # separate accounts, same email

    # a sign-in works only on its own website
    assert clients["auth_service"].get("/auth/me", headers={**H(main_user), **host}).status_code == 401
    assert clients["auth_service"].get("/auth/me", headers={**H(pet_user), **host}).json()["user_id"] == pet_user["user"]["user_id"]

    # its own wallet
    assert pay.post("/wallet/recharge", json={"amount_paise": 20000, "test_card_last4": "4242"}, headers={**H(pet_user), **host}).status_code == 200
    assert pay.get("/wallet/me", headers={**H(pet_user), **host}).json()["balance_paise"] == 20000
    assert pay.get("/wallet/me", headers=H(main_user)).json()["balance_paise"] == 0

    # its own services and prices; the admin edits them from the one admin panel (X-Admin-Site)
    assert len(b.get("/service-catalogue", headers=host).json()["services"]) > 10
    adm = {**H(site["admin"]), "X-Admin-Site": site["key"]}
    dog = next(s for s in b.get("/admin/service-catalogue", headers=adm).json()["services"] if s["slug"] == "dog_walk")
    r = b.put("/admin/service-catalogue/errands", headers=adm, json={**{k: dog[k] for k in ("name", "category", "description", "price_type", "price_paise", "needs_badge", "for_business", "sort")}, "active": False, "duration_minutes": 45})
    assert r.status_code == 200, r.text
    assert "errands" not in {s["slug"] for s in b.get("/service-catalogue", headers=host).json()["services"]}
    assert "errands" in {s["slug"] for s in b.get("/service-catalogue").json()["services"]}       # main untouched
    assert b.put("/admin/task-settings", headers=adm, json={"margin_percent": 30}).status_code == 200
    assert b.get("/admin/task-settings", headers=adm).json()["margin_percent"] == 30
    assert b.get("/admin/task-settings", headers=H(site["admin"])).json()["margin_percent"] != 30
    # a non-admin can't reach another website with the header
    assert b.get("/admin/task-settings", headers={**H(pet_user), **host, "X-Admin-Site": "main"}).status_code in (401, 403)
    assert b.get("/admin/task-settings", headers={**H(site["admin"]), "X-Admin-Site": "nosuchsite"}).status_code == 404

    # its own look
    assert p.get("/site/theme", headers=host).json()["theme"] is None
    r = clients["admin_service"].put(f"/admin/sites/{site['key']}", headers=H(site["admin"]), json={
        "label": "Pet Pals", "domains": [site["domain"]], "colors": {"brand": "#0f9d58", "brand2": "#00796b"},
        "font_body": "Nunito", "radius": 8, "custom_css": ".hm-hero { background: #f0fff4; }"})
    assert r.status_code == 200, r.text
    t = p.get("/site/theme", headers=host).json()["theme"]
    assert t["colors"]["brand"] == "#0f9d58" and t["font_body"] == "Nunito" and t["radius"] == 8
    assert p.get("/site/theme").json()["theme"] is None                          # the main website's look is unchanged
    assert p.get("/site/settings?app=companion", headers=host).json()["brand_name"] == "Pet Pals"

    # unsafe CSS and taken domains are refused
    bad = {"label": "Pet Pals", "domains": [site["domain"]]}
    for css in ["@import url(https://evil.example/x.css);", "body{background:url(https://evil.example/t.png)}", "</style><script>alert(1)</script>"]:
        assert clients["admin_service"].put(f"/admin/sites/{site['key']}", headers=H(site["admin"]), json={**bad, "custom_css": css}).status_code == 400
    assert clients["admin_service"].put("/admin/sites/main", headers=H(site["admin"]), json={"label": "Main", "domains": [site["domain"]]}).status_code == 409

    # HTTPS only for our domains
    assert p.get(f"/site/domain-allowed?domain={site['domain']}").status_code == 200
    assert p.get("/site/domain-allowed?domain=someone-else.com").status_code == 404
    # the data really is in its own schema: site_<name>.users holds the Pet Pals account, public.users doesn't
    from common.store import main_store
    with main_store().raw_pool.connection() as c:
        n_site = c.execute(f'SELECT count(*) AS n FROM "site_{site["key"]}".users WHERE user_id = %s', (pet_user["user"]["user_id"],)).fetchone()["n"]
        n_main = c.execute('SELECT count(*) AS n FROM public.users WHERE user_id = %s', (pet_user["user"]["user_id"],)).fetchone()["n"]
    assert (n_site, n_main) == (1, 0)
    listing = clients["admin_service"].get("/admin/sites", headers=H(site["admin"])).json()["sites"]
    assert {r["site_key"] for r in listing} >= {"main", site["key"]}


def test_each_website_picks_its_design(clients, site):
    """Admin → Websites → Design: helpers (TimBuckDo-style), care (parent care) or companion; blank = feature switches."""
    p = clients["profile_service"]
    host = {"host": site["domain"]}
    assert p.get("/site/settings?app=companion", headers=host).json()["layout"] is None
    base = {"label": "Pet Pals", "domains": [site["domain"]]}
    assert clients["admin_service"].put(f"/admin/sites/{site['key']}", headers=H(site["admin"]), json={**base, "layout": "care"}).status_code == 200
    assert p.get("/site/settings?app=companion", headers=host).json()["layout"] == "care"
    assert p.get("/site/settings?app=companion").json()["layout"] in (None, "helpers", "care", "companion")
    assert clients["admin_service"].put(f"/admin/sites/{site['key']}", headers=H(site["admin"]), json={**base, "layout": "casino"}).status_code == 422
    listing = {r["site_key"]: r for r in clients["admin_service"].get("/admin/sites", headers=H(site["admin"])).json()["sites"]}
    assert listing[site["key"]]["layout"] == "care"


def test_quote_and_callback_requests_need_a_phone(clients):
    p = clients["profile_service"]
    from common.store import get_store
    with get_store().pool.connection() as c:     # other tests' contact messages count against the same address
        c.execute("DELETE FROM contact_rate")
    msg = {"app": "companion", "name": "Ravi", "email": "ravi@shop.in", "topic": "quote",
           "message": "Company: Ravi Stores\nPeople: 30 promoters\nWhen: 3 days in January"}
    assert p.post("/site/contact", json=msg).status_code == 400                       # no phone
    assert p.post("/site/contact", json={**msg, "phone": "12"}).status_code == 400
    assert p.post("/site/contact", json={**msg, "phone": "+91 98765 43210"}).status_code == 200
    assert p.post("/site/contact", json={**msg, "topic": "callback", "phone": "9876543210"}).status_code == 200
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    got = [m for m in clients["admin_service"].get("/admin/contact", headers=H(admin)).json() if m["email"] == "ravi@shop.in"]
    assert {m["topic"] for m in got} == {"quote", "callback"} and {m["phone"] for m in got} == {"+919876543210", "9876543210"}


def test_main_domain_may_have_a_certificate(clients, monkeypatch):
    p = clients["profile_service"]
    assert p.get("/site/domain-allowed?domain=main-brand.com").status_code == 404
    monkeypatch.setenv("MAIN_DOMAINS", "main-brand.com, other-brand.in")
    for d in ("main-brand.com", "www.main-brand.com", "other-brand.in"):
        assert p.get(f"/site/domain-allowed?domain={d}").status_code == 200
    for d in ("someone-else.com", "x.main-brand.com", ""):
        assert p.get(f"/site/domain-allowed?domain={d}").status_code == 404
