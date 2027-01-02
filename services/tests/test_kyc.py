"""A helper's ID, PAN and bank account: sent by the helper, checked by us, and no approval or money before that."""
import io
import os
import uuid

import pytest
from PIL import Image

from common import crypto, features, kyc
from common.config import settings
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_tasks import _admin

FORM = {"id_type": "aadhaar", "id_name": "Meera Iyer", "id_last4": "4321", "pan_name": "MEERA IYER", "pan_number": "abcpi1234f",
        "covered": "true", "agree": "true"}
BANK = {"holder_name": "Meera Iyer", "account_number": "123456789012", "ifsc": "HDFC0001234"}


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setattr(features, "DEFAULT", {k: True for k in features.KEYS})
    features.clear_cache()


def _jpg(colour="white"):
    out = io.BytesIO()
    Image.new("RGB", (600, 400), colour).save(out, "JPEG")
    return out.getvalue()


def _send(clients, h, **change):
    files = {"id_file": ("a.jpg", _jpg(), "image/jpeg"), "pan_file": ("p.jpg", _jpg("blue"), "image/jpeg")}
    return clients["booking_service"].post("/helpers/me/kyc", headers=H(h), data={**FORM, **change}, files=files)


def _new(clients, tag):
    h = sign_up(clients, "companion", f"kyc-{tag}@test.in", "companion", "Meera")
    assert clients["booking_service"].put("/helpers/me", headers=H(h), json={"skills": ["errands"], "pincode": "201301"}).status_code == 200
    uid = h["user"]["user_id"]
    get_store().update("profiles", {"user_id": uuid.UUID(uid)}, {"is_verified": True})
    return h, uid


def _files(uid):
    d = os.path.join(settings.media_dir, "kyc", uid)
    return sorted(os.listdir(d)) if os.path.isdir(d) else []


def test_same_name():
    for a, b in [("Meera Iyer", "IYER MEERA"), ("Tarun Kumar", "T. Kumar"), ("Mr Tarun Kumar", "TarunKumar"), ("Asha", "ASHA")]:
        assert kyc.same_name(a, b) and kyc.same_name(b, a)
    for a, b in [("Meera Iyer", "Ravi Iyer"), ("Meera Iyer", "Meera"), ("T K", "Tarun Kumar"), ("", ""), ("Asha", "A")]:
        assert not kyc.same_name(a, b)


def test_what_is_refused(clients):
    b, pay = clients["booking_service"], clients["payment_service"]
    h, uid = _new(clients, "bad")
    assert pay.put("/payments/payout-account", headers=H(h), json=BANK).status_code == 409          # ID first
    for change, words in [({"id_last4": "123412341234"}, "last 4"), ({"covered": "false"}, "Cover"), ({"agree": "false"}, "Tick"),
                          ({"pan_number": "ABCDE1234F"}, "PAN"), ({"pan_name": "Ravi Iyer"}, "same"), ({"id_name": "मीरा"}, "English")]:
        r = _send(clients, h, **change)
        assert r.status_code == 400 and words in r.json()["detail"], r.text
    assert _files(uid) == [] and get_store().get("helper_kyc", {"user_id": uuid.UUID(uid)}) is None
    c = sign_up(clients, "companion", "kyc-cust@test.in", "seeker", "Cust")
    assert _send(clients, c).status_code == 403
    assert b.get("/helpers/me/kyc", headers=H(h)).json()["missing"] == ["ID and PAN", "Bank account"]


