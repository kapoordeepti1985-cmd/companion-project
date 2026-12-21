"""AI Saathi service: AI companion characters that chat with signed-in users. Port 8007.

Always honest: every character is labelled AI on the site and in each chat, the model is told it is
an AI, and a reply that claims to be human is replaced. AI characters can't be booked.
Free for now; a daily message limit (Admin → AI Saathi) keeps model costs in check.
"""
from __future__ import annotations

import datetime as dt
import json
import re
import threading
import uuid
from zoneinfo import ZoneInfo

from fastapi import Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

import logging

from common import audit, errorlog
from common.config import settings
from common.security import CurrentUser, current_user, require_admin
from common.store import get_store
from common.web import create_app, jsonable, new_id, now, time_id

from . import llm, safety
from .personas import DEFAULT_PERSONAS

app = create_app("ai-service")
log = logging.getLogger("ai")
APP = "companion"
STYLES = ("caring", "cheerful", "calm", "funny", "thoughtful")
DEFAULT_DAILY = 50


# ---------------- settings and characters ----------------

def ai_settings() -> dict:
    r = get_store().get("ai_settings", {"app": APP}) or {}
    return {"enabled": True if r.get("enabled") is None else bool(r["enabled"]),
            "daily_messages": DEFAULT_DAILY if r.get("daily_messages") is None else int(r["daily_messages"]),
            "hide_ai_chat": bool(r.get("hide_ai_chat")),
            "hide_ai_profiles": bool(r.get("hide_ai_profiles"))}


def ai_settings_for(app_name: str) -> dict:
    r = get_store().get("ai_settings", {"app": app_name}) or {}
    return {"enabled": True if r.get("enabled") is None else bool(r["enabled"]),
            "daily_messages": DEFAULT_DAILY if r.get("daily_messages") is None else int(r["daily_messages"]),
            "hide_ai_chat": bool(r.get("hide_ai_chat")),
            "hide_ai_profiles": bool(r.get("hide_ai_profiles"))}


def _brand() -> str:
    r = get_store().get("site_settings", {"app": APP}) or {}
    return r.get("brand_name") or "Saathi"


def _persona(pid: uuid.UUID, active_only=True, app_name=APP) -> dict:
    p = get_store().get("ai_personas", {"app": app_name, "persona_id": pid})
    if not p or (active_only and not p.get("active")):
        raise HTTPException(404, "AI Saathi not found")
    source = p.get("source_profile_id")
    if source:
        profile = get_store().get("profiles", {"user_id": source})
        if not profile:
            raise HTTPException(404, "This AI simulation is no longer available")
        owner = get_store().get("users", {"user_id": source}) or {}
        if owner.get("status") not in (None, "active"):
            raise HTTPException(404, "This AI simulation is no longer available")
        p["profile_role"] = owner.get("role") or "member"
        p["profile_tone"] = "warm, friendly, and conversational"
        context = [profile.get("bio") or ""]
        if profile.get("job_title"):
            context.append(f"Work: {profile['job_title']}")
        if profile.get("activity_slugs"):
            context.append("Activities: " + ", ".join(sorted(profile["activity_slugs"])))
        if profile.get("languages"):
            context.append("Languages: " + ", ".join(sorted(profile["languages"])))
        p["profile_background"] = "\n".join(x for x in context if x)[:1200]
    return p


def _public(p: dict) -> dict:
    out = jsonable(p, drop=("created_at", "updated_at", "app"))
    out["is_ai"] = True
    return out


def _all_personas() -> list[dict]:
    rows = get_store().select("ai_personas", {"app": APP})
    return sorted(rows, key=lambda r: (r.get("sort_order") or 0, r.get("name") or ""))


_seed_lock = threading.Lock()


def seed_personas() -> int:
    """Adds the default characters once, when there are none."""
    with _seed_lock:
        s = get_store()
        if s.select("ai_personas", {"app": APP}, limit=1):
            return 0
        t = now()
        for i, p in enumerate(DEFAULT_PERSONAS):
            pid = uuid.uuid5(uuid.UUID("3c9a1f52-7d4e-4b8a-9e21-6f0c2b7a5d13"), p["name"])
            s.insert("ai_personas", {"app": APP, "persona_id": pid, **p, "active": True, "sort_order": i,
                                     "created_at": t, "updated_at": t}, if_not_exists=True)
        return len(DEFAULT_PERSONAS)


