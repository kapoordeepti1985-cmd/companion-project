"""Chat service: conversations, messages, real-time delivery over WebSocket, WebRTC call
signalling and in-app notifications. Port 8004.

Real-time delivery keeps connections in this process, so run ONE instance of this service.
To run several, add a pub/sub layer (for example a self-hosted Redis)."""
from __future__ import annotations

import asyncio
import contextlib
import datetime as dt
import json
import logging
import os
import threading
import time
import uuid
from collections import defaultdict
from typing import Literal

from fastapi import Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from common import features, internal, push, security
from common.config import settings
from common.security import (ACCESS_COOKIE, CurrentUser, current_user, make_ws_ticket, require_internal, user_from_token,
                             user_from_ws_ticket)
from common.store import get_store
from common.textsafety import mask_contacts
from common.web import create_app, jsonable, new_id, now, time_id

app = create_app("chat-service")


# ---------------- connection registry ----------------

class Hub:
    def __init__(self):
        self.conns: dict[str, set[WebSocket]] = defaultdict(set)
        self.loop: asyncio.AbstractEventLoop | None = None

    async def send(self, user_id: str, event: dict):
        for ws in list(self.conns.get(user_id, ())):
            try:
                await ws.send_text(json.dumps(event, default=str))
            except Exception:
                self.conns[user_id].discard(ws)

    def send_from_thread(self, user_id: str, event: dict):
        """Called from normal (threaded) endpoints."""
        if self.loop and self.conns.get(user_id):
            asyncio.run_coroutine_threadsafe(self.send(user_id, event), self.loop)

    async def kick(self, user_id: str):
        """An admin suspended or banned this person: their open connections end now."""
        for ws in list(self.conns.pop(user_id, ())):
            try:
                await ws.close(code=4403)
            except Exception:
                pass

    def kick_from_thread(self, user_id: str):
        if self.loop and self.conns.get(user_id):
            asyncio.run_coroutine_threadsafe(self.kick(user_id), self.loop)

    def online(self, user_id: str) -> bool:
        return bool(self.conns.get(user_id))


hub = Hub()


@app.on_event("startup")
async def _capture_loop():
    hub.loop = asyncio.get_running_loop()


@app.on_event("startup")
def _merge_old_pair_chats():
    """Older versions opened a second chat for each booking; merge them (see merge_pairs.py)."""
    if settings.production:
        return

    def run():
        try:
            from .merge_pairs import merge_duplicate_pairs
            n = merge_duplicate_pairs()
            if n:
                logging.getLogger("chat").info("merged %d duplicate chats into one chat per pair", n)
        except Exception:  # never stop the service over a clean-up
            logging.getLogger("chat").exception("merging duplicate chats failed")
    threading.Thread(target=run, daemon=True).start()


# ---------------- helpers ----------------

def _bucket(t: dt.datetime) -> str:
    return t.strftime("%Y-%m")


def _prev_bucket(b: str) -> str:
    y, m = map(int, b.split("-"))
    y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return f"{y:04d}-{m:02d}"


def _conv_for(conv_id: uuid.UUID, user_id: uuid.UUID) -> dict:
    c = get_store().get("conversations", {"conversation_id": conv_id})
    if not c or user_id not in (c["member_ids"] or set()):
        raise HTTPException(404, "Chat not found")
    return c


def _contacts_allowed(conv_id) -> bool:
    rows = get_store().select("conversation_members", {"conversation_id": conv_id})
    return len(rows) >= 2 and all(r.get("contact_shared") for r in rows)


def _msg_out(m: dict) -> dict:
    out = jsonable(m)
    out["sent_at"] = dt.datetime.fromtimestamp((m["message_id"].time - 0x01B21DD213814000) / 1e7, dt.timezone.utc).isoformat()
    return out


# ---------------- internal: create / close conversations, notify ----------------

class Member(BaseModel):
    user_id: uuid.UUID
    name: str = ""


class ConvIn(BaseModel):
    app: str
    kind: str  # 'match' | 'booking'
    ref_id: uuid.UUID
    members: list[Member]


@app.post("/internal/conversations", dependencies=[Depends(require_internal)])
def create_conversation(body: ConvIn, claimed_id: uuid.UUID | None = None):
    s = get_store()
    cid = claimed_id or new_id()
    if claimed_id is None and not s.insert("conversations_by_ref", {"ref_id": body.ref_id, "conversation_id": cid}, if_not_exists=True):
        existing = s.get("conversations_by_ref", {"ref_id": body.ref_id})
        return {"conversation_id": str(existing["conversation_id"]), "created": False}
    t = now()
    ids = {m.user_id for m in body.members}
    s.insert("conversations", {"conversation_id": cid, "app": body.app, "kind": body.kind, "ref_id": body.ref_id,
                               "member_ids": ids, "created_at": t})
    for m in body.members:
        other = next((o for o in body.members if o.user_id != m.user_id), None)
        s.insert("conversation_members", {"conversation_id": cid, "user_id": m.user_id, "contact_shared": False})
        s.insert("conversations_by_user", {"user_id": m.user_id, "conversation_id": cid,
                                           "other_user_id": other.user_id if other else None,
                                           "other_name": other.name if other else "", "last_message_at": t,
                                           "preview": "", "unread_count": 0, "closed": False})
    return {"conversation_id": str(cid), "created": True}


@app.get("/internal/conversations/by-ref/{ref_id}", dependencies=[Depends(require_internal)])
def by_ref(ref_id: uuid.UUID):
    r = get_store().get("conversations_by_ref", {"ref_id": ref_id})
    if not r:
        raise HTTPException(404, "None")
    return {"conversation_id": str(r["conversation_id"])}


