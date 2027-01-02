-- Generated from db/schema.cql by services/common/pg_schema.py. Do not edit by hand.
SET client_min_messages = warning;

CREATE TABLE IF NOT EXISTS users (
  user_id uuid NOT NULL,
  app text,
  role text,
  email text,
  email_verified_at timestamptz,
  password_hash text,
  date_of_birth date,
  gender text,
  prefers text,
  pincode text,
  state text,
  district text,
  address_line text,
  phone text,
  is_fake boolean,
  status text,
  created_at timestamptz,
  last_active_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT users_pkey PRIMARY KEY (user_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth date;
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS prefers text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS address_line text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'is_fake') THEN
    ALTER TABLE users ADD COLUMN is_fake boolean;
    UPDATE users SET is_fake = true;
  END IF;
END $$;
ALTER TABLE users ALTER COLUMN is_fake SET DEFAULT false;
UPDATE users SET is_fake = false WHERE is_fake IS NULL;
ALTER TABLE users ALTER COLUMN is_fake SET NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS users_by_email (
  app text NOT NULL,
  email text NOT NULL,
  user_id uuid,
  _expires_at timestamptz,
  CONSTRAINT users_by_email_pkey PRIMARY KEY (app, email)
);
ALTER TABLE users_by_email ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE users_by_email ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS users_by_phone (
  app text NOT NULL,
  phone_hash text NOT NULL,
  user_id uuid,
  _expires_at timestamptz,
  CONSTRAINT users_by_phone_pkey PRIMARY KEY (app, phone_hash)
);
ALTER TABLE users_by_phone ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE users_by_phone ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS otp_codes (
  app text NOT NULL,
  email text NOT NULL,
  created_at timestamptz NOT NULL,
  code_hash text,
  attempts integer,
  used boolean,
  _expires_at timestamptz,
  CONSTRAINT otp_codes_pkey PRIMARY KEY (app, email, created_at)
);
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS code_hash text;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS attempts integer;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS used boolean;
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS otp_codes_expires_idx ON otp_codes (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS sessions (
  refresh_hash text NOT NULL,
  user_id uuid,
  device_label text,
  created_at timestamptz,
  expires_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT sessions_pkey PRIMARY KEY (refresh_hash)
);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS device_label text;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS devices_by_user (
  user_id uuid NOT NULL,
  push_token text NOT NULL,
  platform text,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT devices_by_user_pkey PRIMARY KEY (user_id, push_token)
);
ALTER TABLE devices_by_user ADD COLUMN IF NOT EXISTS platform text;
ALTER TABLE devices_by_user ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE devices_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS profiles (
  user_id uuid NOT NULL,
  app text,
  display_name text,
  bio text,
  gender text,
  birth_year integer,
  city_id integer,
  lat double precision,
  lon double precision,
  geohash5 text,
  height_cm integer,
  job_title text,
  languages text[],
  activity_slugs text[],
  relationship_goal text,
  ai_simulation_enabled boolean,
  is_verified boolean,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT profiles_pkey PRIMARY KEY (user_id)
);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS birth_year integer;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS city_id integer;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lon double precision;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS geohash5 text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS height_cm integer;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS job_title text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS languages text[];
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS activity_slugs text[];
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS relationship_goal text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ai_simulation_enabled boolean;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_verified boolean;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS profiles_by_geohash (
  app text NOT NULL,
  geohash5 text NOT NULL,
  user_id uuid NOT NULL,
  display_name text,
  gender text,
  birth_year integer,
  activity_slugs text[],
  is_verified boolean,
  cover_photo text,
  ai_simulation_enabled boolean,
  last_active_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT profiles_by_geohash_pkey PRIMARY KEY (app, geohash5, user_id)
);
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS birth_year integer;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS activity_slugs text[];
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS is_verified boolean;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS cover_photo text;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS ai_simulation_enabled boolean;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS last_active_at timestamptz;
ALTER TABLE profiles_by_geohash ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS profiles_by_activity (
  app text NOT NULL,
  activity_slug text NOT NULL,
  geohash4 text NOT NULL,
  user_id uuid NOT NULL,
  display_name text,
  gender text,
  birth_year integer,
  cover_photo text,
  ai_simulation_enabled boolean,
  _expires_at timestamptz,
  CONSTRAINT profiles_by_activity_pkey PRIMARY KEY (app, activity_slug, geohash4, user_id)
);
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS birth_year integer;
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS cover_photo text;
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS ai_simulation_enabled boolean;
ALTER TABLE profiles_by_activity ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS photos_by_user (
  user_id uuid NOT NULL,
  position integer NOT NULL,
  photo_id uuid,
  storage_key text,
  status text,
  nsfw_score double precision,
  has_text boolean,
  phash bigint,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT photos_by_user_pkey PRIMARY KEY (user_id, position)
);
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS photo_id uuid;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS storage_key text;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS nsfw_score double precision;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS has_text boolean;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS phash bigint;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE photos_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS photos_by_phash (
  phash bigint NOT NULL,
  photo_id uuid NOT NULL,
  user_id uuid,
  _expires_at timestamptz,
  CONSTRAINT photos_by_phash_pkey PRIMARY KEY (phash, photo_id)
);
ALTER TABLE photos_by_phash ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE photos_by_phash ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS cities (
  city_id integer NOT NULL,
  name text,
  state text,
  lat double precision,
  lon double precision,
  geohash5 text,
  _expires_at timestamptz,
  CONSTRAINT cities_pkey PRIMARY KEY (city_id)
);
ALTER TABLE cities ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS lon double precision;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS geohash5 text;
ALTER TABLE cities ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS activities (
  slug text NOT NULL,
  name text,
  apps text[],
  _expires_at timestamptz,
  CONSTRAINT activities_pkey PRIMARY KEY (slug)
);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS apps text[];
ALTER TABLE activities ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS verifications_by_user (
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  verification_id uuid NOT NULL,
  kind text,
  evidence_key text,
  challenge text,
  face_score double precision,
  status text,
  reviewed_by uuid,
  reason text,
  decided_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT verifications_by_user_pkey PRIMARY KEY (user_id, created_at, verification_id)
);
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS evidence_key text;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS challenge text;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS face_score double precision;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS reviewed_by uuid;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE verifications_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS verification_queue (
  status text NOT NULL,
  day date NOT NULL,
  created_at timestamptz NOT NULL,
  verification_id uuid NOT NULL,
  user_id uuid,
  kind text,
  _expires_at timestamptz,
  CONSTRAINT verification_queue_pkey PRIMARY KEY (status, day, created_at, verification_id)
);
ALTER TABLE verification_queue ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE verification_queue ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE verification_queue ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS blocks_by_blocker (
  blocker_id uuid NOT NULL,
  blocked_id uuid NOT NULL,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT blocks_by_blocker_pkey PRIMARY KEY (blocker_id, blocked_id)
);
ALTER TABLE blocks_by_blocker ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE blocks_by_blocker ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS blocks_by_blocked (
  blocked_id uuid NOT NULL,
  blocker_id uuid NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT blocks_by_blocked_pkey PRIMARY KEY (blocked_id, blocker_id)
);
ALTER TABLE blocks_by_blocked ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS reports (
  report_id uuid NOT NULL,
  reporter_id uuid,
  reported_id uuid,
  context_type text,
  context_id text,
  reason text,
  details text,
  status text,
  handled_by uuid,
  created_at timestamptz,
  closed_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT reports_pkey PRIMARY KEY (report_id)
);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reporter_id uuid;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reported_id uuid;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS context_type text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS context_id text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS details text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS handled_by uuid;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS reports_by_status (
  status text NOT NULL,
  day date NOT NULL,
  created_at timestamptz NOT NULL,
  report_id uuid NOT NULL,
  reported_id uuid,
  reason text,
  _expires_at timestamptz,
  CONSTRAINT reports_by_status_pkey PRIMARY KEY (status, day, created_at, report_id)
);
ALTER TABLE reports_by_status ADD COLUMN IF NOT EXISTS reported_id uuid;
ALTER TABLE reports_by_status ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE reports_by_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS reports_by_reported (
  reported_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  report_id uuid NOT NULL,
  reason text,
  _expires_at timestamptz,
  CONSTRAINT reports_by_reported_pkey PRIMARY KEY (reported_id, created_at, report_id)
);
ALTER TABLE reports_by_reported ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE reports_by_reported ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS moderation_actions_by_user (
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  action_id uuid NOT NULL,
  action text,
  reason text,
  admin_id uuid,
  report_id uuid,
  expires_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT moderation_actions_by_user_pkey PRIMARY KEY (user_id, created_at, action_id)
);
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS action text;
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS admin_id uuid;
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS report_id uuid;
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE moderation_actions_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS conversations (
  conversation_id uuid NOT NULL,
  app text,
  kind text,
  ref_id uuid,
  member_ids uuid[],
  created_at timestamptz,
  closed_at timestamptz,
  booking_id uuid,
  _expires_at timestamptz,
  CONSTRAINT conversations_pkey PRIMARY KEY (conversation_id)
);
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ref_id uuid;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS member_ids uuid[];
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS conversations_by_user (
  user_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  other_user_id uuid,
  other_name text,
  last_message_at timestamptz,
  preview text,
  unread_count integer,
  closed boolean,
  _expires_at timestamptz,
  CONSTRAINT conversations_by_user_pkey PRIMARY KEY (user_id, conversation_id)
);
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS other_user_id uuid;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS other_name text;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS last_message_at timestamptz;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS preview text;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS unread_count integer;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS closed boolean;
ALTER TABLE conversations_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  last_read_id uuid,
  last_read_id__t bigint,
  contact_shared boolean,
  _expires_at timestamptz,
  CONSTRAINT conversation_members_pkey PRIMARY KEY (conversation_id, user_id)
);
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS last_read_id uuid;
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS last_read_id__t bigint;
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS contact_shared boolean;
ALTER TABLE conversation_members ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS messages (
  conversation_id uuid NOT NULL,
  bucket text NOT NULL,
  message_id uuid NOT NULL,
  message_id__t bigint,
  sender_id uuid,
  body text,
  media_key text,
  flagged boolean,
  deleted boolean,
  _expires_at timestamptz,
  CONSTRAINT messages_pkey PRIMARY KEY (conversation_id, bucket, message_id)
);
ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_id uuid;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_key text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS flagged boolean;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted boolean;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS notifications_by_user (
  user_id uuid NOT NULL,
  notification_id uuid NOT NULL,
  notification_id__t bigint,
  kind text,
  payload text,
  read boolean,
  _expires_at timestamptz,
  CONSTRAINT notifications_by_user_pkey PRIMARY KEY (user_id, notification_id)
);
ALTER TABLE notifications_by_user ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE notifications_by_user ADD COLUMN IF NOT EXISTS payload text;
ALTER TABLE notifications_by_user ADD COLUMN IF NOT EXISTS read boolean;
ALTER TABLE notifications_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS notifications_by_user_expires_idx ON notifications_by_user (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS products (
  sku text NOT NULL,
  app text,
  credits integer,
  price_paise bigint,
  valid_days integer,
  active boolean,
  _expires_at timestamptz,
  CONSTRAINT products_pkey PRIMARY KEY (sku)
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE products ADD COLUMN IF NOT EXISTS credits integer;
ALTER TABLE products ADD COLUMN IF NOT EXISTS price_paise bigint;
ALTER TABLE products ADD COLUMN IF NOT EXISTS valid_days integer;
ALTER TABLE products ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE products ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS purchases_by_user (
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  purchase_id uuid NOT NULL,
  sku text,
  channel text,
  provider_order_id text,
  provider_txn_id text,
  amount_paise bigint,
  status text,
  _expires_at timestamptz,
  CONSTRAINT purchases_by_user_pkey PRIMARY KEY (user_id, created_at, purchase_id)
);
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS sku text;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS channel text;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS provider_txn_id text;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE purchases_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS purchases_by_provider (
  channel text NOT NULL,
  provider_order_id text NOT NULL,
  purchase_id uuid,
  user_id uuid,
  status text,
  _expires_at timestamptz,
  CONSTRAINT purchases_by_provider_pkey PRIMARY KEY (channel, provider_order_id)
);
ALTER TABLE purchases_by_provider ADD COLUMN IF NOT EXISTS purchase_id uuid;
ALTER TABLE purchases_by_provider ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE purchases_by_provider ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE purchases_by_provider ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS credit_ledger (
  user_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  entry_id__t bigint,
  delta integer,
  reason text,
  ref_type text,
  ref_id text,
  expires_at timestamptz,
  balance_after integer,
  actor_id uuid,
  _expires_at timestamptz,
  CONSTRAINT credit_ledger_pkey PRIMARY KEY (user_id, entry_id)
);
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS delta integer;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS ref_type text;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS ref_id text;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS balance_after integer;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS actor_id uuid;
ALTER TABLE credit_ledger ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS credit_balances (
  user_id uuid NOT NULL,
  balance integer,
  version integer,
  _expires_at timestamptz,
  CONSTRAINT credit_balances_pkey PRIMARY KEY (user_id)
);
ALTER TABLE credit_balances ADD COLUMN IF NOT EXISTS balance integer;
ALTER TABLE credit_balances ADD COLUMN IF NOT EXISTS version integer;
ALTER TABLE credit_balances ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS webhook_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  payload text,
  received_at timestamptz,
  processed_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT webhook_events_pkey PRIMARY KEY (provider, event_id)
);
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS payload text;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS received_at timestamptz;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS processed_at timestamptz;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS discovery_prefs (
  user_id uuid NOT NULL,
  min_age integer,
  max_age integer,
  max_km integer,
  genders text[],
  activity_slugs text[],
  incognito boolean,
  _expires_at timestamptz,
  CONSTRAINT discovery_prefs_pkey PRIMARY KEY (user_id)
);
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS min_age integer;
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS max_age integer;
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS max_km integer;
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS genders text[];
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS activity_slugs text[];
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS incognito boolean;
ALTER TABLE discovery_prefs ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS swipes_by_swiper (
  swiper_id uuid NOT NULL,
  swiped_id uuid NOT NULL,
  direction text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT swipes_by_swiper_pkey PRIMARY KEY (swiper_id, swiped_id)
);
ALTER TABLE swipes_by_swiper ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE swipes_by_swiper ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE swipes_by_swiper ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS likes_received (
  swiped_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  swiper_id uuid NOT NULL,
  direction text,
  note text,
  _expires_at timestamptz,
  CONSTRAINT likes_received_pkey PRIMARY KEY (swiped_id, created_at, swiper_id)
);
ALTER TABLE likes_received ADD COLUMN IF NOT EXISTS direction text;
ALTER TABLE likes_received ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE likes_received ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS matches (
  match_id uuid NOT NULL,
  user_a uuid,
  user_b uuid,
  created_at timestamptz,
  unmatched_by uuid,
  unmatched_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT matches_pkey PRIMARY KEY (match_id)
);
ALTER TABLE matches ADD COLUMN IF NOT EXISTS user_a uuid;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS user_b uuid;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS unmatched_by uuid;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS unmatched_at timestamptz;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS matches_by_pair (
  user_a uuid NOT NULL,
  user_b uuid NOT NULL,
  match_id uuid,
  _expires_at timestamptz,
  CONSTRAINT matches_by_pair_pkey PRIMARY KEY (user_a, user_b)
);
ALTER TABLE matches_by_pair ADD COLUMN IF NOT EXISTS match_id uuid;
ALTER TABLE matches_by_pair ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS matches_by_user (
  user_id uuid NOT NULL,
  match_id uuid NOT NULL,
  other_user_id uuid,
  created_at timestamptz,
  active boolean,
  _expires_at timestamptz,
  CONSTRAINT matches_by_user_pkey PRIMARY KEY (user_id, match_id)
);
ALTER TABLE matches_by_user ADD COLUMN IF NOT EXISTS other_user_id uuid;
ALTER TABLE matches_by_user ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE matches_by_user ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE matches_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS active_boosts (
  app text NOT NULL,
  geohash5 text NOT NULL,
  user_id uuid NOT NULL,
  ends_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT active_boosts_pkey PRIMARY KEY (app, geohash5, user_id)
);
ALTER TABLE active_boosts ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE active_boosts ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS active_boosts_expires_idx ON active_boosts (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS video_consents (
  match_id uuid NOT NULL,
  user_id uuid NOT NULL,
  allowed boolean,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT video_consents_pkey PRIMARY KEY (match_id, user_id)
);
ALTER TABLE video_consents ADD COLUMN IF NOT EXISTS allowed boolean;
ALTER TABLE video_consents ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE video_consents ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS calls_by_match (
  match_id uuid NOT NULL,
  started_at timestamptz NOT NULL,
  call_id uuid NOT NULL,
  started_by uuid,
  room_name text,
  ended_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT calls_by_match_pkey PRIMARY KEY (match_id, started_at, call_id)
);
ALTER TABLE calls_by_match ADD COLUMN IF NOT EXISTS started_by uuid;
ALTER TABLE calls_by_match ADD COLUMN IF NOT EXISTS room_name text;
ALTER TABLE calls_by_match ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE calls_by_match ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS companion_profiles (
  user_id uuid NOT NULL,
  hourly_rate_paise bigint,
  min_hours integer,
  max_hours integer,
  accepting boolean,
  kyc_status text,
  payout_account_ref text,
  city_id integer,
  activity_slugs text[],
  rating_sum bigint,
  rating_count integer,
  chat_rate_paise bigint,
  _expires_at timestamptz,
  CONSTRAINT companion_profiles_pkey PRIMARY KEY (user_id)
);
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS hourly_rate_paise bigint;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS min_hours integer;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS max_hours integer;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS accepting boolean;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS kyc_status text;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS payout_account_ref text;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS city_id integer;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS activity_slugs text[];
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS rating_sum bigint;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS rating_count integer;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS chat_rate_paise bigint;
ALTER TABLE companion_profiles ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS companions_by_city_activity (
  city_id integer NOT NULL,
  activity_slug text NOT NULL,
  user_id uuid NOT NULL,
  display_name text,
  gender text,
  hourly_rate_paise bigint,
  rating_avg double precision,
  is_verified boolean,
  cover_photo text,
  _expires_at timestamptz,
  CONSTRAINT companions_by_city_activity_pkey PRIMARY KEY (city_id, activity_slug, user_id)
);
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS hourly_rate_paise bigint;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS rating_avg double precision;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS is_verified boolean;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS cover_photo text;
ALTER TABLE companions_by_city_activity ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS availability_rules (
  companion_id uuid NOT NULL,
  weekday integer NOT NULL,
  start_time time NOT NULL,
  end_time time,
  _expires_at timestamptz,
  CONSTRAINT availability_rules_pkey PRIMARY KEY (companion_id, weekday, start_time)
);
ALTER TABLE availability_rules ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE availability_rules ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS availability_exceptions (
  companion_id uuid NOT NULL,
  day date NOT NULL,
  start_time time NOT NULL,
  end_time time,
  available boolean,
  _expires_at timestamptz,
  CONSTRAINT availability_exceptions_pkey PRIMARY KEY (companion_id, day, start_time)
);
ALTER TABLE availability_exceptions ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE availability_exceptions ADD COLUMN IF NOT EXISTS available boolean;
ALTER TABLE availability_exceptions ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS slot_locks (
  companion_id uuid NOT NULL,
  day date NOT NULL,
  slot_start time NOT NULL,
  booking_id uuid,
  _expires_at timestamptz,
  CONSTRAINT slot_locks_pkey PRIMARY KEY (companion_id, day, slot_start)
);
ALTER TABLE slot_locks ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE slot_locks ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS bookings (
  booking_id uuid NOT NULL,
  seeker_id uuid,
  companion_id uuid,
  activity_slug text,
  day date,
  start_time time,
  end_time time,
  starts_at timestamptz,
  ends_at timestamptz,
  place_name text,
  place_address text,
  place_area text,
  place_landmark text,
  place_city text,
  place_pincode text,
  place_state text,
  place_district text,
  place_google_id text,
  place_lat double precision,
  place_lon double precision,
  status text,
  rate_paise bigint,
  amount_paise bigint,
  commission_paise bigint,
  cancelled_by uuid,
  cancel_reason text,
  created_at timestamptz,
  pay_by timestamptz,
  note text,
  filming_ok_seeker boolean,
  filming_ok_companion boolean,
  _expires_at timestamptz,
  CONSTRAINT bookings_pkey PRIMARY KEY (booking_id)
);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS seeker_id uuid;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS activity_slug text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS day date;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_name text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_address text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_area text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_landmark text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_city text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_pincode text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_state text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_district text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_google_id text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_lat double precision;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS place_lon double precision;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS rate_paise bigint;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS commission_paise bigint;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS pay_by timestamptz;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS filming_ok_seeker boolean;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS filming_ok_companion boolean;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS bookings_by_seeker (
  seeker_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  booking_id uuid NOT NULL,
  companion_id uuid,
  status text,
  amount_paise bigint,
  _expires_at timestamptz,
  CONSTRAINT bookings_by_seeker_pkey PRIMARY KEY (seeker_id, starts_at, booking_id)
);
ALTER TABLE bookings_by_seeker ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE bookings_by_seeker ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE bookings_by_seeker ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE bookings_by_seeker ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS bookings_by_companion (
  companion_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  booking_id uuid NOT NULL,
  seeker_id uuid,
  status text,
  amount_paise bigint,
  _expires_at timestamptz,
  CONSTRAINT bookings_by_companion_pkey PRIMARY KEY (companion_id, starts_at, booking_id)
);
ALTER TABLE bookings_by_companion ADD COLUMN IF NOT EXISTS seeker_id uuid;
ALTER TABLE bookings_by_companion ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE bookings_by_companion ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE bookings_by_companion ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS booking_events (
  booking_id uuid NOT NULL,
  event_id uuid NOT NULL,
  event_id__t bigint,
  from_status text,
  to_status text,
  actor_id uuid,
  note text,
  _expires_at timestamptz,
  CONSTRAINT booking_events_pkey PRIMARY KEY (booking_id, event_id)
);
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS from_status text;
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS to_status text;
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS actor_id uuid;
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS booking_checkins (
  booking_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  checkin_id uuid NOT NULL,
  user_id uuid,
  kind text,
  lat double precision,
  lon double precision,
  _expires_at timestamptz,
  CONSTRAINT booking_checkins_pkey PRIMARY KEY (booking_id, created_at, checkin_id)
);
ALTER TABLE booking_checkins ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE booking_checkins ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE booking_checkins ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE booking_checkins ADD COLUMN IF NOT EXISTS lon double precision;
ALTER TABLE booking_checkins ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS booking_payments (
  booking_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  provider_order_id text,
  provider_payment_id text,
  amount_paise bigint,
  fee_paise bigint,
  status text,
  captured_at timestamptz,
  created_at timestamptz,
  method text,
  card_last4 text,
  _expires_at timestamptz,
  CONSTRAINT booking_payments_pkey PRIMARY KEY (booking_id, payment_id)
);
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS provider_payment_id text;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS fee_paise bigint;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS captured_at timestamptz;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS method text;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS card_last4 text;
ALTER TABLE booking_payments ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payments_by_provider_order (
  provider_order_id text NOT NULL,
  booking_id uuid,
  payment_id uuid,
  _expires_at timestamptz,
  CONSTRAINT payments_by_provider_order_pkey PRIMARY KEY (provider_order_id)
);
ALTER TABLE payments_by_provider_order ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE payments_by_provider_order ADD COLUMN IF NOT EXISTS payment_id uuid;
ALTER TABLE payments_by_provider_order ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payouts (
  booking_id uuid NOT NULL,
  companion_id uuid,
  provider_transfer_id text,
  amount_paise bigint,
  on_hold boolean,
  release_after timestamptz,
  sent_at timestamptz,
  failure_reason text,
  status text,
  _expires_at timestamptz,
  CONSTRAINT payouts_pkey PRIMARY KEY (booking_id)
);
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS provider_transfer_id text;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS on_hold boolean;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS release_after timestamptz;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS failure_reason text;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payouts_due (
  due_day date NOT NULL,
  release_after timestamptz NOT NULL,
  booking_id uuid NOT NULL,
  companion_id uuid,
  amount_paise bigint,
  _expires_at timestamptz,
  CONSTRAINT payouts_due_pkey PRIMARY KEY (due_day, release_after, booking_id)
);
ALTER TABLE payouts_due ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE payouts_due ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE payouts_due ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS refunds_by_payment (
  payment_id uuid NOT NULL,
  refund_id uuid NOT NULL,
  provider_refund_id text,
  amount_paise bigint,
  reason text,
  status text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT refunds_by_payment_pkey PRIMARY KEY (payment_id, refund_id)
);
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS provider_refund_id text;
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE refunds_by_payment ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS reviews_by_booking (
  booking_id uuid NOT NULL,
  reviewer_id uuid NOT NULL,
  review_id uuid,
  reviewee_id uuid,
  rating integer,
  _expires_at timestamptz,
  CONSTRAINT reviews_by_booking_pkey PRIMARY KEY (booking_id, reviewer_id)
);
ALTER TABLE reviews_by_booking ADD COLUMN IF NOT EXISTS review_id uuid;
ALTER TABLE reviews_by_booking ADD COLUMN IF NOT EXISTS reviewee_id uuid;
ALTER TABLE reviews_by_booking ADD COLUMN IF NOT EXISTS rating integer;
ALTER TABLE reviews_by_booking ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS reviews_by_reviewee (
  reviewee_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  review_id uuid NOT NULL,
  booking_id uuid,
  reviewer_id uuid,
  rating integer,
  body text,
  status text,
  _expires_at timestamptz,
  CONSTRAINT reviews_by_reviewee_pkey PRIMARY KEY (reviewee_id, created_at, review_id)
);
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS reviewer_id uuid;
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS rating integer;
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE reviews_by_reviewee ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS conversations_by_ref (
  ref_id uuid NOT NULL,
  conversation_id uuid,
  _expires_at timestamptz,
  CONSTRAINT conversations_by_ref_pkey PRIMARY KEY (ref_id)
);
ALTER TABLE conversations_by_ref ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE conversations_by_ref ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS companions_by_kyc_status (
  kyc_status text NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT companions_by_kyc_status_pkey PRIMARY KEY (kyc_status, user_id)
);
ALTER TABLE companions_by_kyc_status ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE companions_by_kyc_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payments_by_status (
  status text NOT NULL,
  created_at timestamptz NOT NULL,
  booking_id uuid NOT NULL,
  payment_id uuid,
  amount_paise bigint,
  reference text,
  _expires_at timestamptz,
  CONSTRAINT payments_by_status_pkey PRIMARY KEY (status, created_at, booking_id)
);
ALTER TABLE payments_by_status ADD COLUMN IF NOT EXISTS payment_id uuid;
ALTER TABLE payments_by_status ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE payments_by_status ADD COLUMN IF NOT EXISTS reference text;
ALTER TABLE payments_by_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payouts_by_status (
  status text NOT NULL,
  booking_id uuid NOT NULL,
  companion_id uuid,
  amount_paise bigint,
  release_after timestamptz,
  _expires_at timestamptz,
  CONSTRAINT payouts_by_status_pkey PRIMARY KEY (status, booking_id)
);
ALTER TABLE payouts_by_status ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE payouts_by_status ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE payouts_by_status ADD COLUMN IF NOT EXISTS release_after timestamptz;
ALTER TABLE payouts_by_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS refunds_by_status (
  status text NOT NULL,
  refund_id uuid NOT NULL,
  payment_id uuid,
  booking_id uuid,
  amount_paise bigint,
  reason text,
  _expires_at timestamptz,
  CONSTRAINT refunds_by_status_pkey PRIMARY KEY (status, refund_id)
);
ALTER TABLE refunds_by_status ADD COLUMN IF NOT EXISTS payment_id uuid;
ALTER TABLE refunds_by_status ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE refunds_by_status ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE refunds_by_status ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE refunds_by_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payout_accounts (
  companion_id uuid NOT NULL,
  upi_id text,
  holder_name text,
  account_number text,
  account_last4 text,
  ifsc text,
  rzp_mode text,
  rzp_contact_id text,
  rzp_fund_account_id text,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT payout_accounts_pkey PRIMARY KEY (companion_id)
);
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS upi_id text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS holder_name text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS account_number text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS account_last4 text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS ifsc text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS rzp_mode text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS rzp_contact_id text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS rzp_fund_account_id text;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE payout_accounts ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS companion_service_approvals (
  companion_id uuid NOT NULL,
  activity_slug text NOT NULL,
  status text,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT companion_service_approvals_pkey PRIMARY KEY (companion_id, activity_slug)
);
ALTER TABLE companion_service_approvals ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE companion_service_approvals ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE companion_service_approvals ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS open_disputes (
  status text NOT NULL,
  booking_id uuid NOT NULL,
  reason text,
  opened_by uuid,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT open_disputes_pkey PRIMARY KEY (status, booking_id)
);
ALTER TABLE open_disputes ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE open_disputes ADD COLUMN IF NOT EXISTS opened_by uuid;
ALTER TABLE open_disputes ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE open_disputes ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS site_settings (
  app text NOT NULL,
  brand_name text,
  company_name text,
  support_email text,
  support_phone text,
  registered_address text,
  registered_pincode text,
  registered_state text,
  signups_are_test boolean,
  postal_address text,
  jurisdiction_city text,
  privacy_email text,
  grievance_officer text,
  grievance_designation text,
  grievance_email text,
  support_whatsapp text,
  support_telegram text,
  updated_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT site_settings_pkey PRIMARY KEY (app)
);
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS brand_name text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS company_name text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS support_email text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS support_phone text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS registered_address text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS registered_pincode text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS registered_state text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS signups_are_test boolean;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS postal_address text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS jurisdiction_city text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS privacy_email text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS grievance_officer text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS grievance_designation text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS grievance_email text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS support_whatsapp text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS support_telegram text;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS contact_messages (
  message_id uuid NOT NULL,
  app text,
  name text,
  email text,
  topic text,
  phone text,
  message text,
  status text,
  handled_by uuid,
  created_at timestamptz,
  closed_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT contact_messages_pkey PRIMARY KEY (message_id)
);
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS topic text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS message text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS handled_by uuid;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS contact_by_status (
  status text NOT NULL,
  day date NOT NULL,
  created_at timestamptz NOT NULL,
  message_id uuid NOT NULL,
  app text,
  topic text,
  _expires_at timestamptz,
  CONSTRAINT contact_by_status_pkey PRIMARY KEY (status, day, created_at, message_id)
);
ALTER TABLE contact_by_status ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE contact_by_status ADD COLUMN IF NOT EXISTS topic text;
ALTER TABLE contact_by_status ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS contact_rate (
  sender text NOT NULL,
  created_at timestamptz NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT contact_rate_pkey PRIMARY KEY (sender, created_at)
);
ALTER TABLE contact_rate ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS membership_plans (
  app text NOT NULL,
  plan_id uuid NOT NULL,
  name text,
  price_paise bigint,
  days integer,
  credits integer,
  wallet_paise bigint,
  requests_per_day integer,
  features text[],
  highlight boolean,
  active boolean,
  sort integer,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT membership_plans_pkey PRIMARY KEY (app, plan_id)
);
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS price_paise bigint;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS days integer;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS credits integer;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS wallet_paise bigint;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS requests_per_day integer;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS features text[];
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS highlight boolean;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS sort integer;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS memberships (
  user_id uuid NOT NULL,
  plan_id uuid,
  plan_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  requests_per_day integer,
  order_id uuid,
  granted_by uuid,
  _expires_at timestamptz,
  CONSTRAINT memberships_pkey PRIMARY KEY (user_id)
);
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS plan_id uuid;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS plan_name text;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS requests_per_day integer;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS order_id uuid;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS granted_by uuid;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS request_counts (
  user_id uuid NOT NULL,
  day date NOT NULL,
  count integer,
  _expires_at timestamptz,
  CONSTRAINT request_counts_pkey PRIMARY KEY (user_id, day)
);
ALTER TABLE request_counts ADD COLUMN IF NOT EXISTS count integer;
ALTER TABLE request_counts ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS request_counts_expires_idx ON request_counts (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS membership_orders (
  order_id uuid NOT NULL,
  app text,
  user_id uuid,
  plan_id uuid,
  plan_name text,
  amount_paise bigint,
  provider text,
  mode text,
  provider_order_id text,
  provider_payment_id text,
  status text,
  billing_name text,
  billing_address text,
  pincode text,
  state text,
  district text,
  gstin text,
  refund_id text,
  card_last4 text,
  created_at timestamptz,
  paid_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT membership_orders_pkey PRIMARY KEY (order_id)
);
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS plan_id uuid;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS plan_name text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS mode text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS provider_payment_id text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS billing_name text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS billing_address text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS district text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS gstin text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS refund_id text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS card_last4 text;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE membership_orders ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS membership_orders_by_user (
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  order_id uuid NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT membership_orders_by_user_pkey PRIMARY KEY (user_id, created_at, order_id)
);
ALTER TABLE membership_orders_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS membership_orders_by_provider_order (
  provider_order_id text NOT NULL,
  order_id uuid,
  _expires_at timestamptz,
  CONSTRAINT membership_orders_by_provider_order_pkey PRIMARY KEY (provider_order_id)
);
ALTER TABLE membership_orders_by_provider_order ADD COLUMN IF NOT EXISTS order_id uuid;
ALTER TABLE membership_orders_by_provider_order ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS payment_settings (
  app text NOT NULL,
  razorpay_enabled boolean,
  razorpay_mode text,
  booking_method text,
  credits_per_chat integer,
  test_payments boolean,
  chat_rate_min_paise bigint,
  chat_rate_max_paise bigint,
  chat_rate_default_paise bigint,
  razorpayx_account_test text,
  razorpayx_account_live text,
  updated_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT payment_settings_pkey PRIMARY KEY (app)
);
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS razorpay_enabled boolean;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS razorpay_mode text;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS booking_method text;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS credits_per_chat integer;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS test_payments boolean;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS chat_rate_min_paise bigint;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS chat_rate_max_paise bigint;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS chat_rate_default_paise bigint;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS razorpayx_account_test text;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS razorpayx_account_live text;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE payment_settings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS admin_audit (
  app text NOT NULL,
  audit_id uuid NOT NULL,
  audit_id__t bigint,
  admin_id uuid,
  action text,
  target_type text,
  target_id text,
  detail text,
  ip text,
  request_id text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT admin_audit_pkey PRIMARY KEY (app, audit_id)
);
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS admin_id uuid;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS action text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS target_type text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS target_id text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS detail text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS ip text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS login_failures (
  subject text NOT NULL,
  created_at timestamptz NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT login_failures_pkey PRIMARY KEY (subject, created_at)
);
ALTER TABLE login_failures ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS login_failures_expires_idx ON login_failures (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS login_locks (
  subject text NOT NULL,
  locked_until timestamptz,
  _expires_at timestamptz,
  CONSTRAINT login_locks_pkey PRIMARY KEY (subject)
);
ALTER TABLE login_locks ADD COLUMN IF NOT EXISTS locked_until timestamptz;
ALTER TABLE login_locks ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS login_locks_expires_idx ON login_locks (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS jobs (
  job_id uuid NOT NULL,
  kind text,
  payload text,
  status text,
  attempts integer,
  run_after timestamptz,
  locked_by text,
  locked_at timestamptz,
  last_error text,
  request_id text,
  created_at timestamptz,
  done_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT jobs_pkey PRIMARY KEY (job_id)
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS payload text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS attempts integer;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS run_after timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS locked_by text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS locked_at timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS done_at timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS ai_personas (
  app text NOT NULL,
  persona_id uuid NOT NULL,
  name text,
  age integer,
  gender text,
  city text,
  languages text,
  style text,
  interests text,
  bio text,
  greeting text,
  active boolean,
  sort_order integer,
  created_at timestamptz,
  updated_at timestamptz,
  source_profile_id uuid,
  _expires_at timestamptz,
  CONSTRAINT ai_personas_pkey PRIMARY KEY (app, persona_id)
);
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS age integer;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS gender text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS languages text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS style text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS interests text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS bio text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS greeting text;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS sort_order integer;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS source_profile_id uuid;
ALTER TABLE ai_personas ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS ai_settings (
  app text NOT NULL,
  enabled boolean,
  daily_messages integer,
  hide_ai_chat boolean,
  hide_ai_profiles boolean,
  updated_at timestamptz,
  updated_by uuid,
  _expires_at timestamptz,
  CONSTRAINT ai_settings_pkey PRIMARY KEY (app)
);
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS enabled boolean;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS daily_messages integer;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS hide_ai_chat boolean;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS hide_ai_profiles boolean;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE ai_settings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS ai_chats_by_user (
  user_id uuid NOT NULL,
  persona_id uuid NOT NULL,
  app text,
  last_message_at timestamptz,
  preview text,
  _expires_at timestamptz,
  CONSTRAINT ai_chats_by_user_pkey PRIMARY KEY (user_id, persona_id)
);
ALTER TABLE ai_chats_by_user ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE ai_chats_by_user ADD COLUMN IF NOT EXISTS last_message_at timestamptz;
ALTER TABLE ai_chats_by_user ADD COLUMN IF NOT EXISTS preview text;
ALTER TABLE ai_chats_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS ai_messages (
  user_id uuid NOT NULL,
  persona_id uuid NOT NULL,
  message_id uuid NOT NULL,
  message_id__t bigint,
  role text,
  body text,
  flagged boolean,
  model text,
  _expires_at timestamptz,
  CONSTRAINT ai_messages_pkey PRIMARY KEY (user_id, persona_id, message_id)
);
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS flagged boolean;
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE ai_messages ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS ai_usage (
  user_id uuid NOT NULL,
  day date NOT NULL,
  count integer,
  _expires_at timestamptz,
  CONSTRAINT ai_usage_pkey PRIMARY KEY (user_id, day)
);
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS count integer;
ALTER TABLE ai_usage ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS ai_usage_expires_idx ON ai_usage (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS error_log (
  day date NOT NULL,
  error_id uuid NOT NULL,
  error_id__t bigint,
  source text,
  service text,
  level text,
  request_id text,
  user_id text,
  method text,
  path text,
  status integer,
  message text,
  detail text,
  user_agent text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT error_log_pkey PRIMARY KEY (day, error_id)
);
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS service text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS level text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS request_id text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS method text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS path text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS status integer;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS message text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS detail text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS user_agent text;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE error_log ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS error_log_expires_idx ON error_log (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS wallets (
  user_id uuid NOT NULL,
  balance_paise bigint,
  held_paise bigint,
  version integer,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT wallets_pkey PRIMARY KEY (user_id)
);
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS balance_paise bigint;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS held_paise bigint;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS version integer;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS wallet_ledger (
  user_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  entry_id__t bigint,
  kind text,
  amount_paise bigint,
  balance_after bigint,
  ref text,
  note text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT wallet_ledger_pkey PRIMARY KEY (user_id, entry_id)
);
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS balance_after bigint;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS ref text;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE wallet_ledger ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS wallet_holds (
  ref text NOT NULL,
  user_id uuid,
  amount_paise bigint,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT wallet_holds_pkey PRIMARY KEY (ref)
);
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE wallet_holds ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS wallet_recharges (
  order_id uuid NOT NULL,
  user_id uuid,
  amount_paise bigint,
  provider text,
  mode text,
  provider_order_id text,
  provider_payment_id text,
  card_last4 text,
  status text,
  created_at timestamptz,
  paid_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT wallet_recharges_pkey PRIMARY KEY (order_id)
);
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS mode text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS provider_payment_id text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS card_last4 text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE wallet_recharges ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS wallet_recharges_by_provider_order (
  provider_order_id text NOT NULL,
  order_id uuid,
  _expires_at timestamptz,
  CONSTRAINT wallet_recharges_by_provider_order_pkey PRIMARY KEY (provider_order_id)
);
ALTER TABLE wallet_recharges_by_provider_order ADD COLUMN IF NOT EXISTS order_id uuid;
ALTER TABLE wallet_recharges_by_provider_order ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS chat_sessions (
  session_id uuid NOT NULL,
  conversation_id uuid,
  seeker_id uuid,
  companion_id uuid,
  rate_paise bigint,
  requested_at timestamptz,
  started_at timestamptz,
  minutes_billed integer,
  last_activity_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  refunded_paise bigint,
  status text,
  _expires_at timestamptz,
  CONSTRAINT chat_sessions_pkey PRIMARY KEY (session_id)
);
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS conversation_id uuid;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS seeker_id uuid;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS companion_id uuid;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS rate_paise bigint;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS requested_at timestamptz;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS minutes_billed integer;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS last_activity_at timestamptz;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS end_reason text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS refunded_paise bigint;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS deletion_requests (
  user_id uuid NOT NULL,
  app text,
  email text,
  display_name text,
  reason text,
  status text,
  requested_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT deletion_requests_pkey PRIMARY KEY (user_id)
);
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS app text;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS display_name text;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS requested_at timestamptz;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS decided_by uuid;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE deletion_requests ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS favorites (
  user_id uuid NOT NULL,
  companion_id uuid NOT NULL,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT favorites_pkey PRIMARY KEY (user_id, companion_id)
);
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE favorites ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS chat_availability (
  user_id uuid NOT NULL,
  online boolean,
  missed integer,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT chat_availability_pkey PRIMARY KEY (user_id)
);
ALTER TABLE chat_availability ADD COLUMN IF NOT EXISTS online boolean;
ALTER TABLE chat_availability ADD COLUMN IF NOT EXISTS missed integer;
ALTER TABLE chat_availability ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE chat_availability ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS chat_sessions_active (
  conversation_id uuid NOT NULL,
  session_id uuid,
  _expires_at timestamptz,
  CONSTRAINT chat_sessions_active_pkey PRIMARY KEY (conversation_id)
);
ALTER TABLE chat_sessions_active ADD COLUMN IF NOT EXISTS session_id uuid;
ALTER TABLE chat_sessions_active ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS feature_flags (
  app text NOT NULL,
  key text NOT NULL,
  enabled boolean,
  updated_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT feature_flags_pkey PRIMARY KEY (app, key)
);
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS enabled boolean;
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE feature_flags ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS task_settings (
  app text NOT NULL,
  margin_percent integer,
  served_pincodes text,
  category_order text,
  categories_off text,
  updated_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT task_settings_pkey PRIMARY KEY (app)
);
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS margin_percent integer;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS served_pincodes text;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS category_order text;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS categories_off text;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE task_settings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS service_items (
  slug text NOT NULL,
  name text,
  category text,
  description text,
  price_type text,
  price_paise bigint,
  min_price_paise bigint,
  max_price_paise bigint,
  min_hours integer,
  duration_minutes integer,
  needs_badge boolean,
  for_business boolean,
  active boolean,
  sort integer,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT service_items_pkey PRIMARY KEY (slug)
);
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS price_type text;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS price_paise bigint;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS min_price_paise bigint;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS max_price_paise bigint;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS min_hours integer;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS duration_minutes integer;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS needs_badge boolean;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS for_business boolean;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS sort integer;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE service_items ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS service_names (
  slug text NOT NULL,
  name_hi text,
  _expires_at timestamptz,
  CONSTRAINT service_names_pkey PRIMARY KEY (slug)
);
ALTER TABLE service_names ADD COLUMN IF NOT EXISTS name_hi text;
ALTER TABLE service_names ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_profiles (
  user_id uuid NOT NULL,
  status text,
  skills text[],
  badges text[],
  pincode text,
  city text,
  state text,
  work_pincodes text[],
  college text,
  about text,
  other_service text,
  phone_verified boolean,
  tasks_done integer,
  rating_sum integer,
  rating_count integer,
  admin_note text,
  applied_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  no_shows integer,
  photo_public boolean,
  photo_public_at timestamptz,
  photo_checked text,
  _expires_at timestamptz,
  CONSTRAINT helper_profiles_pkey PRIMARY KEY (user_id)
);
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS skills text[];
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS badges text[];
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS work_pincodes text[];
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS college text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS about text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS other_service text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS phone_verified boolean;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS tasks_done integer;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS rating_sum integer;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS rating_count integer;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS admin_note text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS applied_at timestamptz;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS decided_by uuid;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS no_shows integer;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS photo_public boolean;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS photo_public_at timestamptz;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS photo_checked text;
ALTER TABLE helper_profiles ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_prices (
  user_id uuid NOT NULL,
  service_slug text NOT NULL,
  price_paise bigint,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT helper_prices_pkey PRIMARY KEY (user_id, service_slug)
);
ALTER TABLE helper_prices ADD COLUMN IF NOT EXISTS price_paise bigint;
ALTER TABLE helper_prices ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE helper_prices ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS tasks (
  task_id uuid NOT NULL,
  customer_id uuid,
  kind text,
  service_slug text,
  service_name text,
  details text,
  day date,
  start_time time,
  starts_at timestamptz,
  hours integer,
  helpers_needed integer,
  address text,
  area text,
  landmark text,
  pincode text,
  city text,
  state text,
  price_type text,
  unit_price_paise bigint,
  amount_paise bigint,
  margin_percent integer,
  fee_paise bigint,
  status text,
  company_name text,
  gstin text,
  pay_mode text,
  visit_for text,
  chosen_helper uuid,
  respond_by timestamptz,
  asked uuid[],
  ask_next_at timestamptz,
  cancel_reason text,
  cancelled_by uuid,
  refund_paise bigint,
  dispute_reason text,
  created_at timestamptz,
  done_at timestamptz,
  completed_at timestamptz,
  person_id uuid,
  plan_id uuid,
  photos_ok boolean,
  late_alert_at timestamptz,
  overdue_alert_at timestamptz,
  code_alert_at timestamptz,
  settled_at timestamptz,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT tasks_pkey PRIMARY KEY (task_id)
);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS customer_id uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS service_slug text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS service_name text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS details text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS day date;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS hours integer;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS helpers_needed integer;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS area text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS landmark text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS price_type text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS unit_price_paise bigint;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS amount_paise bigint;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS margin_percent integer;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS fee_paise bigint;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS company_name text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS gstin text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pay_mode text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS visit_for text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS chosen_helper uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS respond_by timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS asked uuid[];
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS ask_next_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cancel_reason text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS refund_paise bigint;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS dispute_reason text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS done_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS person_id uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_id uuid;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS photos_ok boolean;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS late_alert_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS overdue_alert_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS code_alert_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS settled_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS care_people (
  customer_id uuid NOT NULL,
  person_id uuid NOT NULL,
  details text,
  created_at timestamptz,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT care_people_pkey PRIMARY KEY (customer_id, person_id)
);
ALTER TABLE care_people ADD COLUMN IF NOT EXISTS details text;
ALTER TABLE care_people ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE care_people ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE care_people ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS tasks_by_customer (
  customer_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  task_id uuid NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT tasks_by_customer_pkey PRIMARY KEY (customer_id, created_at, task_id)
);
ALTER TABLE tasks_by_customer ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS task_assignments (
  task_id uuid NOT NULL,
  helper_id uuid NOT NULL,
  status text,
  start_otp text,
  otp_tries integer,
  finish_otp text,
  finish_tries integer,
  code_ok_at timestamptz,
  share_paise bigint,
  assigned_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  finish_note text,
  wellbeing text,
  _expires_at timestamptz,
  CONSTRAINT task_assignments_pkey PRIMARY KEY (task_id, helper_id)
);
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS start_otp text;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS otp_tries integer;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS finish_otp text;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS finish_tries integer;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS code_ok_at timestamptz;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS share_paise bigint;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS finished_at timestamptz;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS finish_note text;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS wellbeing text;
ALTER TABLE task_assignments ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS assignments_by_helper (
  helper_id uuid NOT NULL,
  task_id uuid NOT NULL,
  starts_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT assignments_by_helper_pkey PRIMARY KEY (helper_id, task_id)
);
ALTER TABLE assignments_by_helper ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE assignments_by_helper ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS task_reviews (
  task_id uuid NOT NULL,
  helper_id uuid NOT NULL,
  customer_id uuid,
  rating integer,
  body text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT task_reviews_pkey PRIMARY KEY (task_id, helper_id)
);
ALTER TABLE task_reviews ADD COLUMN IF NOT EXISTS customer_id uuid;
ALTER TABLE task_reviews ADD COLUMN IF NOT EXISTS rating integer;
ALTER TABLE task_reviews ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE task_reviews ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE task_reviews ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS customer_ratings (
  customer_id uuid NOT NULL,
  task_id uuid NOT NULL,
  helper_id uuid NOT NULL,
  rating integer,
  body text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT customer_ratings_pkey PRIMARY KEY (customer_id, task_id, helper_id)
);
ALTER TABLE customer_ratings ADD COLUMN IF NOT EXISTS rating integer;
ALTER TABLE customer_ratings ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE customer_ratings ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE customer_ratings ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS sites (
  site_key text NOT NULL,
  label text,
  domains text[],
  schema_name text,
  db_name text,
  colors text,
  font_body text,
  font_heading text,
  radius integer,
  dark_mode text,
  custom_css text,
  layout text,
  active boolean,
  test_site boolean,
  created_at timestamptz,
  updated_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT sites_pkey PRIMARY KEY (site_key)
);
ALTER TABLE sites ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS domains text[];
ALTER TABLE sites ADD COLUMN IF NOT EXISTS schema_name text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS db_name text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS colors text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS font_body text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS font_heading text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS radius integer;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS dark_mode text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS custom_css text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS layout text;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS active boolean;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS test_site boolean;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_checks (
  user_id uuid NOT NULL,
  kind text NOT NULL,
  status text,
  checked_on date,
  valid_until date,
  note text,
  checked_by uuid,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT helper_checks_pkey PRIMARY KEY (user_id, kind)
);
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS checked_on date;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS valid_until date;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS checked_by uuid;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE helper_checks ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_check_emails (
  user_id uuid NOT NULL,
  kind text NOT NULL,
  sent_at timestamptz,
  sent_by uuid,
  _expires_at timestamptz,
  CONSTRAINT helper_check_emails_pkey PRIMARY KEY (user_id, kind)
);
ALTER TABLE helper_check_emails ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE helper_check_emails ADD COLUMN IF NOT EXISTS sent_by uuid;
ALTER TABLE helper_check_emails ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_kyc (
  user_id uuid NOT NULL,
  status text,
  id_type text,
  id_name text,
  id_last4 text,
  pan_name text,
  pan_number text,
  id_key text,
  pan_key text,
  reason text,
  agreed_at timestamptz,
  updated_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT helper_kyc_pkey PRIMARY KEY (user_id)
);
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS id_type text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS id_name text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS id_last4 text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS pan_name text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS pan_number text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS id_key text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS pan_key text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS agreed_at timestamptz;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS decided_by uuid;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS decided_at timestamptz;
ALTER TABLE helper_kyc ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS helper_police (
  user_id uuid NOT NULL,
  status text,
  relative_name text,
  current_address text,
  permanent_address text,
  proof_type text,
  proof_key text,
  photo_key text,
  reason text,
  agreed_at timestamptz,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT helper_police_pkey PRIMARY KEY (user_id)
);
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS relative_name text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS current_address text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS permanent_address text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS proof_type text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS proof_key text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS photo_key text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS agreed_at timestamptz;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE helper_police ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS task_photos (
  task_id uuid NOT NULL,
  photo_id uuid NOT NULL,
  helper_id uuid,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT task_photos_pkey PRIMARY KEY (task_id, photo_id)
);
ALTER TABLE task_photos ADD COLUMN IF NOT EXISTS helper_id uuid;
ALTER TABLE task_photos ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE task_photos ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS task_alerts (
  task_id uuid NOT NULL,
  alert_id uuid NOT NULL,
  user_id uuid,
  who text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT task_alerts_pkey PRIMARY KEY (task_id, alert_id)
);
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS who text;
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE task_alerts ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS care_circle (
  owner_id uuid NOT NULL,
  person_id uuid NOT NULL,
  member_id uuid NOT NULL,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT care_circle_pkey PRIMARY KEY (owner_id, person_id, member_id)
);
ALTER TABLE care_circle ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE care_circle ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS care_circle_by_member (
  member_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  person_id uuid NOT NULL,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT care_circle_by_member_pkey PRIMARY KEY (member_id, owner_id, person_id)
);
ALTER TABLE care_circle_by_member ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE care_circle_by_member ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS care_invites (
  code_hash text NOT NULL,
  owner_id uuid,
  person_id uuid,
  expires_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT care_invites_pkey PRIMARY KEY (code_hash)
);
ALTER TABLE care_invites ADD COLUMN IF NOT EXISTS owner_id uuid;
ALTER TABLE care_invites ADD COLUMN IF NOT EXISTS person_id uuid;
ALTER TABLE care_invites ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE care_invites ADD COLUMN IF NOT EXISTS _expires_at timestamptz;
CREATE INDEX IF NOT EXISTS care_invites_expires_idx ON care_invites (_expires_at) WHERE _expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS care_plans (
  plan_id uuid NOT NULL,
  customer_id uuid,
  helper_id uuid,
  person_id uuid,
  service_slug text,
  service_name text,
  weekdays text[],
  start_time time,
  hours integer,
  starts_on date,
  details text,
  place text,
  area text,
  pincode text,
  city text,
  state text,
  price_type text,
  unit_price_paise bigint,
  visit_paise bigint,
  photos_ok boolean,
  status text,
  round integer,
  respond_by timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT care_plans_pkey PRIMARY KEY (plan_id)
);
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS customer_id uuid;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS helper_id uuid;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS person_id uuid;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS service_slug text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS service_name text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS weekdays text[];
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS start_time time;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS hours integer;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS starts_on date;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS details text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS place text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS area text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS pincode text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS city text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS price_type text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS unit_price_paise bigint;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS visit_paise bigint;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS photos_ok boolean;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS round integer;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS respond_by timestamptz;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS care_plans_by_user (
  user_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  _expires_at timestamptz,
  CONSTRAINT care_plans_by_user_pkey PRIMARY KEY (user_id, plan_id)
);
ALTER TABLE care_plans_by_user ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

CREATE TABLE IF NOT EXISTS area_requests (
  pincode text NOT NULL,
  user_id uuid NOT NULL,
  service_slug text,
  created_at timestamptz,
  _expires_at timestamptz,
  CONSTRAINT area_requests_pkey PRIMARY KEY (pincode, user_id)
);
ALTER TABLE area_requests ADD COLUMN IF NOT EXISTS service_slug text;
ALTER TABLE area_requests ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE area_requests ADD COLUMN IF NOT EXISTS _expires_at timestamptz;

-- unique keys that foreign keys point at
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_payments_payment_id_uq') THEN ALTER TABLE booking_payments ADD CONSTRAINT booking_payments_payment_id_uq UNIQUE (payment_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_personas_persona_id_uq') THEN ALTER TABLE ai_personas ADD CONSTRAINT ai_personas_persona_id_uq UNIQUE (persona_id); END IF; END $$;

-- foreign keys
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_users_by_email_user_id') THEN ALTER TABLE users_by_email ADD CONSTRAINT fk_users_by_email_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_users_by_email_user_id_idx ON users_by_email (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_users_by_phone_user_id') THEN ALTER TABLE users_by_phone ADD CONSTRAINT fk_users_by_phone_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_users_by_phone_user_id_idx ON users_by_phone (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_sessions_user_id') THEN ALTER TABLE sessions ADD CONSTRAINT fk_sessions_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_sessions_user_id_idx ON sessions (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_devices_by_user_user_id') THEN ALTER TABLE devices_by_user ADD CONSTRAINT fk_devices_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_devices_by_user_user_id_idx ON devices_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_user_id') THEN ALTER TABLE profiles ADD CONSTRAINT fk_profiles_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_profiles_user_id_idx ON profiles (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_city_id') THEN ALTER TABLE profiles ADD CONSTRAINT fk_profiles_city_id FOREIGN KEY (city_id) REFERENCES cities (city_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_profiles_city_id_idx ON profiles (city_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_by_geohash_user_id') THEN ALTER TABLE profiles_by_geohash ADD CONSTRAINT fk_profiles_by_geohash_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_profiles_by_geohash_user_id_idx ON profiles_by_geohash (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_profiles_by_activity_user_id') THEN ALTER TABLE profiles_by_activity ADD CONSTRAINT fk_profiles_by_activity_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_profiles_by_activity_user_id_idx ON profiles_by_activity (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_photos_by_user_user_id') THEN ALTER TABLE photos_by_user ADD CONSTRAINT fk_photos_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_photos_by_user_user_id_idx ON photos_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_photos_by_phash_user_id') THEN ALTER TABLE photos_by_phash ADD CONSTRAINT fk_photos_by_phash_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_photos_by_phash_user_id_idx ON photos_by_phash (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_verifications_by_user_user_id') THEN ALTER TABLE verifications_by_user ADD CONSTRAINT fk_verifications_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_verifications_by_user_user_id_idx ON verifications_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_verification_queue_user_id') THEN ALTER TABLE verification_queue ADD CONSTRAINT fk_verification_queue_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_verification_queue_user_id_idx ON verification_queue (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_discovery_prefs_user_id') THEN ALTER TABLE discovery_prefs ADD CONSTRAINT fk_discovery_prefs_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_discovery_prefs_user_id_idx ON discovery_prefs (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_notifications_by_user_user_id') THEN ALTER TABLE notifications_by_user ADD CONSTRAINT fk_notifications_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_notifications_by_user_user_id_idx ON notifications_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_blocks_by_blocker_blocker_id') THEN ALTER TABLE blocks_by_blocker ADD CONSTRAINT fk_blocks_by_blocker_blocker_id FOREIGN KEY (blocker_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_blocks_by_blocker_blocker_id_idx ON blocks_by_blocker (blocker_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_blocks_by_blocker_blocked_id') THEN ALTER TABLE blocks_by_blocker ADD CONSTRAINT fk_blocks_by_blocker_blocked_id FOREIGN KEY (blocked_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_blocks_by_blocker_blocked_id_idx ON blocks_by_blocker (blocked_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_blocks_by_blocked_blocked_id') THEN ALTER TABLE blocks_by_blocked ADD CONSTRAINT fk_blocks_by_blocked_blocked_id FOREIGN KEY (blocked_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_blocks_by_blocked_blocked_id_idx ON blocks_by_blocked (blocked_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_blocks_by_blocked_blocker_id') THEN ALTER TABLE blocks_by_blocked ADD CONSTRAINT fk_blocks_by_blocked_blocker_id FOREIGN KEY (blocker_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_blocks_by_blocked_blocker_id_idx ON blocks_by_blocked (blocker_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_reporter_id') THEN ALTER TABLE reports ADD CONSTRAINT fk_reports_reporter_id FOREIGN KEY (reporter_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_reporter_id_idx ON reports (reporter_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_reported_id') THEN ALTER TABLE reports ADD CONSTRAINT fk_reports_reported_id FOREIGN KEY (reported_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_reported_id_idx ON reports (reported_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_handled_by') THEN ALTER TABLE reports ADD CONSTRAINT fk_reports_handled_by FOREIGN KEY (handled_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_handled_by_idx ON reports (handled_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_by_reported_reported_id') THEN ALTER TABLE reports_by_reported ADD CONSTRAINT fk_reports_by_reported_reported_id FOREIGN KEY (reported_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_by_reported_reported_id_idx ON reports_by_reported (reported_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_by_reported_report_id') THEN ALTER TABLE reports_by_reported ADD CONSTRAINT fk_reports_by_reported_report_id FOREIGN KEY (report_id) REFERENCES reports (report_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_by_reported_report_id_idx ON reports_by_reported (report_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reports_by_status_report_id') THEN ALTER TABLE reports_by_status ADD CONSTRAINT fk_reports_by_status_report_id FOREIGN KEY (report_id) REFERENCES reports (report_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reports_by_status_report_id_idx ON reports_by_status (report_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_moderation_actions_by_user_user_id') THEN ALTER TABLE moderation_actions_by_user ADD CONSTRAINT fk_moderation_actions_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_moderation_actions_by_user_user_id_idx ON moderation_actions_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversations_by_user_user_id') THEN ALTER TABLE conversations_by_user ADD CONSTRAINT fk_conversations_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_conversations_by_user_user_id_idx ON conversations_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversations_by_user_conversation_id') THEN ALTER TABLE conversations_by_user ADD CONSTRAINT fk_conversations_by_user_conversation_id FOREIGN KEY (conversation_id) REFERENCES conversations (conversation_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_conversations_by_user_conversation_id_idx ON conversations_by_user (conversation_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversation_members_conversation_id') THEN ALTER TABLE conversation_members ADD CONSTRAINT fk_conversation_members_conversation_id FOREIGN KEY (conversation_id) REFERENCES conversations (conversation_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_conversation_members_conversation_id_idx ON conversation_members (conversation_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_conversation_members_user_id') THEN ALTER TABLE conversation_members ADD CONSTRAINT fk_conversation_members_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_conversation_members_user_id_idx ON conversation_members (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_messages_conversation_id') THEN ALTER TABLE messages ADD CONSTRAINT fk_messages_conversation_id FOREIGN KEY (conversation_id) REFERENCES conversations (conversation_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_messages_conversation_id_idx ON messages (conversation_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_messages_sender_id') THEN ALTER TABLE messages ADD CONSTRAINT fk_messages_sender_id FOREIGN KEY (sender_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_messages_sender_id_idx ON messages (sender_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_credit_ledger_user_id') THEN ALTER TABLE credit_ledger ADD CONSTRAINT fk_credit_ledger_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_credit_ledger_user_id_idx ON credit_ledger (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_credit_ledger_actor_id') THEN ALTER TABLE credit_ledger ADD CONSTRAINT fk_credit_ledger_actor_id FOREIGN KEY (actor_id) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_credit_ledger_actor_id_idx ON credit_ledger (actor_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_credit_balances_user_id') THEN ALTER TABLE credit_balances ADD CONSTRAINT fk_credit_balances_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_credit_balances_user_id_idx ON credit_balances (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_purchases_by_user_user_id') THEN ALTER TABLE purchases_by_user ADD CONSTRAINT fk_purchases_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_purchases_by_user_user_id_idx ON purchases_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_swipes_by_swiper_swiper_id') THEN ALTER TABLE swipes_by_swiper ADD CONSTRAINT fk_swipes_by_swiper_swiper_id FOREIGN KEY (swiper_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_swipes_by_swiper_swiper_id_idx ON swipes_by_swiper (swiper_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_swipes_by_swiper_swiped_id') THEN ALTER TABLE swipes_by_swiper ADD CONSTRAINT fk_swipes_by_swiper_swiped_id FOREIGN KEY (swiped_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_swipes_by_swiper_swiped_id_idx ON swipes_by_swiper (swiped_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_likes_received_swiped_id') THEN ALTER TABLE likes_received ADD CONSTRAINT fk_likes_received_swiped_id FOREIGN KEY (swiped_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_likes_received_swiped_id_idx ON likes_received (swiped_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_likes_received_swiper_id') THEN ALTER TABLE likes_received ADD CONSTRAINT fk_likes_received_swiper_id FOREIGN KEY (swiper_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_likes_received_swiper_id_idx ON likes_received (swiper_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_matches_user_a') THEN ALTER TABLE matches ADD CONSTRAINT fk_matches_user_a FOREIGN KEY (user_a) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_matches_user_a_idx ON matches (user_a);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_matches_user_b') THEN ALTER TABLE matches ADD CONSTRAINT fk_matches_user_b FOREIGN KEY (user_b) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_matches_user_b_idx ON matches (user_b);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_matches_by_user_user_id') THEN ALTER TABLE matches_by_user ADD CONSTRAINT fk_matches_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_matches_by_user_user_id_idx ON matches_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_matches_by_user_match_id') THEN ALTER TABLE matches_by_user ADD CONSTRAINT fk_matches_by_user_match_id FOREIGN KEY (match_id) REFERENCES matches (match_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_matches_by_user_match_id_idx ON matches_by_user (match_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_video_consents_match_id') THEN ALTER TABLE video_consents ADD CONSTRAINT fk_video_consents_match_id FOREIGN KEY (match_id) REFERENCES matches (match_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_video_consents_match_id_idx ON video_consents (match_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_calls_by_match_match_id') THEN ALTER TABLE calls_by_match ADD CONSTRAINT fk_calls_by_match_match_id FOREIGN KEY (match_id) REFERENCES matches (match_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_calls_by_match_match_id_idx ON calls_by_match (match_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_companion_profiles_user_id') THEN ALTER TABLE companion_profiles ADD CONSTRAINT fk_companion_profiles_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_companion_profiles_user_id_idx ON companion_profiles (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_companion_profiles_city_id') THEN ALTER TABLE companion_profiles ADD CONSTRAINT fk_companion_profiles_city_id FOREIGN KEY (city_id) REFERENCES cities (city_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_companion_profiles_city_id_idx ON companion_profiles (city_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_companions_by_city_activity_user_id') THEN ALTER TABLE companions_by_city_activity ADD CONSTRAINT fk_companions_by_city_activity_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_companions_by_city_activity_user_id_idx ON companions_by_city_activity (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_companions_by_kyc_status_user_id') THEN ALTER TABLE companions_by_kyc_status ADD CONSTRAINT fk_companions_by_kyc_status_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_companions_by_kyc_status_user_id_idx ON companions_by_kyc_status (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_availability_rules_companion_id') THEN ALTER TABLE availability_rules ADD CONSTRAINT fk_availability_rules_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_availability_rules_companion_id_idx ON availability_rules (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_availability_exceptions_companion_id') THEN ALTER TABLE availability_exceptions ADD CONSTRAINT fk_availability_exceptions_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_availability_exceptions_companion_id_idx ON availability_exceptions (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_companion_service_approvals_companion_id') THEN ALTER TABLE companion_service_approvals ADD CONSTRAINT fk_companion_service_approvals_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_companion_service_approvals_companion_id_idx ON companion_service_approvals (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payout_accounts_companion_id') THEN ALTER TABLE payout_accounts ADD CONSTRAINT fk_payout_accounts_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payout_accounts_companion_id_idx ON payout_accounts (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_seeker_id') THEN ALTER TABLE bookings ADD CONSTRAINT fk_bookings_seeker_id FOREIGN KEY (seeker_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_seeker_id_idx ON bookings (seeker_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_companion_id') THEN ALTER TABLE bookings ADD CONSTRAINT fk_bookings_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_companion_id_idx ON bookings (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_by_seeker_booking_id') THEN ALTER TABLE bookings_by_seeker ADD CONSTRAINT fk_bookings_by_seeker_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_by_seeker_booking_id_idx ON bookings_by_seeker (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_by_seeker_seeker_id') THEN ALTER TABLE bookings_by_seeker ADD CONSTRAINT fk_bookings_by_seeker_seeker_id FOREIGN KEY (seeker_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_by_seeker_seeker_id_idx ON bookings_by_seeker (seeker_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_by_companion_booking_id') THEN ALTER TABLE bookings_by_companion ADD CONSTRAINT fk_bookings_by_companion_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_by_companion_booking_id_idx ON bookings_by_companion (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bookings_by_companion_companion_id') THEN ALTER TABLE bookings_by_companion ADD CONSTRAINT fk_bookings_by_companion_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_bookings_by_companion_companion_id_idx ON bookings_by_companion (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_booking_events_booking_id') THEN ALTER TABLE booking_events ADD CONSTRAINT fk_booking_events_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_booking_events_booking_id_idx ON booking_events (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_booking_events_actor_id') THEN ALTER TABLE booking_events ADD CONSTRAINT fk_booking_events_actor_id FOREIGN KEY (actor_id) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_booking_events_actor_id_idx ON booking_events (actor_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_booking_checkins_booking_id') THEN ALTER TABLE booking_checkins ADD CONSTRAINT fk_booking_checkins_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_booking_checkins_booking_id_idx ON booking_checkins (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_booking_checkins_user_id') THEN ALTER TABLE booking_checkins ADD CONSTRAINT fk_booking_checkins_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_booking_checkins_user_id_idx ON booking_checkins (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_booking_payments_booking_id') THEN ALTER TABLE booking_payments ADD CONSTRAINT fk_booking_payments_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_booking_payments_booking_id_idx ON booking_payments (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payments_by_provider_order_booking_id') THEN ALTER TABLE payments_by_provider_order ADD CONSTRAINT fk_payments_by_provider_order_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payments_by_provider_order_booking_id_idx ON payments_by_provider_order (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payments_by_status_booking_id') THEN ALTER TABLE payments_by_status ADD CONSTRAINT fk_payments_by_status_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payments_by_status_booking_id_idx ON payments_by_status (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payouts_booking_id') THEN ALTER TABLE payouts ADD CONSTRAINT fk_payouts_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payouts_booking_id_idx ON payouts (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payouts_companion_id') THEN ALTER TABLE payouts ADD CONSTRAINT fk_payouts_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payouts_companion_id_idx ON payouts (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payouts_due_booking_id') THEN ALTER TABLE payouts_due ADD CONSTRAINT fk_payouts_due_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payouts_due_booking_id_idx ON payouts_due (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payouts_by_status_booking_id') THEN ALTER TABLE payouts_by_status ADD CONSTRAINT fk_payouts_by_status_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payouts_by_status_booking_id_idx ON payouts_by_status (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_refunds_by_payment_payment_id') THEN ALTER TABLE refunds_by_payment ADD CONSTRAINT fk_refunds_by_payment_payment_id FOREIGN KEY (payment_id) REFERENCES booking_payments (payment_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_refunds_by_payment_payment_id_idx ON refunds_by_payment (payment_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_refunds_by_status_booking_id') THEN ALTER TABLE refunds_by_status ADD CONSTRAINT fk_refunds_by_status_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_refunds_by_status_booking_id_idx ON refunds_by_status (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_refunds_by_status_payment_id') THEN ALTER TABLE refunds_by_status ADD CONSTRAINT fk_refunds_by_status_payment_id FOREIGN KEY (payment_id) REFERENCES booking_payments (payment_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_refunds_by_status_payment_id_idx ON refunds_by_status (payment_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reviews_by_booking_booking_id') THEN ALTER TABLE reviews_by_booking ADD CONSTRAINT fk_reviews_by_booking_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reviews_by_booking_booking_id_idx ON reviews_by_booking (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reviews_by_booking_reviewer_id') THEN ALTER TABLE reviews_by_booking ADD CONSTRAINT fk_reviews_by_booking_reviewer_id FOREIGN KEY (reviewer_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reviews_by_booking_reviewer_id_idx ON reviews_by_booking (reviewer_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reviews_by_reviewee_reviewee_id') THEN ALTER TABLE reviews_by_reviewee ADD CONSTRAINT fk_reviews_by_reviewee_reviewee_id FOREIGN KEY (reviewee_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reviews_by_reviewee_reviewee_id_idx ON reviews_by_reviewee (reviewee_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_reviews_by_reviewee_booking_id') THEN ALTER TABLE reviews_by_reviewee ADD CONSTRAINT fk_reviews_by_reviewee_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_reviews_by_reviewee_booking_id_idx ON reviews_by_reviewee (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_open_disputes_booking_id') THEN ALTER TABLE open_disputes ADD CONSTRAINT fk_open_disputes_booking_id FOREIGN KEY (booking_id) REFERENCES bookings (booking_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_open_disputes_booking_id_idx ON open_disputes (booking_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_open_disputes_opened_by') THEN ALTER TABLE open_disputes ADD CONSTRAINT fk_open_disputes_opened_by FOREIGN KEY (opened_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_open_disputes_opened_by_idx ON open_disputes (opened_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_memberships_user_id') THEN ALTER TABLE memberships ADD CONSTRAINT fk_memberships_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_memberships_user_id_idx ON memberships (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_memberships_order_id') THEN ALTER TABLE memberships ADD CONSTRAINT fk_memberships_order_id FOREIGN KEY (order_id) REFERENCES membership_orders (order_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_memberships_order_id_idx ON memberships (order_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_memberships_granted_by') THEN ALTER TABLE memberships ADD CONSTRAINT fk_memberships_granted_by FOREIGN KEY (granted_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_memberships_granted_by_idx ON memberships (granted_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_membership_orders_user_id') THEN ALTER TABLE membership_orders ADD CONSTRAINT fk_membership_orders_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_membership_orders_user_id_idx ON membership_orders (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_membership_orders_by_user_order_id') THEN ALTER TABLE membership_orders_by_user ADD CONSTRAINT fk_membership_orders_by_user_order_id FOREIGN KEY (order_id) REFERENCES membership_orders (order_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_membership_orders_by_user_order_id_idx ON membership_orders_by_user (order_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_membership_orders_by_user_user_id') THEN ALTER TABLE membership_orders_by_user ADD CONSTRAINT fk_membership_orders_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_membership_orders_by_user_user_id_idx ON membership_orders_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_membership_orders_by_provider_order_order_id') THEN ALTER TABLE membership_orders_by_provider_order ADD CONSTRAINT fk_membership_orders_by_provider_order_order_id FOREIGN KEY (order_id) REFERENCES membership_orders (order_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_membership_orders_by_provider_order_order_id_idx ON membership_orders_by_provider_order (order_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_request_counts_user_id') THEN ALTER TABLE request_counts ADD CONSTRAINT fk_request_counts_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_request_counts_user_id_idx ON request_counts (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_payment_settings_updated_by') THEN ALTER TABLE payment_settings ADD CONSTRAINT fk_payment_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_payment_settings_updated_by_idx ON payment_settings (updated_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_site_settings_updated_by') THEN ALTER TABLE site_settings ADD CONSTRAINT fk_site_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_site_settings_updated_by_idx ON site_settings (updated_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_contact_messages_handled_by') THEN ALTER TABLE contact_messages ADD CONSTRAINT fk_contact_messages_handled_by FOREIGN KEY (handled_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_contact_messages_handled_by_idx ON contact_messages (handled_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_contact_by_status_message_id') THEN ALTER TABLE contact_by_status ADD CONSTRAINT fk_contact_by_status_message_id FOREIGN KEY (message_id) REFERENCES contact_messages (message_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_contact_by_status_message_id_idx ON contact_by_status (message_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_admin_audit_admin_id') THEN ALTER TABLE admin_audit ADD CONSTRAINT fk_admin_audit_admin_id FOREIGN KEY (admin_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_admin_audit_admin_id_idx ON admin_audit (admin_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wallets_user_id') THEN ALTER TABLE wallets ADD CONSTRAINT fk_wallets_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_wallets_user_id_idx ON wallets (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wallet_ledger_user_id') THEN ALTER TABLE wallet_ledger ADD CONSTRAINT fk_wallet_ledger_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_wallet_ledger_user_id_idx ON wallet_ledger (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wallet_holds_user_id') THEN ALTER TABLE wallet_holds ADD CONSTRAINT fk_wallet_holds_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_wallet_holds_user_id_idx ON wallet_holds (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wallet_recharges_user_id') THEN ALTER TABLE wallet_recharges ADD CONSTRAINT fk_wallet_recharges_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_wallet_recharges_user_id_idx ON wallet_recharges (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_wallet_recharges_by_provider_order_order_id') THEN ALTER TABLE wallet_recharges_by_provider_order ADD CONSTRAINT fk_wallet_recharges_by_provider_order_order_id FOREIGN KEY (order_id) REFERENCES wallet_recharges (order_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_wallet_recharges_by_provider_order_order_id_idx ON wallet_recharges_by_provider_order (order_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_sessions_conversation_id') THEN ALTER TABLE chat_sessions ADD CONSTRAINT fk_chat_sessions_conversation_id FOREIGN KEY (conversation_id) REFERENCES conversations (conversation_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_chat_sessions_conversation_id_idx ON chat_sessions (conversation_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_sessions_seeker_id') THEN ALTER TABLE chat_sessions ADD CONSTRAINT fk_chat_sessions_seeker_id FOREIGN KEY (seeker_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_chat_sessions_seeker_id_idx ON chat_sessions (seeker_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_sessions_companion_id') THEN ALTER TABLE chat_sessions ADD CONSTRAINT fk_chat_sessions_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_chat_sessions_companion_id_idx ON chat_sessions (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_sessions_active_session_id') THEN ALTER TABLE chat_sessions_active ADD CONSTRAINT fk_chat_sessions_active_session_id FOREIGN KEY (session_id) REFERENCES chat_sessions (session_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_chat_sessions_active_session_id_idx ON chat_sessions_active (session_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_chat_availability_user_id') THEN ALTER TABLE chat_availability ADD CONSTRAINT fk_chat_availability_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_chat_availability_user_id_idx ON chat_availability (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_favorites_user_id') THEN ALTER TABLE favorites ADD CONSTRAINT fk_favorites_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_favorites_user_id_idx ON favorites (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_deletion_requests_user_id') THEN ALTER TABLE deletion_requests ADD CONSTRAINT fk_deletion_requests_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_deletion_requests_user_id_idx ON deletion_requests (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_profiles_user_id') THEN ALTER TABLE helper_profiles ADD CONSTRAINT fk_helper_profiles_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_profiles_user_id_idx ON helper_profiles (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_prices_user_id') THEN ALTER TABLE helper_prices ADD CONSTRAINT fk_helper_prices_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_prices_user_id_idx ON helper_prices (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_people_customer_id') THEN ALTER TABLE care_people ADD CONSTRAINT fk_care_people_customer_id FOREIGN KEY (customer_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_people_customer_id_idx ON care_people (customer_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_checks_user_id') THEN ALTER TABLE helper_checks ADD CONSTRAINT fk_helper_checks_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_checks_user_id_idx ON helper_checks (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_checks_checked_by') THEN ALTER TABLE helper_checks ADD CONSTRAINT fk_helper_checks_checked_by FOREIGN KEY (checked_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_checks_checked_by_idx ON helper_checks (checked_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_check_emails_user_id') THEN ALTER TABLE helper_check_emails ADD CONSTRAINT fk_helper_check_emails_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_check_emails_user_id_idx ON helper_check_emails (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_check_emails_sent_by') THEN ALTER TABLE helper_check_emails ADD CONSTRAINT fk_helper_check_emails_sent_by FOREIGN KEY (sent_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_check_emails_sent_by_idx ON helper_check_emails (sent_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_kyc_user_id') THEN ALTER TABLE helper_kyc ADD CONSTRAINT fk_helper_kyc_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_kyc_user_id_idx ON helper_kyc (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_police_user_id') THEN ALTER TABLE helper_police ADD CONSTRAINT fk_helper_police_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_police_user_id_idx ON helper_police (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_helper_kyc_decided_by') THEN ALTER TABLE helper_kyc ADD CONSTRAINT fk_helper_kyc_decided_by FOREIGN KEY (decided_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_helper_kyc_decided_by_idx ON helper_kyc (decided_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_task_photos_task_id') THEN ALTER TABLE task_photos ADD CONSTRAINT fk_task_photos_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_task_photos_task_id_idx ON task_photos (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_task_alerts_task_id') THEN ALTER TABLE task_alerts ADD CONSTRAINT fk_task_alerts_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_task_alerts_task_id_idx ON task_alerts (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_circle_owner_id_person_id') THEN ALTER TABLE care_circle ADD CONSTRAINT fk_care_circle_owner_id_person_id FOREIGN KEY (owner_id, person_id) REFERENCES care_people (customer_id, person_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_circle_owner_id_person_id_idx ON care_circle (owner_id, person_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_circle_member_id') THEN ALTER TABLE care_circle ADD CONSTRAINT fk_care_circle_member_id FOREIGN KEY (member_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_circle_member_id_idx ON care_circle (member_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_circle_by_member_owner_id_person_id') THEN ALTER TABLE care_circle_by_member ADD CONSTRAINT fk_care_circle_by_member_owner_id_person_id FOREIGN KEY (owner_id, person_id) REFERENCES care_people (customer_id, person_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_circle_by_member_owner_id_person_id_idx ON care_circle_by_member (owner_id, person_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_circle_by_member_member_id') THEN ALTER TABLE care_circle_by_member ADD CONSTRAINT fk_care_circle_by_member_member_id FOREIGN KEY (member_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_circle_by_member_member_id_idx ON care_circle_by_member (member_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_invites_owner_id_person_id') THEN ALTER TABLE care_invites ADD CONSTRAINT fk_care_invites_owner_id_person_id FOREIGN KEY (owner_id, person_id) REFERENCES care_people (customer_id, person_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_invites_owner_id_person_id_idx ON care_invites (owner_id, person_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_plans_customer_id') THEN ALTER TABLE care_plans ADD CONSTRAINT fk_care_plans_customer_id FOREIGN KEY (customer_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_plans_customer_id_idx ON care_plans (customer_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_plans_helper_id') THEN ALTER TABLE care_plans ADD CONSTRAINT fk_care_plans_helper_id FOREIGN KEY (helper_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_plans_helper_id_idx ON care_plans (helper_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_care_plans_by_user_plan_id') THEN ALTER TABLE care_plans_by_user ADD CONSTRAINT fk_care_plans_by_user_plan_id FOREIGN KEY (plan_id) REFERENCES care_plans (plan_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_care_plans_by_user_plan_id_idx ON care_plans_by_user (plan_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_area_requests_user_id') THEN ALTER TABLE area_requests ADD CONSTRAINT fk_area_requests_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_area_requests_user_id_idx ON area_requests (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tasks_customer_id') THEN ALTER TABLE tasks ADD CONSTRAINT fk_tasks_customer_id FOREIGN KEY (customer_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_tasks_customer_id_idx ON tasks (customer_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tasks_chosen_helper') THEN ALTER TABLE tasks ADD CONSTRAINT fk_tasks_chosen_helper FOREIGN KEY (chosen_helper) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_tasks_chosen_helper_idx ON tasks (chosen_helper);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tasks_by_customer_task_id') THEN ALTER TABLE tasks_by_customer ADD CONSTRAINT fk_tasks_by_customer_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_tasks_by_customer_task_id_idx ON tasks_by_customer (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_task_assignments_task_id') THEN ALTER TABLE task_assignments ADD CONSTRAINT fk_task_assignments_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_task_assignments_task_id_idx ON task_assignments (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_task_assignments_helper_id') THEN ALTER TABLE task_assignments ADD CONSTRAINT fk_task_assignments_helper_id FOREIGN KEY (helper_id) REFERENCES users (user_id) ON DELETE RESTRICT; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_task_assignments_helper_id_idx ON task_assignments (helper_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assignments_by_helper_task_id') THEN ALTER TABLE assignments_by_helper ADD CONSTRAINT fk_assignments_by_helper_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_assignments_by_helper_task_id_idx ON assignments_by_helper (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_task_reviews_task_id') THEN ALTER TABLE task_reviews ADD CONSTRAINT fk_task_reviews_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_task_reviews_task_id_idx ON task_reviews (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_customer_ratings_customer_id') THEN ALTER TABLE customer_ratings ADD CONSTRAINT fk_customer_ratings_customer_id FOREIGN KEY (customer_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_customer_ratings_customer_id_idx ON customer_ratings (customer_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_customer_ratings_task_id') THEN ALTER TABLE customer_ratings ADD CONSTRAINT fk_customer_ratings_task_id FOREIGN KEY (task_id) REFERENCES tasks (task_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_customer_ratings_task_id_idx ON customer_ratings (task_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_favorites_companion_id') THEN ALTER TABLE favorites ADD CONSTRAINT fk_favorites_companion_id FOREIGN KEY (companion_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_favorites_companion_id_idx ON favorites (companion_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_settings_updated_by') THEN ALTER TABLE ai_settings ADD CONSTRAINT fk_ai_settings_updated_by FOREIGN KEY (updated_by) REFERENCES users (user_id) ON DELETE SET NULL; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_settings_updated_by_idx ON ai_settings (updated_by);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_chats_by_user_user_id') THEN ALTER TABLE ai_chats_by_user ADD CONSTRAINT fk_ai_chats_by_user_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_chats_by_user_user_id_idx ON ai_chats_by_user (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_chats_by_user_persona_id') THEN ALTER TABLE ai_chats_by_user ADD CONSTRAINT fk_ai_chats_by_user_persona_id FOREIGN KEY (persona_id) REFERENCES ai_personas (persona_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_chats_by_user_persona_id_idx ON ai_chats_by_user (persona_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_messages_user_id') THEN ALTER TABLE ai_messages ADD CONSTRAINT fk_ai_messages_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_messages_user_id_idx ON ai_messages (user_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_messages_persona_id') THEN ALTER TABLE ai_messages ADD CONSTRAINT fk_ai_messages_persona_id FOREIGN KEY (persona_id) REFERENCES ai_personas (persona_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_messages_persona_id_idx ON ai_messages (persona_id);
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_usage_user_id') THEN ALTER TABLE ai_usage ADD CONSTRAINT fk_ai_usage_user_id FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS fk_ai_usage_user_id_idx ON ai_usage (user_id);

-- check constraints
ALTER TABLE IF EXISTS chat_sessions DROP CONSTRAINT IF EXISTS chat_sessions_ck;
ALTER TABLE IF EXISTS users DROP CONSTRAINT IF EXISTS users_status_ck;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_role_ck') THEN ALTER TABLE users ADD CONSTRAINT users_role_ck CHECK (role IN ('member','seeker','companion','admin')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_status_ck2') THEN ALTER TABLE users ADD CONSTRAINT users_status_ck2 CHECK (status IN ('active','paused','suspended','banned','deleted','deactivated')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_prefers_ck') THEN ALTER TABLE users ADD CONSTRAINT users_prefers_ck CHECK (prefers IS NULL OR prefers IN ('women','men','anyone')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_pincode_ck') THEN ALTER TABLE users ADD CONSTRAINT users_pincode_ck CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_status_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_status_ck CHECK (status IN ('requested','accepted','paid','in_progress','completed','declined','expired','cancelled','no_show','disputed')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_amount_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_amount_ck CHECK (amount_paise >= 0 AND rate_paise >= 0 AND (commission_paise IS NULL OR commission_paise >= 0)); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_time_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_time_ck CHECK (ends_at > starts_at); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_people_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_people_ck CHECK (seeker_id <> companion_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_payments_amount_ck') THEN ALTER TABLE booking_payments ADD CONSTRAINT booking_payments_amount_ck CHECK (amount_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'refunds_amount_ck') THEN ALTER TABLE refunds_by_payment ADD CONSTRAINT refunds_amount_ck CHECK (amount_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payouts_amount_ck') THEN ALTER TABLE payouts ADD CONSTRAINT payouts_amount_ck CHECK (amount_paise >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reviews_rating_ck') THEN ALTER TABLE reviews_by_booking ADD CONSTRAINT reviews_rating_ck CHECK (rating BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reviews2_rating_ck') THEN ALTER TABLE reviews_by_reviewee ADD CONSTRAINT reviews2_rating_ck CHECK (rating BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_balances_ck') THEN ALTER TABLE credit_balances ADD CONSTRAINT credit_balances_ck CHECK (balance >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'companion_rate_ck') THEN ALTER TABLE companion_profiles ADD CONSTRAINT companion_rate_ck CHECK (hourly_rate_paise IS NULL OR hourly_rate_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_ck') THEN ALTER TABLE membership_plans ADD CONSTRAINT plans_ck CHECK (price_paise > 0 AND days > 0 AND credits >= 0 AND requests_per_day >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_status_ck') THEN ALTER TABLE membership_orders ADD CONSTRAINT orders_status_ck CHECK (status IN ('created','paid','failed','refunded')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_amount_ck') THEN ALTER TABLE membership_orders ADD CONSTRAINT orders_amount_ck CHECK (amount_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_card_ck') THEN ALTER TABLE membership_orders ADD CONSTRAINT orders_card_ck CHECK (card_last4 IS NULL OR card_last4 ~ '^[0-9]{4}$'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pay_settings_ck') THEN ALTER TABLE payment_settings ADD CONSTRAINT pay_settings_ck CHECK (razorpay_mode IN ('test','live') AND booking_method IN ('manual_upi','razorpay')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'request_counts_ck') THEN ALTER TABLE request_counts ADD CONSTRAINT request_counts_ck CHECK (count >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_status_ck') THEN ALTER TABLE jobs ADD CONSTRAINT jobs_status_ck CHECK (status IN ('queued','running','done','failed')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_pincode_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_pincode_ck CHECK (place_pincode IS NULL OR place_pincode ~ '^[1-9][0-9]{5}$'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_latlon_ck') THEN ALTER TABLE bookings ADD CONSTRAINT bookings_latlon_ck CHECK ((place_lat IS NULL OR place_lat BETWEEN -90 AND 90) AND (place_lon IS NULL OR place_lon BETWEEN -180 AND 180)); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wallets_ck') THEN ALTER TABLE wallets ADD CONSTRAINT wallets_ck CHECK (balance_paise >= 0 AND held_paise >= 0 AND held_paise <= balance_paise); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wallet_holds_ck') THEN ALTER TABLE wallet_holds ADD CONSTRAINT wallet_holds_ck CHECK (amount_paise > 0 AND status IN ('held','charged','released')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wallet_recharges_ck') THEN ALTER TABLE wallet_recharges ADD CONSTRAINT wallet_recharges_ck CHECK (amount_paise > 0 AND status IN ('created','paid','failed')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_sessions_ck2') THEN ALTER TABLE chat_sessions ADD CONSTRAINT chat_sessions_ck2 CHECK (rate_paise > 0 AND minutes_billed >= 0 AND status IN ('requested','active','ended')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chat_availability_ck') THEN ALTER TABLE chat_availability ADD CONSTRAINT chat_availability_ck CHECK (missed >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deletion_requests_ck') THEN ALTER TABLE deletion_requests ADD CONSTRAINT deletion_requests_ck CHECK (status IN ('pending','deleted','restored')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_settings_ck') THEN ALTER TABLE task_settings ADD CONSTRAINT task_settings_ck CHECK (margin_percent BETWEEN 0 AND 60); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'service_items_ck') THEN ALTER TABLE service_items ADD CONSTRAINT service_items_ck CHECK (price_paise >= 0 AND price_type IN ('fixed','hourly')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_profiles_ck') THEN ALTER TABLE helper_profiles ADD CONSTRAINT helper_profiles_ck CHECK (status IN ('pending','approved','rejected','paused')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_prices_ck') THEN ALTER TABLE helper_prices ADD CONSTRAINT helper_prices_ck CHECK (price_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_ck') THEN ALTER TABLE tasks ADD CONSTRAINT tasks_ck CHECK (amount_paise > 0 AND fee_paise >= 0 AND fee_paise <= amount_paise AND kind IN ('task','shift') AND status IN ('open','assigned','in_progress','done','completed','cancelled','expired','disputed')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_pay_mode_ck') THEN ALTER TABLE tasks ADD CONSTRAINT tasks_pay_mode_ck CHECK (pay_mode IS NULL OR pay_mode IN ('wallet','direct')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_assignments_ck') THEN ALTER TABLE task_assignments ADD CONSTRAINT task_assignments_ck CHECK (status IN ('assigned','started','finished','paid','left')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_reviews_ck') THEN ALTER TABLE task_reviews ADD CONSTRAINT task_reviews_ck CHECK (rating BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_ratings_ck') THEN ALTER TABLE customer_ratings ADD CONSTRAINT customer_ratings_ck CHECK (rating BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_checks_ck') THEN ALTER TABLE helper_checks ADD CONSTRAINT helper_checks_ck CHECK (status IN ('passed','failed','pending') AND kind IN ('id','address','police','references')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_check_emails_ck') THEN ALTER TABLE helper_check_emails ADD CONSTRAINT helper_check_emails_ck CHECK (kind IN ('id','face','police')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_police_ck') THEN ALTER TABLE helper_police ADD CONSTRAINT helper_police_ck CHECK (status IN ('sent','rejected')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'helper_kyc_ck') THEN ALTER TABLE helper_kyc ADD CONSTRAINT helper_kyc_ck CHECK (status IN ('submitted','approved','rejected') AND id_type IN ('aadhaar','voter_id','driving_licence','passport') AND length(id_last4) = 4); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'care_plans_ck') THEN ALTER TABLE care_plans ADD CONSTRAINT care_plans_ck CHECK (visit_paise > 0 AND status IN ('asked','active','paused','declined','ended')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sites_ck') THEN ALTER TABLE sites ADD CONSTRAINT sites_ck CHECK (dark_mode IN ('auto','off') AND radius BETWEEN 0 AND 40 AND site_key ~ '^[a-z][a-z0-9_]{1,30}$' AND (schema_name IS NULL OR schema_name ~ '^site_[a-z0-9_]{2,40}$') AND (layout IS NULL OR layout IN ('helpers','care','companion'))); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'companion_chat_rate_ck') THEN ALTER TABLE companion_profiles ADD CONSTRAINT companion_chat_rate_ck CHECK (chat_rate_paise IS NULL OR chat_rate_paise > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_personas_age_ck') THEN ALTER TABLE ai_personas ADD CONSTRAINT ai_personas_age_ck CHECK (age BETWEEN 21 AND 70); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_personas_gender_ck') THEN ALTER TABLE ai_personas ADD CONSTRAINT ai_personas_gender_ck CHECK (gender IN ('female','male')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_messages_role_ck') THEN ALTER TABLE ai_messages ADD CONSTRAINT ai_messages_role_ck CHECK (role IN ('user','ai')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_settings_ck') THEN ALTER TABLE ai_settings ADD CONSTRAINT ai_settings_ck CHECK (daily_messages >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ai_usage_ck') THEN ALTER TABLE ai_usage ADD CONSTRAINT ai_usage_ck CHECK (count >= 0); END IF; END $$;

-- indexes for admin screens and lookups
CREATE INDEX IF NOT EXISTS users_app_created_at_idx ON users (app, created_at);
CREATE INDEX IF NOT EXISTS users_email_idx ON users (email);
CREATE INDEX IF NOT EXISTS bookings_created_at_idx ON bookings (created_at);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);
CREATE INDEX IF NOT EXISTS bookings_seeker_id_idx ON bookings (seeker_id);
CREATE INDEX IF NOT EXISTS bookings_companion_id_idx ON bookings (companion_id);
CREATE INDEX IF NOT EXISTS membership_orders_user_id_idx ON membership_orders (user_id);
CREATE INDEX IF NOT EXISTS membership_orders_app_created_at_idx ON membership_orders (app, created_at);
CREATE INDEX IF NOT EXISTS reports_reported_id_idx ON reports (reported_id);
CREATE INDEX IF NOT EXISTS messages_sender_id_idx ON messages (sender_id);
CREATE INDEX IF NOT EXISTS booking_payments_created_at_idx ON booking_payments (created_at);
CREATE INDEX IF NOT EXISTS admin_audit_target_id_idx ON admin_audit (target_id);
CREATE INDEX IF NOT EXISTS jobs_status_run_after_idx ON jobs (status, run_after);
CREATE INDEX IF NOT EXISTS wallet_recharges_user_id_idx ON wallet_recharges (user_id);
CREATE INDEX IF NOT EXISTS chat_sessions_seeker_id_idx ON chat_sessions (seeker_id);

-- tables written with plain SQL (not in schema.cql)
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

