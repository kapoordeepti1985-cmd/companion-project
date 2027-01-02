"""Sends sign-in codes and notices. Console mode prints them; SMTP mode uses any SMTP server (Gmail, Brevo, your own)."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from .config import settings

log = logging.getLogger("mailer")
APP_NAMES = {"dating": "Dating app", "companion": "Companion app"}


def send_code(app: str, email: str, code: str) -> None:
    from .email_html import layout
    from .notices import _brand, _site_url
    try:
        brand = _brand(app)
    except Exception:
        brand = {"dating": "Desire Dooze", "companion": "Saathi"}.get(app, APP_NAMES.get(app, "App"))
    url = _site_url(app)
    subject = f"Your {brand} sign-in code: {code}"
    body = (f"Your sign-in code is {code}.\n\nIt works for 10 minutes. "
            "If you didn't ask for it, you can ignore this email.\n")
    html = layout(brand=brand, site_url=url, title="Your sign-in code", greeting="Hi,",
                  paragraphs=[f"Use this code to sign in to {brand}. It works for 10 minutes."], code=code,
                  note="If you didn't ask for this code, you can ignore this email. Never share it with anyone, "
                       "not even someone who says they are from our team.", preheader=f"Your code is {code}")
    send(email, subject, body, html)


def send(email: str, subject: str, body: str, html: str | None = None, reply_to: str | None = None) -> None:
    """Console mode prints the email (testing); SMTP mode sends it as HTML with a plain-text copy."""
    if settings.mail_mode != "smtp":
        print(f"[mail:console] to={email} subject={subject!r}", flush=True)
        return
    msg = EmailMessage()
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = email
    msg["Subject"] = subject
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(body)
    if html:
        msg.add_alternative(html, subtype="html")   # mail apps show the HTML; the text copy is the fallback
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
        if settings.smtp_starttls:
            s.starttls()
        if settings.smtp_user:
            s.login(settings.smtp_user, settings.smtp_password)
        s.send_message(msg)
