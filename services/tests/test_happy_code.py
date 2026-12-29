"""Paid online when booking: the helper's share is locked until the customer's happy code, the platform keeps its margin,
and a payment that fails half-way is finished later without paying twice."""
import datetime as dt
import uuid

import pytest
from fastapi import HTTPException

from booking_service import tasks as T
from common.store import get_store
from tests.conftest import H, sign_up
from tests.test_tasks import ORDER, _admin, _helper, _money, _wallet


@pytest.fixture()
def sent(monkeypatch):
    out, real = [], T._notify
    monkeypatch.setattr(T, "_notify", lambda u, k, p: (out.append((str(u), k, p)), real(u, k, p)))
    return out


def _id(who):
    return who["user"]["user_id"]


def _task(tid):
    return get_store().get("tasks", {"task_id": uuid.UUID(tid)})


def _set(tid, **values):
    get_store().update("tasks", {"task_id": uuid.UUID(tid)}, values)


def _ago(**kw):
    return T.now() - dt.timedelta(**kw)


def _taken(clients, tag, start=None):
    """Two hours of errands at Rs 199, paid (Rs 398), and accepted by a helper."""
    b, a = clients["booking_service"], _admin(clients)
    c = sign_up(clients, "companion", f"{tag}-c@test.in", "seeker", "Asha")
    h = _helper(clients, f"{tag}-h@test.in", ["errands"], a)
    _money(clients, c, 398)
    tid = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "errands", "helper_id": _id(h)}).json()["task_id"]
    assert _wallet(clients, h)["locked_paise"] == 0   # not theirs before they accept
    assert b.post(f"/tasks/{tid}/take", headers=H(h)).status_code == 200
    if start is not None:
        _set(tid, starts_at=start)
    return c, h, tid


def _see(clients, who, tid):
    return clients["booking_service"].get(f"/tasks/{tid}", headers=H(who)).json()


def _start(clients, c, h, tid):
    otp = _see(clients, c, tid)["helpers"][0]["start_otp"]
    assert clients["booking_service"].post(f"/tasks/{tid}/start", headers=H(h), json={"otp": otp}).status_code == 200


def _finish(clients, h, tid):
    r = clients["booking_service"].post(f"/tasks/{tid}/finish", headers=H(h), json={"note": "All bought"})
    assert r.status_code == 200, r.text
    return r.json()


def _enter(clients, h, tid, otp):
    return clients["booking_service"].post(f"/tasks/{tid}/finish-code", headers=H(h), json={"otp": otp})


def _wrong(code):
    return "0000" if code != "0000" else "1111"


def test_locked_until_the_happy_code_then_withdrawable(clients, sent):
    pay, b = clients["payment_service"], clients["booking_service"]
    c, h, tid = _taken(clients, "hc-main", _ago(minutes=1))
    pay.put("/payments/payout-account", headers=H(h), json={"holder_name": "Happy Helper", "account_number": "000123456789", "ifsc": "ICIC0000001"})
    out = lambda: pay.post("/wallet/withdraw", headers=H(h), json={"amount_paise": 31840}).status_code   # noqa: E731

    def locked():
        w = _wallet(clients, h)
        assert w["locked_paise"] == 31840 and w["available_paise"] == 0 and w["locked"][0]["task_id"] == tid   # 398 less 20%
        assert out() == 402
    locked()
    _start(clients, c, h, tid)
    locked()
    assert "finish_otp" not in _see(clients, c, tid)["helpers"][0]           # no code before the work is finished
    assert _enter(clients, h, tid, "1234").status_code == 409
    assert "finish_otp" not in str(_finish(clients, h, tid))                  # the helper never sees it
    locked()
    code = _see(clients, c, tid)["helpers"][0]["finish_otp"]
    mail = next(p for u, k, p in sent if u == _id(c) and k == "task_done")
    assert mail["code"] == code
    from common import notices
    subject, text, _ = notices.render("task_done", mail, get_store().get("users", {"user_id": uuid.UUID(_id(c))}))
    assert "Thank you" in subject and "happy code" in text and code in text
    assert b.post(f"/tasks/{tid}/confirm", headers=H(c)).status_code == 409   # only the code completes it
    _set(tid, done_at=_ago(days=3))
    T.sweep()
    T.sweep()
    assert _task(tid)["status"] == "done"                                      # never by a timer
    locked()
    assert [k for _, k, _ in sent].count("task_code_wanted") == 1              # reminded once
    assert tid in {t["task_id"] for t in b.get("/admin/tasks?status=attention", headers=H(_admin(clients))).json()}

    assert _enter(clients, h, tid, _wrong(code)).status_code == 400
    assert _enter(clients, h, tid, code).json()["status"] == "completed"
    w = _wallet(clients, h)
    assert (w["available_paise"], w["locked_paise"], w["locked"]) == (31840, 0, [])
    assert _wallet(clients, c)["balance_paise"] == 0
    assert _enter(clients, h, tid, code).status_code == 409
    assert out() == 200


