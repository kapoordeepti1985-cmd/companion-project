"""Admin audit log: who changed what, when, from where. Read it in Admin → Audit log."""
from __future__ import annotations

import json
import logging

from . import request_context
from .store import get_store
from .web import client_ip, now, time_id


def record(admin, action: str, target_type: str, target_id, detail: dict | None = None, request=None) -> None:
    try:
        get_store().insert("admin_audit", {
            "app": admin.app, "audit_id": time_id(), "admin_id": admin.user_id, "action": action,
            "target_type": target_type, "target_id": str(target_id) if target_id is not None else None,
            "detail": json.dumps(detail or {}, default=str)[:2000],
            "ip": client_ip(request) if request is not None else None, "request_id": request_context.request_id.get(),
            "created_at": now()})
    except Exception:  # the audit log must never block the admin action itself
        logging.getLogger("audit").exception("could not write %s to the audit log", action)
