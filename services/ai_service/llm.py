"""Talks to the AI model that writes AI Saathi replies.

AI_PROVIDER=openai     any OpenAI-style chat API. This covers:
                         Ollama on your own computer (free)  AI_BASE_URL=http://127.0.0.1:11434/v1
                         OpenAI                               AI_BASE_URL=https://api.openai.com/v1
                         Groq                                 AI_BASE_URL=https://api.groq.com/openai/v1
                         Google Gemini                        AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
AI_PROVIDER=anthropic  Claude API (AI_BASE_URL is not needed)
AI_PROVIDER=mock       fixed test replies, for development and tests only
AI_PROVIDER=off        the feature says "not available"
"""
from __future__ import annotations

import asyncio
import re

import httpx

from common.config import settings


class AIUnavailable(Exception):
    """The model could not be reached or gave no answer."""


_client: httpx.AsyncClient | None = None
_slots: asyncio.Semaphore | None = None
_transport: httpx.AsyncBaseTransport | None = None  # tests can plug in a fake model


def set_transport(t: httpx.AsyncBaseTransport | None) -> None:
    global _client, _transport
    _transport, _client = t, None


def _http() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(timeout=settings.ai_timeout_seconds, transport=_transport,
                                    limits=httpx.Limits(max_connections=max(4, settings.ai_max_concurrent * 2)))
    return _client


def _sem() -> asyncio.Semaphore:
    global _slots
    if _slots is None:
        _slots = asyncio.Semaphore(max(1, settings.ai_max_concurrent))
    return _slots


def describe() -> dict:
    """What the admin page shows. Never includes the key."""
    p = settings.ai_provider
    base = "https://api.anthropic.com" if p == "anthropic" else settings.ai_base_url
    return {"provider": p, "model": settings.ai_model if p in ("openai", "anthropic") else "",
            "judge_model": (settings.ai_judge_model or settings.ai_model) if p in ("openai", "anthropic") else "",
            "base_url": base if p in ("openai", "anthropic") else "",
            "key_set": bool(settings.ai_api_key), "available": p in ("openai", "anthropic", "mock")}


_THINK = re.compile(r"(?is)<think>.*?</think>")


async def reply(system: str, history: list[dict], persona_name: str = "", temperature: float = 0.8,
                model_override: str | None = None) -> tuple[str, str]:
    """history: [{"role": "user"|"assistant", "content": "..."}], oldest first, last one from the user.
    Returns (text, model). Waits for a free slot so the model is never flooded."""
    p = settings.ai_provider
    if p == "mock":
        n = sum(1 for m in history if m["role"] == "user")
        return (f"(Test reply {n}) Main {persona_name or 'AI Saathi'} hoon, ek AI Saathi. "
                "Aur batao, aaj din kaisa raha?"), "mock"
    if p not in ("openai", "anthropic"):
        raise AIUnavailable("AI is switched off")
    try:
        await asyncio.wait_for(_sem().acquire(), timeout=settings.ai_timeout_seconds)
    except asyncio.TimeoutError:
        raise AIUnavailable("busy") from None
    try:
        if p == "anthropic":
            text = await _anthropic(system, history, temperature, model_override or settings.ai_model)
        else:
            text = await _openai(system, history, temperature, model_override or settings.ai_model)
    except AIUnavailable:
        raise
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as e:
        raise AIUnavailable(type(e).__name__) from None
    finally:
        _sem().release()
    text = _THINK.sub("", text or "").strip()
    if not text:
        raise AIUnavailable("empty reply")
    return text, model_override or settings.ai_model


async def _openai(system, history, temperature, model) -> str:
    headers = {"Authorization": f"Bearer {settings.ai_api_key}"} if settings.ai_api_key else {}
    r = await _http().post(f"{settings.ai_base_url}/chat/completions", headers=headers, json={
        "model": model, "temperature": temperature, "max_tokens": 420, "stream": False,
        "messages": [{"role": "system", "content": system}, *history]})
    if r.status_code != 200:
        raise AIUnavailable(f"model answered {r.status_code}")
    return r.json()["choices"][0]["message"]["content"]


async def _anthropic(system, history, temperature, model) -> str:
    base = settings.ai_base_url if "anthropic" in settings.ai_base_url else "https://api.anthropic.com"
    r = await _http().post(f"{base}/v1/messages", headers={
        "x-api-key": settings.ai_api_key, "anthropic-version": "2023-06-01"}, json={
        "model": model, "max_tokens": 420, "temperature": temperature, "system": system,
        "messages": history})
    if r.status_code != 200:
        raise AIUnavailable(f"model answered {r.status_code}")
    return "".join(b.get("text", "") for b in r.json()["content"] if b.get("type") == "text")
