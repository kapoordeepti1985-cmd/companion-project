"""Website contact form: public send, spam limits, admin inbox."""
from tests.conftest import H, sign_up


def test_contact_form(clients):
    p = clients["profile_service"]
    msg = {"app": "companion", "name": "Asha", "email": "Asha@Example.in", "topic": "companions",
           "message": "How do I become a companion in Noida?"}
    assert p.post("/site/contact", json=msg).status_code == 200
    assert p.post("/site/contact", json={**msg, "topic": "nope"}).status_code == 400
    assert p.post("/site/contact", json={**msg, "message": "short"}).status_code == 422
    # the hidden bot field is accepted but nothing is stored
    assert p.post("/site/contact", json={**msg, "email": "bot@x.in", "website": "http://spam"}).json() == {"sent": True}

    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    inbox = clients["admin_service"].get("/admin/contact", headers=H(admin)).json()
    mine = [m for m in inbox if m["email"] == "asha@example.in"]
    assert len(mine) == 1 and mine[0]["topic"] == "companions"
    assert not [m for m in inbox if m["email"] == "bot@x.in"]

    member = sign_up(clients, "companion", "someone@test.in", "seeker", "Someone")
    assert clients["admin_service"].get("/admin/contact", headers=H(member)).status_code == 403

    assert clients["admin_service"].post(f"/admin/contact/{mine[0]['message_id']}/close", headers=H(admin)).status_code == 200
    assert not [m for m in clients["admin_service"].get("/admin/contact", headers=H(admin)).json() if m["email"] == "asha@example.in"]

    # five messages an hour from one sender, then a 429
    codes = [p.post("/site/contact", json={**msg, "email": "flood@x.in"}).status_code for _ in range(6)]
    assert codes[-1] == 429


def test_companion_preference(clients):
    from tests.conftest import H
    a = clients["auth_service"]
    tok = sign_up(clients, "companion", "pref@test.in", "seeker", "Pref")
    me = a.get("/auth/me", headers=H(tok)).json()
    assert me.get("prefers") == "anyone"  # chosen at sign-up
    r = a.put("/auth/me/prefers", json={"prefers": "women"}, headers=H(tok))
    assert r.status_code == 200 and r.json()["prefers"] == "women"
    assert a.put("/auth/me/prefers", json={"prefers": "nope"}, headers=H(tok)).status_code == 400


def test_site_settings(clients):
    from tests.conftest import H
    p = clients["profile_service"]
    assert p.get("/site/settings", params={"app": "companion"}).json()["brand_name"] == ""
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    user = sign_up(clients, "companion", "plain@test.in", "seeker", "Plain")
    body = {"brand_name": "Humsafar", "company_name": "Humsafar Pvt Ltd", "support_email": "help@humsafar.in"}
    assert clients["admin_service"].put("/admin/site-settings", json=body, headers=H(user)).status_code == 403
    r = clients["admin_service"].put("/admin/site-settings", json=body, headers=H(admin))
    assert r.status_code == 200, r.text
    got = p.get("/site/settings", params={"app": "companion"}).json()
    assert got["brand_name"] == "Humsafar" and got["company_name"] == "Humsafar Pvt Ltd"
    assert p.get("/site/settings", params={"app": "dating"}).json()["brand_name"] == ""
    assert clients["admin_service"].put("/admin/site-settings", json={"support_email": "nope"}, headers=H(admin)).status_code == 400


def test_pincode(clients):
    from tests.conftest import H
    p, a = clients["profile_service"], clients["auth_service"]
    r = p.post("/site/pincode", json={"pincode": "201301"}).json()
    assert r["state"] == "Uttar Pradesh" and r["district"] == "Gautam Buddha Nagar"
    assert p.post("/site/pincode", json={"pincode": "110001"}).json()["state"] == "Delhi"
    assert p.post("/site/pincode", json={"pincode": "999999"}).status_code == 404
    assert p.post("/site/pincode", json={"pincode": "12ab"}).status_code == 404
    tok = sign_up(clients, "companion", "pin@test.in", "seeker", "Pin")
    r = a.put("/auth/me/address", json={"pincode": "560001", "address_line": "MG Road"}, headers=H(tok))
    assert r.status_code == 200 and r.json()["state"] == "Karnataka"
    assert a.put("/auth/me/address", json={"pincode": "000000"}, headers=H(tok)).status_code == 400


def test_companion_signup_needs_every_field(clients):
    a = clients["auth_service"]
    code = a.post("/auth/otp/request", json={"app": "companion", "email": "half@test.in"}).json()["dev_code"]
    tok = a.post("/auth/otp/verify", json={"app": "companion", "email": "half@test.in", "code": code}).json()["signup_token"]
    base = {"signup_token": tok, "date_of_birth": "1990-01-01", "gender": "man", "role": "seeker", "display_name": "Half"}
    assert a.post("/auth/signup", json=base).status_code == 400                                  # no pincode
    assert a.post("/auth/signup", json={**base, "pincode": "201301"}).status_code == 400         # no preference
    assert a.post("/auth/signup", json={**base, "pincode": "999999", "prefers": "women"}).status_code == 400
    r = a.post("/auth/signup", json={**base, "pincode": "201301", "prefers": "women"})
    assert r.status_code == 200 and r.json()["user"]["state"] == "Uttar Pradesh"


def test_contact_message_is_emailed_to_us(clients, monkeypatch):
    from common import jobs, mailer
    from common.store import get_store
    sent = []

    class FakeSMTP:
        def __init__(self, *a, **k): pass
        def __enter__(self): return self
        def __exit__(self, *a): pass
        def starttls(self): pass
        def login(self, *a): pass
        def send_message(self, msg): sent.append(msg)

    def ours():
        while jobs.process_batch():
            pass
        got = [m for m in sent if m["To"] == "info@site.in"]
        sent.clear()
        return got

    with get_store().pool.connection() as c:     # other tests' contact messages count against the same address
        c.execute("DELETE FROM contact_rate")
    ours()   # empty the queue first
    monkeypatch.setattr(mailer.settings, "contact_email", "info@site.in")
    monkeypatch.setattr(mailer.settings, "mail_mode", "smtp")
    monkeypatch.setattr(mailer.settings, "smtp_from", "info@site.in")
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeSMTP)
    p = clients["profile_service"]
    msg = {"app": "companion", "name": "Meena\r\nBcc: x@y.in", "email": "Meena@Example.in", "topic": "callback",
           "phone": "+91 98765 43210", "message": "Please call me about <b>care</b> for my mother."}
    assert p.post("/site/contact", json=msg).status_code == 200
    [m] = ours()
    assert m["Reply-To"] == "meena@example.in" and m["From"] == "info@site.in" and m["Bcc"] is None
    assert "Call-back (parent care)" in m["Subject"] and "Meena" in m["Subject"]
    text, html = m.get_body(("plain",)).get_content(), m.get_body(("html",)).get_content()
    assert "care</b> for my mother" in text and "+919876543210" in text and "meena@example.in" in text
    assert "<b>care</b>" not in html and "&lt;b&gt;care" in html      # what people type is never run as HTML

    # an address that could carry a second one is never used as the reply address; the message still arrives
    assert p.post("/site/contact", json={**msg, "email": "a@b.in, c@d.in"}).status_code == 200
    [m] = ours()
    assert m["Reply-To"] is None and "a@b.in, c@d.in" in m.get_body(("plain",)).get_content()

    # a bot's message is not emailed
    assert p.post("/site/contact", json={**msg, "email": "bot2@x.in", "website": "http://spam"}).status_code == 200
    assert ours() == []