def test_the_happy_code_cannot_be_guessed(clients, sent):
    c, h, tid = _taken(clients, "hc-guess", _ago(minutes=1))
    _start(clients, c, h, tid)
    _finish(clients, h, tid)
    code = lambda: _see(clients, c, tid)["helpers"][0]["finish_otp"]   # noqa: E731
    first = code()
    answers = [_enter(clients, h, tid, _wrong(code())).status_code for _ in range(15)]
    assert answers == [400, 400, 400, 400, 429] * 3
    resets = [p["code"] for _, k, p in sent if k == "task_happy_code_reset"]
    assert len(resets) == 3 and resets[-1] == code() and [first] != resets
    assert _enter(clients, h, tid, code()).status_code == 429                   # locked, even with the right code
    r = clients["booking_service"].post(f"/admin/tasks/{tid}/resolve", headers=H(_admin(clients)), json={"outcome": "pay_helpers"})
    assert r.json()["status"] == "completed" and _wallet(clients, h)["available_paise"] == 31840


def test_a_reported_problem_keeps_the_money_locked(clients):
    b = clients["booking_service"]
    c, h, tid = _taken(clients, "hc-problem", _ago(minutes=1))
    _start(clients, c, h, tid)
    _finish(clients, h, tid)
    code = _see(clients, c, tid)["helpers"][0]["finish_otp"]
    b.post(f"/tasks/{tid}/dispute", headers=H(c), json={"reason": "Half the list is missing"})
    assert _enter(clients, h, tid, code).status_code == 409
    assert _wallet(clients, h)["locked_paise"] == 31840
    b.post(f"/admin/tasks/{tid}/resolve", headers=H(_admin(clients)), json={"outcome": "refund_customer"})
    assert _wallet(clients, h)["locked_paise"] == 0 and _wallet(clients, h)["balance_paise"] == 0
    assert _wallet(clients, c)["available_paise"] == 39800


def test_cancelling_after_the_helper_did_not_come_is_free(clients):
    b = clients["booking_service"]
    c, h, tid = _taken(clients, "hc-absent", _ago(minutes=40))
    assert b.post(f"/tasks/{tid}/cancel", headers=H(c)).json()["refund_paise"] == 39800
    assert _wallet(clients, c)["available_paise"] == 39800 and _wallet(clients, h)["balance_paise"] == 0
    # a late cancel before the start still pays the helper for the time they kept free: half, less the 20%
    c, h, tid = _taken(clients, "hc-late", T.now() + dt.timedelta(hours=2))
    assert b.post(f"/tasks/{tid}/cancel", headers=H(c)).json()["refund_paise"] == 19900
    w = _wallet(clients, h)
    assert w["available_paise"] == 15920 and w["locked_paise"] == 0 and _wallet(clients, c)["available_paise"] == 19900


