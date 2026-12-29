"""The id of the request being handled, so every log line and every call to another service carries it."""
from __future__ import annotations

import contextvars
import re
import uuid

request_id: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")
user_id: contextvars.ContextVar[str] = contextvars.ContextVar("user_id", default="-")
# which website (and so which database) this request is for: 'main' or a key from Admin → Websites
site: contextvars.ContextVar[str] = contextvars.ContextVar("site", default="main")

service_name = "service"   # this process's own name, e.g. booking-service (set when it starts)

_OK = re.compile(r"^[A-Za-z0-9-]{8,64}$")


def new_or_given(header: str | None) -> str:
    """Keep the id nginx (or a calling service) gave, if it looks like an id; otherwise make one."""
    return header if header and _OK.match(header) else uuid.uuid4().hex