def test_from_sending_to_withdrawing(clients):
    b, pay = clients["booking_service"], clients["payment_service"]
    a = _admin(clients)
    h, uid = _new(clients, "ok")
    decide = lambda **k: b.post(f"/admin/helpers/{uid}/kyc/decide", headers=H(a), json=k)   # noqa: E731
    approve = lambda: b.post(f"/admin/helpers/{uid}/decide", headers=H(a), json={"status": "approved", "badges": []})   # noqa: E731
    see = lambda: b.get(f"/admin/helpers/{uid}/kyc", headers=H(a)).json()   # noqa: E731
    waiting = lambda: uid in [r["user_id"] for r in b.get("/admin/helpers?status=kyc", headers=H(a)).json()]   # noqa: E731

    r = _send(clients, h)
    assert r.status_code == 200 and r.json()["status"] == "submitted" and "ABCPI1234F" not in r.text
    # nothing readable is stored: the PAN and both pictures are encrypted
    row = get_store().get("helper_kyc", {"user_id": uuid.UUID(uid)})
    assert row["pan_number"].startswith("enc:") and row["id_last4"] == "4321" and len(_files(uid)) == 2
    raw = open(os.path.join(settings.media_dir, "kyc", uid, _files(uid)[0]), "rb").read()
    assert not raw.startswith(b"\xff\xd8") and crypto.decrypt_bytes(raw).startswith(b"\xff\xd8")

    assert not waiting() and approve().status_code == 409                                         # no bank account yet
    assert decide(approve=True, seen=see()["seen"]).status_code == 409
    other = pay.put("/payments/payout-account", headers=H(h), json={**BANK, "holder_name": "Ravi Iyer"})
    assert other.status_code == 400 and "own name" in other.json()["detail"]
    assert pay.put("/payments/payout-account", headers=H(h), json=BANK).status_code == 200
    assert waiting()

    # only admins open the papers, and it is written down
    d = see()
    assert d["pan_number"] == "ABCPI1234F" and d["bank"]["account_last4"] == "9012"
    assert b.get(d["id_url"], headers=H(h)).status_code == 403 and b.get(f"/admin/helpers/{uid}/kyc", headers=H(h)).status_code == 403
    assert b.get(d["id_url"]).status_code == 401
    pic = b.get(d["pan_url"], headers=H(a))
    assert pic.status_code == 200 and pic.content.startswith(b"\xff\xd8") and "no-store" in pic.headers["cache-control"]
    assert b.get(f"/admin/helpers/{uid}/kyc/other", headers=H(a)).status_code == 404

    # money waits for the check
    get_store().insert("wallets", {"user_id": uuid.UUID(uid), "balance_paise": 50000, "held_paise": 0})
    out = lambda: pay.post("/wallet/withdraw", headers=H(h), json={"amount_paise": 20000}).status_code   # noqa: E731
    assert out() == 409
    assert pay.post(f"/admin/wallets/{uid}/payout", headers=H(a), json={"amount_paise": 20000}).status_code == 409
    assert get_store().get("wallets", {"user_id": uuid.UUID(uid)})["balance_paise"] == 50000

    assert decide(approve=True, seen=d["seen"]).status_code == 200
    assert next(c for c in b.get("/helpers/me", headers=H(h)).json()["checks"] if c["kind"] == "id")["state"] == "passed"
    assert approve().status_code == 200 and out() == 200
    assert _send(clients, h).status_code == 409                                                    # a checked ID can't be swapped

    # a new bank account is checked again before money goes to it, and an old page can't approve it
    old = see()["seen"]
    assert pay.put("/payments/payout-account", headers=H(h), json={**BANK, "account_number": "999988887777"}).status_code == 200
    assert out() == 409 and waiting()
    assert decide(approve=True, seen=old).status_code == 409
    assert decide(approve=True, seen=see()["seen"]).status_code == 200 and out() == 200


