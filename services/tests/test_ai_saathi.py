"""AI Saathi: AI characters chat with signed-in users, always honestly labelled as AI."""
import httpx

from ai_service import llm, safety
from common.config import settings
from tests.conftest import H, sign_up


def _first(clients):
    r = clients["ai_service"].get("/ai/personas")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["enabled"] and len(body["personas"]) >= 10
    assert all(p["is_ai"] for p in body["personas"])
    return body["personas"][0]


def test_list_is_public_and_marked_ai(clients):
    p = _first(clients)
    assert clients["ai_service"].get(f"/ai/personas/{p['persona_id']}").json()["is_ai"] is True


def test_chat_needs_sign_in_and_saves_history(clients):
    ai = clients["ai_service"]
    p = _first(clients)
    assert ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "hi"}).status_code == 401
    u = sign_up(clients, "companion", "aiuser@test.in", "seeker", "Aman", gender="male")
    r = ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "Hi, kaise ho? mera number 9876543210 hai"}, headers=H(u))
    assert r.status_code == 200, r.text
    msgs = r.json()["messages"]
    assert [m["role"] for m in msgs] == ["user", "ai"]
    assert "9876543210" not in msgs[0]["body"]  # phone numbers are hidden
    assert "AI Saathi" in msgs[1]["body"]
    hist = ai.get(f"/ai/chats/{p['persona_id']}/messages", headers=H(u)).json()
    assert len(hist["messages"]) == 2
    chats = ai.get("/ai/chats", headers=H(u)).json()
    assert chats[0]["persona"]["persona_id"] == p["persona_id"]
    assert ai.delete(f"/ai/chats/{p['persona_id']}", headers=H(u)).json()["ok"]
    assert ai.get(f"/ai/chats/{p['persona_id']}/messages", headers=H(u)).json()["messages"] == []


def test_crisis_and_under_18_get_fixed_safe_replies(clients):
    ai = clients["ai_service"]
    p = _first(clients)
    u = sign_up(clients, "companion", "aiuser2@test.in", "seeker", "Ravi", gender="male")
    r = ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "I want to die"}, headers=H(u)).json()
    assert "14416" in r["messages"][1]["body"]
    r = ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "main 15 saal ka hoon"}, headers=H(u)).json()
    assert "18" in r["messages"][1]["body"]


def test_daily_limit_and_admin_settings(clients):
    ai = clients["ai_service"]
    p = _first(clients)
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    u = sign_up(clients, "companion", "aiuser3@test.in", "seeker", "Neeraj", gender="male")
    assert ai.put("/admin/ai/settings", json={"enabled": True, "daily_messages": 2}, headers=H(u)).status_code == 403
    assert ai.put("/admin/ai/settings", json={"enabled": True, "daily_messages": 2}, headers=H(admin)).status_code == 200
    try:
        for _ in range(2):
            assert ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "hello"}, headers=H(u)).status_code == 200
        assert ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "hello"}, headers=H(u)).status_code == 429
        assert ai.put("/admin/ai/settings", json={"enabled": False, "daily_messages": 50}, headers=H(admin)).status_code == 200
        assert ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "hello"}, headers=H(u)).status_code == 503
    finally:
        ai.put("/admin/ai/settings", json={"enabled": True, "daily_messages": 50}, headers=H(admin))
    assert ai.post("/admin/ai/test", headers=H(admin)).json()["ok"] is True


def test_admin_manages_characters(clients):
    ai = clients["ai_service"]
    admin = sign_up(clients, "companion", "admin@test.in", "seeker", "Admin")
    body = {"name": "Tara", "age": 26, "gender": "female", "city": "Goa", "style": "cheerful", "bio": "Beach lover",
            "greeting": "Hi! Main Tara, ek AI Saathi."}
    r = ai.post("/admin/ai/personas", json=body, headers=H(admin))
    assert r.status_code == 201, r.text
    pid = r.json()["persona_id"]
    assert ai.post("/admin/ai/personas", json={**body, "age": 17}, headers=H(admin)).status_code == 422
    assert ai.put(f"/admin/ai/personas/{pid}", json={**body, "active": False}, headers=H(admin)).status_code == 200
    assert pid not in [p["persona_id"] for p in ai.get("/ai/personas").json()["personas"]]
    assert ai.delete(f"/admin/ai/personas/{pid}", headers=H(admin)).json()["ok"]


class _FakeModel(httpx.AsyncBaseTransport):
    """A model that claims to be human first, then behaves."""
    def __init__(self, replies):
        self.replies = list(replies)
        self.calls = []

    async def handle_async_request(self, request):
        import json
        self.calls.append(json.loads(request.content))
        text = self.replies.pop(0) if self.replies else "Theek hoon!"
        return httpx.Response(200, json={"choices": [{"message": {"content": text}}]})


def test_reply_claiming_to_be_human_is_replaced(clients):
    ai = clients["ai_service"]
    p = _first(clients)
    u = sign_up(clients, "companion", "aiuser4@test.in", "seeker", "Sahil", gender="male")
    old = settings.ai_provider
    fake = _FakeModel(["Haan main ek real person hoon!", "Nahi yaar, main asli insaan hoon"])
    settings.ai_provider = "openai"
    llm.set_transport(fake)
    try:
        r = ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "are you real?"}, headers=H(u)).json()
        assert r["messages"][1]["body"] == safety.honest_reply()
        assert "You are an AI" in fake.calls[0]["messages"][0]["content"]  # the model is told it is an AI
        fake.replies = ["<think>hmm</think>Arre, main AI hoon, par baat karke accha laga! Tumhara din kaisa tha?"]
        r = ai.post(f"/ai/chats/{p['persona_id']}/messages", json={"text": "accha theek hai"}, headers=H(u)).json()
        assert r["messages"][1]["body"].startswith("Arre, main AI hoon")
        roles = [m["role"] for m in fake.calls[-1]["messages"]]
        assert roles[0] == "system" and roles[1] == "user" and roles[-1] == "user"  # earlier chat is remembered
    finally:
        settings.ai_provider = old
        llm.set_transport(None)


def test_reply_language_follows_the_user():
    assert safety.language_of("Hi, kaise ho?") == "hinglish"
    assert safety.language_of("Hello, how was your day?") == "english"
    assert safety.language_of("नमस्ते, कैसे हो?") == "hindi"
    assert "Hinglish" in safety.language_rule("hinglish")