def _close(conv_id):
    s = get_store()
    c = s.get("conversations", {"conversation_id": conv_id})
    if not c or c.get("closed_at"):
        return
    s.update("conversations", {"conversation_id": conv_id}, {"closed_at": now()})
    for uid in c["member_ids"] or ():
        s.update("conversations_by_user", {"user_id": uid, "conversation_id": conv_id}, {"closed": True})
        hub.send_from_thread(str(uid), {"type": "conversation.closed", "conversation_id": str(conv_id)})


class RefIn(BaseModel):
    ref_id: uuid.UUID


@app.post("/internal/conversations/close", dependencies=[Depends(require_internal)])
def close_by_ref(body: RefIn):
    r = get_store().get("conversations_by_ref", {"ref_id": body.ref_id})
    if r:
        _close(r["conversation_id"])
    return {"ok": True}


class PairIn(BaseModel):
    a: uuid.UUID
    b: uuid.UUID


@app.post("/internal/conversations/close-between", dependencies=[Depends(require_internal)])
def close_between(body: PairIn):
    for r in get_store().select("conversations_by_user", {"user_id": body.a}):
        if r["other_user_id"] == body.b:
            _close(r["conversation_id"])
    return {"ok": True}


@app.post("/internal/members/{user_id}/kick", dependencies=[Depends(require_internal)])
def kick_member(user_id: uuid.UUID):
    security._status_cache.pop(user_id, None)   # the next request or connection looks again
    hub.kick_from_thread(str(user_id))
    return {"ok": True}


@app.post("/internal/members/{user_id}/erase", dependencies=[Depends(require_internal)])
def erase_member(user_id: uuid.UUID):
    """Dating: the account is deleted for good, so its chats go for both people, and its notices."""
    with get_store().pool.connection() as c, c.transaction():
        ids = [r["conversation_id"] for r in c.execute("SELECT conversation_id FROM conversations WHERE app = 'dating' AND %s = ANY(member_ids)", (user_id,)).fetchall()]
        for table in ("messages", "conversation_members", "conversations_by_user", "conversations_by_ref", "conversations"):
            c.execute(f"DELETE FROM {table} WHERE conversation_id = ANY(%s)", (ids,))
        c.execute("DELETE FROM notifications_by_user WHERE user_id = %s", (user_id,))
    return {"erased": True, "chats": len(ids)}


class NotifyIn(BaseModel):
    user_id: uuid.UUID
    kind: str
    payload: dict = {}


@app.post("/internal/notify", dependencies=[Depends(require_internal)])
def notify(body: NotifyIn):
    nid = time_id()
    get_store().insert("notifications_by_user", {"user_id": body.user_id, "notification_id": nid, "kind": body.kind,
                                                 "payload": json.dumps(body.payload), "read": False})
    hub.send_from_thread(str(body.user_id), {"type": "notify", "kind": body.kind, "payload": body.payload,
                                             "notification_id": str(nid)})
    try:   # a helper's phone rings for a new request, also when the website is closed
        push.alert(body.user_id, body.kind, body.payload)
    except Exception:
        logging.getLogger("chat").exception("could not queue the alert to the phone")
    try:  # the same notice by email (sent by the job worker in the auth service)
        from common import jobs
        jobs.enqueue("email.notice", {"user_id": str(body.user_id), "kind": body.kind, "payload": body.payload})
    except Exception:
        logging.getLogger("chat").exception("could not queue the notice email")
    return {"ok": True}


class CallOffIn(BaseModel):
    task_id: uuid.UUID
    user_ids: list[uuid.UUID]


@app.post("/internal/call-off", dependencies=[Depends(require_internal)])
def call_off(body: CallOffIn):
    """This request needs no answer any more: phones that ring for it stop. Nothing is saved or emailed."""
    for uid in body.user_ids:
        hub.send_from_thread(str(uid), {"type": "job.gone", "task_id": str(body.task_id)})
        push.alert(uid, push.OVER, {"task_id": str(body.task_id)})
    return {"ok": True}


# ---------------- REST ----------------