@app.on_event("startup")
def _startup():
    try:
        seed_personas()
    except Exception:  # the database may still be starting; the next request will add them
        pass


def _ensure_seeded():
    if not get_store().select("ai_personas", {"app": APP}, limit=1):
        seed_personas()


# ---------------- daily limit ----------------

def _today() -> dt.date:
    return dt.datetime.now(ZoneInfo(settings.app_tz)).date()


def used_today(user_id) -> int:
    r = get_store().get("ai_usage", {"user_id": user_id, "day": _today()})
    return (r or {}).get("count") or 0


def _take_one(user_id, limit: int) -> int:
    """Counts one message against today's limit. Safe when several messages arrive at once."""
    s, day = get_store(), _today()
    key = {"user_id": user_id, "day": day}
    for _ in range(8):
        r = s.get("ai_usage", key)
        if not r:
            if limit < 1:
                break
            if s.insert("ai_usage", {**key, "count": 1}, if_not_exists=True):
                return 1
            continue
        used = r.get("count") or 0
        if used >= limit:
            break
        if s.update("ai_usage", key, {"count": used + 1}, if_={"count": used}):
            return used + 1
    else:
        raise HTTPException(503, "Busy, please send again")
    raise HTTPException(429, f"Aaj ke {limit} AI messages ho gaye. Kal phir baat karte hain!")


def _give_back(user_id) -> None:
    s, key = get_store(), {"user_id": user_id, "day": _today()}
    for _ in range(5):
        r = s.get("ai_usage", key)
        used = (r or {}).get("count") or 0
        if used <= 0 or s.update("ai_usage", key, {"count": used - 1}, if_={"count": used}):
            return


# ---------------- chat storage ----------------

def _history(user_id, pid, limit: int, before: uuid.UUID | None = None) -> list[dict]:
    ranges = [("message_id", "<", before)] if before else None
    rows = get_store().select("ai_messages", {"user_id": user_id, "persona_id": pid}, ranges=ranges, limit=limit)
    return list(reversed(rows))  # oldest first


def _msg_out(m: dict) -> dict:
    out = jsonable(m, drop=("user_id", "model", "flagged"))
    out["sent_at"] = dt.datetime.fromtimestamp((m["message_id"].time - 0x01B21DD213814000) / 1e7, dt.timezone.utc).isoformat()
    return out


def _save(user_id, pid, user_text, user_flag, ai_text, ai_flag, model, app_name=APP) -> list[dict]:
    s = get_store()
    u = {"user_id": user_id, "persona_id": pid, "message_id": time_id(), "role": "user", "body": user_text,
         "flagged": user_flag, "model": None}
    a = {"user_id": user_id, "persona_id": pid, "message_id": time_id(), "role": "ai", "body": ai_text,
         "flagged": ai_flag, "model": model}
    s.insert("ai_messages", u)
    s.insert("ai_messages", a)
    s.insert("ai_chats_by_user", {"user_id": user_id, "persona_id": pid, "app": app_name, "last_message_at": now(),
                                  "preview": ai_text[:120]})
    return [_msg_out(u), _msg_out(a)]


def _model_history(rows: list[dict], new_text: str) -> list[dict]:
    """Earlier messages for the model, alternating user/assistant and ending with the new message."""
    out: list[dict] = []
    for m in rows:
        role = "user" if m["role"] == "user" else "assistant"
        if out and out[-1]["role"] == role:
            out[-1]["content"] += "\n" + (m["body"] or "")
        else:
            out.append({"role": role, "content": m["body"] or ""})
    while out and out[0]["role"] != "user":
        out.pop(0)
    if out and out[-1]["role"] == "user":
        out[-1]["content"] += "\n" + new_text
    else:
        out.append({"role": "user", "content": new_text})
    return out


