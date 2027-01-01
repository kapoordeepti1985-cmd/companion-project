"""Care for elders: background checks, photos and wellbeing notes from a visit, SOS, family sharing and regular visits."""
import datetime as dt
import io
import uuid

import pytest
from PIL import Image

from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_direct_booking import ORDER, PAPA, _care_helper, _customer, _start_now
from tests.test_tasks import _admin, _background_checks

pytestmark = pytest.mark.default_features
MORE = dt.timedelta(days=1)


def _photo(size=(2400, 1200)):
    img, out, exif = Image.new("RGB", size, "red"), io.BytesIO(), Image.Exif()
    exif[0x010F] = "SecretPhone"   # the phone's maker
    img.save(out, "JPEG", exif=exif)
    return {"file": ("p.jpg", out.getvalue(), "image/jpeg")}


def _visit(clients, cust, hp, **extra):
    """A booked and started visit to Ramesh."""
    b = clients["booking_service"]
    papa = b.post("/tasks/people", headers=H(cust), json=PAPA).json()
    r = b.post("/tasks", headers=H(cust), json={**ORDER, "person_id": papa["person_id"], "helper_id": hp["user"]["user_id"], **extra})
    assert r.status_code == 200, r.text
    tid = r.json()["task_id"]
    assert b.post(f"/tasks/{tid}/take", headers=H(hp)).status_code == 200
    return papa, tid


def _start(clients, cust, hp, tid):
    b = clients["booking_service"]
    _start_now(tid)
    otp = b.get(f"/tasks/{tid}", headers=H(cust)).json()["helpers"][0]["start_otp"]
    assert b.post(f"/tasks/{tid}/start", headers=H(hp), json={"otp": otp}).status_code == 200


def _kinds(clients, who):
    return [n["kind"] for n in clients["chat_service"].get("/notifications", headers=H(who)).json()]


def test_care_work_needs_background_checks_in_date(clients):
    b, a = clients["booking_service"], _admin(clients)
    h = sign_up(clients, "companion", "ca-new@test.in", "companion", "Kiran")
    uid = h["user"]["user_id"]
    b.put("/helpers/me", headers=H(h), json={"skills": ["elder_company", "errands"], "pincode": "201301"})
    get_store().update("profiles", {"user_id": uuid.UUID(uid)}, {"is_verified": True})   # the selfie check passed
    decide = lambda badges: b.post(f"/admin/helpers/{uid}/decide", headers=H(a), json={"status": "approved", "badges": badges})   # noqa: E731
    r = decide(["elder_company"])
    assert r.status_code == 409 and "Police check" in r.json()["detail"]
    assert decide([]).status_code == 200                                   # other work needs no police check
    put = lambda kind, **j: b.put(f"/admin/helpers/{uid}/checks/{kind}", headers=H(a), json={"status": "passed", **j})   # noqa: E731
    assert put("police").status_code == 400                                # until when does it count?
    assert b.put(f"/admin/helpers/{uid}/checks/id", headers=H(h), json={"status": "passed"}).status_code == 403
    _background_checks(clients, h, a)
    assert decide(["elder_company"]).status_code == 200

    cust = _customer(clients, "ca-look@test.in")
    find = lambda: {x["helper_id"]: x for x in b.get("/helpers/for/elder_company?pincode=201301", headers=H(cust)).json()}   # noqa: E731
    seen = find()[uid]
    assert [c["label"] for c in seen["checks"]] == ["ID check", "Police check"] and "note" not in seen["checks"][0]
    mine = b.get("/helpers/me", headers=H(h)).json()
    assert mine["checks_missing"] == [] and all("note" not in c for c in mine["checks"])
    assert get_store().get("helper_checks", {"user_id": uuid.UUID(uid), "kind": "id"})["note"].startswith("enc:")

    get_store().update("helper_checks", {"user_id": uuid.UUID(uid), "kind": "police"}, {"valid_until": dt.date.today() - MORE - MORE})
    assert uid not in find()                                               # ran out: no more care work
    assert b.post("/tasks", headers=H(cust), json={**ORDER, "helper_id": uid}).status_code == 409
    row = next(x for x in b.get("/admin/helpers?status=approved", headers=H(a)).json() if x["user_id"] == uid)
    assert next(c for c in row["checks"] if c["kind"] == "police")["state"] == "out_of_date" and row["checks_missing"] == ["Police check"]
    assert put("police", status="failed").json()["missing"] == ["Police check"]