@pytest.mark.parametrize("fails_at", ["charge-hold", "/credit"])
def test_a_failed_payment_is_finished_later_and_only_once(clients, monkeypatch, fails_at):
    c, h, tid = _taken(clients, f"hc-fail{len(fails_at)}", _ago(minutes=1))
    _start(clients, c, h, tid)
    _finish(clients, h, tid)
    code = _see(clients, c, tid)["helpers"][0]["finish_otp"]
    real, down = T.internal.post, [True]

    def flaky(base, path, *a, **k):
        if fails_at in path and down[0]:
            real(base, path, *a, **k)   # the money moved, but the answer never came back
            raise HTTPException(503, "payment service is down")
        return real(base, path, *a, **k)
    monkeypatch.setattr(T.internal, "post", flaky)
    assert _enter(clients, h, tid, code).json()["status"] == "completed"
    assert _task(tid)["settled_at"] is None
    down[0] = False
    T.sweep()
    assert _task(tid)["settled_at"] is None                                      # not while it may still be running
    _set(tid, updated_at=_ago(minutes=5))
    T.sweep()
    T.sweep()
    assert _task(tid)["settled_at"]
    w = _wallet(clients, h)
    assert w["balance_paise"] == 31840 and w["locked_paise"] == 0
    assert [e["kind"] for e in w["ledger"]] == ["task_earning"]
    assert _wallet(clients, c)["balance_paise"] == 0


def test_a_team_completes_with_every_code_and_empty_places_come_back(clients):
    b, a = clients["booking_service"], _admin(clients)
    c = sign_up(clients, "companion", "hc-team@test.in", "seeker", "Acme")
    hs = [_helper(clients, f"hc-t{i}@test.in", ["biz_sales"], a) for i in range(2)]
    _money(clients, c, 3000)
    tid = b.post("/tasks", headers=H(c), json={**ORDER, "service_slug": "biz_sales", "hours": 4, "helpers": 3, "company_name": "Acme"}).json()["task_id"]
    for h in hs:
        b.post(f"/tasks/{tid}/take", headers=H(h))
    _set(tid, starts_at=_ago(minutes=1))
    T.sweep()   # goes ahead with two of three
    for h in hs:
        otp = next(x["start_otp"] for x in _see(clients, c, tid)["helpers"] if x["helper_id"] == _id(h))
        assert b.post(f"/tasks/{tid}/start", headers=H(h), json={"otp": otp}).status_code == 200
    codes = {}
    for h in hs:
        _finish(clients, h, tid)
        codes[_id(h)] = next(x["finish_otp"] for x in _see(clients, c, tid)["helpers"] if x["helper_id"] == _id(h))
    assert _enter(clients, hs[0], tid, codes[_id(hs[0])]).json()["status"] == "done"
    assert _enter(clients, hs[1], tid, codes[_id(hs[1])]).json()["status"] == "completed"
    assert [_wallet(clients, h)["available_paise"] for h in hs] == [80000, 80000]   # Rs 1,000 each, less 20%
    assert _wallet(clients, c)["available_paise"] == 100000 and _wallet(clients, c)["held_paise"] == 0


def test_live_website_needs_real_payments(clients, monkeypatch):
    from common import features
    from payment_service import membership
    from profile_service import main as profile
    p, a = clients["profile_service"], _admin(clients)
    monkeypatch.setattr(profile.settings, "production", True)
    r = clients["admin_service"].put("/admin/features", headers=H(a), json={"key": "online_payment", "enabled": True})
    assert r.status_code == 409 and "Razorpay" in r.json()["detail"]
    assert membership.test_payments_on() is False                                  # no pretend money for bookings
    monkeypatch.setattr(profile.settings, "production", False)
    features.clear_cache()


def test_razorpay_notice_finds_the_website_the_order_is_on(clients, monkeypatch):
    from common import sites
    from payment_service import membership
    seen = []
    monkeypatch.setattr(membership.sites, "keys", lambda: ["main", "other"])
    monkeypatch.setattr(membership.sites, "use", lambda k: (seen.append(k), sites.contextlib.nullcontext())[1])
    monkeypatch.setattr(membership, "_order_paid", lambda order, pay: seen[-1] == "other")
    monkeypatch.setattr(membership.razorpay, "webhook_ok", lambda raw, sig: True)
    body = {"event": "payment.captured", "payload": {"payment": {"entity": {"id": "pay_1", "order_id": "order_1"}}}}
    assert clients["payment_service"].post("/payments/razorpay/webhook", json=body).status_code == 200
    assert seen == ["main", "other"]
