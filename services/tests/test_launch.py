"""Hiring helpers first: nobody can book until the admin opens booking in the districts where helpers are."""
import uuid

import pytest

from booking_service import browse
from common import features, jobs, notices, pincodes
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_marketplace import ORDER, _customer, sent  # noqa: F401  (sent: a fixture)
from tests.test_tasks import _admin, _helper

pytestmark = pytest.mark.default_features

KOCHI = {"state": "Kerala", "district": "Ernakulam"}
MYSURU = {"state": "Karnataka", "district": "Mysuru"}   # another one, so that the numbers of these tests don't mix
PIN, ELSEWHERE = "682001", "110001"


@pytest.fixture
def hiring(clients, monkeypatch):
    """As on the live website: hiring is on until booking is opened."""
    monkeypatch.setitem(features.DEFAULT, features.HIRING, True)
    s = get_store()
    features.clear_cache()
    browse._cache.clear()
    yield
    s.delete("feature_flags", {"app": "companion", "key": features.HIRING})
    s.update("task_settings", {"app": "companion"}, {"served_pincodes": None})
    features.clear_cache()
    browse._cache.clear()


def _move(h, pincode):
    pin = pincodes.lookup(pincode)
    get_store().update("helper_profiles", {"user_id": uuid.UUID(h["user"]["user_id"])}, {"pincode": pincode, "city": pin["district"], "state": pin["state"]})


def _district(rows, d):
    return next((r for r in rows["districts"] if (r["state"], r["district"]) == (d["state"], d["district"])), None)


def test_pincodes_of_a_district_in_few_entries():
    pins = pincodes.of_district(**KOCHI)
    short = pincodes.shorten(pins)
    assert PIN in pins and len(short) < len(pins)
    every = pincodes._data()["pincodes"]
    assert sorted(p for p in every if any(p.startswith(s) for s in short)) == sorted(pins)
    assert pincodes.of_district("Kerala", "Nowhere") == []


def test_nobody_can_book_while_hiring(clients, hiring):
    b, p, a = clients["booking_service"], clients["profile_service"], _admin(clients)
    assert p.get("/site/settings?app=companion").json()["features"]["helper_hiring"] is True
    h = _helper(clients, "la-hire@test.in", ["errands"], a)   # helpers can register and be approved
    c = _customer(clients, "la-early@test.in")
    r = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "errands", "hours": 1})
    assert r.status_code == 409 and "hasn't opened" in r.json()["detail"]
    r = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "errands", "hours": 1, "helper_id": h["user"]["user_id"]})
    assert r.status_code == 409 and "hasn't opened" in r.json()["detail"]
    assert b.get("/service-area?pincode=201301").json()["served"] is False
    assert b.get("/helpers/browse").status_code == 404 and b.get("/helpers/top").json() == []
    assert b.get("/service-catalogue").status_code == 200   # the kinds of work to choose from
    # it isn't among the switches: booking opens together with its areas
    assert "helper_hiring" not in {f["key"] for f in clients["admin_service"].get("/admin/features", headers=H(a)).json()}
    assert clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "helper_hiring", "enabled": False}).status_code == 404
    r = p.post("/site/contact", json={"app": "companion", "topic": "booking", "name": "Asha", "email": "la-asha@test.in", "message": "Tell me when you open in Kochi"})
    assert r.status_code == 200, r.text


def test_booking_opens_only_in_the_chosen_districts(clients, hiring, sent):   # noqa: F811
    b, a = clients["booking_service"], _admin(clients)
    good = _helper(clients, "la-good@test.in", ["errands", "tech_setup"], a)
    care = _helper(clients, "la-care@test.in", ["pet_sitting"], a)   # approved, not cleared for care work
    new = sign_up(clients, "companion", "la-new@test.in", "companion", "New")
    b.put("/helpers/me", headers=H(new), json={"skills": ["errands"], "pincode": PIN})
    _move(good, PIN)
    _move(care, PIN)
    c = _customer(clients, "la-cust@test.in")
    assert b.post("/service-area/requests", headers=H(c), json={"pincode": PIN}).status_code == 200
    assert b.get("/admin/service-area/districts", headers=H(c)).status_code == 403
    assert b.put("/admin/service-area/launch", headers=H(c), json={"open": True, "districts": [KOCHI]}).status_code == 403

    rows = b.get("/admin/service-area/districts", headers=H(a)).json()
    d = _district(rows, KOCHI)
    assert rows["hiring"] is True and d["open"] == "none"
    assert (d["approved"], d["ready"], d["waiting"], d["people"]) == (2, 1, 1, 1)
    assert {s["slug"]: s["helpers"] for s in d["services"]} == {"errands": 1, "tech_setup": 1}
    assert d["pincodes"] == [{"pincode": PIN, "helpers": 2}]

    # not without an area, and not where nobody can come
    assert b.put("/admin/service-area/launch", headers=H(a), json={"open": True}).status_code == 400
    r = b.put("/admin/service-area/launch", headers=H(a), json={"open": True, "districts": [{"state": "Assam", "district": "Dibrugarh"}]})
    assert r.status_code == 409 and features.on(features.HIRING)

    r = b.put("/admin/service-area/launch", headers=H(a), json={"open": True, "districts": [KOCHI]})
    assert r.status_code == 200, r.text
    d = _district(r.json(), KOCHI)
    assert r.json()["hiring"] is False and r.json()["everywhere"] is False and d["open"] == "all" and d["people"] == 0
    assert b.get(f"/service-area?pincode={PIN}").json()["served"] is True
    assert b.get(f"/service-area?pincode={ELSEWHERE}").json()["served"] is False
    r = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "errands", "hours": 1, "pincode": PIN})
    assert r.status_code == 200, r.text
    r = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "errands", "hours": 1, "pincode": ELSEWHERE})
    assert r.status_code == 409 and "this pincode" in r.json()["detail"]

    # back to hiring: booking closes everywhere
    r = b.put("/admin/service-area/launch", headers=H(a), json={"open": False})
    assert r.json()["hiring"] is True and _district(r.json(), KOCHI)["open"] == "none"
    assert b.get(f"/service-area?pincode={PIN}").json()["served"] is False


