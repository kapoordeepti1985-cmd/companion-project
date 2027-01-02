"""Match service (dating app): discovery feed, swipes, likes, matches, video-call consent. Port 8003."""
from __future__ import annotations

import datetime as dt
import math
import uuid

from fastapi import Depends, HTTPException, Query
from pydantic import BaseModel, Field

from common import internal, sample_people
from common.config import settings
from common.security import CurrentUser, current_user, require_internal
from common.store import get_store
from common.web import create_app, jsonable, new_id, now

app = create_app("match-service")
DAILY_LIKES = 100          # free daily like limit (raise or remove as you like)
DAILY_SUPERLIKES = 1
GENDER = {"female": "woman", "male": "man"}   # older words for the same choice
NOT_FOR_MEMBERS = ("birth_year", "is_fake", "ai_simulation_enabled", "active", "lat", "lon", "geohash5")


def _dating(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.app != "dating":
        raise HTTPException(403, "Dating app only")
    return user


def _card(p: dict) -> dict:
    """A profile as other members see it."""
    return {k: v for k, v in p.items() if k not in NOT_FOR_MEMBERS}


def _blocked(user_id) -> set[str]:
    return set(internal.get(settings.profile_url, f"/internal/blocked/{user_id}")["ids"])


def _pair(a: uuid.UUID, b: uuid.UUID):
    return (a, b) if str(a) < str(b) else (b, a)


DEFAULT_PREFS = {"min_age": 18, "max_age": 100, "max_km": 25, "genders": set(), "activity_slugs": set(), "incognito": False}
AGE_SPREAD = 15   # until someone picks an age range, they see people up to this many years younger or older
SELFIE_FIRST = "Finish the selfie check on your profile first. Everyone here does it, so you know people are real."


class PrefsIn(BaseModel):
    min_age: int = Field(18, ge=18, le=100)
    max_age: int = Field(100, ge=18, le=100)
    max_km: int = Field(25, ge=1, le=200)
    genders: list[str] = Field([], max_length=10)
    activity_slugs: list[str] = Field([], max_length=100)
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
        "genders": {GENDER.get(g.lower(), g.lower()) for g in body.genders}, "activity_slugs": set(body.activity_slugs),
        "incognito": body.incognito,
    })
    return get_prefs(user)


def _today_counts(user_id) -> tuple[int, int]:
    since = now() - dt.timedelta(hours=24)
    rows = get_store().select("swipes_by_swiper", {"swiper_id": user_id})
    likes = sum(1 for r in rows if r["created_at"] >= since and r["direction"] == "like")
    supers = sum(1 for r in rows if r["created_at"] >= since and r["direction"] == "superlike")
    return likes, supers


# Everyone this person may be shown, in one question to the database. Both sides' wishes count: the age and gender I
# look for, and the age and gender they look for (someone who already liked me is always shown).
FEED_SQL = """
SELECT * FROM (
  SELECT p.user_id, p.relationship_goal, p.activity_slugs,
         EXISTS (SELECT 1 FROM swipes_by_swiper l WHERE l.swiper_id = p.user_id AND l.swiped_id = %(me)s
                 AND l.direction IN ('like', 'superlike')) AS liked_me,
         %(year)s - p.birth_year AS age, d.min_age, d.max_age, d.genders, d.incognito,
         12742 * asin(least(1, sqrt(power(sin(radians(p.lat - %(lat)s) / 2), 2)
           + cos(radians(%(lat)s)) * cos(radians(p.lat)) * power(sin(radians(p.lon - %(lon)s) / 2), 2)))) AS km
  FROM profiles p
  JOIN users u ON u.user_id = p.user_id AND u.status = 'active'
  LEFT JOIN discovery_prefs d ON d.user_id = p.user_id
  WHERE p.app = 'dating' AND p.user_id <> %(me)s
    AND CASE WHEN u.email LIKE %(sample)s THEN %(samples)s ELSE p.is_verified END
    AND p.lat BETWEEN %(lat)s - %(dlat)s AND %(lat)s + %(dlat)s
    AND p.lon BETWEEN %(lon)s - %(dlon)s AND %(lon)s + %(dlon)s
    AND p.birth_year BETWEEN %(year)s - %(max_age)s AND %(year)s - %(min_age)s
    AND (%(genders)s::text[] IS NULL OR CASE p.gender WHEN 'female' THEN 'woman' WHEN 'male' THEN 'man' ELSE p.gender END = ANY(%(genders)s))
    AND (%(acts)s::text[] IS NULL OR p.activity_slugs && %(acts)s::text[])
    AND EXISTS (SELECT 1 FROM photos_by_user f WHERE f.user_id = p.user_id AND f.status = 'approved')
    AND NOT EXISTS (SELECT 1 FROM swipes_by_swiper m WHERE m.swiper_id = %(me)s AND m.swiped_id = p.user_id)
    AND NOT EXISTS (SELECT 1 FROM blocks_by_blocker b WHERE (b.blocker_id = %(me)s AND b.blocked_id = p.user_id)
                                                          OR (b.blocker_id = p.user_id AND b.blocked_id = %(me)s))
) c
WHERE km <= %(km)s AND (liked_me OR (
      coalesce(incognito, false) = false
  AND %(my_age)s BETWEEN coalesce(min_age, greatest(18, age - %(spread)s)) AND coalesce(max_age, age + %(spread)s)
  AND (coalesce(cardinality(genders), 0) = 0 OR %(my_gender)s = ANY(genders))))
ORDER BY liked_me DESC, km LIMIT 500"""


