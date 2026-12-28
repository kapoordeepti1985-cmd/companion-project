"""Match service (dating app): discovery feed, swipes, likes, matches, video-call consent. Port 8003."""
from __future__ import annotations

import datetime as dt
import uuid

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from common import internal
from common.config import settings
from common.security import CurrentUser, current_user, require_internal
from common.store import get_store
from common.web import create_app, jsonable, new_id, now

app = create_app("match-service")
DAILY_LIKES = 100          # free daily like limit (raise or remove as you like)
DAILY_SUPERLIKES = 1


def _dating(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.app != "dating":
        raise HTTPException(403, "Dating app only")
    return user


def _pair(a: uuid.UUID, b: uuid.UUID):
    return (a, b) if str(a) < str(b) else (b, a)


DEFAULT_PREFS = {"min_age": 18, "max_age": 100, "max_km": 25, "genders": set(), "activity_slugs": set(), "incognito": False}
AGE_SPREAD = 15   # until someone picks an age range, they see people up to this many years younger or older
SELFIE_FIRST = "Finish the selfie check on your profile first. Everyone here does it, so you know people are real."


class PrefsIn(BaseModel):
    min_age: int = Field(18, ge=18, le=100)
    max_age: int = Field(100, ge=18, le=100)
    max_km: int = Field(25, ge=1, le=200)
    genders: list[str] = []
    activity_slugs: list[str] = []
    incognito: bool = False


def _profile(user_id) -> dict:
    return internal.get(settings.profile_url, f"/internal/profiles/{user_id}")


def _prefs(user_id, age: int | None = None) -> dict:
    p = get_store().get("discovery_prefs", {"user_id": user_id})
    default = dict(DEFAULT_PREFS)
    if age:
        default["min_age"], default["max_age"] = max(18, age - AGE_SPREAD), max(18, min(100, age + AGE_SPREAD))
    return {**default, **{k: v for k, v in (p or {}).items() if v is not None}}


@app.get("/discovery/prefs")
def get_prefs(user: CurrentUser = Depends(_dating)):
    return jsonable(_prefs(user.user_id, _profile(user.user_id)["age"]), drop=("user_id",))


@app.put("/discovery/prefs")
def put_prefs(body: PrefsIn, user: CurrentUser = Depends(_dating)):
    if body.min_age > body.max_age:
        raise HTTPException(400, "Minimum age is above maximum age")
    get_store().insert("discovery_prefs", {
        "user_id": user.user_id, "min_age": body.min_age, "max_age": body.max_age, "max_km": body.max_km,
        "genders": {g.lower() for g in body.genders}, "activity_slugs": set(body.activity_slugs),
        "incognito": body.incognito,
    })
    return get_prefs(user)


def _today_counts(user_id) -> tuple[int, int]:
    since = now() - dt.timedelta(hours=24)
    rows = get_store().select("swipes_by_swiper", {"swiper_id": user_id})
    likes = sum(1 for r in rows if r["created_at"] >= since and r["direction"] == "like")
    supers = sum(1 for r in rows if r["created_at"] >= since and r["direction"] == "superlike")
    return likes, supers


@app.get("/discovery/feed")
def feed(limit: int = 20, activity: str | None = None, user: CurrentUser = Depends(_dating)):
    me = _profile(user.user_id)
    if me.get("lat") is None:
        raise HTTPException(409, "Set your city or location on your profile first")
    prefs = _prefs(user.user_id, me["age"])
    s = get_store()
    seen = {r["swiped_id"] for r in s.select("swipes_by_swiper", {"swiper_id": user.user_id})}
    blocked = set(internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"])
    cands = internal.get(settings.profile_url, "/internal/nearby",
                         params={"app_name": "dating", "lat": me["lat"], "lon": me["lon"], "max_km": prefs["max_km"]})
    # people who already liked me come first
    liked_me = {str(r["swiper_id"]) for r in s.select("likes_received", {"swiped_id": user.user_id}, limit=500)}
    out = []
    for c in cands:
        cid = c["user_id"]
        if cid == str(user.user_id) or uuid.UUID(cid) in seen or cid in blocked:
            continue
        if c["age"] is not None and not (prefs["min_age"] <= c["age"] <= prefs["max_age"]):
            continue
        if prefs["genders"] and c["gender"] not in prefs["genders"]:
            continue
        acts = {activity} if activity else prefs["activity_slugs"]
        if acts and not (set(c["activity_slugs"]) & acts):
            continue
        cp = s.get("discovery_prefs", {"user_id": uuid.UUID(cid)})
        if cp and cp.get("incognito") and cid not in liked_me:
            continue  # incognito people are shown only to people they liked
        if not c["cover_photo"] or not c["is_verified"]:
            continue  # no approved photo or no selfie check, no card
        c["shared_activities"] = sorted(set(c["activity_slugs"]) & set(me["activity_slugs"]))
        c["liked_you"] = cid in liked_me
        c["same_goal"] = bool(me.get("relationship_goal")) and c.get("relationship_goal") == me["relationship_goal"]
        out.append(c)
    out.sort(key=lambda c: (c["user_id"] not in liked_me, not c["same_goal"], -len(c["shared_activities"]), c["km"]))
    likes, supers = _today_counts(user.user_id)
    return {"cards": out[:limit], "can_like": bool(me["is_verified"]), "likes_left": max(0, DAILY_LIKES - likes),
            "superlikes_left": max(0, DAILY_SUPERLIKES - supers)}


class SwipeIn(BaseModel):
    target_id: uuid.UUID
    direction: str  # like | pass | superlike
    note: str | None = Field(default=None, max_length=200)


@app.post("/swipes")
def swipe(body: SwipeIn, user: CurrentUser = Depends(_dating)):
    if body.direction not in ("like", "pass", "superlike"):
        raise HTTPException(400, "Direction must be like, pass or superlike")
    if body.target_id == user.user_id:
        raise HTTPException(400, "That's you")
    target = internal.get(settings.profile_url, f"/internal/profiles/{body.target_id}", ok_404=True)
    if not target or target["app"] != "dating":
        raise HTTPException(404, "Profile not found")
    if body.direction != "pass" and not _profile(user.user_id)["is_verified"]:
        raise HTTPException(403, SELFIE_FIRST)
    likes, supers = _today_counts(user.user_id)
    if body.direction == "like" and likes >= DAILY_LIKES:
        raise HTTPException(429, "You've used today's likes. More tomorrow.")
    if body.direction == "superlike" and supers >= DAILY_SUPERLIKES:
        raise HTTPException(429, "You've used today's Super Like.")
    s, t = get_store(), now()
    s.insert("swipes_by_swiper", {"swiper_id": user.user_id, "swiped_id": body.target_id,
                                  "direction": body.direction, "created_at": t})
    if body.direction == "pass":
        return {"matched": False}
    note = None
    if body.note and body.direction == "superlike":
        from common.textsafety import mask_contacts
        note = mask_contacts(body.note)[0]
    s.insert("likes_received", {"swiped_id": body.target_id, "created_at": t, "swiper_id": user.user_id,
                                "direction": body.direction, "note": note})
    theirs = s.get("swipes_by_swiper", {"swiper_id": body.target_id, "swiped_id": user.user_id})
    if not theirs or theirs["direction"] == "pass":
        try:
            internal.post(settings.chat_url, "/internal/notify",
                          {"user_id": str(body.target_id), "kind": "new_like", "payload": {}})
        except HTTPException:
            pass
        return {"matched": False}
    return _make_match(user.user_id, body.target_id)


def _make_match(a: uuid.UUID, b: uuid.UUID) -> dict:
    s = get_store()
    ua, ub = _pair(a, b)
    match_id = new_id()
    if not s.insert("matches_by_pair", {"user_a": ua, "user_b": ub, "match_id": match_id}, if_not_exists=True):
        existing = s.get("matches_by_pair", {"user_a": ua, "user_b": ub})
        match_id = existing["match_id"]
        m = s.get("matches", {"match_id": match_id})
        if m and m.get("unmatched_at"):
            return {"matched": False}
    else:
        t = now()
        s.insert("matches", {"match_id": match_id, "user_a": ua, "user_b": ub, "created_at": t})
        s.insert("matches_by_user", {"user_id": ua, "match_id": match_id, "other_user_id": ub, "created_at": t, "active": True})
        s.insert("matches_by_user", {"user_id": ub, "match_id": match_id, "other_user_id": ua, "created_at": t, "active": True})
    names = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(ua), str(ub)]})
    conv = internal.post(settings.chat_url, "/internal/conversations", {
        "app": "dating", "kind": "match", "ref_id": str(match_id),
        "members": [{"user_id": str(ua), "name": names.get(str(ua), {}).get("display_name", "")},
                    {"user_id": str(ub), "name": names.get(str(ub), {}).get("display_name", "")}],
    })
    for uid, other in ((ua, ub), (ub, ua)):
        try:
            internal.post(settings.chat_url, "/internal/notify", {
                "user_id": str(uid), "kind": "new_match",
                "payload": {"match_id": str(match_id), "conversation_id": conv["conversation_id"],
                            "name": names.get(str(other), {}).get("display_name", "")}})
        except HTTPException:
            pass
    return {"matched": True, "match_id": str(match_id), "conversation_id": conv["conversation_id"],
            "other": names.get(str(b))}


