"""Admin asks helpers by email to finish the ID, face and police check."""
import datetime as dt
import uuid

import pytest

from common import features, jobs, mailer, notices
from common.config import settings
from common.store import get_store
from tests.conftest import H
from tests.test_kyc import _jpg, _new, _send
from tests.test_tasks import _admin


@pytest.fixture(autouse=True)
def _as_live(monkeypatch):
    monkeypatch.setattr(features, "DEFAULT", {k: k != "online_payment" for k in features.KEYS})
    features.clear_cache()


@pytest.fixture
def mails(monkeypatch):
    out, real = [], jobs.enqueue
    monkeypatch.setattr(jobs, "enqueue", lambda kind, p, **k: (out.append(p) if p.get("kind") == "check_needed" else None, real(kind, p, **k))[1])
    return out


def _ask(b, a, kind, *ids, **more):
    return b.post("/admin/helpers/check-emails", headers=H(a), json={"kind": kind, "user_ids": list(ids), **more})


def _states(b, a, uid):
    row = next(r for r in b.get("/admin/helpers?status=all", headers=H(a)).json() if r["user_id"] == uid)
    return {x["kind"]: x["state"] for x in row["ask"]}


def test_each_email_has_the_name_and_says_what_to_do(clients, mails):
    b, a = clients["booking_service"], _admin(clients)
    h, uid = _new(clients, "ask")
    get_store().update("profiles", {"user_id": uuid.UUID(uid)}, {"is_verified": False})
    assert _states(b, a, uid) == {"id": "todo", "face": "todo", "police": "todo"}
    for kind, words in {"id": "ID and PAN", "face": "/profile", "police": "don't need to get a certificate"}.items():
        p = b.get(f"/admin/helpers/{uid}/check-email/{kind}", headers=H(a), params={"note": "Before Friday <b>"}).json()
        assert p["to"] == "kyc-ask@test.in" and p["text"].startswith("Hi Meera,") and words in p["text"] and "Before Friday" in p["text"]
        assert _ask(b, a, kind, uid, note="Before Friday <b>").json() == {"sent": [uid], "skipped": []}
        subject, text, html = notices.render("check_needed", mails[-1]["payload"], get_store().get("users", {"user_id": uuid.UUID(uid)}))
        assert (subject, text) == (p["subject"], p["text"]) and "&lt;b&gt;" in html   # what the admin saw is what goes out
    assert len(mails) == 3
    bell = clients["chat_service"].get("/notifications", headers=H(h)).json()
    assert sum(n["kind"] == "check_needed" for n in (bell if isinstance(bell, list) else bell["notifications"])) == 3


def test_nobody_is_asked_for_what_is_done_or_sent(clients, mails):
    b, a = clients["booking_service"], _admin(clients)
    h, uid = _new(clients, "askdone")            # the selfie is done
    assert _send(clients, h).status_code == 200  # ID and PAN wait for our team
    b.put(f"/admin/helpers/{uid}/checks/police", headers=H(a), json={"status": "passed", "valid_until": (dt.date.today() + dt.timedelta(days=90)).isoformat()})
    assert _states(b, a, uid) == {"id": "waiting", "face": "done", "police": "done"}
    for kind in ("id", "face", "police"):
        r = _ask(b, a, kind, uid, again=True).json()
        assert not r["sent"] and len(r["skipped"]) == 1
        assert b.get(f"/admin/helpers/{uid}/check-email/{kind}", headers=H(a)).status_code == 409
    get_store().update("profiles", {"user_id": uuid.UUID(uid)}, {"is_verified": False})
    clients["profile_service"].post("/verification/selfie", headers=H(h), data={"challenge": "smile"}, files={"file": ("s.jpg", _jpg(), "image/jpeg")})
    assert _states(b, a, uid)["face"] == "waiting" and not mails


def test_a_list_leaves_out_who_was_just_asked(clients, mails):
    b, a = clients["booking_service"], _admin(clients)
    (_, one), (h2, two) = _new(clients, "list1"), _new(clients, "list2")
    assert _ask(b, a, "police", one).json()["sent"] == [one]
    r = _ask(b, a, "police", one, two, two).json()
    assert r["sent"] == [two] and r["skipped"][0]["why"] == "Asked in the last 24 hours" and len(mails) == 2
    assert _ask(b, a, "police", one, again=True).json()["sent"] == [one]
    assert _ask(b, a, "police", str(uuid.uuid4())).json()["skipped"][0]["why"] == "No helper profile"
    assert _ask(b, a, "address", one).status_code == 422
    assert _ask(b, h2, "police", one).status_code == 403
    get_store().update("users", {"user_id": uuid.UUID(two)}, {"status": "banned"})
    assert not _ask(b, a, "police", two, again=True).json()["sent"]


def test_an_answer_reaches_our_mailbox(clients, monkeypatch):
    import auth_service.main as auth
    got = []
    monkeypatch.setattr(mailer, "send", lambda *x, reply_to=None: got.append((x[0], reply_to)))
    monkeypatch.setattr(settings, "contact_email", "info@example.com")
    _, uid = _new(clients, "answer")
    auth._send_notice_job({"user_id": uid, "kind": "check_needed", "payload": {"check": "police"}})
    auth._send_notice_job({"user_id": uid, "kind": "helper_approved", "payload": {}})
    assert got == [("kyc-answer@test.in", "info@example.com"), ("kyc-answer@test.in", None)]


def test_nothing_is_left_of_a_deleted_account(clients, mails):
    b, a = clients["booking_service"], _admin(clients)
    _, uid = _new(clients, "gone")
    _ask(b, a, "police", uid)
    key = {"user_id": uuid.UUID(uid)}
    assert get_store().select("helper_check_emails", key)
    assert clients["auth_service"].delete(f"/admin/users/{uid}", headers=H(a)).status_code == 200
    assert not get_store().select("helper_check_emails", key)


def test_the_police_email_says_what_our_team_still_needs(clients):
    from tests.test_kyc import _police
    b, a = clients["booking_service"], _admin(clients)
    h, uid = _new(clients, "polmail")
    text = lambda: b.get(f"/admin/helpers/{uid}/check-email/police", headers=H(a)).json()["text"]   # noqa: E731
    assert "still missing: ID and PAN and address details for the police check" in text()
    assert _send(clients, h).status_code == 200 and "still missing: address details for the police check" in text()
    assert _police(clients, h).status_code == 200 and "still missing" not in text()
