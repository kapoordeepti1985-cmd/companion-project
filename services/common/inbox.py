"""Messages to our team: Admin → Support → Messages, and an email to CONTACT_EMAIL.

Used by the website's contact form and by helpers who name a service we don't have yet."""
from __future__ import annotations

from . import jobs
from .store import get_store
from .web import new_id, now


def add(app: str, topic: str, name: str, email: str, message: str, phone: str | None = None) -> None:
    s, t, mid = get_store(), now(), new_id()
    s.insert("contact_messages", {"message_id": mid, "app": app, "name": name, "email": email, "topic": topic,
                                  "phone": phone, "message": message, "status": "open", "created_at": t})
    s.insert("contact_by_status", {"status": "open", "day": t.date(), "created_at": t, "message_id": mid,
                                   "app": app, "topic": topic})
    jobs.enqueue("email.contact", {"message_id": str(mid)})   # the auth service sends it: the others have no internet