def test_refused_pictures_are_deleted_and_account_erased(clients):
    b, a = clients["booking_service"], _admin(clients)
    h, uid = _new(clients, "again")
    _send(clients, h)
    url = f"/admin/helpers/{uid}/kyc"
    seen = b.get(url, headers=H(a)).json()["seen"]
    assert b.post(url + "/decide", headers=H(a), json={"approve": False, "seen": seen}).status_code == 400   # needs a reason
    r = b.post(url + "/decide", headers=H(a), json={"approve": False, "seen": seen, "reason": "The full Aadhaar number can be seen"})
    assert r.status_code == 200 and _files(uid) == []
    mine = b.get("/helpers/me/kyc", headers=H(h)).json()
    assert mine["status"] == "rejected" and "full Aadhaar" in mine["reason"]
    assert _send(clients, h).json()["status"] == "submitted" and len(_files(uid)) == 2
    assert _send(clients, h).status_code == 200 and len(_files(uid)) == 2                          # replaced, not piled up
    # the same as Admin → Deletion requests: papers, selfie, home and work areas and their own words go
    p, key = clients["profile_service"], {"user_id": uuid.UUID(uid)}
    assert p.post("/verification/selfie", headers=H(h), data={"challenge": "smile"}, files={"file": ("s.jpg", _jpg(), "image/jpeg")}).status_code == 200
    selfie = lambda: get_store().select("verifications_by_user", key)[0]   # noqa: E731
    path = os.path.join(settings.media_dir, selfie()["evidence_key"])
    assert os.path.exists(path)
    assert clients["auth_service"].request("DELETE", "/auth/me", headers=H(h), json={"confirm": "DELETE"}).status_code == 200
    assert clients["auth_service"].post(f"/admin/deletion-requests/{uid}/delete", headers=H(a)).json() == {"deleted": True}
    assert not os.path.exists(path) and selfie()["evidence_key"] is None
    left = get_store().get("helper_profiles", key)
    assert left["status"] == "paused" and not any(left.get(k) for k in ("pincode", "city", "work_pincodes", "about", "other_service"))
    assert get_store().get("users", key)["phone"] is None and get_store().get("users", key)["pincode"] is None
    assert b.get("/admin/helpers?status=all", headers=H(a)).status_code == 200
    assert _files(uid) == [] and get_store().get("helper_kyc", {"user_id": uuid.UUID(uid)}) is None


def test_switched_off_asks_nothing(clients, monkeypatch):
    monkeypatch.setattr(features, "DEFAULT", {k: k != "helper_kyc" for k in features.KEYS})
    features.clear_cache()
    h, uid = _new(clients, "off")
    b = clients["booking_service"]
    assert b.get("/helpers/me/kyc", headers=H(h)).json()["required"] is False and _send(clients, h).status_code == 404
    assert b.post(f"/admin/helpers/{uid}/decide", headers=H(_admin(clients)), json={"status": "approved", "badges": []}).status_code == 200


def test_no_bank_account_while_customers_pay_directly(clients, monkeypatch):
    """Online payment off: ID and PAN are enough. Switched on later, the bank account is asked for before any withdrawal."""
    def online(on):
        monkeypatch.setattr(features, "DEFAULT", {k: on or k != "online_payment" for k in features.KEYS})
        features.clear_cache()
    online(False)
    b, pay, a = clients["booking_service"], clients["payment_service"], _admin(clients)
    h, uid = _new(clients, "direct")
    key = {"user_id": uuid.UUID(uid)}
    mine = lambda: b.get("/helpers/me/kyc", headers=H(h)).json()   # noqa: E731
    approve = lambda: b.post(f"/admin/helpers/{uid}/decide", headers=H(a), json={"status": "approved", "badges": []})   # noqa: E731
    assert mine()["missing"] == ["ID and PAN"]
    assert approve().status_code == 409 and "bank" not in approve().json()["detail"]                # the ID check stays
    assert _send(clients, h).json()["missing"] == []
    assert uid in [r["user_id"] for r in b.get("/admin/helpers?status=kyc", headers=H(a)).json()]
    seen = b.get(f"/admin/helpers/{uid}/kyc", headers=H(a)).json()["seen"]
    assert b.post(f"/admin/helpers/{uid}/kyc/decide", headers=H(a), json={"approve": True, "seen": seen}).status_code == 200
    assert approve().status_code == 200

    online(True)
    assert mine()["status"] == "approved" and mine()["missing"] == ["Bank account"]
    get_store().insert("wallets", {**key, "balance_paise": 50000, "held_paise": 0})
    out = lambda: pay.post("/wallet/withdraw", headers=H(h), json={"amount_paise": 20000}).status_code   # noqa: E731
    assert out() == 409
    # an account in another name that was saved before the ID was approved never gets money
    get_store().insert("payout_accounts", {"companion_id": key["user_id"], "holder_name": "Ravi Iyer", "account_number": crypto.encrypt("123456789012"),
                                           "account_last4": "9012", "ifsc": "HDFC0001234"})
    assert out() == 409
    assert pay.put("/payments/payout-account", headers=H(h), json=BANK).status_code == 200
    assert out() == 409 and mine()["status"] == "submitted"                                         # we look at it first
    assert get_store().get("helper_profiles", key)["status"] == "approved"                          # and jobs go on


