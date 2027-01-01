"""Alert emails: at once, once per fault, without personal details, and also when the database or a sender is down."""
import logging
import time

import pytest

from common import alerts, errorlog, internal, mailer
from common.config import settings
from tests.conftest import H, sign_up


@pytest.fixture
def box(monkeypatch, tmp_path):
    """Alert emails on, with an own folder, a mailbox, a clock to move, and services that can be 'down'."""
    class Box:
        clock, broken = 0.0, False

        def later(self, seconds):
            self.clock += seconds

        def round(self, s, seconds=6):
            self.later(seconds)
            s.look()
    b = Box()
    b.mails, b.down = [], set()
    real_time, real_mono, real_sleep = time.time, time.monotonic, time.sleep

    class Clock:
        time = staticmethod(lambda: real_time() + b.clock)
        monotonic = staticmethod(lambda: real_mono() + b.clock + 1000)
        sleep = staticmethod(real_sleep)

    def send(to, subject, text, html=None, reply_to=None):
        if b.broken:
            raise OSError("mail server away")
        b.mails.append((to, subject, text, html))
    monkeypatch.setenv("ALERT_EMAILS", "1")
    monkeypatch.setattr(alerts, "time", Clock)
    monkeypatch.setattr(settings, "media_dir", str(tmp_path / "media"))
    monkeypatch.setattr(settings, "alert_email", "us@example.com", raising=False)
    monkeypatch.setattr(mailer, "send", send)
    monkeypatch.setattr(alerts.Sender, "_up", lambda self, name: name not in b.down)
    alerts._recent.clear()
    alerts._memory.clear()
    b.sender = lambda me="auth-service": _old(alerts.Sender(me))
    yield b
    alerts._recent.clear()
    alerts._memory.clear()


def _old(s):
    s.began -= 3600   # running for an hour already
    return s


def test_one_error_is_one_email_and_repeats_wait(clients, box):
    s = box.sender()
    for _ in range(300):
        errorlog.record("server", "booking-service", "KeyError: 'price'", 'File "/app/services/booking_service/tasks.py", line 88, in book\n',
                        "error", "POST", "/tasks", 500, request_id="abcdef1234567890", later=True)
    s.look()
    assert not box.mails                      # gathers for a moment first
    box.round(s)
    assert len(box.mails) == 1
    to, subject, text, html = box.mails[0]
    assert to == "us@example.com" and "Error in booking-service" in subject and "KeyError: 'price'" in subject
    assert "booking_service/tasks.py, line 88" in text and "POST /tasks" in text and "abcdef123456" in text and "/admin#errors" in html
    for _ in range(20):                       # goes on for 20 minutes: no more emails
        errorlog.record("server", "booking-service", "KeyError: 'price'", None, "error", "POST", "/tasks", 500, later=True)
        box.round(s, 61)
    assert len(box.mails) == 1
    box.later(3600)
    for _ in range(2):
        errorlog.record("server", "booking-service", "KeyError: 'price'", None, "error", "POST", "/tasks", 500, later=True)
        box.later(61)
    box.round(s)
    assert len(box.mails) == 2 and "since the last email" in box.mails[1][2]
    errorlog.record("server", "chat-service", "a warning", level="warning")
    box.round(s, 100)
    assert len(box.mails) == 2                # warnings are not emailed


def test_a_service_that_is_down_is_one_email_and_one_when_it_is_back(clients, box):
    s = box.sender()
    box.down.add("payment-service")
    for caller in ("booking-service", "profile-service", "chat-service"):
        errorlog.record("server", caller, f"{caller} asked payment-service, but it is not running", None, "error",
                        "GET", "/internal/x", 503, about="payment-service", later=True)
        errorlog.record("server", caller, internal.NOT_NOW, None, "error", "GET", "/wallet/me", 503, later=True)
    box.round(s)
    assert [m[1] for m in box.mails] == ["[Problem] payment-service is down · Saathi"]
    assert "Wallets" in box.mails[0][2]
    for _ in range(5):
        errorlog.record("server", "chat-service", "chat-service did not ask payment-service", None, "error", about="payment-service", later=True)
        box.round(s, 61)
    assert len(box.mails) == 1
    box.down.clear()
    box.round(s)
    box.round(s)
    assert len(box.mails) == 2 and box.mails[1][1] == "[Solved] payment-service works again · Saathi" and "5 minutes" in box.mails[1][2]
    box.round(s, 600)
    assert len(box.mails) == 2


def test_a_moment_without_answer_is_an_error_and_not_an_outage(clients, box):
    s = box.sender()
    errorlog.record("server", "chat-service", "chat-service asked ai-service, but it did not answer within 10 seconds", None, "error",
                    "POST", "/x", 503, about="ai-service", later=True)
    box.round(s)
    assert len(box.mails) == 1 and "did not answer within" in box.mails[0][1] and "is down" not in box.mails[0][1]


def test_database_away_still_sends(clients, box, monkeypatch):
    """Errors come in while nothing can be saved: the email must not need the database."""
    monkeypatch.setattr(errorlog, "get_store", lambda: (_ for _ in ()).throw(RuntimeError("no database")))
    box.down.add("database")
    for svc in ("booking-service", "profile-service"):
        errorlog.record("server", svc, "The database did not answer", "PoolTimeout: couldn't get a connection", "error", "GET", "/x", 503, later=True)
    s = box.sender()
    box.round(s)
    errorlog._waiting.clear()
    assert [m[1] for m in box.mails] == ["[Problem] database is down · Saathi"]


