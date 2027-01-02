"""Settings read from environment variables (or a .env file next to services/)."""
from __future__ import annotations

import os


def _load_dotenv() -> None:
    here = os.path.dirname(os.path.abspath(__file__))
    for path in (os.path.join(here, "..", ".env"), os.path.join(here, "..", "..", ".env")):
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    v = v.strip().strip('"').strip("'")
                    if v:  # a blank line in .env means "use the default"
                        os.environ.setdefault(k.strip(), v)
            break


_load_dotenv()


def _bool(name: str, default: bool) -> bool:
    v = os.environ.get(name)
    if v is None:
        return default
    return v.lower() in ("1", "true", "yes", "on")


class Settings:
    def __init__(self) -> None:
        # A blank value (e.g. 'JWT_SECRET=' in .env passed by Docker) means "use the default".
        e = lambda name, default=None: os.environ.get(name) or default  # noqa: E731
        # database: PostgreSQL only
        self.database_url = e("DATABASE_URL", "")  # postgresql://user:password@host:5432/dbname
        if not self.database_url and os.environ.get("POSTGRES_PASSWORD"):
            from urllib.parse import quote
            self.database_url = "postgresql://{}:{}@{}:{}/{}".format(
                quote(e("POSTGRES_USER", "app")), quote(os.environ["POSTGRES_PASSWORD"]),
                e("POSTGRES_HOST", "postgres"), e("POSTGRES_PORT", "5432"), e("POSTGRES_DB", "platform"))
        self.db_pool_max = int(e("DB_POOL_MAX", "10"))
        self.db_pool_timeout = float(e("DB_POOL_TIMEOUT", "10"))  # seconds to wait for a free connection

        # overload protection (per process): at most MAX_INFLIGHT requests run at once; others wait
        # in a queue up to QUEUE_WAIT_SECONDS (and at most MAX_QUEUE wait), then get a polite 503 + Retry-After
        self.max_inflight = int(e("MAX_INFLIGHT", "64"))
        self.max_queue = int(e("MAX_QUEUE", "500"))
        self.queue_wait_seconds = float(e("QUEUE_WAIT_SECONDS", "10"))

        # security
        self.app_env = e("APP_ENV", "development")  # 'production' turns on every strict check
        self.production = self.app_env == "production"
        self.jwt_secret = e("JWT_SECRET", "dev-only-change-me")
        self.data_encryption_key = e("DATA_ENCRYPTION_KEY", "")  # encrypts addresses and GSTINs in the database
        # Sign-in cookies. Secure (HTTPS only) is on in production; on http://localhost it must be off.
        self.cookie_secure = _bool("COOKIE_SECURE", self.production)
        self.tokens_in_body = _bool("TOKENS_IN_BODY", False)  # only for tests and non-browser clients
        # Before launch every sign-up is a test account (users.is_fake = true). Set false when you go live.
        # With APP_ENV=production it is always false.
        self.signups_are_test = _bool("SIGNUPS_ARE_TEST", True) and not self.production
        # Before launch: add the 444 sample companions as test accounts (is_fake = true) so booking and chat
        # can be tried end to end. Never in production.
        self.seed_sample_companions = _bool("SEED_SAMPLE_COMPANIONS", True) and not self.production
        self.login_fail_limit = int(e("LOGIN_FAIL_LIMIT", "10"))      # wrong codes per email in 15 minutes
        self.login_ip_fail_limit = int(e("LOGIN_IP_FAIL_LIMIT", "30"))  # wrong codes per IP in 15 minutes
        self.login_lock_minutes = int(e("LOGIN_LOCK_MINUTES", "30"))
        self.code_requests_per_ip_hour = int(e("CODE_REQUESTS_PER_IP_HOUR", "30"))
        self.internal_token = e("INTERNAL_TOKEN", "dev-internal-change-me")
        self.access_minutes = int(e("ACCESS_TOKEN_MINUTES", "30"))
        self.refresh_days = int(e("REFRESH_TOKEN_DAYS", "30"))
        self.admin_emails = {x.strip().lower() for x in e("ADMIN_EMAILS", "").split(",") if x.strip()}
        # Netlify in front (frontend on Netlify, API on Railway): Netlify signs every request it passes on with
        # this secret (netlify.toml `signed = "EDGE_SIGN_SECRET"`), so we can trust its "real visitor IP" header.
        self.edge_sign_secret = e("EDGE_SIGN_SECRET", "")
        # database connections per process for each extra website (Admin → Websites); keep
        # services x workers x (DB_POOL_MAX + websites x SITE_DB_POOL_MAX) under PostgreSQL's max_connections
        self.site_db_pool_max = int(e("SITE_DB_POOL_MAX", "3"))
        # Where browsers open the live-chat socket when it isn't this same address (e.g. wss://api.up.railway.app/ws).
        self.ws_public_url = e("WS_PUBLIC_URL", "")
        self.cors_origins = [x.strip() for x in e("CORS_ORIGINS", "http://localhost:5173,http://localhost:5174").split(",") if x.strip()]

        # service addresses (used for calls between services)
        self.auth_url = e("AUTH_URL", "http://127.0.0.1:8001")
        self.profile_url = e("PROFILE_URL", "http://127.0.0.1:8002")
        self.match_url = e("MATCH_URL", "http://127.0.0.1:8003")
        self.chat_url = e("CHAT_URL", "http://127.0.0.1:8004")
        self.booking_url = e("BOOKING_URL", "http://127.0.0.1:8005")
        self.payment_url = e("PAYMENT_URL", "http://127.0.0.1:8006")
        self.ai_url = e("AI_URL", "http://127.0.0.1:8007")
        self.admin_url = e("ADMIN_URL", "http://127.0.0.1:8008")

        # email for sign-in codes
        self.mail_mode = e("MAIL_MODE", "console")  # 'console' prints the code; 'smtp' sends it
        self.dev_expose_otp = _bool("DEV_EXPOSE_OTP", True) and not self.production  # never in production
        self.smtp_host = e("SMTP_HOST", "")
        self.smtp_port = int(e("SMTP_PORT", "587"))
        self.smtp_user = e("SMTP_USER", "")
        self.smtp_password = e("SMTP_PASSWORD", "")
        self.smtp_from = e("SMTP_FROM", "")
        self.smtp_starttls = _bool("SMTP_STARTTLS", True)
        # Messages from the website's Contact page are also emailed here. Empty = the address the website sends from.
        self.contact_email = e("CONTACT_EMAIL", "") or self.smtp_from or self.smtp_user
        # Errors and services that are down are emailed here (common/alerts.py). ALERT_EMAILS=0 switches that off.
        self.alert_email = e("ALERT_EMAIL", "") or self.contact_email
        self.web_url = e("WEB_URL", "")   # where the web server answers inside Docker, so somebody notices when it is down

        # alerts on helpers' phones in the Android app: the Firebase service account key file, in base64 (common/push.py).
        # Browsers and the website on the home screen need nothing.
        self.fcm_service_account = e("FCM_SERVICE_ACCOUNT", "")

        # The dating website's own address, e.g. dating.example.com. Live, nobody can join it before this is set.
        self.dating_host = e("DATING_HOST", "")
        self.dating_open = not self.production or bool(self.dating_host)
        # Sample people in Discover while testing on a computer (common/sample_people.py). Never on a live website.
        self.sample_people = _bool("SAMPLE_PEOPLE", True) and not self.production and not self.dating_host

        # media
        self.media_dir = e("MEDIA_DIR", os.path.join(os.path.dirname(__file__), "..", "data", "media"))
        self.public_media_base = e("PUBLIC_MEDIA_BASE", "/media")

        # video calls (WebRTC). STUN is free; TURN is your own coturn server if you run one.
        self.stun_urls = [x for x in e("STUN_URLS", "stun:stun.l.google.com:19302").split(",") if x]
        self.turn_url = e("TURN_URL", "")
        self.turn_username = e("TURN_USERNAME", "")
        self.turn_password = e("TURN_PASSWORD", "")

        # payments (companion app)
        self.payment_provider = e("PAYMENT_PROVIDER", "razorpay")  # 'razorpay', or 'mock' = always test payments (local only)
        self.commission_percent = float(e("COMMISSION_PERCENT", "10"))   # platform fee; the website text (site.js) says the same
        self.payment_window_minutes = int(e("PAYMENT_WINDOW_MINUTES", "120"))
        self.payout_hold_hours = int(e("PAYOUT_HOLD_HOURS", "24"))
        # Razorpay keys. Admins switch between test and live, and turn Razorpay on or off, from the Admin page.
        self.razorpay_test_key_id = e("RAZORPAY_TEST_KEY_ID", "")
        self.razorpay_test_key_secret = e("RAZORPAY_TEST_KEY_SECRET", "")
        self.razorpay_live_key_id = e("RAZORPAY_LIVE_KEY_ID", "")
        self.razorpay_live_key_secret = e("RAZORPAY_LIVE_KEY_SECRET", "")
        self.razorpay_webhook_secret = e("RAZORPAY_WEBHOOK_SECRET", "")
        self.razorpay_api = e("RAZORPAY_API", "https://api.razorpay.com/v1")

        # booking rules (placeholders until you decide your cancellation policy)
        self.app_tz = e("APP_TZ", "Asia/Kolkata")
        self.booking_lead_hours = int(e("BOOKING_LEAD_HOURS", "2"))
        self.booking_max_days_ahead = int(e("BOOKING_MAX_DAYS_AHEAD", "60"))
        # a request the companion doesn't answer within this many hours is turned down and the held money returned
        self.booking_accept_hours = int(e("BOOKING_ACCEPT_HOURS", "24"))
        # a booking sent to every suitable helper nearby: minutes to accept a job for today, and for tomorrow (later: the hours above)
        self.accept_today_minutes = int(e("ACCEPT_TODAY_MINUTES", "30"))
        self.accept_tomorrow_minutes = int(e("ACCEPT_TOMORROW_MINUTES", "120"))
        self.helpers_asked_at_once = int(e("HELPERS_ASKED_AT_ONCE", "10"))   # the best rated first, then the next group
        self.cancel_full_refund_hours = int(e("CANCEL_FULL_REFUND_HOURS", "24"))
        self.late_cancel_refund_percent = int(e("LATE_CANCEL_REFUND_PERCENT", "50"))

        # Google Maps for picking the meeting place when booking. A *browser* key: restrict it in Google Cloud
        # to your website addresses (HTTP referrers) and to Maps JavaScript API + Places API (New).
        # Blank = no map; people type the address by hand.
        self.google_maps_api_key = e("GOOGLE_MAPS_API_KEY", "")

        # AI Saathi (AI companions, always shown as AI). The model is chosen here; admins turn the
        # feature on or off and manage the AI characters from Admin → AI Saathi.
        #   AI_PROVIDER=openai   any OpenAI-style API: Ollama on your own computer (free), OpenAI, Groq, Gemini…
        #   AI_PROVIDER=anthropic  Claude API
        #   AI_PROVIDER=off      feature shows "not available"
        #   AI_PROVIDER=mock     fixed test replies (development and tests only)
        self.ai_provider = e("AI_PROVIDER", "openai").lower()
        self.ai_base_url = e("AI_BASE_URL", "http://127.0.0.1:11434/v1").rstrip("/")  # Ollama by default
        self.ai_model = e("AI_MODEL", "qwen2.5:7b-instruct")
        # Optional second model for choosing the best of several safe reply drafts.
        self.ai_judge_model = e("AI_JUDGE_MODEL", "").strip()
        self.ai_api_key = e("AI_API_KEY", "")
        self.ai_timeout_seconds = float(e("AI_TIMEOUT_SECONDS", "45"))
        self.ai_max_concurrent = int(e("AI_MAX_CONCURRENT", "8"))  # replies being written at once, per process
        self.ai_history_messages = int(e("AI_HISTORY_MESSAGES", "16"))  # earlier messages the AI sees
        if self.production and self.ai_provider == "mock":
            self.ai_provider = "off"

        # companion service rules
        self.services_file = e("SERVICES_FILE", os.path.join(os.path.dirname(__file__), "..", "services_catalogue.json"))


settings = Settings()