def test_admin_can_approve_before_the_checks(clients, monkeypatch):
    """Admin → Features → "Checks before approving a helper" off (the default now): approved, but never shown as checked."""
    assert features.DEFAULT["approval_checks"]                                                      # on in the tests above
    monkeypatch.setattr(features, "DEFAULT", {k: k not in ("approval_checks", "online_payment") for k in features.KEYS})
    features.clear_cache()
    b, a = clients["booking_service"], _admin(clients)
    h = sign_up(clients, "companion", "kyc-early@test.in", "companion", "Early")
    assert b.put("/helpers/me", headers=H(h), json={"skills": ["errands", "elder_company"], "pincode": "201301"}).status_code == 200
    uid = h["user"]["user_id"]
    count = lambda: b.get("/admin/service-area/districts", headers=H(a)).json()["unchecked"]   # noqa: E731
    before = count()
    url = f"/admin/helpers/{uid}/decide"
    assert b.post(url, headers=H(a), json={"status": "approved", "badges": ["elder_company"]}).status_code == 409   # care work: checks first
    assert b.post(url, headers=H(a), json={"status": "approved", "badges": []}).status_code == 200
    row = next(r for r in b.get("/admin/helpers?status=approved", headers=H(a)).json() if r["user_id"] == uid)
    assert row["selfie_verified"] is False and row["kyc"]["status"] == "none" and not row["trust"]["selfie_verified"]
    assert row["trust"]["checks"] == [] and row["badges"] in ([], None) and count() == before + 1


def test_registration_needs_services_papers_and_selfie(clients, monkeypatch):
    monkeypatch.setattr(features, "DEFAULT", {k: k not in ("approval_checks", "online_payment") for k in features.KEYS})
    features.clear_cache()
    b, p, a = clients["booking_service"], clients["profile_service"], _admin(clients)
    h = sign_up(clients, "companion", "kyc-steps@test.in", "companion", "Steps")
    uid = h["user"]["user_id"]
    missing = lambda: b.get("/helpers/me", headers=H(h)).json()["registration_missing"]   # noqa: E731
    row = lambda: next(r for r in b.get("/admin/helpers?status=pending", headers=H(a)).json() if r["user_id"] == uid)   # noqa: E731
    assert missing() == ["services", "papers", "police", "selfie"]
    r = b.put("/helpers/me", headers=H(h), json={"skills": ["errands"], "pincode": "201301"})          # older apps send only this
    assert r.status_code == 200 and r.json()["registration_missing"] == ["papers", "police", "selfie"] == row()["registration_missing"]
    assert b.get("/tasks/jobs/open", headers=H(h)).json()["registration_missing"] == ["papers", "police", "selfie"]
    assert _send(clients, h).status_code == 200 and missing() == ["police", "selfie"]
    assert _police(clients, h).status_code == 200 and missing() == ["selfie"]
    selfie = lambda: p.post("/verification/selfie", headers=H(h), data={"challenge": "smile"}, files={"file": ("s.jpg", _jpg(), "image/jpeg")})   # noqa: E731
    assert selfie().status_code == 200 and missing() == [] == row()["registration_missing"]
    # refused: to be sent again
    v = get_store().select("verifications_by_user", {"user_id": uuid.UUID(uid)})[0]["verification_id"]
    assert p.post(f"/admin/verifications/{uid}/{v}", headers=H(a), json={"approve": False, "reason": "Too dark"}).status_code == 200
    assert missing() == ["selfie"]
    seen = b.get(f"/admin/helpers/{uid}/kyc", headers=H(a)).json()["seen"]
    b.post(f"/admin/helpers/{uid}/kyc/decide", headers=H(a), json={"approve": False, "seen": seen, "reason": "Blurred"})
    assert missing() == ["papers", "selfie"]
    # complete registrations come first, and the admin can approve anyone at any time
    flags = [bool(r["registration_missing"]) for r in b.get("/admin/helpers?status=pending", headers=H(a)).json()]
    assert flags == sorted(flags)
    assert b.post(f"/admin/helpers/{uid}/decide", headers=H(a), json={"status": "approved", "badges": []}).status_code == 200
    assert missing() == []                                                                          # approved: works on, not asked


