"""Every route the browser calls must be sent to the right service by nginx (Docker) and by web/proxy.js (dev).
A route added to a service but not to these files works in tests and fails on the real site."""
import importlib
import re
from pathlib import Path

from fastapi.routing import APIRoute

from tests.test_api_lockdown import PORTS

ROOT = Path(__file__).resolve().parents[2]
SERVICE_UPSTREAM = {"auth_service": "auth_up", "profile_service": "profile_up", "match_service": "match_up",
                    "chat_service": "chat_up", "booking_service": "booking_up", "payment_service": "payment_up",
                    "ai_service": "ai_up", "admin_service": "admin_up", "errors": "errors_up", "me": "me_up"}
SERVICE_PORT = {"auth_service": 8001, "profile_service": 8002, "match_service": 8003, "chat_service": 8004,
                "booking_service": 8005, "payment_service": 8006, "ai_service": 8007, "admin_service": 8008, "errors": 8008, "me": 8001}


def _browser_routes():
    for name in PORTS.values():
        app = importlib.import_module(f"{name}.main").app
        for r in app.routes:
            if isinstance(r, APIRoute) and not r.path.startswith("/internal/") and r.path != "/health":
                name_ = "errors" if r.endpoint.__module__ == "common.error_api" else "me" if r.path == "/auth/me" else name   # two services answer these
                yield name_, re.sub(r"\{[^}]+\}", "0b0c0d0e-0000-4000-8000-000000000000", r.path)


def _nginx_rules():
    """(kind, pattern, upstream) in file order, as nginx picks them: exact prefix ^~ first, then regex, then longest prefix."""
    text = (ROOT / "deploy" / "api_locations.conf").read_text()
    rules = []
    for m in re.finditer(r"location\s+(~\*?|\^~|=)?\s*(\S+)\s*\{(.*?)\}", text, re.S):
        up = re.search(r"proxy_pass\s+https?://(\w+)", m.group(3))
        if up:
            rules.append((m.group(1) or "", m.group(2), up.group(1)))
    return rules


def _nginx_pick(path, rules):
    prefixes = [(p, up, k) for k, p, up in rules if k in ("", "^~", "=") and (path == p if k == "=" else path.startswith(p))]
    best = max(prefixes, key=lambda x: len(x[0]), default=None)
    if best and best[2] in ("^~", "="):
        return best[1]
    for k, p, up in rules:
        if k.startswith("~") and re.search(p, path):
            return up
    return best[1] if best else None


def test_nginx_sends_every_route_to_its_service():
    rules, wrong = _nginx_rules(), []
    for svc, path in _browser_routes():
        got = _nginx_pick(path, rules)
        if got != SERVICE_UPSTREAM[svc]:
            wrong.append(f"{path} -> {got} (should be {SERVICE_UPSTREAM[svc]})")
    assert not wrong, "deploy/api_locations.conf: " + ", ".join(sorted(set(wrong)))


def test_dev_proxy_sends_every_route_to_its_service():
    text = (ROOT / "web" / "proxy.js").read_text()
    rules = [(pat.replace("\\\\", "\\"), int(port)) for pat, port in re.findall(r"'(\^[^']+)'\s*:\s*svc\((\d+)", text)]
    wrong = []
    for svc, path in _browser_routes():
        got = next((port for pat, port in rules if re.search(pat, path)), None)
        if got != SERVICE_PORT[svc]:
            wrong.append(f"{path} -> {got} (should be {SERVICE_PORT[svc]})")
    assert not wrong, "web/proxy.js: " + ", ".join(sorted(set(wrong)))


def test_page_addresses_never_go_to_the_api():
    """A page the browser can open directly (refresh, bookmark, email link) must not share its address with an API
    route, or the person sees raw JSON instead of the page."""
    text = (ROOT / "web" / "proxy.js").read_text()
    rules = [pat.replace("\\\\", "\\") for pat, _ in re.findall(r"'(\^[^']+)'\s*:\s*svc\((\d+)", text)]
    pages = set()
    for f in list((ROOT / "web").glob("*/src/App.jsx")) + [ROOT / "web" / "shared" / "site" / "pages.jsx"]:
        pages |= set(re.findall(r'path="(/[^"]*)"', f.read_text()))
    from common import notices
    src = Path(notices.__file__).read_text()
    links = set(re.findall(r'"(/[a-z][a-z0-9/-]*)"\),', src)) | {"/your-matches", "/liked-you", "/wallet", "/chats"}
    clash = []
    for p in sorted(pages | links):
        sample = re.sub(r":[a-zA-Z]+", "x1", p)
        if any(re.search(r, sample) for r in rules):
            clash.append(p)
    assert not clash, f"these page addresses are sent to the API instead of the website: {clash}"


def _netlify_is_api(path, rules):
    """Netlify takes the first rule that matches: "/x" exactly, or "/x/*" for /x and everything under it."""
    for p, kind in rules:
        if (p.endswith("/*") and (path == p[:-2] or path.startswith(p[:-1]))) or path == p:
            return kind == "api"
    return False


def test_netlify_sends_every_api_route_to_the_backend_and_no_page():
    import sys
    sys.path.insert(0, str(ROOT / "deploy" / "netlify"))
    import make_netlify_toml as m
    pats = m.rules()
    missing = sorted({path for _, path in _browser_routes() if not _netlify_is_api(path, pats)})
    assert not missing, f"netlify.toml would show the website instead of the API for: {missing}"
    pages = set()
    for f in [ROOT / "web" / "companion" / "src" / "App.jsx", ROOT / "web" / "shared" / "site" / "pages.jsx"]:
        pages |= set(re.findall(r'path="(/[^"]*)"', f.read_text()))
    clash = sorted(p for p in pages if p != "*" and _netlify_is_api(re.sub(r":[a-zA-Z]+", "x1", p), pats))
    assert not clash, f"these pages would go to the API on Netlify: {clash}"
    text = m.toml("https://api.example.com")
    assert text.index('from = "/*"') > text.rindex('signed = "EDGE_SIGN_SECRET"'), "page fallback must come last"


def test_ws_ticket_opens_the_socket(monkeypatch):
    from fastapi.testclient import TestClient
    from common.security import make_ws_ticket, CurrentUser
    import uuid
    chat = importlib.import_module("chat_service.main")
    t = make_ws_ticket(CurrentUser(uuid.uuid4(), "companion", "seeker", "t@x.in"))
    monkeypatch.setattr(chat.hub, "loop", chat.hub.loop)   # put back afterwards: this second copy of the app has its own
    with TestClient(chat.app) as c:
        with c.websocket_connect(f"/ws?ticket={t}") as ws:
            ws.send_text("not json")
            assert "Bad event" in ws.receive_text()
