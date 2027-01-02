"""PostgreSQL schema: one real table per table in db/schema.cql, with typed columns,
primary keys, foreign keys, check constraints and indexes.

Print the full SQL with:   python -m common.pg_schema > ../db/postgres-schema.sql
The store applies it on start-up (safe to run again; new columns are added automatically).
"""
from __future__ import annotations

from .store import TableDef, load_schema

TYPE_MAP = {
    "uuid": "uuid", "timeuuid": "uuid", "text": "text", "int": "integer", "bigint": "bigint",
    "float": "double precision", "double": "double precision", "boolean": "boolean",
    "timestamp": "timestamptz", "date": "date", "time": "time",
}

# Every table gets this hidden column so rows can expire (sign-in codes, rate limits).
EXPIRES = "_expires_at"


def pg_type(cql: str) -> str:
    cql = cql.strip().lower()
    if cql.startswith(("set<", "list<")):
        return pg_type(cql[cql.index("<") + 1:-1]) + "[]"
    if cql.startswith("map<"):
        return "jsonb"
    return TYPE_MAP[cql]


def time_col(c: str) -> str:
    """timeuuid columns get a companion column with the uuid's time, for correct ordering."""
    return f"{c}__t"


# ---------------------------------------------------------------------------
# Foreign keys: (child table, child columns, parent table, parent columns, on delete)
# Users are never hard-deleted (status = 'deleted'), so CASCADE only matters for admin clean-up.
# Left out on purpose: claim tables written *before* their parent to win a race
# (users_by_email is written after users; slot_locks and conversations_by_ref are claims),
# and history rows that must outlive a deleted plan (memberships.plan_id, membership_orders.plan_id).
# ---------------------------------------------------------------------------
U = ("users", ("user_id",))
FOREIGN_KEYS = [
    # accounts
    ("users_by_email", ("user_id",), *U, "CASCADE"),
    ("users_by_phone", ("user_id",), *U, "CASCADE"),
    ("sessions", ("user_id",), *U, "CASCADE"),
    ("devices_by_user", ("user_id",), *U, "CASCADE"),
    ("profiles", ("user_id",), *U, "CASCADE"),
    ("profiles", ("city_id",), "cities", ("city_id",), "SET NULL"),
    ("profiles_by_geohash", ("user_id",), *U, "CASCADE"),
    ("profiles_by_activity", ("user_id",), *U, "CASCADE"),
    ("photos_by_user", ("user_id",), *U, "CASCADE"),
    ("photos_by_phash", ("user_id",), *U, "CASCADE"),
    ("verifications_by_user", ("user_id",), *U, "CASCADE"),
    ("verification_queue", ("user_id",), *U, "CASCADE"),
    ("discovery_prefs", ("user_id",), *U, "CASCADE"),
    ("notifications_by_user", ("user_id",), *U, "CASCADE"),
    # safety
    ("blocks_by_blocker", ("blocker_id",), *U, "CASCADE"),
    ("blocks_by_blocker", ("blocked_id",), *U, "CASCADE"),
    ("blocks_by_blocked", ("blocked_id",), *U, "CASCADE"),
    ("blocks_by_blocked", ("blocker_id",), *U, "CASCADE"),
    ("reports", ("reporter_id",), *U, "CASCADE"),
    ("reports", ("reported_id",), *U, "CASCADE"),
    ("reports", ("handled_by",), *U, "SET NULL"),
    ("reports_by_reported", ("reported_id",), *U, "CASCADE"),
    ("reports_by_reported", ("report_id",), "reports", ("report_id",), "CASCADE"),
    ("reports_by_status", ("report_id",), "reports", ("report_id",), "CASCADE"),
    ("moderation_actions_by_user", ("user_id",), *U, "CASCADE"),
    # chat
    ("conversations_by_user", ("user_id",), *U, "CASCADE"),
    ("conversations_by_user", ("conversation_id",), "conversations", ("conversation_id",), "CASCADE"),
    ("conversation_members", ("conversation_id",), "conversations", ("conversation_id",), "CASCADE"),
    ("conversation_members", ("user_id",), *U, "CASCADE"),
    ("messages", ("conversation_id",), "conversations", ("conversation_id",), "CASCADE"),
    ("messages", ("sender_id",), *U, "CASCADE"),
    # credits and dating
    ("credit_ledger", ("user_id",), *U, "CASCADE"),
    ("credit_ledger", ("actor_id",), *U, "SET NULL"),
    ("credit_balances", ("user_id",), *U, "CASCADE"),
    ("purchases_by_user", ("user_id",), *U, "CASCADE"),
    ("swipes_by_swiper", ("swiper_id",), *U, "CASCADE"),
    ("swipes_by_swiper", ("swiped_id",), *U, "CASCADE"),
    ("likes_received", ("swiped_id",), *U, "CASCADE"),
    ("likes_received", ("swiper_id",), *U, "CASCADE"),
    ("matches", ("user_a",), *U, "CASCADE"),
    ("matches", ("user_b",), *U, "CASCADE"),
    ("matches_by_user", ("user_id",), *U, "CASCADE"),
    ("matches_by_user", ("match_id",), "matches", ("match_id",), "CASCADE"),
    ("video_consents", ("match_id",), "matches", ("match_id",), "CASCADE"),
    ("calls_by_match", ("match_id",), "matches", ("match_id",), "CASCADE"),
    # companions and bookings
    ("companion_profiles", ("user_id",), *U, "CASCADE"),
    ("companion_profiles", ("city_id",), "cities", ("city_id",), "SET NULL"),
    ("companions_by_city_activity", ("user_id",), *U, "CASCADE"),
    ("companions_by_kyc_status", ("user_id",), *U, "CASCADE"),
    ("availability_rules", ("companion_id",), *U, "CASCADE"),
    ("availability_exceptions", ("companion_id",), *U, "CASCADE"),
    ("companion_service_approvals", ("companion_id",), *U, "CASCADE"),
    ("payout_accounts", ("companion_id",), *U, "CASCADE"),
    ("bookings", ("seeker_id",), *U, "RESTRICT"),
    ("bookings", ("companion_id",), *U, "RESTRICT"),
    ("bookings_by_seeker", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("bookings_by_seeker", ("seeker_id",), *U, "CASCADE"),
    ("bookings_by_companion", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("bookings_by_companion", ("companion_id",), *U, "CASCADE"),
    ("booking_events", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("booking_events", ("actor_id",), *U, "SET NULL"),
    ("booking_checkins", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("booking_checkins", ("user_id",), *U, "CASCADE"),
    ("booking_payments", ("booking_id",), "bookings", ("booking_id",), "RESTRICT"),
    ("payments_by_provider_order", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("payments_by_status", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("payouts", ("booking_id",), "bookings", ("booking_id",), "RESTRICT"),
    ("payouts", ("companion_id",), *U, "RESTRICT"),
    ("payouts_due", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("payouts_by_status", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("refunds_by_payment", ("payment_id",), "booking_payments", ("payment_id",), "RESTRICT"),
    ("refunds_by_status", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("refunds_by_status", ("payment_id",), "booking_payments", ("payment_id",), "CASCADE"),
    ("reviews_by_booking", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("reviews_by_booking", ("reviewer_id",), *U, "CASCADE"),
    ("reviews_by_reviewee", ("reviewee_id",), *U, "CASCADE"),
    ("reviews_by_reviewee", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("open_disputes", ("booking_id",), "bookings", ("booking_id",), "CASCADE"),
    ("open_disputes", ("opened_by",), *U, "SET NULL"),
    # memberships
    ("memberships", ("user_id",), *U, "CASCADE"),
    ("memberships", ("order_id",), "membership_orders", ("order_id",), "SET NULL"),
    ("memberships", ("granted_by",), *U, "SET NULL"),
    ("membership_orders", ("user_id",), *U, "RESTRICT"),
    ("membership_orders_by_user", ("order_id",), "membership_orders", ("order_id",), "CASCADE"),
    ("membership_orders_by_user", ("user_id",), *U, "CASCADE"),
    ("membership_orders_by_provider_order", ("order_id",), "membership_orders", ("order_id",), "CASCADE"),
    ("request_counts", ("user_id",), *U, "CASCADE"),
    ("payment_settings", ("updated_by",), *U, "SET NULL"),
    ("site_settings", ("updated_by",), *U, "SET NULL"),
    # website
    ("contact_messages", ("handled_by",), *U, "SET NULL"),
    ("contact_by_status", ("message_id",), "contact_messages", ("message_id",), "CASCADE"),
    # admin audit
    ("admin_audit", ("admin_id",), *U, "RESTRICT"),
    # wallet and paid chat
    ("wallets", ("user_id",), *U, "CASCADE"),
    ("wallet_ledger", ("user_id",), *U, "CASCADE"),
    ("wallet_holds", ("user_id",), *U, "CASCADE"),
    ("wallet_recharges", ("user_id",), *U, "RESTRICT"),
    ("wallet_recharges_by_provider_order", ("order_id",), "wallet_recharges", ("order_id",), "CASCADE"),
    ("chat_sessions", ("conversation_id",), "conversations", ("conversation_id",), "CASCADE"),
    ("chat_sessions", ("seeker_id",), *U, "CASCADE"),
    ("chat_sessions", ("companion_id",), *U, "CASCADE"),
    ("chat_sessions_active", ("session_id",), "chat_sessions", ("session_id",), "CASCADE"),
    ("chat_availability", ("user_id",), *U, "CASCADE"),
    ("favorites", ("user_id",), *U, "CASCADE"),
    ("deletion_requests", ("user_id",), *U, "CASCADE"),
    ("helper_profiles", ("user_id",), *U, "CASCADE"),
    ("helper_prices", ("user_id",), *U, "CASCADE"),
    ("care_people", ("customer_id",), *U, "CASCADE"),
    ("helper_checks", ("user_id",), *U, "CASCADE"),
    ("helper_checks", ("checked_by",), *U, "SET NULL"),
    ("helper_check_emails", ("user_id",), *U, "CASCADE"),
    ("helper_check_emails", ("sent_by",), *U, "SET NULL"),
    ("helper_kyc", ("user_id",), *U, "CASCADE"),
    ("helper_police", ("user_id",), *U, "CASCADE"),
    ("helper_kyc", ("decided_by",), *U, "SET NULL"),
    ("task_photos", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("task_alerts", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("care_circle", ("owner_id", "person_id"), "care_people", ("customer_id", "person_id"), "CASCADE"),
    ("care_circle", ("member_id",), *U, "CASCADE"),
    ("care_circle_by_member", ("owner_id", "person_id"), "care_people", ("customer_id", "person_id"), "CASCADE"),
    ("care_circle_by_member", ("member_id",), *U, "CASCADE"),
    ("care_invites", ("owner_id", "person_id"), "care_people", ("customer_id", "person_id"), "CASCADE"),
    ("care_plans", ("customer_id",), *U, "RESTRICT"),
    ("care_plans", ("helper_id",), *U, "RESTRICT"),
    ("care_plans_by_user", ("plan_id",), "care_plans", ("plan_id",), "CASCADE"),
    ("area_requests", ("user_id",), *U, "CASCADE"),
    ("tasks", ("customer_id",), *U, "RESTRICT"),
    ("tasks", ("chosen_helper",), *U, "RESTRICT"),
    ("tasks_by_customer", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("task_assignments", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("task_assignments", ("helper_id",), *U, "RESTRICT"),
    ("assignments_by_helper", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("task_reviews", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("customer_ratings", ("customer_id",), *U, "CASCADE"),
    ("customer_ratings", ("task_id",), "tasks", ("task_id",), "CASCADE"),
    ("favorites", ("companion_id",), *U, "CASCADE"),
    # AI Saathi
    ("ai_settings", ("updated_by",), *U, "SET NULL"),
    ("ai_chats_by_user", ("user_id",), *U, "CASCADE"),
    ("ai_chats_by_user", ("persona_id",), "ai_personas", ("persona_id",), "CASCADE"),
    ("ai_messages", ("user_id",), *U, "CASCADE"),
    ("ai_messages", ("persona_id",), "ai_personas", ("persona_id",), "CASCADE"),
    ("ai_usage", ("user_id",), *U, "CASCADE"),
]

# Extra unique keys a foreign key needs to point at.
UNIQUES = [("booking_payments", ("payment_id",)), ("ai_personas", ("persona_id",))]

# Rules the database itself enforces, whatever the code does.
CHECKS = [
    ("users", "users_role_ck", "role IN ('member','seeker','companion','admin')"),
    ("users", "users_status_ck2", "status IN ('active','paused','suspended','banned','deleted','deactivated')"),
    ("users", "users_prefers_ck", "prefers IS NULL OR prefers IN ('women','men','anyone')"),
    ("users", "users_pincode_ck", "pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'"),
    ("bookings", "bookings_status_ck", "status IN ('requested','accepted','paid','in_progress','completed','declined','expired','cancelled','no_show','disputed')"),
    ("bookings", "bookings_amount_ck", "amount_paise >= 0 AND rate_paise >= 0 AND (commission_paise IS NULL OR commission_paise >= 0)"),
    ("bookings", "bookings_time_ck", "ends_at > starts_at"),
    ("bookings", "bookings_people_ck", "seeker_id <> companion_id"),
    ("booking_payments", "booking_payments_amount_ck", "amount_paise > 0"),
    ("refunds_by_payment", "refunds_amount_ck", "amount_paise > 0"),
    ("payouts", "payouts_amount_ck", "amount_paise >= 0"),
    ("reviews_by_booking", "reviews_rating_ck", "rating BETWEEN 1 AND 5"),
    ("reviews_by_reviewee", "reviews2_rating_ck", "rating BETWEEN 1 AND 5"),
    ("credit_balances", "credit_balances_ck", "balance >= 0"),
    ("companion_profiles", "companion_rate_ck", "hourly_rate_paise IS NULL OR hourly_rate_paise > 0"),
    ("membership_plans", "plans_ck", "price_paise > 0 AND days > 0 AND credits >= 0 AND requests_per_day >= 0"),
    ("membership_orders", "orders_status_ck", "status IN ('created','paid','failed','refunded')"),
    ("membership_orders", "orders_amount_ck", "amount_paise > 0"),
    ("membership_orders", "orders_card_ck", "card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$'"),
    ("payment_settings", "pay_settings_ck", "razorpay_mode IN ('test','live') AND booking_method IN ('manual_upi','razorpay')"),
    ("request_counts", "request_counts_ck", "count >= 0"),
    ("jobs", "jobs_status_ck", "status IN ('queued','running','done','failed')"),
    ("bookings", "bookings_pincode_ck", "place_pincode IS NULL OR place_pincode ~ '^[1-9][0-9]{5}$'"),
    ("bookings", "bookings_latlon_ck", "(place_lat IS NULL OR place_lat BETWEEN -90 AND 90) AND (place_lon IS NULL OR place_lon BETWEEN -180 AND 180)"),
    ("wallets", "wallets_ck", "balance_paise >= 0 AND held_paise >= 0 AND held_paise <= balance_paise"),
    ("wallet_holds", "wallet_holds_ck", "amount_paise > 0 AND status IN ('held','charged','released')"),
    ("wallet_recharges", "wallet_recharges_ck", "amount_paise > 0 AND status IN ('created','paid','failed')"),
    ("chat_sessions", "chat_sessions_ck2", "rate_paise > 0 AND minutes_billed >= 0 AND status IN ('requested','active','ended')"),
    ("chat_availability", "chat_availability_ck", "missed >= 0"),
    ("deletion_requests", "deletion_requests_ck", "status IN ('pending','deleted','restored')"),
    ("task_settings", "task_settings_ck", "margin_percent BETWEEN 0 AND 60"),
    ("service_items", "service_items_ck", "price_paise >= 0 AND price_type IN ('fixed','hourly')"),
    ("helper_profiles", "helper_profiles_ck", "status IN ('pending','approved','rejected','paused')"),
    ("helper_prices", "helper_prices_ck", "price_paise > 0"),
    ("tasks", "tasks_ck", "amount_paise > 0 AND fee_paise >= 0 AND fee_paise <= amount_paise AND kind IN ('task','shift') AND "
                          "status IN ('open','assigned','in_progress','done','completed','cancelled','expired','disputed')"),
    ("tasks", "tasks_pay_mode_ck", "pay_mode IS NULL OR pay_mode IN ('wallet','direct')"),
    ("task_assignments", "task_assignments_ck", "status IN ('assigned','started','finished','paid','left')"),
    ("task_reviews", "task_reviews_ck", "rating BETWEEN 1 AND 5"),
    ("customer_ratings", "customer_ratings_ck", "rating BETWEEN 1 AND 5"),
    ("helper_checks", "helper_checks_ck", "status IN ('passed','failed','pending') AND kind IN ('id','address','police','references')"),
    ("helper_check_emails", "helper_check_emails_ck", "kind IN ('id','face','police')"),
    ("helper_police", "helper_police_ck", "status IN ('sent','rejected')"),
    ("helper_kyc", "helper_kyc_ck", "status IN ('submitted','approved','rejected') AND id_type IN ('aadhaar','voter_id','driving_licence','passport') AND length(id_last4) = 4"),
    ("care_plans", "care_plans_ck", "visit_paise > 0 AND status IN ('asked','active','paused','declined','ended')"),
    ("sites", "sites_ck", "dark_mode IN ('auto','off') AND radius BETWEEN 0 AND 40 AND site_key ~ '^[a-z][a-z0-9_]{1,30}$' "
                          "AND (schema_name IS NULL OR schema_name ~ '^site_[a-z0-9_]{2,40}$') "
                          "AND (layout IS NULL OR layout IN ('helpers','care','companion'))"),
    ("companion_profiles", "companion_chat_rate_ck", "chat_rate_paise IS NULL OR chat_rate_paise > 0"),
    ("ai_personas", "ai_personas_age_ck", "age BETWEEN 21 AND 70"),
    ("ai_personas", "ai_personas_gender_ck", "gender IN ('female','male')"),
    ("ai_messages", "ai_messages_role_ck", "role IN ('user','ai')"),
    ("ai_settings", "ai_settings_ck", "daily_messages >= 0"),
    ("ai_usage", "ai_usage_ck", "count >= 0"),
]

# Lookups the admin screens and services run that are not on a primary key.
INDEXES = [
    ("users", ("app", "created_at")),
    ("users", ("email",)),
    ("bookings", ("created_at",)),
    ("bookings", ("status",)),
    ("bookings", ("seeker_id",)),
    ("bookings", ("companion_id",)),
    ("membership_orders", ("user_id",)),
    ("membership_orders", ("app", "created_at")),
    ("reports", ("reported_id",)),
    ("messages", ("sender_id",)),
    ("booking_payments", ("created_at",)),
    ("admin_audit", ("target_id",)),
    ("jobs", ("status", "run_after")),
    ("wallet_recharges", ("user_id",)),
    ("chat_sessions", ("seeker_id",)),
]


# Columns that need more than "ADD COLUMN IF NOT EXISTS" when added to an existing database.
SPECIAL_COLUMNS = {
    # users that existed before this column are test/sample accounts
    ("users", "is_fake"): """DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_fake') THEN
    ALTER TABLE users ADD COLUMN is_fake boolean;
    UPDATE users SET is_fake = true;
  END IF;
END $$;
ALTER TABLE users ALTER COLUMN is_fake SET DEFAULT false;
UPDATE users SET is_fake = false WHERE is_fake IS NULL;
ALTER TABLE users ALTER COLUMN is_fake SET NOT NULL;""",
}


def table_sql(td: TableDef) -> list[str]:
    cols = []
    for c, t in td.columns.items():
        null = " NOT NULL" if c in td.key else ""
        cols.append(f"  {c} {pg_type(t)}{null}")
        if t == "timeuuid":
            cols.append(f"  {time_col(c)} bigint")
    cols.append(f"  {EXPIRES} timestamptz")
    cols.append(f"  CONSTRAINT {td.name}_pkey PRIMARY KEY ({', '.join(td.key)})")
    out = [f"CREATE TABLE IF NOT EXISTS {td.name} (\n" + ",\n".join(cols) + "\n);"]
    # columns added to the schema later
    for c, t in td.columns.items():
        if (td.name, c) in SPECIAL_COLUMNS:
            out.append(SPECIAL_COLUMNS[(td.name, c)])
        elif c not in td.key:
            out.append(f"ALTER TABLE {td.name} ADD COLUMN IF NOT EXISTS {c} {pg_type(t)};")
            if t == "timeuuid":
                out.append(f"ALTER TABLE {td.name} ADD COLUMN IF NOT EXISTS {time_col(c)} bigint;")
    out.append(f"ALTER TABLE {td.name} ADD COLUMN IF NOT EXISTS {EXPIRES} timestamptz;")
    if td.ttl:
        out.append(f"CREATE INDEX IF NOT EXISTS {td.name}_expires_idx ON {td.name} ({EXPIRES}) WHERE {EXPIRES} IS NOT NULL;")
    return out


# Profile views and site visits: append-only logs written with plain SQL by the profile service.
EXTRA_SQL = """
CREATE TABLE IF NOT EXISTS profile_clicks (
  click_id bigserial PRIMARY KEY,
  app text NOT NULL DEFAULT 'companion',
  profile_key text NOT NULL,
  profile_name text,
  viewer_user_id uuid,
  viewer_name text,
  source text DEFAULT 'profile',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_profile_clicks_app_key ON profile_clicks (app, profile_key);
CREATE INDEX IF NOT EXISTS idx_profile_clicks_viewer ON profile_clicks (viewer_user_id);
ALTER TABLE profile_clicks ADD COLUMN IF NOT EXISTS viewer_key text;   -- user id, or a hash of the address: one view each
CREATE INDEX IF NOT EXISTS idx_profile_clicks_dedup ON profile_clicks (app, profile_key, viewer_key, created_at);

CREATE TABLE IF NOT EXISTS site_visits (
  visit_id bigserial PRIMARY KEY,
  app text NOT NULL DEFAULT 'companion',
  viewer_user_id uuid,
  viewer_name text,
  path text,
  referrer text,
  ip_address text,
  country text,
  region text,
  city text,
  timezone text,
  language text,
  user_agent text,
  device_type text,
  browser text,
  os_name text,
  screen text,
  viewport text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE site_visits ADD COLUMN IF NOT EXISTS details_ok boolean;   -- the visitor accepted the cookie notice; empty: from before it was asked
CREATE INDEX IF NOT EXISTS idx_site_visits_app_created ON site_visits (app, created_at);
CREATE INDEX IF NOT EXISTS idx_site_visits_dedup ON site_visits (app, ip_address, created_at);
"""

# Old check rules that were replaced (a changed rule gets a new name, and the old one is removed here).
DROPPED_CHECKS = [("chat_sessions", "chat_sessions_ck"), ("users", "users_status_ck")]


def _guard(name: str, sql: str) -> str:
    """ADD CONSTRAINT has no IF NOT EXISTS, so skip it when it is already there."""
    return (f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '{name}') THEN "
            f"{sql}; END IF; END $$;")


def schema_sql(schema: dict[str, TableDef] | None = None) -> str:
    schema = schema or load_schema()
    parts = ["-- Generated from db/schema.cql by services/common/pg_schema.py. Do not edit by hand.",
             "SET client_min_messages = warning;", ""]
    for td in schema.values():
        parts += table_sql(td)
        parts.append("")
    parts.append("-- unique keys that foreign keys point at")
    for t, cols in UNIQUES:
        name = f"{t}_{'_'.join(cols)}_uq"
        parts.append(_guard(name, f"ALTER TABLE {t} ADD CONSTRAINT {name} UNIQUE ({', '.join(cols)})"))
    parts.append("\n-- foreign keys")
    for child, ccols, parent, pcols, on_delete in FOREIGN_KEYS:
        if child not in schema or parent not in schema:
            raise ValueError(f"foreign key refers to an unknown table: {child} -> {parent}")
        name = f"fk_{child}_{'_'.join(ccols)}"[:63]
        parts.append(_guard(name, f"ALTER TABLE {child} ADD CONSTRAINT {name} FOREIGN KEY ({', '.join(ccols)}) "
                                  f"REFERENCES {parent} ({', '.join(pcols)}) ON DELETE {on_delete}"))
        parts.append(f"CREATE INDEX IF NOT EXISTS {name}_idx ON {child} ({', '.join(ccols)});")
    parts.append("\n-- check constraints")
    for t, name in DROPPED_CHECKS:   # replaced by a newer rule
        parts.append(f"ALTER TABLE IF EXISTS {t} DROP CONSTRAINT IF EXISTS {name};")
    for t, name, expr in CHECKS:
        parts.append(_guard(name, f"ALTER TABLE {t} ADD CONSTRAINT {name} CHECK ({expr})"))
    parts.append("\n-- indexes for admin screens and lookups")
    for t, cols in INDEXES:
        parts.append(f"CREATE INDEX IF NOT EXISTS {t}_{'_'.join(cols)}_idx ON {t} ({', '.join(cols)});")
    parts.append("\n-- tables written with plain SQL (not in schema.cql)")
    parts.append(EXTRA_SQL.strip())
    return "\n".join(parts) + "\n"


if __name__ == "__main__":
    print(schema_sql())
