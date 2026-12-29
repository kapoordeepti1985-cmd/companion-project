"""A customer registers to work with us with the same email ("Work with us" while signed in)."""
from tests.conftest import H, sign_up

YES = {"pincode": "201301", "phone": "98765 43210"}


def test_customer_becomes_helper(clients):
    a, b, pay = clients["auth_service"], clients["booking_service"], clients["payment_service"]
    url = "/auth/me/become-helper"
    from common.store import get_store
    import uuid
    u = sign_up(clients, "companion", "wk2@test.in", "seeker", "Ravi")
    uid = uuid.UUID(u["user"]["user_id"])
    get_store().update("users", {"user_id": uid}, {"date_of_birth": None, "gender": None})   # as after the short sign-up of the booking popup
    assert b.get("/helpers/me", headers=H(u)).status_code == 403
    assert "date of birth" in a.post(url, headers=H(u), json=YES).json()["detail"]
    assert "18 or older" in a.post(url, headers=H(u), json={**YES, "date_of_birth": "2015-01-01", "gender": "man"}).json()["detail"]
    assert "gender" in a.post(url, headers=H(u), json={**YES, "date_of_birth": "1999-01-01"}).json()["detail"]
    full = {**YES, "date_of_birth": "1999-01-01", "gender": "man"}
    assert a.post(url, headers=H(u), json={**full, "pincode": "000000"}).status_code == 400

    # wallet money is for bookings: it can't become a helper's withdrawable money
    pay.post("/wallet/recharge", json={"amount_paise": 60000, "test_card_last4": "4242"}, headers=H(u))
    r = a.post(url, headers=H(u), json=full)
    assert r.status_code == 409 and "wallet" in r.json()["detail"]
    get_store().update("wallets", {"user_id": uid}, {"balance_paise": 0, "held_paise": 0})

    done = a.post(url, headers=H(u), json=full)
    assert done.status_code == 200 and done.json()["user"]["role"] == "companion" and done.json()["user"]["pincode"] == "201301"
    h = done.json()
    me = b.put("/helpers/me", headers=H(h), json={"skills": ["errands"], "pincode": "201301"}).json()
    assert me["profile"]["status"] == "pending"                      # still needs our approval
    assert a.post(url, headers=H(h), json=full).status_code == 403   # once is enough
    assert a.post(url, headers=H(u), json=full).status_code == 409   # an old sign-in of the same account


def test_open_booking_first(clients, monkeypatch):
    a = clients["auth_service"]
    from common import internal
    u = sign_up(clients, "companion", "wk3@test.in", "seeker", "Tara")
    real = internal.get
    monkeypatch.setattr(internal, "get", lambda base, path, *x, **k: {"open": 1} if path.endswith("/open-bookings") else real(base, path, *x, **k))
    r = a.post("/auth/me/become-helper", headers=H(u), json=YES)
    assert r.status_code == 409 and "booking" in r.json()["detail"]
    assert a.get("/auth/me", headers=H(u)).json()["role"] == "seeker"