def test_any_of_three_senders_and_only_one_at_a_time(clients, box):
    a, b, c = (box.sender(n) for n in alerts.SENDERS)
    errorlog.record("server", "auth-service", "auth-service is down", None, "error", about="auth-service", later=True)
    box.down.add("auth-service")              # the service that normally sends the email
    box.later(6)
    with open(alerts._dir() + "/lock", "a+") as f:
        alerts._grab(f)
        b.look()
        assert not box.mails                  # another one is sending
    b.look()
    c.look()
    a.look()
    assert len(box.mails) == 1 and "auth-service is down" in box.mails[0][1]


def test_mail_server_away_then_everything_goes_out(clients, box):
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    s = box.sender()
    box.broken = True
    errorlog.record("server", "match-service", "ValueError: odd", None, "error", "GET", "/matches", 500, later=True)
    box.round(s)
    box.round(s)
    errorlog.flush()
    rows = clients["profile_service"].post("/admin/errors/search", json={"days": 1, "q": "alert email can't be sent"}, headers=H(admin)).json()
    assert len(rows) == 1
    box.broken = False
    box.round(s, 120)
    assert len(box.mails) == 1 and "match-service" in box.mails[0][1]


def test_no_folder_still_sends(clients, box, monkeypatch, tmp_path):
    (tmp_path / "file").write_text("x")       # a full disk or a missing volume: the folder can't be made
    monkeypatch.setattr(settings, "media_dir", str(tmp_path / "file" / "media"))
    s = box.sender()
    errorlog.record("server", "auth-service", "ValueError: odd", None, "error", "GET", "/x", 500, later=True)
    box.round(s)
    box.round(s)
    assert len(box.mails) == 1


def test_many_different_errors_stay_under_the_limit(clients, box):
    s = box.sender()
    for i in range(40):
        errorlog.record("server", "chat-service", f"Error{chr(65 + i % 26)}{chr(65 + i // 26)}: odd", None, "error", "GET", "/x", 500, later=True)
        box.round(s, 20)
    assert len(box.mails) == alerts.PER_HOUR
    box.round(s, 3600)
    assert len(box.mails) == alerts.PER_HOUR + 1 and "different errors" in box.mails[-1][1]


def test_starting_up_is_not_an_outage(clients, box):
    s = alerts.Sender("ai-service")
    s.began = alerts.time.time()
    box.down.add("chat-service")
    errorlog.record("server", "ai-service", "ai-service asked chat-service, but it is not running", None, "error", about="chat-service", later=True)
    box.round(s, 30)
    box.down.clear()
    box.round(s, 30)
    box.round(s, 30)
    assert not box.mails


def test_no_personal_details_codes_or_keys(clients, box):
    s = box.sender()
    secret = ["Ramesh", "asha@example.com", "9876543210", "482913", "7741", "rzp_live_AbCdEfGh", "2f1c9a7e-1111-4222-8333-444455556666", "Sector"]
    log = logging.getLogger("booking")
    try:
        raise ValueError("duplicate key (name)=(Ramesh Kumar) for asha@example.com\nDETAIL: Failing row contains (Ramesh, Sector 62)")
    except ValueError:
        h = errorlog._ToErrorLog("booking-service")
        log.addHandler(h)
        try:
            log.exception("task 2f1c9a7e-1111-4222-8333-444455556666 of 'Ramesh Kumar', phone 9876543210, code 482913, otp: 7741, key rzp_live_AbCdEfGh")
        finally:
            log.removeHandler(h)
    errorlog.record("browser", "companion-web", "Ramesh http://evil.example/ click here", None, "error", "PAGE", "/chats/Ramesh", later=True)
    box.round(s)
    assert len(box.mails) == 1
    whole = "\n".join(box.mails[0][1:])
    for x in secret + ["evil"]:
        assert x not in whole, x
    assert "ValueError" in whole and "test_alerts.py" in whole and "somebody's browser" in whole


def test_browser_reports_are_one_fault(clients, box):
    s = box.sender()
    for i in range(30):
        errorlog.record("browser", "companion-web", f"odd {i}", None, "error", "PAGE", f"/p{i}", later=True)
        box.round(s, 61)
    assert len(box.mails) == 1


def test_an_update_that_replaces_a_service_is_not_an_outage(clients, box, tmp_path):
    s = box.sender()
    (tmp_path / "alerts").mkdir(exist_ok=True)
    marker = tmp_path / "alerts" / "updating"
    marker.touch()
    box.down.add("chat-service")
    errorlog.record("server", "chat-service", "chat-service is down", None, "error", about="chat-service", later=True)
    errorlog.record("browser", "companion-web", "[no answer] /chat", None, "error", "PAGE", "/", later=True)
    for _ in range(5):
        box.round(s, 10)
    assert not box.mails
    errorlog.record("server", "booking-service", "ValueError: odd", None, "error", "GET", "/x", 500, later=True)
    box.round(s, 6)
    assert len(box.mails) == 1 and "booking-service" in box.mails[0][1]     # real errors are still emailed at once
    box.down.clear()                                                        # the new copy answers
    box.round(s)
    box.round(s)
    marker.unlink()
    box.round(s, 60)
    assert len(box.mails) == 1

    marker.touch()                                                          # and one that does not come back
    box.down.add("chat-service")
    errorlog.record("server", "chat-service", "chat-service is down", None, "error", about="chat-service", later=True)
    box.round(s, 20)
    box.round(s, 200)
    assert len(box.mails) == 1
    box.round(s, 120)
    assert len(box.mails) == 2 and "chat-service is down" in box.mails[1][1]