def _candidates(me: dict, prefs: dict, activity: str | None) -> list[dict]:
    lat, lon, km = me["lat"], me["lon"], prefs["max_km"]
    acts = [activity] if activity else list(prefs["activity_slugs"] or ())
    args = {"me": uuid.UUID(me["user_id"]), "year": dt.date.today().year, "lat": lat, "lon": lon, "km": km,
            "dlat": km / 111 + 0.01, "dlon": km / (111 * max(0.1, math.cos(math.radians(lat)))) + 0.01,
            "min_age": prefs["min_age"], "max_age": prefs["max_age"], "genders": list(prefs["genders"] or ()) or None,
            "acts": acts or None, "my_age": me["age"], "my_gender": GENDER.get(me["gender"], me["gender"]), "spread": AGE_SPREAD,
            "sample": "%@" + sample_people.DOMAIN, "samples": settings.sample_people}
    with get_store().pool.connection() as c:
        return [dict(r) for r in c.execute(FEED_SQL, args).fetchall()]


@app.get("/discovery/feed")
def feed(limit: int = Query(20, ge=1, le=50), activity: str | None = Query(None, max_length=60), user: CurrentUser = Depends(_dating)):
    me = _profile(user.user_id)
    if me.get("lat") is None:
        raise HTTPException(409, "Set your city or location on your profile first")
    if settings.sample_people:
        internal.post(settings.profile_url, f"/internal/sample-people/{user.user_id}", {})
    found = _candidates(me, _prefs(user.user_id, me["age"]), activity)
    mine, goal = set(me["activity_slugs"]), me.get("relationship_goal")
    for c in found:
        c["shared"] = sorted(set(c["activity_slugs"] or ()) & mine)
        c["same_goal"] = bool(goal) and c["relationship_goal"] == goal
    # people who already liked me come first, then the same goal, then things in common, then the nearest
    found.sort(key=lambda c: (not c["liked_me"], not c["same_goal"], -len(c["shared"]), c["km"]))
    found = found[:limit]
    profiles = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(c["user_id"]) for c in found]}) if found else {}
    cards = [{**_card(profiles[str(c["user_id"])]), "km": round(c["km"], 1), "shared_activities": c["shared"],
              "liked_you": c["liked_me"], "same_goal": c["same_goal"]} for c in found if str(c["user_id"]) in profiles]
    likes, supers = _today_counts(user.user_id)
    return {"cards": cards, "can_like": bool(me["is_verified"]), "likes_left": max(0, DAILY_LIKES - likes),
            "superlikes_left": max(0, DAILY_SUPERLIKES - supers),
            "asked": bool(get_store().get("discovery_prefs", {"user_id": user.user_id}))}   # False: ask who they'd like to meet first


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
    if not target or target["app"] != "dating" or not target["active"] or str(body.target_id) in _blocked(user.user_id):
        raise HTTPException(404, "Profile not found")
    if body.direction != "pass" and not _profile(user.user_id)["is_verified"]:
        raise HTTPException(403, SELFIE_FIRST)
    s, t = get_store(), now()
    mine = s.get("swipes_by_swiper", {"swiper_id": user.user_id, "swiped_id": body.target_id})
    if mine and mine["direction"] != "pass":   # a like stays: a second one sends no new alert and doesn't count again
        return _make_match(user.user_id, body.target_id) if _likes(body.target_id, user.user_id) else {"matched": False}
    likes, supers = _today_counts(user.user_id)
    if body.direction == "like" and likes >= DAILY_LIKES:
        raise HTTPException(429, "You've used today's likes. More tomorrow.")
    if body.direction == "superlike" and supers >= DAILY_SUPERLIKES:
        raise HTTPException(429, "You've used today's Super Like.")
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
    if settings.sample_people and sample_people.is_sample(s.get("users", {"user_id": body.target_id})):   # so a match can be tried
        s.insert("swipes_by_swiper", {"swiper_id": body.target_id, "swiped_id": user.user_id, "direction": "like", "created_at": t})
    if not _likes(body.target_id, user.user_id):
        try:
            internal.post(settings.chat_url, "/internal/notify",
                          {"user_id": str(body.target_id), "kind": "new_like", "payload": {}})
        except HTTPException:
            pass
        return {"matched": False}
    return _make_match(user.user_id, body.target_id)


def _likes(a: uuid.UUID, b: uuid.UUID) -> bool:
    r = get_store().get("swipes_by_swiper", {"swiper_id": a, "swiped_id": b})
    return bool(r) and r["direction"] != "pass"


