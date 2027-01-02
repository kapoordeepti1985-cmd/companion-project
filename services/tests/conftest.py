"""Runs all eight services in one process against a throwaway PostgreSQL database.

Needs a PostgreSQL server. Either set TEST_DATABASE_URL=postgresql://user:pass@host:5432/postgres,
or run inside Docker (the POSTGRES_* settings from .env are used). A fresh database is created
for the run and dropped afterwards."""
import os
import secrets
import sys
import tempfile

import httpx
import pytest

TMP = tempfile.mkdtemp(prefix="platform-test-")
os.environ.update({
    "MEDIA_DIR": os.path.join(TMP, "media"), "APP_ENV": "development",
    "JWT_SECRET": secrets.token_urlsafe(48), "INTERNAL_TOKEN": secrets.token_urlsafe(48),
    "MAIL_MODE": "console", "DEV_EXPOSE_OTP": "1", "ADMIN_EMAILS": "admin@test.in", "PAYMENT_PROVIDER": "mock",
    "UPI_ID": "owner@okbank", "TOKENS_IN_BODY": "1", "UPI_PAYEE_NAME": "Owner", "COMMISSION_PERCENT": "20",
    "SIGNUPS_ARE_TEST": "true", "JOBS_WORKER": "0", "SEED_SAMPLE_COMPANIONS": "0", "AI_PROVIDER": "mock", "CHAT_BILLING_LOOP": "0", "BOOKING_EXPIRY_LOOP": "0", "SERVICE_WATCH": "0", "ALERT_EMAILS": "0",
})
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient  # noqa: E402

from common import internal  # noqa: E402
from common.config import settings  # noqa: E402
from common.store import load_schema, set_store  # noqa: E402

PORTS = {"8001": "auth_service", "8002": "profile_service", "8003": "match_service",
         "8004": "chat_service", "8005": "booking_service", "8006": "payment_service",
         "8007": "ai_service", "8008": "admin_service"}


class Router(httpx.BaseTransport):
    def __init__(self, clients):
        self.clients = clients

    def handle_request(self, request: httpx.Request) -> httpx.Response:
        c = self.clients[PORTS[str(request.url.port)]]
        r = c.request(request.method, request.url.raw_path.decode(), headers=dict(request.headers),
                      content=request.read())
        return httpx.Response(r.status_code, headers=r.headers, content=r.content)


def server_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url and settings.database_url:
        from psycopg.conninfo import make_conninfo
        url = make_conninfo(settings.database_url, dbname="postgres")
    if not url:
        pytest.exit("Tests need PostgreSQL: set TEST_DATABASE_URL=postgresql://user:pass@host:5432/postgres "
                    "or run them in Docker (see README).", returncode=2)
    return url


@pytest.fixture(scope="session")
def clients():
    import importlib
    import uuid as _uuid

    import psycopg
    from psycopg.conninfo import make_conninfo

    from common.pg_store import PostgresStore
    pg_url = server_url()
    dbname = f"platform_test_{_uuid.uuid4().hex[:8]}"
    with psycopg.connect(pg_url, autocommit=True) as c:
        c.execute(f"CREATE DATABASE {dbname}")
    store = PostgresStore(load_schema(), make_conninfo(pg_url, dbname=dbname), max_size=20)
    set_store(store)
    apps = {name: importlib.import_module(f"{name}.main").app for name in PORTS.values()}
    cs = {}
    for name, a in apps.items():
        cs[name] = TestClient(a)
        cs[name].__enter__()
    internal.set_transport(Router(cs))
    _test_prices(store)
    yield cs
    for c in cs.values():
        c.__exit__(None, None, None)
    store.close()
    with psycopg.connect(pg_url, autocommit=True) as c:
        c.execute(f"DROP DATABASE {dbname} WITH (FORCE)")