def test_photos_only_when_agreed_and_only_for_the_family(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust, hp, stranger = _customer(clients, "ca-ph1@test.in"), _care_helper(clients, "ca-phh@test.in", a), _customer(clients, "ca-ph2@test.in")
    _, no = _visit(clients, cust, hp)
    _start(clients, cust, hp, no)
    assert b.post(f"/tasks/{no}/photos", headers=H(hp), files=_photo()).status_code == 403    # nobody agreed to photos
    b.post(f"/tasks/{no}/finish", headers=H(hp), json={"note": "Done"})

    _, tid = _visit(clients, cust, hp, photos_ok=True, start="15:00")
    assert b.post(f"/tasks/{tid}/photos", headers=H(hp), files=_photo()).status_code == 409   # not started
    _start(clients, cust, hp, tid)
    assert b.post(f"/tasks/{tid}/photos", headers=H(hp), files={"file": ("x.jpg", b"<script>", "image/jpeg")}).status_code == 400
    url = b.post(f"/tasks/{tid}/photos", headers=H(hp), files=_photo()).json()["photos"][0]["url"]
    got = b.get(url, headers=H(cust))
    assert got.status_code == 200 and b"SecretPhone" not in got.content and max(Image.open(io.BytesIO(got.content)).size) == 1600
    assert b.get(url, headers=H(a)).status_code == 200 and b.get(url, headers=H(hp)).status_code == 200
    assert b.get(url, headers=H(stranger)).status_code == 404 and b.get(url).status_code == 401
    b.post(f"/tasks/{tid}/finish", headers=H(hp), json={"note": "Done"})
    code = b.get(f"/tasks/{tid}", headers=H(cust)).json()["helpers"][0]["finish_otp"]
    b.post(f"/tasks/{tid}/finish-code", headers=H(hp), json={"otp": code})
    assert b.get(url, headers=H(hp)).status_code == 404 and b.get(f"/tasks/{tid}", headers=H(hp)).json()["photos"] == []
    assert b.delete(url, headers=H(stranger)).status_code == 404
    assert b.delete(url, headers=H(cust)).json()["photos"] == [] and b.get(url, headers=H(cust)).status_code == 404


def test_family_follows_visits_reads_the_report_and_nothing_private(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust, sis, hp = _customer(clients, "ca-own@test.in"), _customer(clients, "ca-sis@test.in"), _care_helper(clients, "ca-famh@test.in", a)
    papa, tid = _visit(clients, cust, hp, photos_ok=True)
    assert b.post(f"/tasks/people/{papa['person_id']}/invite", headers=H(sis)).status_code == 404   # only the owner invites
    code = b.post(f"/tasks/people/{papa['person_id']}/invite", headers=H(cust)).json()["code"]
    assert b.get(f"/tasks/invites/{code}", headers=H(sis)).json()["person"] == "Ramesh"
    assert b.post(f"/tasks/invites/{code}", headers=H(cust)).status_code == 400
    assert b.post(f"/tasks/invites/{code}", headers=H(sis)).status_code == 200
    assert b.post(f"/tasks/invites/{code}", headers=H(sis)).status_code == 404                      # works once

    _start(clients, cust, hp, tid)
    url = b.post(f"/tasks/{tid}/photos", headers=H(hp), files=_photo()).json()["photos"][0]["url"]
    b.post(f"/tasks/{tid}/finish", headers=H(hp), json={"note": "A walk.", "wellbeing": {"mood": "low", "meal": "yes", "medicines": "no", "concern": "Knee hurts"}})
    row = get_store().get("task_assignments", {"task_id": uuid.UUID(tid), "helper_id": uuid.UUID(hp["user"]["user_id"])})
    assert row["wellbeing"].startswith("enc:")
    assert b.get(f"/tasks/{tid}", headers=H(cust)).json()["helpers"][0]["wellbeing"]["concern"] == "Knee hurts"
    assert "visit_concern" in _kinds(clients, cust)
    assert {"family_visit_started", "family_visit_done", "visit_concern"} <= set(_kinds(clients, sis))

    r = b.get("/tasks/family", headers=H(sis))
    page = next(p for p in r.json() if p["person_id"] == papa["person_id"])
    v = page["past"][0]
    assert page["role"] == "family" and v["helpers"][0]["finish_note"] == "A walk." and v["photos"][0]["url"] == url
    for private in ("amount", "price", "share_paise", "start_otp", "address", "walking stick", "98100"):
        assert private not in r.text
    assert b.get(url, headers=H(sis)).status_code == 200 and b.get(f"/tasks/{tid}", headers=H(sis)).status_code == 404
    assert b.post(f"/tasks/{tid}/cancel", headers=H(sis)).status_code == 403

    mine = next(p for p in b.get("/tasks/family", headers=H(cust)).json() if p["person_id"] == papa["person_id"])
    b.delete(f"/tasks/people/{papa['person_id']}/members/{mine['members'][0]['member_id']}", headers=H(cust))
    assert b.get("/tasks/family", headers=H(sis)).json() == [] and b.get(url, headers=H(sis)).status_code == 404


def test_sos_reaches_the_team_and_everyone_on_the_visit(clients):
    b, a = clients["booking_service"], _admin(clients)
    cust, hp, other = _customer(clients, "ca-sos@test.in"), _care_helper(clients, "ca-sosh@test.in", a), _customer(clients, "ca-sosx@test.in")
    _, tid = _visit(clients, cust, hp)
    assert b.post(f"/tasks/{tid}/sos", headers=H(other), json={}).status_code == 404
    for _ in range(2):   # pressed twice: one alert
        assert b.post(f"/tasks/{tid}/sos", headers=H(hp), json={"lat": 28.57, "lon": 77.36}).status_code == 200
    assert [x["who"] for x in b.get(f"/tasks/{tid}", headers=H(cust)).json()["alerts"]] == ["helper"]
    assert _kinds(clients, cust).count("visit_sos") == 1
    rep = [x for x in clients["admin_service"].get("/admin/reports", headers=H(a)).json() if x["context_id"] == tid]
    assert len(rep) == 1 and rep[0]["reason"] == "sos" and "28.57" in rep[0]["details"]


def _plan(clients, cust, hp, **extra):
    b = clients["booking_service"]
    papa = b.post("/tasks/people", headers=H(cust), json=PAPA).json()
    body = {k: ORDER[k] for k in ("service_slug", "start", "hours", "address", "landmark", "pincode")}
    r = b.post("/tasks/plans", headers=H(cust), json={**body, "helper_id": hp["user"]["user_id"], "person_id": papa["person_id"], "weekdays": list(range(7)),
                                                     "starts_on": ((dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5.5)).date() + dt.timedelta(days=1)).isoformat(), **extra})   # tomorrow in India
    return papa, r


def test_regular_visits_fill_the_calendar_pause_and_end(clients):
    from booking_service import plans
    b, a = clients["booking_service"], _admin(clients)
    cust, hp = _customer(clients, "ca-plan@test.in"), _care_helper(clients, "ca-planh@test.in", a)
    papa, r = _plan(clients, cust, hp)
    assert r.status_code == 200, r.text
    pid = r.json()["plan_id"]
    assert r.json()["visit_paise"] == 49800 and b.get("/tasks/mine", headers=H(cust)).json() == []
    asked = b.get("/tasks/plans", headers=H(hp)).json()[0]
    assert asked["status"] == "asked" and "person_name" not in asked and "Sector 50" not in str(asked)
    assert b.post(f"/tasks/plans/{pid}/accept", headers=H(cust)).status_code == 403
    assert b.post(f"/tasks/plans/{pid}/accept", headers=H(hp)).status_code == 200
    live = lambda: [t for t in b.get("/tasks/mine", headers=H(cust)).json() if t["status"] == "assigned"]   # noqa: E731
    n = len(live())
    assert n in (13, 14) and all(t["visit_for"]["name"] == "Ramesh" and t["helpers"][0]["start_otp"] for t in live())
    plans.sweep()
    assert len(live()) == n                                                  # never twice
    assert b.delete(f"/tasks/people/{papa['person_id']}", headers=H(cust)).status_code == 409
    # the helper is busy then: no second job at the same time, and one-off bookings aren't blocked by the plan's visits
    r = b.post("/tasks", headers=H(cust), json={**ORDER, "helper_id": hp["user"]["user_id"]})
    assert r.status_code == 409 and "already has a job" in r.json()["detail"]
    assert b.post("/tasks", headers=H(cust), json={**ORDER, "start": "16:00", "helper_id": hp["user"]["user_id"]}).status_code == 200

    skip = live()[-1]["task_id"]
    b.post(f"/tasks/{skip}/cancel", headers=H(cust))
    plans.sweep()
    assert len(live()) == n - 1                                              # one skipped visit stays skipped
    before = _kinds(clients, hp).count("task_cancelled_helper")
    assert b.post(f"/tasks/plans/{pid}/pause", headers=H(cust)).json()["status"] == "paused" and live() == []
    assert _kinds(clients, hp).count("task_cancelled_helper") == before      # one notice, not thirteen
    assert b.post(f"/tasks/plans/{pid}/resume", headers=H(cust)).json()["status"] == "active" and len(live()) == n
    b.put(f"/admin/helpers/{hp['user']['user_id']}/checks/police", headers=H(a), json={"status": "failed"})
    plans.sweep()                                                            # a failed check stops the visits
    assert live() == [] and "plan_stopped" in _kinds(clients, cust)
    assert b.post(f"/tasks/plans/{pid}/resume", headers=H(cust)).status_code == 409
    assert b.post(f"/tasks/plans/{pid}/end", headers=H(hp)).json()["status"] == "ended"
    assert b.delete(f"/tasks/people/{papa['person_id']}", headers=H(cust)).status_code == 200


def test_plan_requests_run_out_and_need_online_payment_off(clients, monkeypatch):
    from booking_service import plans
    from common import features
    b, a = clients["booking_service"], _admin(clients)
    cust, hp = _customer(clients, "ca-late@test.in"), _care_helper(clients, "ca-lateh@test.in", a)
    pid = _plan(clients, cust, hp)[1].json()["plan_id"]
    get_store().update("care_plans", {"plan_id": uuid.UUID(pid)}, {"respond_by": dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=1)})
    assert b.post(f"/tasks/plans/{pid}/accept", headers=H(hp)).status_code == 409
    plans.sweep()
    assert b.get("/tasks/plans", headers=H(cust)).json()[0]["status"] == "declined"
    features.clear_cache()
    monkeypatch.setattr(features, "DEFAULT", {**features.DEFAULT, "online_payment": True})
    assert _plan(clients, cust, hp)[1].status_code == 409