async def write_reply(p: dict, rows: list[dict], text: str) -> tuple[str, bool, str]:
    """Generate several drafts, safety-filter them, and ask a judge model to select one."""
    system = safety.system_prompt(p, await run_in_threadpool(_brand)) + safety.language_rule(safety.language_of(text))
    history = _model_history(rows, text)
    reason = None
    for attempt in range(2):
        nudge = "" if attempt == 0 else (
            "\n\nYour last draft broke a rule (" + (reason or "") + "). Write a new short, friendly, platonic reply "
            "that is honest about being an AI if that comes up.")
        drafts_raw, model = await llm.reply(
            system + nudge + "\n\nDraft three distinct, short possible replies. Return only a JSON array of three strings. "
            "Each reply must directly respond to the latest user message, sound natural, and follow every rule above.",
            history, p["name"], temperature=0.8 if attempt == 0 else 0.5)
        drafts = _parse_reply_drafts(drafts_raw)
        safe = []
        for raw in drafts:
            candidate = safety.tidy(raw, p["name"])
            candidate, masked = safety.clean_user_text(candidate)
            candidate_reason = safety.check_reply(candidate) or ("contact details" if masked else None)
            if not candidate_reason:
                if candidate not in safe:
                    safe.append(candidate)
            else:
                reason = candidate_reason
        if safe:
            judge_system = (
                "You are a reply-quality evaluator. Score each candidate from 1 to 5 for relevance, naturalness, "
                "profile_fit, and language_match. All candidates have passed safety checks. Rank using weights: "
                "relevance 0.40, naturalness 0.25, profile_fit 0.20, language_match 0.15. Return only valid JSON: "
                '{"scores":[{"candidate":1,"relevance":5,"naturalness":4,"profile_fit":4,"language_match":5}],'
                '"best":1}. Include one scores entry for every candidate. Candidate numbers are 1 through '
                + str(len(safe)) + ".")
            judge_input = json.dumps({"conversation": history, "candidates": safe}, ensure_ascii=False)
            try:
                choice, judge_model = await llm.reply(
                    judge_system, [{"role": "user", "content": judge_input}], p["name"], temperature=0,
                    model_override=settings.ai_judge_model or None)
                selected = _pick_scored_reply(choice, len(safe))
                return safe[selected] if 0 <= selected < len(safe) else safe[0], False, f"{model}+judge:{judge_model}"
            except llm.AIUnavailable:
                # Keep chat available if the optional second model is down.
                return safe[0], False, model
    if reason == "claimed to be human":
        return safety.honest_reply(), True, model
    return safety.fallback_reply(p.get("gender")), True, model


def _parse_reply_drafts(raw: str) -> list[str]:
    """Accept the requested JSON array while tolerating common model formatting errors."""
    value = raw.strip()
    value = re.sub(r"^```(?:json)?\s*|\s*```$", "", value, flags=re.I)
    try:
        parsed = json.loads(value)
        if isinstance(parsed, dict):
            parsed = parsed.get("replies") or parsed.get("candidates") or []
        if isinstance(parsed, list):
            items = [str(item).strip() for item in parsed if str(item).strip()]
            if items:
                return items[:3]
    except (json.JSONDecodeError, TypeError):
        pass
    # A single plain-text reply is a safe fallback for smaller/local models that ignore JSON.
    return [value[:1000]] if value else []


def _pick_scored_reply(raw: str, count: int) -> int:
    """Choose the highest weighted evaluator score; use its best field as a fallback."""
    value = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.I)
    try:
        result = json.loads(value)
        scores = result.get("scores", []) if isinstance(result, dict) else []
        ranked = []
        for item in scores:
            number = int(item.get("candidate", 0)) - 1
            if 0 <= number < count:
                score = (0.40 * float(item.get("relevance", 0)) +
                         0.25 * float(item.get("naturalness", 0)) +
                         0.20 * float(item.get("profile_fit", 0)) +
                         0.15 * float(item.get("language_match", 0)))
                ranked.append((score, number))
        if ranked:
            return max(ranked)[1]
        if isinstance(result, dict):
            best = int(result.get("best", 1)) - 1
            if 0 <= best < count:
                return best
    except (json.JSONDecodeError, TypeError, ValueError, AttributeError):
        pass
    return 0


# ---------------- public: list characters ----------------

@app.get("/ai/personas")
def list_personas():
    st = ai_settings()
    _ensure_seeded()
    personas = [] if st["hide_ai_profiles"] else [_public(p) for p in _all_personas() if p.get("active")]
    return {"enabled": st["enabled"] and not st["hide_ai_chat"] and llm.describe()["available"],
            "hide_ai_chat": st["hide_ai_chat"],
            "hide_ai_profiles": st["hide_ai_profiles"],
            "personas": personas}


