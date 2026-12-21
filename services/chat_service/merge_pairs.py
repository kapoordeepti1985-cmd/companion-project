"""One-time clean-up: merges companion-app chats so each seeker-companion pair has a single chat.

Older versions opened a new chat for every booking, next to the "Message" chat. Messages are moved into
one chat (nothing is lost) and the booking links keep working. Safe to run again.

    python -m chat_service.merge_pairs          (from the services folder)
Runs by itself when the chat service starts, except with APP_ENV=production (run it by hand there once).
"""
from __future__ import annotations

import datetime as dt
from collections import defaultdict

from common.store import get_store

from .main import _bucket, _prev_bucket, pair_ref


def _buckets(since: dt.datetime) -> list[str]:
    out, b, stop = [], _bucket(dt.datetime.now(dt.timezone.utc)), _bucket(since)
    while True:
        out.append(b)
        if b <= stop or len(out) > 120:
            return out
        b = _prev_bucket(b)


def merge_duplicate_pairs() -> int:
    s = get_store()
    groups = defaultdict(list)
    for c in s.scan("conversations", limit=1_000_000):
        members = c.get("member_ids") or set()
        if c.get("app") == "companion" and len(members) == 2:
            groups[frozenset(members)].append(c)
    merged = 0
    for members, convs in groups.items():
        ref = pair_ref(*members)
        claimed = s.get("conversations_by_ref", {"ref_id": ref})
        keep = next((c for c in convs if claimed and c["conversation_id"] == claimed["conversation_id"]), None) \
            or min(convs, key=lambda c: c["created_at"])
        kid = keep["conversation_id"]
        bookings = [c for c in convs if c.get("kind") == "booking" and c["ref_id"] != ref]
        latest_booking = keep.get("booking_id")
        for c in sorted(convs, key=lambda c: c["created_at"]):
            if c["conversation_id"] == kid:
                continue
            for b in _buckets(c["created_at"]):
                for m in s.select("messages", {"conversation_id": c["conversation_id"], "bucket": b}):
                    s.insert("messages", {**m, "conversation_id": kid})
                    s.delete("messages", {"conversation_id": c["conversation_id"], "bucket": b, "message_id": m["message_id"]})
            if c.get("kind") == "booking" and c["ref_id"] != ref:
                s.insert("conversations_by_ref", {"ref_id": c["ref_id"], "conversation_id": kid})
                latest_booking = c["ref_id"]
            for uid in members:
                old = s.get("conversations_by_user", {"user_id": uid, "conversation_id": c["conversation_id"]}) or {}
                mine = s.get("conversations_by_user", {"user_id": uid, "conversation_id": kid}) or {}
                newer = (old.get("last_message_at") or dt.datetime.min.replace(tzinfo=dt.timezone.utc)) > \
                        (mine.get("last_message_at") or dt.datetime.min.replace(tzinfo=dt.timezone.utc))
                s.update("conversations_by_user", {"user_id": uid, "conversation_id": kid}, {
                    "unread_count": (mine.get("unread_count") or 0) + (old.get("unread_count") or 0),
                    **({"last_message_at": old["last_message_at"], "preview": old.get("preview") or ""} if newer else {})})
            s.delete("conversations", {"conversation_id": c["conversation_id"]})  # its list rows go with it
            s.insert("conversations_by_ref", {"ref_id": c["conversation_id"], "conversation_id": kid})  # old links still work
            merged += 1
        s.insert("conversations_by_ref", {"ref_id": ref, "conversation_id": kid})
        if keep.get("ref_id") == ref and not bookings and keep.get("kind") != "booking":
            continue
        values = {"ref_id": ref}
        if latest_booking or keep.get("kind") == "booking":
            values.update({"kind": "booking", "booking_id": latest_booking or keep.get("ref_id")})
        s.update("conversations", {"conversation_id": kid}, values)
    return merged


if __name__ == "__main__":
    print(f"Merged {merge_duplicate_pairs()} duplicate chats")