def test_closing_an_account_ends_plans_and_erases_photos_and_notes(clients):
    import os

    from booking_service import tasks, visits
    b, a = clients["booking_service"], _admin(clients)
    cust, hp = _customer(clients, "ca-bye@test.in"), _care_helper(clients, "ca-byeh@test.in", a)
    _, tid = _visit(clients, cust, hp, photos_ok=True, start="16:00")
    _start(clients, cust, hp, tid)
    ph = b.post(f"/tasks/{tid}/photos", headers=H(hp), files=_photo()).json()["photos"][0]["photo_id"]
    b.post(f"/tasks/{tid}/finish", headers=H(hp), json={"note": "Fine", "wellbeing": {"mood": "good"}})
    _, r = _plan(clients, cust, hp)
    b.post(f"/tasks/plans/{r.json()['plan_id']}/accept", headers=H(hp))
    uid = uuid.UUID(cust["user"]["user_id"])
    assert tasks.open_tasks_for(uid) > 0 and os.path.exists(visits._path(tid, ph))
    tasks.erase_people(uid)
    assert not os.path.exists(visits._path(tid, ph)) and tasks.open_tasks_for(uid) == 1   # the finished visit waits to be confirmed
    assert tasks._assignments(uuid.UUID(tid))[0]["wellbeing"] is None