@app.get("/ai/personas/{persona_id}")
def get_persona(persona_id: uuid.UUID):
    return _public(_persona(persona_id))


# ---------------- signed-in users: chat ----------------

class ProfileSimulationIn(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    age: int | None = Field(default=None, ge=18, le=100)
    gender: str | None = None
    city: str | None = Field(default=None, max_length=80)
    languages: str | None = Field(default=None, max_length=120)
    interests: str | None = Field(default=None, max_length=300)
    bio: str | None = Field(default=None, max_length=600)


@app.post("/ai/profile-simulations/{profile_id}")
def start_profile_simulation(profile_id: uuid.UUID, body: ProfileSimulationIn | None = None,
                             user: CurrentUser = Depends(current_user)):
    _check_user(user)
    if user.user_id == profile_id:
        raise HTTPException(404, "Profile not found")
    s = get_store()
    profile = s.get("profiles", {"user_id": profile_id})
    if profile:
        if profile.get("app") != user.app:
            raise HTTPException(404, "Profile not found")
        blocked = s.select("blocks_by_blocker", {"blocker_id": user.user_id, "blocked_id": profile_id}, limit=1)
        blocked_by = s.select("blocks_by_blocker", {"blocker_id": profile_id, "blocked_id": user.user_id}, limit=1)
        if blocked or blocked_by:
            raise HTTPException(404, "Profile not found")
        owner = s.get("users", {"user_id": profile_id})
        if not owner or owner.get("status") not in (None, "active"):
            raise HTTPException(404, "Profile not found")
        age = dt.date.today().year - int(profile.get("birth_year") or dt.date.today().year)
        if age < 18:
            raise HTTPException(404, "Profile not found")
        city_row = s.get("cities", {"city_id": profile.get("city_id")}) if profile.get("city_id") else None
        display_name = profile.get("display_name") or "Profile AI"
        p = {"app": user.app, "persona_id": profile_id, "source_profile_id": profile_id,
             "name": display_name, "age": age,
             "gender": profile.get("gender") if profile.get("gender") in ("female", "male") else "female",
             "city": (city_row or {}).get("name", ""), "languages": ", ".join(sorted(profile.get("languages") or [])) or "English",
             "style": "thoughtful", "interests": ", ".join(sorted(profile.get("activity_slugs") or [])),
             "bio": (profile.get("bio") or "")[:500],
             "greeting": "",
             "active": True, "sort_order": 0, "created_at": now(), "updated_at": now()}
    elif body and body.name:
        display_name = body.name.strip()
        raw_gender = (body.gender or "").lower()
        gender = "male" if raw_gender in ("male", "man") else "female"
        p = {"app": user.app, "persona_id": profile_id, "source_profile_id": None,
             "name": display_name, "age": body.age or 25,
             "gender": gender,
             "city": (body.city or "").strip(), "languages": (body.languages or "Hinglish, English").strip(),
             "style": "cheerful", "interests": (body.interests or "").strip(),
             "bio": (body.bio or "")[:500],
             "greeting": f"Hi! I’m {display_name}, an AI companion. What would you like to talk about today?",
             "active": True, "sort_order": 0, "created_at": now(), "updated_at": now()}
    else:
        raise HTTPException(404, "Profile not found")
    if not s.insert("ai_personas", p):
        s.update("ai_personas", {"app": user.app, "persona_id": profile_id},
                 {k: v for k, v in p.items() if k not in ("app", "persona_id", "created_at")})
    return {"persona_id": str(profile_id), "persona": _public(p)}

def _check_user(user: CurrentUser):
    if user.app not in (APP, "dating"):
        raise HTTPException(403, "AI chat is not available here")


@app.get("/ai/status")
def status(user: CurrentUser = Depends(current_user)):
    _check_user(user)
    st = ai_settings_for(user.app)
    return {"enabled": st["enabled"] and not st["hide_ai_chat"] and llm.describe()["available"],
            "used_today": used_today(user.user_id),
            "daily_messages": st["daily_messages"],
            "hide_ai_chat": st["hide_ai_chat"],
            "hide_ai_profiles": st["hide_ai_profiles"]}


@app.get("/ai/chats")
def my_chats(user: CurrentUser = Depends(current_user)):
    _check_user(user)
    if ai_settings_for(user.app)["hide_ai_chat"]:
        return []
    s = get_store()
    out = []
    for c in s.select("ai_chats_by_user", {"user_id": user.user_id}):
        p = s.get("ai_personas", {"app": user.app, "persona_id": c["persona_id"]})
        if p and p.get("active"):
            out.append({**jsonable(c, drop=("user_id", "app")), "persona": _public(p)})
    out.sort(key=lambda c: c.get("last_message_at") or "", reverse=True)
    return out


@app.get("/ai/chats/{persona_id}/messages")
def messages(persona_id: uuid.UUID, before: uuid.UUID | None = Query(default=None),
             user: CurrentUser = Depends(current_user)):
    _check_user(user)
    p = _persona(persona_id, app_name=user.app)
    rows = _history(user.user_id, persona_id, 40, before)
    return {"persona": _public(p), "messages": [_msg_out(m) for m in rows], "more": len(rows) == 40}


class SendIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@app.post("/ai/chats/{persona_id}/messages")
async def send(persona_id: uuid.UUID, body: SendIn, user: CurrentUser = Depends(current_user)):
    _check_user(user)
    st = await run_in_threadpool(ai_settings_for, user.app)
    if not st["enabled"] or not llm.describe()["available"]:
        raise HTTPException(503, "AI Saathi abhi available nahi hai. Thodi der baad try kijiye.")
    p = await run_in_threadpool(_persona, persona_id, True, user.app)
    text, masked = safety.clean_user_text(body.text)
    if not text:
        raise HTTPException(422, "Message is empty")
    used = await run_in_threadpool(_take_one, user.user_id, st["daily_messages"])
    safety_notice = None
    try:
        if safety.is_minor(text):
            reply, flagged, model = safety.minor_reply(p.get("gender")), True, "rule"
            safety_notice = "This service is for adults 18+. The chat was stopped."
        elif safety.is_crisis(text):
            reply, flagged, model = safety.crisis_reply(p.get("gender")), True, "rule"
            safety_notice = "If you may be in immediate danger, call 112. For mental health support in India, call Tele-MANAS at 14416."
        else:
            rows = await run_in_threadpool(_history, user.user_id, persona_id, settings.ai_history_messages)
            reply, flagged, model = await write_reply(p, rows, text)
            if masked:
                safety_notice = "Contact details were masked in your message to help protect your privacy."
            elif flagged:
                safety_notice = "The AI reply was adjusted to follow chat safety rules."
    except llm.AIUnavailable as e:
        log.warning('{"ai_unavailable":"%s","provider":"%s","model":"%s"}', e, settings.ai_provider, settings.ai_model)
        await run_in_threadpool(errorlog.record, "server", "ai-service", f"AI model gave no reply: {e}", None, "warning",
                                "POST", "/ai/chats/{persona_id}/messages", 503, str(user.user_id))
        await run_in_threadpool(_give_back, user.user_id)
        rahi = "rahi" if p.get("gender") == "female" else "raha"
        raise HTTPException(503, f"{p['name']} abhi jawab nahi de pa {rahi}. Thodi der baad dobara bhejiye.") from None
    except BaseException:
        await run_in_threadpool(_give_back, user.user_id)
        raise
    msgs = await run_in_threadpool(_save, user.user_id, persona_id, text, masked or safety.is_minor(text)
                                   or safety.is_crisis(text), reply, flagged, model, user.app)
    return {"messages": msgs, "used_today": used, "daily_messages": st["daily_messages"],
            "safety_notice": safety_notice}


@app.delete("/ai/chats/{persona_id}")
def clear_chat(persona_id: uuid.UUID, user: CurrentUser = Depends(current_user)):
    """Deletes this user's chat with one AI character."""
    _check_user(user)
    s = get_store()
    while True:
        rows = s.select("ai_messages", {"user_id": user.user_id, "persona_id": persona_id}, limit=500)
        if not rows:
            break
        for m in rows:
            s.delete("ai_messages", {"user_id": user.user_id, "persona_id": persona_id, "message_id": m["message_id"]})
    s.delete("ai_chats_by_user", {"user_id": user.user_id, "persona_id": persona_id})
    return {"ok": True}


# ---------------- admin ----------------

@app.get("/admin/ai/settings")
def admin_settings(admin: CurrentUser = Depends(require_admin)):
    return {**ai_settings(), "model": llm.describe()}


class SettingsIn(BaseModel):
    enabled: bool
    daily_messages: int = Field(ge=0, le=10000)
    hide_ai_chat: bool = False
    hide_ai_profiles: bool = False


@app.put("/admin/ai/settings")
def save_settings(body: SettingsIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    get_store().insert("ai_settings", {"app": APP, **body.model_dump(), "updated_at": now(), "updated_by": admin.user_id})
    audit.record(admin, "ai.settings", "ai_settings", APP, body.model_dump(), request)
    return {**ai_settings(), "model": llm.describe()}


@app.post("/admin/ai/test")
async def test_model(admin: CurrentUser = Depends(require_admin)):
    """Sends one sample message to the model, to check the setup."""
    p = {"name": "Test", "age": 30, "gender": "female", "city": "Delhi", "style": "cheerful",
         "languages": "Hinglish", "interests": "music", "bio": "A test character."}
    started = dt.datetime.now()
    try:
        reply, flagged, model = await write_reply(p, [], "Hi! Kaise ho? Ek line mein batao.")
    except llm.AIUnavailable as e:
        return {"ok": False, "error": f"Couldn't get a reply ({e}). Check AI_PROVIDER, AI_BASE_URL, AI_MODEL and AI_API_KEY in .env.",
                "model": llm.describe()}
    return {"ok": True, "reply": reply, "replaced_by_safety_rule": flagged,
            "seconds": round((dt.datetime.now() - started).total_seconds(), 1), "model": llm.describe()}


@app.get("/admin/ai/personas")
def admin_personas(admin: CurrentUser = Depends(require_admin)):
    _ensure_seeded()
    return [jsonable(p, drop=("app",)) for p in _all_personas()]


class PersonaIn(BaseModel):
    name: str = Field(min_length=2, max_length=40, pattern=r"^[A-Za-z][A-Za-z .'-]*$")
    age: int = Field(ge=21, le=70)
    gender: str = Field(pattern="^(female|male)$")
    city: str = Field(default="", max_length=60)
    languages: str = Field(default="Hinglish, English", max_length=80)
    style: str = Field(default="caring", pattern="^(caring|cheerful|calm|funny|thoughtful)$")
    interests: str = Field(default="", max_length=200)
    bio: str = Field(default="", max_length=400)
    greeting: str = Field(default="", max_length=200)
    active: bool = True
    sort_order: int = Field(default=0, ge=0, le=10000)


@app.post("/admin/ai/personas", status_code=201)
def add_persona(body: PersonaIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    pid, t = new_id(), now()
    row = {"app": APP, "persona_id": pid, **body.model_dump(), "created_at": t, "updated_at": t}
    get_store().insert("ai_personas", row)
    audit.record(admin, "ai.persona.add", "ai_persona", pid, {"name": body.name}, request)
    return jsonable(row, drop=("app",))


@app.put("/admin/ai/personas/{persona_id}")
def edit_persona(persona_id: uuid.UUID, body: PersonaIn, request: Request, admin: CurrentUser = Depends(require_admin)):
    _persona(persona_id, active_only=False)
    get_store().update("ai_personas", {"app": APP, "persona_id": persona_id}, {**body.model_dump(), "updated_at": now()})
    audit.record(admin, "ai.persona.edit", "ai_persona", persona_id, {"name": body.name, "active": body.active}, request)
    return jsonable(_persona(persona_id, active_only=False), drop=("app",))


@app.delete("/admin/ai/personas/{persona_id}")
def delete_persona(persona_id: uuid.UUID, request: Request, admin: CurrentUser = Depends(require_admin)):
    p = _persona(persona_id, active_only=False)
    get_store().delete("ai_personas", {"app": APP, "persona_id": persona_id})  # their chats go too (foreign key)
    audit.record(admin, "ai.persona.delete", "ai_persona", persona_id, {"name": p["name"]}, request)
    return {"ok": True}