@app.get("/likes")
def likes_you(user: CurrentUser = Depends(_dating)):
    s = get_store()
    rows = s.select("likes_received", {"swiped_id": user.user_id}, limit=200)
    mine = {r["swiped_id"] for r in s.select("swipes_by_swiper", {"swiper_id": user.user_id})}
    rows = [r for r in rows if r["swiper_id"] not in mine]  # already answered
    ids = list(dict.fromkeys(str(r["swiper_id"]) for r in rows))
    blocked = set(internal.get(settings.profile_url, f"/internal/blocked/{user.user_id}")["ids"])
    profiles = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": ids}) if ids else {}
    out = []
    for r in rows:
        sid = str(r["swiper_id"])
        if sid in blocked or sid not in profiles:
            continue
        out.append({**profiles[sid], "direction": r["direction"], "note": r["note"], "liked_at": r["created_at"].isoformat()})
    return out


@app.get("/matches")
def matches(user: CurrentUser = Depends(_dating)):
    s = get_store()
    rows = [r for r in s.select("matches_by_user", {"user_id": user.user_id}) if r["active"]]
    ids = [str(r["other_user_id"]) for r in rows]
    profiles = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": ids}) if ids else {}
    out = []
    for r in sorted(rows, key=lambda r: r["created_at"], reverse=True):
        conv = internal.get(settings.chat_url, f"/internal/conversations/by-ref/{r['match_id']}", ok_404=True)
        out.append({"match_id": str(r["match_id"]), "created_at": r["created_at"].isoformat(),
                    "other": profiles.get(str(r["other_user_id"])),
                    "conversation_id": conv and conv["conversation_id"],
                    "video": _video_state(r["match_id"], user.user_id)})
    return out