@app.get("/conversations")
def list_conversations(user: CurrentUser = Depends(current_user)):
    rows = get_store().select("conversations_by_user", {"user_id": user.user_id})
    rows.sort(key=lambda r: r["last_message_at"] or dt.datetime.min.replace(tzinfo=dt.timezone.utc), reverse=True)
    if user.app == "dating":   # someone I blocked, or who blocked me, is gone from the list
        gone = set(internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"])
        rows = [r for r in rows if str(r["other_user_id"]) not in gone]
    out, busy = [], _busy_companions()
    for r in rows:
        item = jsonable(r)
        item["status"] = status_of(r["other_user_id"], busy)
        item["online"] = item["status"] != "offline"
        out.append(item)
    return out


@app.get("/conversations/{conv_id}")
def get_conversation(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    s = get_store()
    if not s.get("conversations", {"conversation_id": conv_id}):
        moved = s.get("conversations_by_ref", {"ref_id": conv_id})  # an old chat merged into this pair's chat
        if moved:
            target = s.get("conversations", {"conversation_id": moved["conversation_id"]})
            if target and user.user_id in (target["member_ids"] or set()):
                return {"moved_to": str(moved["conversation_id"])}
    c = _conv_for(conv_id, user.user_id)
    members = get_store().select("conversation_members", {"conversation_id": conv_id})
    me = next((m for m in members if m["user_id"] == user.user_id), {})
    mine = get_store().get("conversations_by_user", {"user_id": user.user_id, "conversation_id": conv_id}) or {}
    return {**jsonable(c), "other_user_id": mine.get("other_user_id") and str(mine["other_user_id"]),
            "other_name": mine.get("other_name"), "contact_shared_by_me": bool(me.get("contact_shared")),
            "contacts_visible": _contacts_allowed(conv_id), "closed": c.get("closed_at") is not None}


@app.get("/conversations/{conv_id}/messages")
def list_messages(conv_id: uuid.UUID, before: uuid.UUID | None = None, limit: int = Query(50, le=100),
                  user: CurrentUser = Depends(current_user)):
    c = _conv_for(conv_id, user.user_id)
    s = get_store()
    oldest = _bucket(c["created_at"])
    bucket = _bucket(now())
    if before:
        before_t = dt.datetime.fromtimestamp((before.time - 0x01B21DD213814000) / 1e7, dt.timezone.utc)
        bucket = _bucket(before_t)
    out: list[dict] = []
    while len(out) < limit and bucket >= oldest:
        ranges = [("message_id", "<", before)] if before and bucket == _bucket(
            dt.datetime.fromtimestamp((before.time - 0x01B21DD213814000) / 1e7, dt.timezone.utc)) else None
        rows = s.select("messages", {"conversation_id": conv_id, "bucket": bucket}, ranges=ranges, limit=limit - len(out))
        out.extend(rows)
        bucket = _prev_bucket(bucket)
    return [_msg_out(m) for m in out if not m.get("deleted")]


class MessageIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


def _post_message(conv_id: uuid.UUID, user: CurrentUser, text: str) -> dict:
    c = _conv_for(conv_id, user.user_id)
    if c.get("closed_at"):
        raise HTTPException(410, "This chat is closed")
    if c.get("app") == "companion" and user.role == "seeker" and not _booking_chat_free(c):
        sess = _active_session(conv_id)
        if not sess:
            rate = internal.get(settings.payment_url, f"/internal/wallet/rate/{_other(c, user.user_id)}")["rate_paise"]
            raise HTTPException(402, f"Start a paid chat to send messages (₹{rate / 100:,.0f} a minute from your wallet).")
    sess = _active_session(conv_id) if c.get("app") == "companion" else None
    if sess:
        get_store().update("chat_sessions", {"session_id": sess["session_id"]}, {"last_activity_at": now()})
    others = [m for m in c["member_ids"] if m != user.user_id]
    blocked = set(internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"])
    if any(str(o) in blocked for o in others):
        raise HTTPException(403, "You can't message this person")
    flagged = False
    if not _contacts_allowed(conv_id):
        text, flagged = mask_contacts(text)
    s, mid, t = get_store(), time_id(), now()
    msg = {"conversation_id": conv_id, "bucket": _bucket(t), "message_id": mid, "sender_id": user.user_id,
           "body": text, "flagged": flagged, "deleted": False}
    s.insert("messages", msg)
    preview = text[:80]
    for uid in c["member_ids"]:
        row = s.get("conversations_by_user", {"user_id": uid, "conversation_id": conv_id}) or {}
        unread = 0 if uid == user.user_id else (row.get("unread_count") or 0) + 1
        s.update("conversations_by_user", {"user_id": uid, "conversation_id": conv_id},
                 {"last_message_at": t, "preview": preview, "unread_count": unread})
    out = _msg_out(msg)
    for uid in c["member_ids"]:
        hub.send_from_thread(str(uid), {"type": "message", "conversation_id": str(conv_id), "message": out})
    out["contacts_hidden"] = flagged
    return out


# ---------------- paid chat (companion app) ----------------
# Like AstroTalk: a companion switches "Online for chat" on. She shows as online only while that switch is on AND
# she has the app open (a live connection); "busy" while she has a paid chat or a request waiting.
# The person sends a chat request (needs money for at least one minute). She has REQUEST_SECONDS to accept;
# nothing is charged until she does. On accept the first minute is paid, then the server takes one minute at a
# time from the wallet (a background loop). The chat ends when the wallet runs out, after IDLE_MINUTES without
# messages, or when either person has been gone for AWAY_SECONDS. If the companion leaves, the minute in
# progress is given back. MISS_LIMIT missed requests in a row switch her offline. Booking chats are free.

log = logging.getLogger("chat")
IDLE_MINUTES = 5
REQUEST_SECONDS = 60
AWAY_SECONDS = 30
MISS_LIMIT = 3
_away: dict[str, dt.datetime] = {}   # session or user id -> when they went away (one chat process, see Hub)


def is_connected(user_id) -> bool:
    """Has the app open right now (tests replace this)."""
    return hub.online(str(user_id))


def _avail(user_id) -> dict:
    return get_store().get("chat_availability", {"user_id": user_id}) or {}


def _busy_companions() -> set[str]:
    s, out = get_store(), set()
    for a in s.scan("chat_sessions_active", limit=100000):
        sess = s.get("chat_sessions", {"session_id": a["session_id"]})
        if sess and sess["status"] in ("requested", "active"):
            out.add(str(sess["companion_id"]))
    return out


def switch_on(user_id) -> bool:
    """The Online switch. Not set yet: on for people who book, off for companions (they choose when to take chats)."""
    a = _avail(user_id)
    if a:
        return bool(a.get("online"))
    u = get_store().get("users", {"user_id": user_id}) or {}
    return bool(u) and u.get("role") != "companion"


def status_of(user_id, busy: set[str] | None = None) -> str:
    """'online' | 'busy' | 'offline'. Online = switch on and the app open; busy = companion in a paid chat."""
    if not switch_on(user_id) or not is_connected(user_id):
        return "offline"
    return "busy" if str(user_id) in (busy if busy is not None else _busy_companions()) else "online"
FREE_BOOKING_STATUSES = ("accepted", "paid", "in_progress", "disputed")


def _other(c: dict, me) -> uuid.UUID:
    return next(m for m in c["member_ids"] if m != me)


def _booking_chat_free(c: dict) -> bool:
    if not c.get("booking_id"):
        return False
    b = internal.get(settings.booking_url, f"/internal/bookings/{c['booking_id']}", ok_404=True)
    return bool(b and b.get("status") in FREE_BOOKING_STATUSES)


def _current_session(conv_id) -> dict | None:
    """The waiting request or the running paid chat in this conversation."""
    s = get_store()
    a = s.get("chat_sessions_active", {"conversation_id": conv_id})
    if not a:
        return None
    sess = s.get("chat_sessions", {"session_id": a["session_id"]})
    return sess if sess and sess["status"] in ("requested", "active") else None


def _active_session(conv_id) -> dict | None:
    sess = _current_session(conv_id)
    return sess if sess and sess["status"] == "active" else None


def _paid_until(sess: dict) -> dt.datetime:
    return sess["started_at"] + dt.timedelta(minutes=sess["minutes_billed"] or 0)


def _session_view(conv_id, c: dict, user: CurrentUser) -> dict:
    companion = c["member_ids"] and _other(c, user.user_id) if user.role == "seeker" else user.user_id
    cur = _current_session(conv_id)
    sess = cur if cur and cur["status"] == "active" else None
    rate = cur["rate_paise"] if cur else internal.get(settings.payment_url, f"/internal/wallet/rate/{companion}")["rate_paise"]
    out = {"paid_chat": c.get("app") == "companion", "free": _booking_chat_free(c), "rate_paise": rate, "active": bool(sess),
           "server_time": now().isoformat(), "companion_status": status_of(companion),
           "state": cur["status"] if cur else "none"}
    if cur and cur["status"] == "requested":
        out.update({"session_id": str(cur["session_id"]),
                    "request_expires_at": (cur["requested_at"] + dt.timedelta(seconds=REQUEST_SECONDS)).isoformat()})
    if user.role == "companion":
        out["my_status"] = status_of(user.user_id)
    if sess:
        out.update({"session_id": str(sess["session_id"]), "started_at": sess["started_at"].isoformat(),
                    "minutes_billed": sess["minutes_billed"], "paid_until": _paid_until(sess).isoformat()})
    if user.role == "seeker":
        w = internal.get(settings.payment_url, f"/internal/wallet/{user.user_id}")
        out["available_paise"] = w["available_paise"]
        out["minutes_left"] = w["available_paise"] // rate if rate else 0
    return out


def _name(user_id) -> str:
    p = get_store().get("profiles", {"user_id": user_id}) or {}
    return p.get("display_name") or "Someone"


def _end_session(sess: dict, reason: str) -> bool:
    """Ends a request or a running chat once (safe to call twice). Logs it and tells both people."""
    s = get_store()
    if not s.update("chat_sessions", {"session_id": sess["session_id"]},
                    {"status": "ended", "ended_at": now(), "end_reason": reason}, if_={"status": sess["status"]}):
        return False
    s.delete("chat_sessions_active", {"conversation_id": sess["conversation_id"]}, if_={"session_id": sess["session_id"]})
    for k in ("companion", "seeker"):
        _away.pop(f"{k}:{sess['session_id']}", None)
    log.info("paid chat %s ended: %s (was %s, %s minutes)", sess["session_id"], reason, sess["status"], sess.get("minutes_billed") or 0)
    conv = str(sess["conversation_id"])
    refund = 0
    if reason == "companion_left" and sess["status"] == "active" and (sess.get("minutes_billed") or 0) > 0:
        refund = sess["rate_paise"]   # the minute she walked out of comes back
        try:
            internal.post(settings.payment_url, "/internal/wallet/chat-refund", {
                "seeker_id": str(sess["seeker_id"]), "companion_id": str(sess["companion_id"]), "amount_paise": refund,
                "ref": f"chat:{sess['session_id']}", "note": "Companion left the chat: minute refunded"})
            s.update("chat_sessions", {"session_id": sess["session_id"]}, {"refunded_paise": refund})
        except HTTPException:
            log.exception("could not refund the chat minute for %s", sess["session_id"])
            refund = 0
    ev = {"type": "session", "conversation_id": conv, "active": False, "state": "none", "reason": reason, "refunded_paise": refund}
    for uid in (sess["seeker_id"], sess["companion_id"]):
        hub.send_from_thread(str(uid), ev)
    seeker_name, comp_name = _name(sess["seeker_id"]), _name(sess["companion_id"])
    to_seeker = {"balance": "chat_ended_balance", "declined": "chat_declined", "missed": "chat_missed",
                 "companion_left": "chat_ended_left"}.get(reason)
    if to_seeker:
        notify(NotifyIn(user_id=sess["seeker_id"], kind=to_seeker,
                        payload={"conversation_id": conv, "name": comp_name, "amount_paise": refund}))
    if reason == "missed":
        notify(NotifyIn(user_id=sess["companion_id"], kind="chat_missed_companion", payload={"conversation_id": conv, "name": seeker_name}))
    if reason in ("missed", "declined", "cancelled"):
        hub.send_from_thread(str(sess["companion_id"]), {"type": "chat_request_closed", "conversation_id": conv, "reason": reason})
    return True


@app.get("/conversations/{conv_id}/session")
def session_state(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    c = _conv_for(conv_id, user.user_id)
    if c.get("app") != "companion":
        return {"paid_chat": False}
    return _session_view(conv_id, c, user)


@app.post("/conversations/{conv_id}/session/start")
def start_session(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    """The person asks for a paid chat. Nothing is charged until the companion accepts."""
    features.require("paid_chat")
    c = _conv_for(conv_id, user.user_id)
    if c.get("app") != "companion" or user.role != "seeker":
        raise HTTPException(403, "Only the person booking can start a paid chat")
    if c.get("closed_at"):
        raise HTTPException(410, "This chat is closed")
    if _current_session(conv_id):
        return _session_view(conv_id, c, user)
    companion = _other(c, user.user_id)
    name = _name(companion)
    status = status_of(companion)
    if status == "offline":
        raise HTTPException(409, f"{name} is offline right now. Try again when she is online.")
    if status == "busy":
        raise HTTPException(409, f"{name} is busy in another chat. Please try again in a few minutes.")
    rate = internal.get(settings.payment_url, f"/internal/wallet/rate/{companion}")["rate_paise"]
    w = internal.get(settings.payment_url, f"/internal/wallet/{user.user_id}")
    if w["available_paise"] < rate:
        short = rate - w["available_paise"]
        raise HTTPException(402, f"Your wallet needs at least one minute (₹{rate / 100:,.0f}). "
                                 f"Please recharge at least ₹{short / 100:,.0f}.")
    s, sid, t = get_store(), new_id(), now()
    s.insert("chat_sessions", {"session_id": sid, "conversation_id": conv_id, "seeker_id": user.user_id, "companion_id": companion,
                               "rate_paise": rate, "requested_at": t, "minutes_billed": 0, "last_activity_at": t, "status": "requested"})
    if not s.insert("chat_sessions_active", {"conversation_id": conv_id, "session_id": sid}, if_not_exists=True):
        s.delete("chat_sessions", {"session_id": sid})   # a second click: the first one is already waiting
        return _session_view(conv_id, c, user)
    log.info("paid chat %s requested by %s for %s at %s/min", sid, user.user_id, companion, rate)
    req = {"type": "chat_request", "conversation_id": str(conv_id), "session_id": str(sid), "from_name": _name(user.user_id),
           "rate_paise": rate, "expires_at": (t + dt.timedelta(seconds=REQUEST_SECONDS)).isoformat(), "server_time": t.isoformat()}
    hub.send_from_thread(str(companion), req)
    s.insert("notifications_by_user", {"user_id": companion, "notification_id": time_id(), "kind": "chat_request",
                                       "payload": json.dumps({"conversation_id": str(conv_id), "name": req["from_name"]}), "read": False})
    return _session_view(conv_id, c, user)


@app.get("/chat/requests")
def pending_requests(user: CurrentUser = Depends(current_user)):
    """Requests waiting for this companion (the pop-up loads these when the app opens)."""
    if user.role != "companion":
        return []
    s, out = get_store(), []
    for a in s.scan("chat_sessions_active", limit=100000):
        sess = s.get("chat_sessions", {"session_id": a["session_id"]})
        if sess and sess["status"] == "requested" and sess["companion_id"] == user.user_id:
            out.append({"conversation_id": str(sess["conversation_id"]), "session_id": str(sess["session_id"]),
                        "from_name": _name(sess["seeker_id"]), "rate_paise": sess["rate_paise"], "server_time": now().isoformat(),
                        "expires_at": (sess["requested_at"] + dt.timedelta(seconds=REQUEST_SECONDS)).isoformat()})
    return out


def _request_for_companion(conv_id, user: CurrentUser) -> tuple[dict, dict]:
    c = _conv_for(conv_id, user.user_id)
    if user.role != "companion":
        raise HTTPException(403, "Only the companion can answer a chat request")
    sess = _current_session(conv_id)
    if not sess or sess["status"] != "requested" or sess["companion_id"] != user.user_id:
        raise HTTPException(410, "This chat request has ended")
    return c, sess


@app.post("/conversations/{conv_id}/session/accept")
def accept_session(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    """She accepts: the meter starts and the first minute is paid."""
    c, sess = _request_for_companion(conv_id, user)
    s, t = get_store(), now()
    if not s.update("chat_sessions", {"session_id": sess["session_id"]},
                    {"status": "active", "started_at": t, "last_activity_at": t}, if_={"status": "requested"}):
        raise HTTPException(410, "This chat request has ended")
    sess.update(status="active", started_at=t, last_activity_at=t)
    try:
        internal.post(settings.payment_url, "/internal/wallet/chat-minute", {
            "seeker_id": str(sess["seeker_id"]), "companion_id": str(user.user_id), "amount_paise": sess["rate_paise"],
            "ref": f"chat:{sess['session_id']}", "note": "Chat minute 1"})
    except HTTPException as e:
        if e.status_code == 402:
            sess["minutes_billed"] = 0
            _end_session(sess, "balance")
            raise HTTPException(409, "Their wallet ran out before the chat could start. Nothing was charged.")
        raise
    s.update("chat_sessions", {"session_id": sess["session_id"]}, {"minutes_billed": 1})
    s.update("chat_availability", {"user_id": user.user_id}, {"missed": 0, "updated_at": t})
    log.info("paid chat %s accepted", sess["session_id"])
    ev = {"type": "session", "conversation_id": str(conv_id), "active": True, "state": "active"}
    for uid in (sess["seeker_id"], user.user_id):
        hub.send_from_thread(str(uid), ev)
    hub.send_from_thread(str(user.user_id), {"type": "chat_request_closed", "conversation_id": str(conv_id), "reason": "accepted"})
    return _session_view(conv_id, c, user)


@app.post("/conversations/{conv_id}/session/decline")
def decline_session(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    c, sess = _request_for_companion(conv_id, user)
    _end_session(sess, "declined")
    return _session_view(conv_id, c, user)


@app.post("/conversations/{conv_id}/session/end")
def end_session(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    """Ends the running chat, or withdraws a request that is still waiting."""
    c = _conv_for(conv_id, user.user_id)
    sess = _current_session(conv_id)
    if sess:
        _end_session(sess, "cancelled" if sess["status"] == "requested" else "ended")
    return _session_view(conv_id, c, user) if c.get("app") == "companion" else {"paid_chat": False}


# ---------------- online for chat ----------------

class AvailabilityIn(BaseModel):
    online: bool


@app.get("/chat/availability")
def my_availability(user: CurrentUser = Depends(current_user)):
    a = _avail(user.user_id)
    return {"online": switch_on(user.user_id), "connected": is_connected(user.user_id), "status": status_of(user.user_id),
            "missed": a.get("missed") or 0, "miss_limit": MISS_LIMIT, "request_seconds": REQUEST_SECONDS}


@app.put("/chat/availability")
def set_availability(body: AvailabilityIn, user: CurrentUser = Depends(current_user)):
    if user.app != "companion":
        raise HTTPException(404, "Not available")
    s, t = get_store(), now()
    if not s.update("chat_availability", {"user_id": user.user_id}, {"online": body.online, "missed": 0, "updated_at": t}):
        s.insert("chat_availability", {"user_id": user.user_id, "online": body.online, "missed": 0, "updated_at": t})
    log.info("%s %s is now %s", user.role, user.user_id, "online" if body.online else "offline")
    return my_availability(user)


class PresenceIn(BaseModel):
    user_ids: list[uuid.UUID] = Field(max_length=600)


@app.post("/chat/presence")
def presence(body: PresenceIn):
    """Live status for lists and profiles (public: shows only online / busy / offline). Helpers and customers only:
    whether a member of the dating website is online is for their matches (GET /conversations)."""
    busy, s = _busy_companions(), get_store()
    here = {u for u in body.user_ids if is_connected(u)}
    here = {u for u in here if (s.get("users", {"user_id": u}) or {}).get("app") == "companion"}
    return {"statuses": {str(u): status_of(u, busy) if u in here else "offline" for u in body.user_ids}}


def _miss(sess: dict) -> None:
    """A request ran out without an answer: count it; MISS_LIMIT in a row switch her offline."""
    s = get_store()
    a = _avail(sess["companion_id"])
    missed = (a.get("missed") or 0) + 1
    off = missed >= MISS_LIMIT and a.get("online")
    s.update("chat_availability", {"user_id": sess["companion_id"]},
             {"missed": 0 if off else missed, **({"online": False} if off else {}), "updated_at": now()})
    if off:
        log.info("companion %s set offline after %d missed chat requests", sess["companion_id"], missed)
        notify(NotifyIn(user_id=sess["companion_id"], kind="chat_auto_offline", payload={"missed": missed}))
        hub.send_from_thread(str(sess["companion_id"]), {"type": "availability", "online": False})


def _gone_for(key: str, t: dt.datetime) -> bool:
    """True once this person has been away for AWAY_SECONDS (first call starts the clock)."""
    since = _away.setdefault(key, t)
    return t - since >= dt.timedelta(seconds=AWAY_SECONDS)


def bill_sessions_once() -> int:
    """Every few seconds: ends unanswered requests, ends chats someone left, takes the next minute where due."""
    s, t, n = get_store(), now(), 0
    for a in s.scan("chat_sessions_active", limit=100000):
        sess = s.get("chat_sessions", {"session_id": a["session_id"]})
        if not sess or sess["status"] not in ("requested", "active"):
            s.delete("chat_sessions_active", {"conversation_id": a["conversation_id"]})
            continue
        if sess["status"] == "requested":
            if is_connected(sess["seeker_id"]):
                _away.pop(f"seeker:{sess['session_id']}", None)
            gone = not is_connected(sess["seeker_id"]) and _gone_for(f"seeker:{sess['session_id']}", t)
            if gone:
                _end_session(sess, "cancelled")
            elif t - sess["requested_at"] > dt.timedelta(seconds=REQUEST_SECONDS):
                if _end_session(sess, "missed"):
                    _miss(sess)
            continue
        sid = str(sess["session_id"])
        here_c, here_s = is_connected(sess["companion_id"]), is_connected(sess["seeker_id"])
        if not here_c and _gone_for(f"companion:{sid}", t):
            _end_session(sess, "companion_left")
            continue
        if not here_s and _gone_for(f"seeker:{sid}", t):
            _end_session(sess, "seeker_left")
            continue
        if here_c:
            _away.pop(f"companion:{sid}", None)
        if here_s:
            _away.pop(f"seeker:{sid}", None)
        if t - (sess["last_activity_at"] or sess["started_at"]) > dt.timedelta(minutes=IDLE_MINUTES):
            _end_session(sess, "idle")
            continue
        if t < _paid_until(sess) or not (here_c and here_s):   # no new minute while someone is away
            continue
        minute = (sess["minutes_billed"] or 0) + 1
        try:
            left = internal.post(settings.payment_url, "/internal/wallet/chat-minute", {
                "seeker_id": str(sess["seeker_id"]), "companion_id": str(sess["companion_id"]),
                "amount_paise": sess["rate_paise"], "ref": f"chat:{sess['session_id']}", "note": f"Chat minute {minute}"})
        except HTTPException as e:
            if e.status_code == 402:
                _end_session(sess, "balance")
            continue
        s.update("chat_sessions", {"session_id": sess["session_id"]}, {"minutes_billed": minute})
        n += 1
        ev = {"type": "session", "conversation_id": str(sess["conversation_id"]), "active": True, "minutes_billed": minute,
              "available_paise": left["available_paise"]}
        hub.send_from_thread(str(sess["seeker_id"]), ev)
        if left["available_paise"] < sess["rate_paise"]:   # this is the last paid minute
            notify(NotifyIn(user_id=sess["seeker_id"], kind="low_balance",
                            payload={"conversation_id": str(sess["conversation_id"])}))
    return n


@app.on_event("startup")
async def _billing_loop():
    if os.environ.get("CHAT_BILLING_LOOP", "1") == "0":   # tests call bill_sessions_once themselves
        return

    async def run():
        while True:
            await asyncio.sleep(5)
            try:
                from common import sites
                await asyncio.to_thread(sites.each, bill_sessions_once)   # every website's database
            except Exception:
                logging.getLogger("chat").exception("chat billing failed")
    asyncio.get_running_loop().create_task(run())


class DirectIn(BaseModel):
    user_id: uuid.UUID


def pair_ref(a, b) -> uuid.UUID:
    """Companion app: one chat per seeker-companion pair, used for messages before and during bookings."""
    a, b = sorted((str(a), str(b)))
    return uuid.uuid5(uuid.NAMESPACE_URL, f"direct:{a}:{b}")


class BookingConvIn(BaseModel):
    booking_id: uuid.UUID
    members: list[Member]


@app.post("/internal/conversations/booking", dependencies=[Depends(require_internal)])
def booking_conversation(body: BookingConvIn):
    """A booking reuses the pair's chat (or starts it), so the two people always have one chat."""
    if len(body.members) != 2:
        raise HTTPException(400, "Two members needed")
    s = get_store()
    ref = pair_ref(body.members[0].user_id, body.members[1].user_id)
    made = create_conversation(ConvIn(app="companion", kind="booking", ref_id=ref, members=body.members))
    cid = uuid.UUID(made["conversation_id"])
    for _ in range(30):  # a "Message" click may be creating this chat right now
        if s.get("conversations", {"conversation_id": cid}):
            break
        time.sleep(0.1)
    else:
        raise HTTPException(409, "Please try again")
    s.update("conversations", {"conversation_id": cid}, {"kind": "booking", "booking_id": body.booking_id})
    s.insert("conversations_by_ref", {"ref_id": body.booking_id, "conversation_id": cid}, if_not_exists=True)
    return {"conversation_id": str(cid), "created": made["created"]}


@app.post("/conversations/direct")
def start_direct(body: DirectIn, user: CurrentUser = Depends(current_user)):
    """Companion app: open the chat with a companion. Free to open (sign-up is free, no plan needed); talking is
    paid per minute from the wallet at the companion's own rate, see /conversations/{id}/session."""
    if user.app != "companion" or user.role != "seeker":
        raise HTTPException(403, "Only people booking companions can start a chat")
    features.require("paid_chat")
    s = get_store()
    target = s.get("users", {"user_id": body.user_id})
    if not target or target.get("app") != "companion" or target.get("role") != "companion" or target.get("status") != "active":
        raise HTTPException(404, "Companion not found")
    if str(body.user_id) in internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"]:
        raise HTTPException(404, "Companion not found")
    ref = pair_ref(user.user_id, body.user_id)
    # Claim the pair first, so two clicks at once can never both spend credits.
    cid = new_id()
    if not s.insert("conversations_by_ref", {"ref_id": ref, "conversation_id": cid}, if_not_exists=True):
        for _ in range(30):  # the other request may still be creating it (or may give up: no credits)
            found = s.get("conversations_by_ref", {"ref_id": ref})
            if not found:
                break
            if s.get("conversations", {"conversation_id": found["conversation_id"]}):
                return {"conversation_id": str(found["conversation_id"]), "created": False, "spent": 0}
            time.sleep(0.1)
        raise HTTPException(409, "Please try again")
    names = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(user.user_id), str(body.user_id)]})
    made = create_conversation(ConvIn(app="companion", kind="direct", ref_id=ref, members=[
        Member(user_id=user.user_id, name=names.get(str(user.user_id), {}).get("display_name", "")),
        Member(user_id=body.user_id, name=names.get(str(body.user_id), {}).get("display_name", ""))]), claimed_id=cid)
    return {**made, "spent": 0}


@app.post("/conversations/{conv_id}/messages")
def send_message(conv_id: uuid.UUID, body: MessageIn, user: CurrentUser = Depends(current_user)):
    return _post_message(conv_id, user, body.body.strip())


@app.post("/conversations/{conv_id}/read")
def mark_read(conv_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    _conv_for(conv_id, user.user_id)
    get_store().update("conversations_by_user", {"user_id": user.user_id, "conversation_id": conv_id}, {"unread_count": 0})
    return {"ok": True}


class ShareIn(BaseModel):
    share: bool


@app.post("/conversations/{conv_id}/share-contact")
def share_contact(conv_id: uuid.UUID, body: ShareIn, user: CurrentUser = Depends(current_user)):
    """Phone numbers and handles stay hidden until both people choose to share them."""
    _conv_for(conv_id, user.user_id)
    get_store().update("conversation_members", {"conversation_id": conv_id, "user_id": user.user_id},
                       {"contact_shared": body.share})
    return {"contacts_visible": _contacts_allowed(conv_id)}


@app.get("/notifications")
def notifications(user: CurrentUser = Depends(current_user)):
    rows = get_store().select("notifications_by_user", {"user_id": user.user_id}, limit=50)
    return [{**jsonable(r), "payload": json.loads(r["payload"] or "{}"),
             "created_at": dt.datetime.fromtimestamp((r["notification_id"].time - 0x01B21DD213814000) / 1e7, dt.timezone.utc).isoformat()}
            for r in rows]


@app.post("/notifications/read")
def notifications_read(user: CurrentUser = Depends(current_user)):
    s = get_store()
    for r in s.select("notifications_by_user", {"user_id": user.user_id}, limit=200):
        if not r["read"]:
            s.update("notifications_by_user", {"user_id": user.user_id, "notification_id": r["notification_id"]}, {"read": True})
    return {"ok": True}


class PhoneIn(BaseModel):
    platform: Literal["web", "android"]
    token: str = Field("", max_length=1000)      # the app
    endpoint: str = Field("", max_length=1000)   # a browser
    p256dh: str = Field("", max_length=120)
    auth: str = Field("", max_length=40)
    lang: Literal["en", "hi"] = "en"

    def text(self) -> str:
        try:
            token = self.token.strip() if self.platform == "android" else push.web_token(self.endpoint, self.p256dh, self.auth)
        except ValueError:
            raise HTTPException(400, "This browser can't get alerts")
        if not token:
            raise HTTPException(400, "The phone sent no address for alerts")
        return token


@app.get("/notifications/phones")
def alerts_info(user: CurrentUser = Depends(current_user)):
    return {"key": push.public_key(), "android": bool(push.fcm_account())}


@app.post("/notifications/phones")
def alerts_on(body: PhoneIn, user: CurrentUser = Depends(current_user)):
    """This phone gets an alert when a request comes for this person."""
    push.add_device(user.user_id, body.platform, body.text(), body.lang)
    return {"ok": True}


@app.post("/notifications/phones/remove")
def alerts_off(body: PhoneIn, user: CurrentUser = Depends(current_user)):
    push.remove_device(user.user_id, body.text())
    return {"ok": True}


@app.post("/notifications/phones/test")
def alerts_test(user: CurrentUser = Depends(current_user)):
    """An alert to all my phones in a few seconds: time to lock the phone and hear it."""
    return {"phones": push.alert(user.user_id, push.TEST, {}, after=now() + dt.timedelta(seconds=6))}


@app.get("/config/ice")
def ice_servers(user: CurrentUser = Depends(current_user)):
    servers = [{"urls": settings.stun_urls}] if settings.stun_urls else []
    if settings.turn_url:
        servers.append({"urls": [settings.turn_url], "username": settings.turn_username,
                        "credential": settings.turn_password})
    return {"iceServers": servers}


# ---------------- WebSocket: live messages, typing, call signalling ----------------

CALL_EVENTS = {"call.offer", "call.answer", "call.ice", "call.end", "call.decline"}


async def _call_allowed(conv: dict) -> bool:
    if conv["kind"] != "match":
        return False  # video calls are a dating-app feature
    res = await run_in_threadpool(internal.get, settings.match_url, f"/internal/matches/{conv['ref_id']}/video-allowed")
    return bool(res and res.get("allowed"))


def _same_origin(ws: WebSocket) -> bool:
    """Only our own pages may open a socket with the sign-in cookie (stops other sites hijacking it)."""
    origin = ws.headers.get("origin")
    if not origin:
        return True  # non-browser client using a bearer header
    host = ws.headers.get("x-forwarded-host") or ws.headers.get("host") or ""
    return origin.split("://", 1)[-1] == host or origin in settings.cors_origins


@app.post("/chat/ws-ticket")
def ws_ticket(user: CurrentUser = Depends(current_user)):
    """Where to open the live-chat socket. On one address (local, Docker) that's /ws with the sign-in cookie;
    with the website on Netlify the socket goes straight to the backend with this one-minute ticket."""
    return {"url": settings.ws_public_url or None, "ticket": make_ws_ticket(user) if settings.ws_public_url else None}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket, ticket: str | None = Query(None)):
    auth = ws.headers.get("authorization", "")
    token = auth[7:] if auth.lower().startswith("bearer ") else ws.cookies.get(ACCESS_COOKIE)
    if not (token or ticket) or not _same_origin(ws):
        await ws.close(code=4401)
        return
    try:
        # which website (database): the address for a cookie sign-in, the signed ticket for a direct socket
        from common import request_context as rc, sites
        from common.security import _same_site, decode
        rc.site.set(sites.site_for_host(ws.headers.get("host", "")) if token else (decode(ticket, "ws").get("site") or "main"))
        user = _same_site(user_from_token(token)) if token else user_from_ws_ticket(ticket)
    except HTTPException:
        await ws.close(code=4401)
        return
    if not user.admin and await run_in_threadpool(security._blocked, user.user_id):
        await ws.close(code=4403)
        return
    await ws.accept()
    uid = str(user.user_id)
    hub.conns[uid].add(ws)
    try:
        while True:
            raw = await ws.receive_text()
            try:
                ev = json.loads(raw)
                conv_id = uuid.UUID(ev["conversation_id"])
            except Exception:
                await ws.send_text(json.dumps({"type": "error", "detail": "Bad event"}))
                continue
            etype = ev.get("type")
            if not user.admin and await run_in_threadpool(security._blocked, user.user_id):   # suspended or banned meanwhile
                with contextlib.suppress(RuntimeError):   # closed already by kick
                    await ws.close(code=4403)
                break
            try:
                conv = await run_in_threadpool(_conv_for, conv_id, user.user_id)
            except HTTPException:
                await ws.send_text(json.dumps({"type": "error", "detail": "Chat not found"}))
                continue
            if etype == "message":
                try:
                    await run_in_threadpool(_post_message, conv_id, user, str(ev.get("body", ""))[:2000])
                except HTTPException as e:
                    await ws.send_text(json.dumps({"type": "error", "detail": e.detail}))
                continue
            if conv.get("closed_at") and etype not in ("call.end", "call.decline"):   # unmatched or blocked
                await ws.send_text(json.dumps({"type": "error", "conversation_id": str(conv_id), "detail": "This chat is closed"}))
                continue
            if etype in CALL_EVENTS:
                if etype == "call.offer" and not await _call_allowed(conv):
                    await ws.send_text(json.dumps({"type": "error", "conversation_id": str(conv_id),
                                                   "detail": "Video calls need both people to turn them on"}))
                    continue
            elif etype != "typing":
                continue
            for other in conv["member_ids"]:
                if str(other) != uid:
                    await hub.send(str(other), {"type": etype, "conversation_id": str(conv_id), "from": uid,
                                                "data": ev.get("data")})
    except WebSocketDisconnect:
        pass
    finally:
        hub.conns[uid].discard(ws)