POLICE = {"relative_name": "Ramesh Iyer", "current_address": "12 Gandhi Road, Sector 18, Noida, UP 201301", "permanent_address": "House 4, Village Rampur, Ballia, UP 277 001",
          "proof_type": "aadhaar", "covered": "true", "agree": "true"}


def _police(clients, h, **change):
    return clients["booking_service"].post("/helpers/me/police", headers=H(h), data={**POLICE, **change}, files={k: ("b.jpg", _jpg("green"), "image/jpeg") for k in ("proof_file", "photo_file")})


def test_police_check_details(clients):
    b, a = clients["booking_service"], _admin(clients)
    h, uid = _new(clients, "police")
    key = {"user_id": uuid.UUID(uid)}
    for change, words in [({"agree": "false"}, "agree"), ({"covered": "false"}, "Cover"), ({"proof_type": "letter"}, "proof"), ({"relative_name": "रमेश"}, "English"),
                          ({"current_address": "Noida 201301"}, "current"), ({"permanent_address": "House 4, Village Rampur, Ballia"}, "pincode")]:
        r = _police(clients, h, **change)
        assert r.status_code == 400 and words in r.json()["detail"], r.text
    assert _files(uid) == [] and get_store().get("helper_police", key) is None
    assert _police(clients, h).json()["status"] == "sent" and len(_files(uid)) == 2
    assert _police(clients, h, proof_type="voter_id", covered="false").status_code == 200 and len(_files(uid)) == 2   # replaced
    row = get_store().get("helper_police", key)
    assert all(row[k].startswith("enc:") for k in ("relative_name", "current_address", "permanent_address")) and row["agreed_at"]
    url = f"/admin/helpers/{uid}/police"
    assert b.get(url, headers=H(h)).status_code == 403 and b.get(url + "/proof").status_code == 401
    d = b.get(url, headers=H(a)).json()
    assert d["relative_name"] == "Ramesh Iyer" and d["permanent_address"].endswith("277 001") and d["date_of_birth"] == "1995-05-05"
    for pic in ("proof_url", "photo_url"):
        assert b.get(d[pic], headers=H(a)).content.startswith(b"\xff\xd8")
    assert b.get(url + "/other", headers=H(a)).status_code == 404
    listed = next(r for r in b.get("/admin/helpers?status=pending", headers=H(a)).json() if r["user_id"] == uid)
    assert listed["police"]["status"] == "sent" and "Gandhi Road" not in str(listed)
    back = lambda seen: b.post(url + "/send-back", headers=H(a), json={"seen": seen, "reason": "The photo is blurred"}).status_code   # noqa: E731
    assert back("2020") == 409 and back(d["seen"]) == 200 and _files(uid) == []
    mine = b.get("/helpers/me/police", headers=H(h)).json()
    assert mine["status"] == "rejected" and "blurred" in mine["reason"] and mine["relative_name"] == "Ramesh Iyer"
    assert "police" in b.get("/helpers/me", headers=H(h)).json()["registration_missing"]
    assert _police(clients, h).status_code == 200
    assert clients["auth_service"].request("DELETE", "/auth/me", headers=H(h), json={"confirm": "DELETE"}).status_code == 200
    assert clients["auth_service"].post(f"/admin/deletion-requests/{uid}/delete", headers=H(a)).json() == {"deleted": True}
    assert _files(uid) == [] and get_store().get("helper_police", key) is None
