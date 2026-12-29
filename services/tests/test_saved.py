"""Saved companions, availability chips on listing cards, the refund rules shown when booking, support contacts."""
from tests.conftest import H, sign_up
from tests.test_wallet import _companion


def test_favorites_and_availability_chips(clients):
    b = clients["booking_service"]
    comp = _companion(clients, "fav1@test.in", "Nisha", 80000)          # free 08:00-22:00 every day
    cid = comp["user"]["user_id"]
    u = sign_up(clients, "companion", "fav2@test.in", "seeker", "Rohit")
    import uuid as _u
    from booking_service import main as bm
    chips = bm._availability_chips(_u.UUID(cid))                        # what each listing card gets
    assert chips["available_weekend"] is True and "available_today" in chips
    b.put("/companions/me/availability", headers=H(comp), json={"rules": []})   # no free hours at all
    assert bm._availability_chips(_u.UUID(cid)) == {"available_today": False, "available_weekend": False}
    b.put("/companions/me/availability", headers=H(comp), json={"rules": [{"weekday": d, "start": "08:00", "end": "22:00"} for d in range(7)]})

    assert b.get("/favorites", headers=H(u)).json() == []
    assert b.put(f"/favorites/{cid}", headers=H(u)).json() == {"saved": True}
    assert b.put(f"/favorites/{cid}", headers=H(u)).status_code == 200          # saving twice is fine
    saved = b.get("/favorites", headers=H(u)).json()
    assert [x["user_id"] for x in saved] == [cid] and saved[0]["available_weekend"] is True
    assert b.put(f"/favorites/{cid}", headers=H(comp)).status_code == 403       # companions don't save companions
    assert b.delete(f"/favorites/{cid}", headers=H(u)).json() == {"saved": False}
    assert b.get("/favorites", headers=H(u)).json() == []

    # the booking form shows the same cancellation rules the server applies
    pol = b.get(f"/companions/{cid}", headers=H(u)).json()["refund_policy"]
    assert pol == {"full_refund_hours": 24, "late_refund_percent": 50, "accept_hours": 24}


def test_support_whatsapp_and_telegram(clients):
    p = clients["profile_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    cur = clients["admin_service"].get("/admin/site-settings", headers=H(admin)).json()
    base = {k: cur.get(k, "") for k in ("brand_name", "company_name", "support_email", "support_phone", "registered_address",
            "registered_pincode", "registered_state", "postal_address", "jurisdiction_city", "privacy_email",
            "grievance_officer", "grievance_designation", "grievance_email")}
    assert clients["admin_service"].put("/admin/site-settings", json={**base, "support_whatsapp": "123"}, headers=H(admin)).status_code == 400
    r = clients["admin_service"].put("/admin/site-settings", json={**base, "support_whatsapp": "98765 43210", "support_telegram": "@saathi_help"}, headers=H(admin))
    assert r.status_code == 200, r.text
    pub = p.get("/site/settings?app=companion").json()
    assert pub["support_whatsapp"] == "919876543210" and pub["support_telegram"] == "saathi_help"