def test_people_and_helpers_are_told_when_booking_opens(clients, hiring, sent):   # noqa: F811
    b, a = clients["booking_service"], _admin(clients)
    h = _helper(clients, "la-tell@test.in", ["errands"], a)
    _move(h, PIN)
    c = _customer(clients, "la-wait@test.in")
    b.post("/service-area/requests", headers=H(c), json={"pincode": PIN})
    told = lambda kind, who: [k for k in _kinds(sent, who) if k == kind]   # noqa: E731
    for _ in range(2):   # saved twice: told once
        assert b.put("/admin/service-area/launch", headers=H(a), json={"open": True, "districts": [KOCHI]}).status_code == 200
    assert len(told("area_open", c)) == 1 and len(told("helper_area_open", h)) == 1


def _kinds(sent, who):   # noqa: F811
    return [x[1] for x in sent if str(x[0]) == who["user"]["user_id"]]


def test_a_helper_works_in_every_region_they_choose(clients, hiring):
    b, a = clients["booking_service"], _admin(clients)
    h = _helper(clients, "la-two@test.in", ["dog_walk", "tech_setup"], a)
    base = {"skills": ["tech_setup"], "pincode": "201301"}
    put = lambda **k: b.put("/helpers/me", headers=H(h), json={**base, **k})   # noqa: E731
    assert put(work_pincodes=["999999"]).status_code == 400 and put(work_pincodes=["570001"] * 11).status_code == 422
    r = put(work_pincodes=["570002", "570001", "201301", "570001"])
    assert r.status_code == 200, r.text
    assert [x["pincode"] for x in r.json()["regions"]] == ["201301", "570001", "570002"] and r.json()["regions"][1]["district"] == "Mysuru"
    assert len(put().json()["regions"]) == 3   # an older page doesn't send them: kept
    d = _district(b.get("/admin/service-area/districts", headers=H(a)).json(), MYSURU)
    assert d["ready"] == 1 and [p["pincode"] for p in d["pincodes"]] == ["570001", "570002"]   # one helper, once
    row = next(x for x in b.get("/admin/helpers?status=approved", headers=H(a)).json() if x["user_id"] == h["user"]["user_id"])
    assert len(row["regions"]) == 3

    b.put("/admin/service-area/launch", headers=H(a), json={"open": True, "districts": [MYSURU]})
    near = lambda pin: b.get(f"/helpers/for/tech_setup?pincode={pin}").json()   # noqa: E731
    assert h["user"]["user_id"] in [x["helper_id"] for x in near("571101")]   # the same district, other digits
    assert put(work_pincodes=[]).json()["regions"] == [{"pincode": "201301", "district": "Gautam Buddha Nagar", "state": "Uttar Pradesh"}]
    assert h["user"]["user_id"] not in [x["helper_id"] for x in near("570001")]


def test_a_service_gets_its_hindi_name_in_admin(clients):
    admin = _admin(clients)
    hindi = lambda: next(s for s in clients["booking_service"].get("/service-catalogue").json()["services"] if s["slug"] == "errands")["name_hi"]   # noqa: E731
    s = next(s for s in clients["booking_service"].get("/service-catalogue").json()["services"] if s["slug"] == "errands")
    keep = {k: s[k] for k in ("name", "category", "description", "price_type", "price_paise", "min_hours", "duration_minutes", "needs_badge", "for_business", "active", "sort")}
    assert s["name_hi"] is None
    save = lambda **k: clients["booking_service"].put("/admin/service-catalogue/errands", json={**keep, **k}, headers=H(admin))   # noqa: E731
    assert save(name_hi=" बाज़ार के काम ").status_code == 200 and hindi() == "बाज़ार के काम"
    assert save().status_code == 200 and hindi() == "बाज़ार के काम"   # a page from before this field doesn't wipe it
    assert save(name_hi="").status_code == 200 and hindi() is None


def test_an_approved_helper_is_told_by_email(clients, hiring, monkeypatch):
    """The thank you page after saving the helper profile promises it."""
    mails, real = [], jobs.enqueue
    monkeypatch.setattr(jobs, "enqueue", lambda kind, p: (mails.append((kind, p)), real(kind, p))[1])
    h = _helper(clients, "la-mail@test.in", ["errands"], _admin(clients))
    uid = h["user"]["user_id"]
    assert [p["payload"] for k, p in mails if k == "email.notice" and p["user_id"] == uid and p["kind"] == "helper_approved"] == [{"hiring": True}]
    subject, text, _ = notices.render("helper_approved", {"hiring": True}, get_store().get("users", {"user_id": uuid.UUID(uid)}))
    assert "approved" in subject and "Your helper profile is approved" in text