def _my_match(match_id: uuid.UUID, user_id) -> dict:
    m = get_store().get("matches", {"match_id": match_id})
    if not m or user_id not in (m["user_a"], m["user_b"]):
        raise HTTPException(404, "Match not found")
    if m.get("unmatched_at"):
        raise HTTPException(410, "This match has ended")
    return m


@app.delete("/matches/{match_id}")
def unmatch(match_id: uuid.UUID, user: CurrentUser = Depends(_dating)):
    s = get_store()
    m = _my_match(match_id, user.user_id)
    s.update("matches", {"match_id": match_id}, {"unmatched_by": user.user_id, "unmatched_at": now()})
    for uid in (m["user_a"], m["user_b"]):
        s.update("matches_by_user", {"user_id": uid, "match_id": match_id}, {"active": False})
    internal.post(settings.chat_url, "/internal/conversations/close", {"ref_id": str(match_id)})
    return {"unmatched": True}


# ---------------- video calls: both people must allow them ----------------

def _video_state(match_id, user_id) -> dict:
    rows = get_store().select("video_consents", {"match_id": match_id})
    mine = next((r["allowed"] for r in rows if r["user_id"] == user_id), False)
    theirs = next((r["allowed"] for r in rows if r["user_id"] != user_id), False)
    return {"i_allow": bool(mine), "they_allow": bool(theirs), "can_call": bool(mine and theirs)}


class ConsentIn(BaseModel):
    allowed: bool


@app.put("/matches/{match_id}/video-consent")
def video_consent(match_id: uuid.UUID, body: ConsentIn, user: CurrentUser = Depends(_dating)):
    _my_match(match_id, user.user_id)
    get_store().insert("video_consents", {"match_id": match_id, "user_id": user.user_id,
                                          "allowed": body.allowed, "updated_at": now()})
    return _video_state(match_id, user.user_id)


@app.post("/matches/{match_id}/calls")
def start_call(match_id: uuid.UUID, user: CurrentUser = Depends(_dating)):
    _my_match(match_id, user.user_id)
    if not _video_state(match_id, user.user_id)["can_call"]:
        raise HTTPException(403, "Video calls need both of you to turn them on")
    call_id = new_id()
    get_store().insert("calls_by_match", {"match_id": match_id, "started_at": now(), "call_id": call_id,
                                          "started_by": user.user_id, "room_name": str(match_id)})
    return {"call_id": str(call_id)}


@app.get("/internal/matches/{match_id}/video-allowed", dependencies=[Depends(require_internal)])
def internal_video_allowed(match_id: uuid.UUID):
    m = get_store().get("matches", {"match_id": match_id})
    if not m or m.get("unmatched_at"):
        return {"allowed": False}
    rows = get_store().select("video_consents", {"match_id": match_id})
    return {"allowed": len(rows) == 2 and all(r["allowed"] for r in rows)}