@app.delete("/swipes/{target_id}")
def undo_pass(target_id: uuid.UUID, user: CurrentUser = Depends(_dating)):
    """Passed by mistake: they can come up again. A like can't be taken back here (unmatch does that)."""
    return {"undone": get_store().delete("swipes_by_swiper", {"swiper_id": user.user_id, "swiped_id": target_id}, if_={"direction": "pass"})}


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
            "other": _card(names[str(b)]) if str(b) in names else None}


@app.get("/likes")
def likes_you(user: CurrentUser = Depends(_dating)):
    s = get_store()
    rows = s.select("likes_received", {"swiped_id": user.user_id}, limit=200)
    mine = {r["swiped_id"] for r in s.select("swipes_by_swiper", {"swiper_id": user.user_id})}
    newest = {}
    for r in rows:   # newest first; one row for each person, without those already answered
        if r["swiper_id"] not in mine:
            newest.setdefault(r["swiper_id"], r)
    rows = list(newest.values())
    ids = list(dict.fromkeys(str(r["swiper_id"]) for r in rows))
    blocked = _blocked(user.user_id)
    profiles = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": ids}) if ids else {}
    out = []
    for r in rows:
        sid = str(r["swiper_id"])
        if sid in blocked or not profiles.get(sid, {}).get("active"):
            continue
        out.append({**_card(profiles[sid]), "direction": r["direction"], "note": r["note"], "liked_at": r["created_at"].isoformat()})
    return out


@app.get("/matches")
def matches(user: CurrentUser = Depends(_dating)):
    s = get_store()
    blocked = _blocked(user.user_id)
    rows = [r for r in s.select("matches_by_user", {"user_id": user.user_id}) if r["active"] and str(r["other_user_id"]) not in blocked]
    rows = sorted(rows, key=lambda r: r["created_at"], reverse=True)[:200]
    ids = [str(r["other_user_id"]) for r in rows]
    profiles = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": ids}) if ids else {}
    out = []
    for r in rows:
        other = profiles.get(str(r["other_user_id"]))
        if not other or not other["active"]:
            continue   # suspended, or their account is being deleted
        conv = s.get("conversations_by_ref", {"ref_id": r["match_id"]})
        out.append({"match_id": str(r["match_id"]), "created_at": r["created_at"].isoformat(),
                    "other": _card(other),
                    "conversation_id": conv and str(conv["conversation_id"]),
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
    _end_match(_my_match(match_id, user.user_id), user.user_id)
    return {"unmatched": True}


def _end_match(m: dict, by: uuid.UUID) -> None:
    s, match_id = get_store(), m["match_id"]
    s.update("matches", {"match_id": match_id}, {"unmatched_by": by, "unmatched_at": now()})
    for uid in (m["user_a"], m["user_b"]):
        s.update("matches_by_user", {"user_id": uid, "match_id": match_id}, {"active": False})
    internal.post(settings.chat_url, "/internal/conversations/close", {"ref_id": str(match_id)})


class PairIn(BaseModel):
    a: uuid.UUID
    b: uuid.UUID


@app.post("/internal/matches/end-between", dependencies=[Depends(require_internal)])
def end_between(body: PairIn):
    """a blocked b: their match ends, for good."""
    s = get_store()
    ua, ub = _pair(body.a, body.b)
    pair = s.get("matches_by_pair", {"user_a": ua, "user_b": ub})
    m = pair and s.get("matches", {"match_id": pair["match_id"]})
    if m and not m.get("unmatched_at"):
        _end_match(m, body.a)
    return {"ok": True}


@app.post("/internal/members/{user_id}/erase", dependencies=[Depends(require_internal)])
def erase_member(user_id: uuid.UUID):
    """The account is deleted for good: likes, passes, wishes and matches go, for both people."""
    with get_store().pool.connection() as c, c.transaction():
        ids = [r["match_id"] for r in c.execute("SELECT match_id FROM matches WHERE user_a = %s OR user_b = %s", (user_id, user_id)).fetchall()]
        for table in ("video_consents", "calls_by_match", "matches_by_user", "matches_by_pair", "matches"):
            c.execute(f"DELETE FROM {table} WHERE match_id = ANY(%s)", (ids,))
        c.execute("DELETE FROM swipes_by_swiper WHERE swiper_id = %s OR swiped_id = %s", (user_id, user_id))
        c.execute("DELETE FROM likes_received WHERE swiper_id = %s OR swiped_id = %s", (user_id, user_id))
        c.execute("DELETE FROM discovery_prefs WHERE user_id = %s", (user_id,))
    return {"erased": True, "matches": len(ids)}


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
    if not internal_video_allowed(match_id)["allowed"]:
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
    if str(m["user_b"]) in _blocked(m["user_a"]):
        return {"allowed": False}
    both = internal.post(settings.profile_url, "/internal/profiles/batch", {"ids": [str(m["user_a"]), str(m["user_b"])]})
    if len(both) != 2 or not all(p["active"] for p in both.values()):
        return {"allowed": False}
    rows = get_store().select("video_consents", {"match_id": match_id})
    return {"allowed": len(rows) == 2 and all(r["allowed"] for r in rows)}
