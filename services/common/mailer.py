"""Sends sign-in codes and notices. Console mode prints them; SMTP mode uses any SMTP server (Gmail, Brevo, your own)."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from .config import settings

log = logging.getLogger("mailer")
APP_NAMES = {"dating": "Dating app", "companion": "Companion app"}


def send_code(app: str, email: str, code: str) -> None:
    name = APP_NAMES.get(app, "App")
    subject = f"Your {name} sign-in code: {code}"
    body = (f"Your sign-in code is {code}.\n\nIt works for 10 minutes. "
            "If you didn't ask for it, you can ignore this email.\n")
    send(email, subject, body)


def send(email: str, subject: str, body: str) -> None:
    """Console mode prints the email (testing); SMTP mode sends it."""
    if settings.mail_mode != "smtp":
        print(f"[mail:console] to={email} subject={subject!r}", flush=True)
        return
    msg = EmailMessage()
    msg["From"] = settings.smtp_from or settings.smtp_user
    msg["To"] = email
    msg["Subject"] = subject
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
        if settings.smtp_starttls:
            s.starttls()
        if settings.smtp_user:
            s.login(settings.smtp_user, settings.smtp_password)
        s.send_message(msg)
