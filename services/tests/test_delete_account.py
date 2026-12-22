"""People can delete their own account inside the app (store rule). Open bookings and money must be settled first."""
from tests.conftest import H, sign_up
from tests.test_wallet import DAY, _companion


def test_self_delete_checks_then_erases(clients):
    a, b, pay, p = clients["auth_service"], clients["booking_service"], clients["payment_service"], clients["profile_service"]
    comp = _companion(clients, "del1@test.in", "Mira", 50000)
    u = sign_up(clients, "companion", "del2@test.in", "seeker", "Kabir")
    assert a.get("/auth/me/deletion-check", headers=H(u)).json() == {"can_delete": True, "blockers": []}

    # money in the wallet and an open booking request: not yet
    pay.post("/wallet/recharge", json={"amount_paise": 60000, "test_card_last4": "4242"}, headers=H(u))
    bk = b.post("/bookings", headers=H(u), json={"companion_id": comp["user"]["user_id"], "day": DAY, "activity_slug": "coffee_conversation",
                "public_place_confirmed": True, "place_name": "Cafe", "place_address": "Shop 4, Great India Place", "place_area": "Sector 18",
                "place_city": "Noida", "place_pincode": "201301", "start": "11:00", "hours": 1}).json()
    chk = a.get("/auth/me/deletion-check", headers=H(u)).json()
    assert not chk["can_delete"] and len(chk["blockers"]) == 2
    r = a.request("DELETE", "/auth/me", headers=H(u), json={"confirm": "DELETE"})
    assert r.status_code == 409 and "still open" in r.json()["detail"] and "₹600" in r.json()["detail"]

    b.post(f"/bookings/{bk['booking_id']}/cancel", headers=H(u), json={})
    from common.store import get_store
    import uuid as _u
    uid = _u.UUID(u["user"]["user_id"])
    get_store().update("wallets", {"user_id": uid}, {"balance_paise": 0, "held_paise": 0})   # as if refunded by support
    assert a.request("DELETE", "/auth/me", headers=H(u), json={"confirm": "nope"}).status_code == 400
    r = a.request("DELETE", "/auth/me", headers=H(u), json={"confirm": "DELETE", "reason": "Found a friend"})
    assert r.json() == {"deactivated": True, "status": "deletion_requested"}

    # deactivated, not deleted: signed out, can't sign in, hidden, but the data is still there
    assert a.get("/auth/me", headers=H(u)).status_code in (401, 403)
    assert get_store().get("users", {"user_id": uid})["status"] == "deactivated"
    assert get_store().get("profiles", {"user_id": uid})["display_name"] == "Kabir"
    code = a.post("/auth/otp/request", json={"app": "companion", "email": "del2@test.in"}).json()["dev_code"]
    r = a.post("/auth/otp/verify", json={"app": "companion", "email": "del2@test.in", "code": code})
    assert r.status_code == 403 and "deactivated" in r.json()["detail"]

    # only an admin deletes (or restores)
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    reqs = a.get("/admin/deletion-requests", headers=H(admin)).json()
    assert [x["user_id"] for x in reqs] == [str(uid)] and reqs[0]["reason"] == "Found a friend" and reqs[0]["blockers"] == []
    assert a.post(f"/admin/deletion-requests/{uid}/delete", headers=H(u)).status_code in (401, 403)
    assert a.post(f"/admin/deletion-requests/{uid}/delete", headers=H(admin)).json() == {"deleted": True}
    assert get_store().get("profiles", {"user_id": uid})["display_name"] == "Deleted user"
    assert get_store().get("users", {"user_id": uid})["status"] == "deleted"
    assert a.get("/admin/deletion-requests", headers=H(admin)).json() == []
    again = sign_up(clients, "companion", "del2@test.in", "seeker", "Kabir again")   # the email is free again
    assert again["user"]["user_id"] != u["user"]["user_id"]


def test_admin_can_restore_a_deactivated_account(clients):
    a = clients["auth_service"]
    u = sign_up(clients, "companion", "del5@test.in", "seeker", "Neel")
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    a.request("DELETE", "/auth/me", headers=H(u), json={"confirm": "DELETE"})
    uid = u["user"]["user_id"]
    assert a.post(f"/admin/deletion-requests/{uid}/restore", headers=H(admin)).json() == {"restored": True}
    code = a.post("/auth/otp/request", json={"app": "companion", "email": "del5@test.in"}).json()["dev_code"]
    assert a.post("/auth/otp/verify", json={"app": "companion", "email": "del5@test.in", "code": code}).status_code == 200


def test_companion_with_unpaid_earnings_cannot_delete_yet(clients):
    a = clients["auth_service"]
    comp = _companion(clients, "del3@test.in", "Rhea", 50000)
    import uuid as _u
    from common.store import get_store
    from payment_service import main as pm
    seeker = sign_up(clients, "companion", "del4@test.in", "seeker", "Dev")
    cid, bid = _u.UUID(comp["user"]["user_id"]), _u.uuid4()
    s = get_store()
    import datetime as dt
    s.insert("bookings", {"booking_id": bid, "seeker_id": _u.UUID(seeker["user"]["user_id"]), "companion_id": cid, "status": "completed",
                          "amount_paise": 50000, "rate_paise": 50000, "commission_paise": 10000,
                          "starts_at": pm.now() - dt.timedelta(hours=5), "ends_at": pm.now() - dt.timedelta(hours=4)})
    s.insert("payouts_by_status", {"status": "held", "booking_id": bid, "companion_id": cid, "amount_paise": 40000, "release_after": pm.now()})
    r = a.request("DELETE", "/auth/me", headers=H(comp), json={"confirm": "DELETE"})
    assert r.status_code == 409 and "₹400" in r.json()["detail"]