# Every built-in service starts at the same hourly price. The tests use different ones, per hour and per task, so that
# a mix-up between two services or two ways to charge shows. test_default_prices.py checks the real defaults.
# slug: (price type, rupees, minimum hours, minutes)
TEST_PRICES = {
    "errands": ('hourly', 199, 1, 0),
    "home_setup": ('hourly', 249, 2, 0),
    "gift_wrapping": ('fixed', 299, 0, 60),
    "elder_company": ('hourly', 249, 2, 0),
    "hospital_visit": ('fixed', 1299, 0, 240),
    "elder_outing": ('hourly', 249, 3, 0),
    "pension_bank": ('hourly', 249, 2, 0),
    "kids_activities": ('hourly', 299, 1, 0),
    "dog_walk": ('fixed', 149, 0, 45),
    "pet_sitting": ('hourly', 199, 2, 0),
    "event_help": ('hourly', 249, 3, 0),
    "event_photos": ('hourly', 399, 2, 0),
    "tech_setup": ('fixed', 349, 0, 60),
    "research_typing": ('hourly', 249, 1, 0),
    "shopping_helper": ('hourly', 149, 1, 0),
    "personal_shopper": ('hourly', 999, 2, 0),
    "wedding_shopping": ('hourly', 799, 3, 0),
    "biz_promoters": ('hourly', 300, 4, 0),
    "biz_event_staff": ('hourly', 250, 4, 0),
    "biz_sales": ('hourly', 250, 4, 0),
    "biz_warehouse": ('hourly', 220, 4, 0),
    "biz_office": ('hourly', 220, 4, 0),
}


def _test_prices(store):
    for slug, (kind, rupees, hours, minutes) in TEST_PRICES.items():
        store.update("service_items", {"slug": slug}, {"price_type": kind, "price_paise": rupees * 100,
                                                        "min_hours": hours or None, "duration_minutes": minutes or None})


PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 200


def sign_up(clients, app_name, email, role, name, dob="1995-05-05", gender="female", host=None):
    a = clients["auth_service"]
    hh = {"host": host} if host else {}   # another website (Admin → Websites) is picked by its address
    r = a.post("/auth/otp/request", json={"app": app_name, "email": email}, headers=hh)
    assert r.status_code == 200, r.text
    code = r.json()["dev_code"]
    r = a.post("/auth/otp/verify", json={"app": app_name, "email": email, "code": code}, headers=hh)
    assert r.status_code == 200, r.text
    if not r.json()["needs_signup"]:
        return r.json()
    extra = {"pincode": "201301", **({"prefers": "anyone"} if role == "seeker" else {})} if app_name == "companion" else {}
    r = a.post("/auth/signup", json={"signup_token": r.json()["signup_token"], "date_of_birth": dob,
                                     "gender": gender, "role": role, "display_name": name, **extra}, headers=hh)
    assert r.status_code == 200, r.text
    return r.json()


def phone_of(email):
    """A mobile number of their own for everyone: two accounts can't have the same one."""
    import hashlib
    return f"+919{int(hashlib.sha256(email.encode()).hexdigest(), 16) % 10**9:09d}"


def H(tokens):
    return {"Authorization": f"Bearer {tokens['access_token']}"}


@pytest.fixture(autouse=True)
def _many_codes(monkeypatch):
    """Tests sign the same admin in many times; lift the sign-in code limit for them."""
    import auth_service.main as auth_main
    monkeypatch.setattr(auth_main, "MAX_CODES_PER_10_MIN", 1000)
    monkeypatch.setattr(settings, "code_requests_per_ip_hour", 100000)
    monkeypatch.setattr(settings, "login_ip_fail_limit", 100000)


@pytest.fixture(autouse=True)
def _all_features_on(request, monkeypatch):
    """The older tests cover the companion-booking site, which is switched off by default (Admin → Features).
    They run with every part on; tests marked `default_features` see the real defaults."""
    from common import features
    features.clear_cache()
    # tests written before helpers had to send an ID and bank details run without it; test_kyc.py switches it on.
    # The live website starts with hiring helpers only (nobody can book); test_launch.py covers that
    now_on = features.DEFAULT if "default_features" in request.keywords else {k: True for k in features.KEYS}
    monkeypatch.setattr(features, "DEFAULT", {**now_on, "helper_kyc": False, features.HIRING: False})
    yield
    features.clear_cache()
