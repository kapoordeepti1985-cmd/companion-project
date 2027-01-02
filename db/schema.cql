-- Table definitions for both apps (dating and companion) on one platform.
--
-- This file is the single list of tables, columns, primary keys and expiry times. It uses a short
-- CQL-style syntax only because it is compact; the database is PostgreSQL. On start-up the services
-- turn it into real PostgreSQL tables with foreign keys, checks and indexes (services/common/pg_schema.py).
-- See the result in db/postgres-schema.sql. New columns are added to the database automatically.
--
-- Notes:
--   * Some facts are kept in more than one table (e.g. bookings_by_seeker) so each screen reads one table fast.
--   * "WITH default_time_to_live" rows expire (sign-in codes, rate limits).
--   * timeuuid columns are ids that sort by time.
-- Money is in paise (bigint). Times are UTC. IDs are uuid.

-- ============================================================
-- SHARED: accounts
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  user_id            uuid PRIMARY KEY,
  app                text,          -- 'dating' | 'companion'
  role               text,          -- 'member' | 'seeker' | 'companion' | 'admin'
  email              text,
  email_verified_at  timestamp,
  password_hash      text,
  date_of_birth      date,
  gender             text,
  prefers            text,          -- companion app: who they'd like to spend time with: 'women' | 'men' | 'anyone'
  pincode            text,          -- private; state and district are filled from it
  state              text,
  district           text,
  address_line       text,          -- private, for billing invoices
  phone              text,          -- private, encrypted; shown to the other side of a booking once a helper takes it
  is_fake            boolean,       -- true = test/sample account, false = real person (set at sign-up; admins can change)
  status             text,          -- 'active' | 'paused' | 'suspended' | 'banned' | 'deleted'
  created_at         timestamp,
  last_active_at     timestamp
);

CREATE TABLE IF NOT EXISTS users_by_email (
  app      text,
  email    text,
  user_id  uuid,
  PRIMARY KEY ((app, email))
);

-- one account per mobile number; the number itself is only a keyed fingerprint here (users.phone is encrypted)
CREATE TABLE IF NOT EXISTS users_by_phone (
  app         text,
  phone_hash  text,
  user_id     uuid,
  PRIMARY KEY ((app, phone_hash))
);

CREATE TABLE IF NOT EXISTS otp_codes (
  app         text,
  email       text,
  created_at  timestamp,
  code_hash   text,
  attempts    int,
  used        boolean,
  PRIMARY KEY ((app, email), created_at)
) WITH CLUSTERING ORDER BY (created_at DESC)
  AND default_time_to_live = 600;    -- codes vanish after 10 minutes

CREATE TABLE IF NOT EXISTS sessions (
  refresh_hash  text PRIMARY KEY,
  user_id       uuid,
  device_label  text,
  created_at    timestamp,
  expires_at    timestamp
) WITH default_time_to_live = 2592000;   -- 30 days

CREATE TABLE IF NOT EXISTS devices_by_user (
  user_id     uuid,
  push_token  text,
  platform    text,
  updated_at  timestamp,
  PRIMARY KEY (user_id, push_token)
);

-- ============================================================
-- SHARED: profiles, photos, places, activities
-- ============================================================

CREATE TABLE IF NOT EXISTS profiles (
  user_id            uuid PRIMARY KEY,
  app                text,
  display_name       text,
  bio                text,
  gender             text,
  birth_year         int,
  city_id            int,
  lat                double,        -- rounded before saving, never shown exactly
  lon                double,
  geohash5           text,
  height_cm          int,
  job_title          text,
  languages          set<text>,
  activity_slugs     set<text>,
  relationship_goal  text,          -- dating app only
  ai_simulation_enabled boolean,
  is_verified        boolean,
  updated_at         timestamp
);

-- Discovery: every profile is also written to its geohash cell.
CREATE TABLE IF NOT EXISTS profiles_by_geohash (
  app             text,
  geohash5        text,
  user_id         uuid,
  display_name    text,
  gender          text,
  birth_year      int,
  activity_slugs  set<text>,
  is_verified     boolean,
  cover_photo     text,
  ai_simulation_enabled boolean,
  last_active_at  timestamp,
  PRIMARY KEY ((app, geohash5), user_id)
);

-- Explore rows such as "Coffee near you" (geohash4 is about 20 km).
CREATE TABLE IF NOT EXISTS profiles_by_activity (
  app            text,
  activity_slug  text,
  geohash4       text,
  user_id        uuid,
  display_name   text,
  gender         text,
  birth_year     int,
  cover_photo    text,
  ai_simulation_enabled boolean,
  PRIMARY KEY ((app, activity_slug, geohash4), user_id)
);

CREATE TABLE IF NOT EXISTS photos_by_user (
  user_id      uuid,
  position     int,           -- 0 to 8, 0 is the cover
  photo_id     uuid,
  storage_key  text,          -- object key in your own storage
  status       text,          -- 'pending' | 'approved' | 'rejected'
  nsfw_score   float,
  has_text     boolean,       -- OCR found a phone number or handle
  phash        bigint,        -- perceptual hash
  created_at   timestamp,
  PRIMARY KEY (user_id, position)
);

CREATE TABLE IF NOT EXISTS photos_by_phash (     -- catches the same photo on two accounts
  phash     bigint,
  photo_id  uuid,
  user_id   uuid,
  PRIMARY KEY (phash, photo_id)
);

CREATE TABLE IF NOT EXISTS cities (               -- loaded once from the free GeoNames list
  city_id   int PRIMARY KEY,
  name      text,
  state     text,
  lat       double,
  lon       double,
  geohash5  text
);

CREATE TABLE IF NOT EXISTS activities (
  slug  text PRIMARY KEY,     -- 'coffee', 'gym', 'temple_visit', 'bike_ride' ...
  name  text,
  apps  set<text>
);

-- ============================================================
-- SHARED: verification, safety, moderation
-- ============================================================

CREATE TABLE IF NOT EXISTS verifications_by_user (
  user_id          uuid,
  created_at       timestamp,
  verification_id  uuid,
  kind             text,      -- 'selfie' | 'id_document'
  evidence_key     text,      -- private storage; delete after the decision
  challenge        text,      -- e.g. 'turn_left,blink'
  face_score       float,
  status           text,
  reviewed_by      uuid,
  reason           text,
  decided_at       timestamp,
  PRIMARY KEY (user_id, created_at, verification_id)
) WITH CLUSTERING ORDER BY (created_at DESC, verification_id ASC);

CREATE TABLE IF NOT EXISTS verification_queue (  -- review screen, one partition per day
  status           text,
  day              date,
  created_at       timestamp,
  verification_id  uuid,
  user_id          uuid,
  kind             text,
  PRIMARY KEY ((status, day), created_at, verification_id)
);

CREATE TABLE IF NOT EXISTS blocks_by_blocker (
  blocker_id  uuid,
  blocked_id  uuid,
  created_at  timestamp,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS blocks_by_blocked (   -- so a blocked person never sees the blocker either
  blocked_id  uuid,
  blocker_id  uuid,
  PRIMARY KEY (blocked_id, blocker_id)
);

CREATE TABLE IF NOT EXISTS reports (
  report_id     uuid PRIMARY KEY,
  reporter_id   uuid,
  reported_id   uuid,
  context_type  text,         -- 'profile' | 'photo' | 'message' | 'booking' | 'call'
  context_id    text,
  reason        text,
  details       text,
  status        text,         -- 'open' | 'reviewing' | 'actioned' | 'dismissed'
  handled_by    uuid,
  created_at    timestamp,
  closed_at     timestamp
);

CREATE TABLE IF NOT EXISTS reports_by_status (
  status      text,
  day         date,
  created_at  timestamp,
  report_id   uuid,
  reported_id uuid,
  reason      text,
  PRIMARY KEY ((status, day), created_at, report_id)
);

CREATE TABLE IF NOT EXISTS reports_by_reported (
  reported_id  uuid,
  created_at   timestamp,
  report_id    uuid,
  reason       text,
  PRIMARY KEY (reported_id, created_at, report_id)
) WITH CLUSTERING ORDER BY (created_at DESC, report_id ASC);

CREATE TABLE IF NOT EXISTS moderation_actions_by_user (
  user_id     uuid,
  created_at  timestamp,
  action_id   uuid,
  action      text,           -- 'warn' | 'hide_photo' | 'suspend' | 'ban' | 'restore'
  reason      text,
  admin_id    uuid,
  report_id   uuid,
  expires_at  timestamp,
  PRIMARY KEY (user_id, created_at, action_id)
) WITH CLUSTERING ORDER BY (created_at DESC, action_id ASC);

-- ============================================================
-- SHARED: chat and notifications
-- ============================================================

CREATE TABLE IF NOT EXISTS conversations (
  conversation_id  uuid PRIMARY KEY,
  app              text,
  kind             text,      -- 'match' (dating) | 'direct' or 'booking' (companion: one chat per seeker-companion pair)
  ref_id           uuid,      -- match_id, or the pair id for companion chats
  member_ids       set<uuid>,
  created_at       timestamp,
  closed_at        timestamp,
  booking_id       uuid       -- companion chats: the latest booking between the two people
);

CREATE TABLE IF NOT EXISTS conversations_by_user (  -- chat list; the app sorts by last_message_at
  user_id          uuid,
  conversation_id  uuid,
  other_user_id    uuid,
  other_name       text,
  last_message_at  timestamp,
  preview          text,
  unread_count     int,
  closed           boolean,
  PRIMARY KEY (user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id  uuid,
  user_id          uuid,
  last_read_id     timeuuid,
  contact_shared   boolean,   -- this member chose to reveal phone or WhatsApp
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  conversation_id  uuid,
  bucket           text,      -- 'YYYY-MM', keeps partitions small
  message_id       timeuuid,
  sender_id        uuid,
  body             text,
  media_key        text,
  flagged          boolean,   -- harmful text or a phone number caught
  deleted          boolean,
  PRIMARY KEY ((conversation_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

CREATE TABLE IF NOT EXISTS notifications_by_user (
  user_id          uuid,
  notification_id  timeuuid,
  kind             text,
  payload          text,      -- JSON
  read             boolean,
  PRIMARY KEY (user_id, notification_id)
) WITH CLUSTERING ORDER BY (notification_id DESC)
  AND default_time_to_live = 7776000;   -- 90 days

-- ============================================================
-- SHARED: credits and purchases
-- ============================================================

CREATE TABLE IF NOT EXISTS products (
  sku          text PRIMARY KEY,   -- same id as the Play product
  app          text,
  credits      int,
  price_paise  bigint,
  valid_days   int,
  active       boolean
);

CREATE TABLE IF NOT EXISTS purchases_by_user (
  user_id            uuid,
  created_at         timestamp,
  purchase_id        uuid,
  sku                text,
  channel            text,         -- 'play' | 'razorpay'
  provider_order_id  text,
  provider_txn_id    text,
  amount_paise       bigint,
  status             text,
  PRIMARY KEY (user_id, created_at, purchase_id)
) WITH CLUSTERING ORDER BY (created_at DESC, purchase_id ASC);

CREATE TABLE IF NOT EXISTS purchases_by_provider (  -- INSERT IF NOT EXISTS stops double credit
  channel            text,
  provider_order_id  text,
  purchase_id        uuid,
  user_id            uuid,
  status             text,
  PRIMARY KEY ((channel, provider_order_id))
);

CREATE TABLE IF NOT EXISTS credit_ledger (          -- every credit added or spent
  user_id     uuid,
  entry_id    timeuuid,
  delta       int,
  reason      text,      -- 'plan' | 'chat' | 'purchase' | 'superlike' | 'boost' | 'note_request' | 'contact_request' | 'refund' | 'expiry' | 'admin_grant'
  ref_type    text,
  ref_id      text,
  expires_at  timestamp,
  balance_after int,     -- balance after this entry
  actor_id    uuid,      -- admin who added or removed it, if any
  PRIMARY KEY (user_id, entry_id)
) WITH CLUSTERING ORDER BY (entry_id DESC);

CREATE TABLE IF NOT EXISTS credit_balances (
  user_id  uuid PRIMARY KEY,
  balance  int,
  version  int          -- UPDATE ... SET balance = ?, version = ? WHERE user_id = ? IF version = ?
);

CREATE TABLE IF NOT EXISTS webhook_events (
  provider      text,
  event_id      text,
  payload       text,
  received_at   timestamp,
  processed_at  timestamp,
  PRIMARY KEY ((provider, event_id))
);

-- ============================================================
-- DATING APP ONLY
-- ============================================================

CREATE TABLE IF NOT EXISTS discovery_prefs (
  user_id        uuid PRIMARY KEY,
  min_age        int,
  max_age        int,
  max_km         int,
  genders        set<text>,
  activity_slugs set<text>,
  incognito      boolean
);

CREATE TABLE IF NOT EXISTS swipes_by_swiper (    -- "have I already seen this person?"
  swiper_id   uuid,
  swiped_id   uuid,
  direction   text,      -- 'like' | 'pass' | 'superlike'
  created_at  timestamp,
  PRIMARY KEY (swiper_id, swiped_id)
);

CREATE TABLE IF NOT EXISTS likes_received (      -- "Likes You"; passes are not written here
  swiped_id   uuid,
  created_at  timestamp,
  swiper_id   uuid,
  direction   text,
  note        text,      -- paid note with a Super Like
  PRIMARY KEY (swiped_id, created_at, swiper_id)
) WITH CLUSTERING ORDER BY (created_at DESC, swiper_id ASC);

CREATE TABLE IF NOT EXISTS matches (
  match_id      uuid PRIMARY KEY,
  user_a        uuid,       -- the smaller uuid of the pair
  user_b        uuid,
  created_at    timestamp,
  unmatched_by  uuid,
  unmatched_at  timestamp
);

CREATE TABLE IF NOT EXISTS matches_by_pair (     -- INSERT IF NOT EXISTS: one match per pair
  user_a    uuid,
  user_b    uuid,
  match_id  uuid,
  PRIMARY KEY ((user_a, user_b))
);

CREATE TABLE IF NOT EXISTS matches_by_user (
  user_id        uuid,
  match_id       uuid,
  other_user_id  uuid,
  created_at     timestamp,
  active         boolean,
  PRIMARY KEY (user_id, match_id)
);

CREATE TABLE IF NOT EXISTS active_boosts (       -- rows expire on their own when the boost ends
  app       text,
  geohash5  text,
  user_id   uuid,
  ends_at   timestamp,
  PRIMARY KEY ((app, geohash5), user_id)
) WITH default_time_to_live = 1800;

CREATE TABLE IF NOT EXISTS video_consents (      -- a call starts only when both allow it
  match_id    uuid,
  user_id     uuid,
  allowed     boolean,
  updated_at  timestamp,
  PRIMARY KEY (match_id, user_id)
);

CREATE TABLE IF NOT EXISTS calls_by_match (
  match_id    uuid,
  started_at  timestamp,
  call_id     uuid,
  started_by  uuid,
  room_name   text,
  ended_at    timestamp,
  PRIMARY KEY (match_id, started_at, call_id)
) WITH CLUSTERING ORDER BY (started_at DESC, call_id ASC);

-- ============================================================
-- COMPANION APP ONLY
-- ============================================================

CREATE TABLE IF NOT EXISTS companion_profiles (
  user_id             uuid PRIMARY KEY,
  hourly_rate_paise   bigint,
  min_hours           int,
  max_hours           int,
  accepting           boolean,
  kyc_status          text,       -- must be 'approved' to take bookings
  payout_account_ref  text,       -- payment provider's linked-account id, never bank details
  city_id             int,
  activity_slugs      set<text>,
  rating_sum          bigint,
  rating_count        int,
  chat_rate_paise     bigint      -- per minute for paid chat; blank = the admin's default rate
);

CREATE TABLE IF NOT EXISTS companions_by_city_activity (   -- Discover screen
  city_id            int,
  activity_slug      text,
  user_id            uuid,
  display_name       text,
  gender             text,
  hourly_rate_paise  bigint,
  rating_avg         float,
  is_verified        boolean,
  cover_photo        text,
  PRIMARY KEY ((city_id, activity_slug), user_id)
);

CREATE TABLE IF NOT EXISTS availability_rules (   -- weekly pattern
  companion_id  uuid,
  weekday       int,          -- 0 = Monday
  start_time    time,
  end_time      time,
  PRIMARY KEY (companion_id, weekday, start_time)
);

CREATE TABLE IF NOT EXISTS availability_exceptions (  -- days off or extra hours
  companion_id  uuid,
  day           date,
  start_time    time,
  end_time      time,
  available     boolean,
  PRIMARY KEY (companion_id, day, start_time)
);

-- Double-booking guard. Each booking takes its 30-minute blocks in one conditional batch:
--   BEGIN BATCH
--     INSERT INTO slot_locks (companion_id, day, slot_start, booking_id) VALUES (?, ?, '10:00', ?) IF NOT EXISTS;
--     INSERT INTO slot_locks (companion_id, day, slot_start, booking_id) VALUES (?, ?, '10:30', ?) IF NOT EXISTS;
--   APPLY BATCH;
-- All rows share one partition (companion_id, day), so either every block is taken or none is.
-- A booking must start and end on the same day. On cancel or decline: DELETE ... IF booking_id = ?.
CREATE TABLE IF NOT EXISTS slot_locks (
  companion_id  uuid,
  day           date,
  slot_start    time,
  booking_id    uuid,
  PRIMARY KEY ((companion_id, day), slot_start)
);

CREATE TABLE IF NOT EXISTS bookings (
  booking_id        uuid PRIMARY KEY,
  seeker_id         uuid,
  companion_id      uuid,
  activity_slug     text,
  day               date,
  start_time        time,
  end_time          time,
  starts_at         timestamp,
  ends_at           timestamp,
  place_name        text,       -- must be a public place (venue name)
  place_address     text,       -- full street address
  place_area        text,       -- area / locality
  place_landmark    text,
  place_city        text,
  place_pincode     text,
  place_state       text,       -- from the pincode
  place_district    text,       -- from the pincode
  place_google_id   text,       -- Google Maps place id, when picked on the map
  place_lat         double,
  place_lon         double,
  status            text,       -- 'requested' | 'accepted' | 'paid' | 'in_progress' | 'completed' | 'declined' | 'expired' | 'cancelled' | 'no_show' | 'disputed'
  rate_paise        bigint,     -- copied at booking time
  amount_paise      bigint,
  commission_paise  bigint,
  cancelled_by      uuid,
  cancel_reason     text,
  created_at        timestamp,
  pay_by            timestamp,   -- accepted bookings expire if unpaid by then
  note              text,        -- seeker's message with the request
  filming_ok_seeker     boolean, -- Reels/YouTube co-star: both must agree
  filming_ok_companion  boolean
);
-- Status changes are guarded: UPDATE bookings SET status = 'paid' WHERE booking_id = ? IF status = 'accepted';

CREATE TABLE IF NOT EXISTS bookings_by_seeker (
  seeker_id     uuid,
  starts_at     timestamp,
  booking_id    uuid,
  companion_id  uuid,
  status        text,
  amount_paise  bigint,
  PRIMARY KEY (seeker_id, starts_at, booking_id)
) WITH CLUSTERING ORDER BY (starts_at DESC, booking_id ASC);

CREATE TABLE IF NOT EXISTS bookings_by_companion (
  companion_id  uuid,
  starts_at     timestamp,
  booking_id    uuid,
  seeker_id     uuid,
  status        text,
  amount_paise  bigint,
  PRIMARY KEY (companion_id, starts_at, booking_id)
) WITH CLUSTERING ORDER BY (starts_at DESC, booking_id ASC);

CREATE TABLE IF NOT EXISTS booking_events (       -- full history of status changes
  booking_id   uuid,
  event_id     timeuuid,
  from_status  text,
  to_status    text,
  actor_id     uuid,       -- null when the system did it
  note         text,
  PRIMARY KEY (booking_id, event_id)
);

CREATE TABLE IF NOT EXISTS booking_checkins (     -- start, end, SOS, share with a friend
  booking_id  uuid,
  created_at  timestamp,
  checkin_id  uuid,
  user_id     uuid,
  kind        text,
  lat         double,
  lon         double,
  PRIMARY KEY (booking_id, created_at, checkin_id)
);

CREATE TABLE IF NOT EXISTS booking_payments (
  booking_id           uuid,
  payment_id           uuid,
  provider_order_id    text,
  provider_payment_id  text,
  amount_paise         bigint,
  fee_paise            bigint,
  status               text,
  captured_at          timestamp,
  created_at           timestamp,
  method               text,      -- 'razorpay' | 'test_card' (test mode) | 'none' (online payments off); older rows: manual UPI
  card_last4           text,      -- test card payments only: last 4 digits, never the full number
  PRIMARY KEY (booking_id, payment_id)
);

CREATE TABLE IF NOT EXISTS payments_by_provider_order (
  provider_order_id  text PRIMARY KEY,
  booking_id         uuid,
  payment_id         uuid
);

CREATE TABLE IF NOT EXISTS payouts (               -- money held, then released to the companion
  booking_id            uuid PRIMARY KEY,
  companion_id          uuid,
  provider_transfer_id  text,
  amount_paise          bigint,
  on_hold               boolean,
  release_after         timestamp,     -- e.g. 24 hours after the booking ends
  sent_at               timestamp,     -- when Razorpay was asked to send it
  failure_reason        text,          -- why Razorpay couldn't send it (it goes back to 'held' to retry)
  status                text           -- 'pending' | 'held' | 'released' | 'reversed' | 'failed'
);

CREATE TABLE IF NOT EXISTS payouts_due (           -- a daily job reads today's partition
  due_day        date,
  release_after  timestamp,
  booking_id     uuid,
  companion_id   uuid,
  amount_paise   bigint,
  PRIMARY KEY (due_day, release_after, booking_id)
);

CREATE TABLE IF NOT EXISTS refunds_by_payment (
  payment_id          uuid,
  refund_id           uuid,
  provider_refund_id  text,
  amount_paise        bigint,
  reason              text,
  status              text,
  created_at          timestamp,
  PRIMARY KEY (payment_id, refund_id)
);

CREATE TABLE IF NOT EXISTS reviews_by_booking (    -- INSERT IF NOT EXISTS: one review per side
  booking_id   uuid,
  reviewer_id  uuid,
  review_id    uuid,
  reviewee_id  uuid,
  rating       int,
  PRIMARY KEY (booking_id, reviewer_id)
);

CREATE TABLE IF NOT EXISTS reviews_by_reviewee (
  reviewee_id  uuid,
  created_at   timestamp,
  review_id    uuid,
  booking_id   uuid,
  reviewer_id  uuid,
  rating       int,
  body         text,
  status       text,
  PRIMARY KEY (reviewee_id, created_at, review_id)
) WITH CLUSTERING ORDER BY (created_at DESC, review_id ASC);

-- ============================================================
-- ADDED FOR THE FIRST BUILD (lookups the services need)
-- ============================================================

CREATE TABLE IF NOT EXISTS conversations_by_ref (   -- one chat per match or booking
  ref_id           uuid PRIMARY KEY,
  conversation_id  uuid
);

CREATE TABLE IF NOT EXISTS companions_by_kyc_status (   -- admin approval queue
  kyc_status  text,
  user_id     uuid,
  created_at  timestamp,
  PRIMARY KEY (kyc_status, user_id)
);

CREATE TABLE IF NOT EXISTS payments_by_status (   -- admin screen for payments to check
  status        text,
  created_at    timestamp,
  booking_id    uuid,
  payment_id    uuid,
  amount_paise  bigint,
  reference     text,
  PRIMARY KEY (status, created_at, booking_id)
) WITH CLUSTERING ORDER BY (created_at DESC, booking_id ASC);

CREATE TABLE IF NOT EXISTS payouts_by_status (    -- admin screen for companion payouts
  status        text,
  booking_id    uuid,
  companion_id  uuid,
  amount_paise  bigint,
  release_after timestamp,
  PRIMARY KEY (status, booking_id)
);

CREATE TABLE IF NOT EXISTS refunds_by_status (    -- admin screen for refunds to send
  status        text,
  refund_id     uuid,
  payment_id    uuid,
  booking_id    uuid,
  amount_paise  bigint,
  reason        text,
  PRIMARY KEY (status, refund_id)
);

CREATE TABLE IF NOT EXISTS payout_accounts (      -- the companion's bank account, where Razorpay sends her earnings
  companion_id    uuid PRIMARY KEY,
  upi_id          text,       -- old rows only; payouts now go to the bank account
  holder_name     text,       -- name on the bank account
  account_number  text,       -- encrypted
  account_last4   text,
  ifsc            text,
  rzp_mode        text,       -- 'test' | 'live': the Razorpay mode the ids below belong to
  rzp_contact_id       text,
  rzp_fund_account_id  text,
  updated_at      timestamp
);

CREATE TABLE IF NOT EXISTS companion_service_approvals (  -- care services need a separate admin approval
  companion_id   uuid,
  activity_slug  text,
  status         text,        -- 'pending' | 'approved' | 'rejected'
  updated_at     timestamp,
  PRIMARY KEY (companion_id, activity_slug)
);

CREATE TABLE IF NOT EXISTS open_disputes (        -- admin screen for disputed bookings
  status      text,          -- 'open' | 'resolved'
  booking_id  uuid,
  reason      text,
  opened_by   uuid,
  created_at  timestamp,
  PRIMARY KEY (status, booking_id)
);

-- ---------------- website settings (brand name, company and contact details) ----------------
-- One row per app. Admins edit it from the Admin page; the website reads it on every page load.

CREATE TABLE IF NOT EXISTS site_settings (
  app                    text PRIMARY KEY,   -- 'dating' | 'companion'
  brand_name             text,               -- shown everywhere on the site, e.g. 'Saathi'
  company_name           text,               -- legal company name, used in legal pages and footer
  support_email          text,
  support_phone          text,
  registered_address     text,
  registered_pincode     text,
  registered_state       text,
  signups_are_test       boolean,   -- unused: SIGNUPS_ARE_TEST in .env decides this
  postal_address         text,
  jurisdiction_city      text,
  privacy_email          text,
  grievance_officer      text,
  grievance_designation  text,
  grievance_email        text,
  support_whatsapp       text,               -- number for the WhatsApp support button (digits, with country code)
  support_telegram       text,               -- Telegram username for the support button
  updated_by             uuid,
  updated_at             timestamp
);

-- ---------------- website contact form ----------------

CREATE TABLE IF NOT EXISTS contact_messages (
  message_id  uuid PRIMARY KEY,
  app         text,
  name        text,
  email       text,
  topic       text,           -- 'general' | 'safety' | 'account' | 'payments' | 'companions' | 'press' | 'quote' | 'callback' | 'new_service'
  phone       text,           -- quote and call-back requests
  message     text,
  status      text,           -- 'open' | 'closed'
  handled_by  uuid,
  created_at  timestamp,
  closed_at   timestamp
);

CREATE TABLE IF NOT EXISTS contact_by_status (
  status      text,
  day         date,
  created_at  timestamp,
  message_id  uuid,
  app         text,
  topic       text,
  PRIMARY KEY ((status, day), created_at, message_id)
);

-- rows expire after a day; used to stop one sender flooding the inbox
CREATE TABLE IF NOT EXISTS contact_rate (
  sender      text,
  created_at  timestamp,
  PRIMARY KEY (sender, created_at)
) WITH CLUSTERING ORDER BY (created_at DESC);


-- ---------------- membership plans, credits and Razorpay (companion app) ----------------
-- People who book must have an active plan to send booking requests and to message companions.
-- Starting a chat with someone new spends credits; booking requests are limited per day by the plan.

CREATE TABLE IF NOT EXISTS membership_plans (      -- edited by admins
  app              text,
  plan_id          uuid,
  name             text,
  price_paise      bigint,
  days             int,           -- how long the plan lasts
  credits          int,           -- old chat credits (no longer used: chat is paid per minute from the wallet)
  wallet_paise     bigint,        -- money added to the wallet when bought (blank = the plan price)
  requests_per_day int,           -- booking requests allowed per day
  features         list<text>,    -- lines shown on the plan card
  highlight        boolean,       -- "Most popular" badge
  active           boolean,       -- hidden from buyers when false
  sort             int,
  updated_at       timestamp,
  PRIMARY KEY (app, plan_id)
);

CREATE TABLE IF NOT EXISTS memberships (           -- the person's current plan
  user_id           uuid PRIMARY KEY,
  plan_id           uuid,
  plan_name         text,
  starts_at         timestamp,
  ends_at           timestamp,
  requests_per_day  int,
  order_id          uuid,
  granted_by        uuid          -- set when an admin gave it by hand
);

-- Chat credits use credit_balances and credit_ledger (defined above), shared with the dating app.

CREATE TABLE IF NOT EXISTS request_counts (        -- booking requests sent per day
  user_id  uuid,
  day      date,
  count    int,
  PRIMARY KEY (user_id, day)
) WITH default_time_to_live = 259200;

CREATE TABLE IF NOT EXISTS membership_orders (
  order_id             uuid PRIMARY KEY,
  app                  text,
  user_id              uuid,
  plan_id              uuid,
  plan_name            text,
  amount_paise         bigint,
  provider             text,     -- 'razorpay' | 'mock'
  mode                 text,     -- 'test' | 'live'
  provider_order_id    text,
  provider_payment_id  text,
  status               text,     -- 'created' | 'paid' | 'failed' | 'refunded'
  billing_name         text,
  billing_address      text,
  pincode              text,
  state                text,
  district             text,
  gstin                text,
  refund_id            text,
  card_last4           text,     -- test card payments only: last 4 digits, never the full number
  created_at           timestamp,
  paid_at              timestamp
);

CREATE TABLE IF NOT EXISTS membership_orders_by_user (
  user_id     uuid,
  created_at  timestamp,
  order_id    uuid,
  PRIMARY KEY (user_id, created_at, order_id)
) WITH CLUSTERING ORDER BY (created_at DESC, order_id ASC);

CREATE TABLE IF NOT EXISTS membership_orders_by_provider_order (
  provider_order_id  text PRIMARY KEY,
  order_id           uuid
);

CREATE TABLE IF NOT EXISTS payment_settings (      -- set by admins; Razorpay keys stay in .env
  app               text PRIMARY KEY,
  razorpay_enabled  boolean,
  razorpay_mode     text,      -- 'test' | 'live'
  booking_method    text,      -- always 'razorpay' now (manual UPI checking was removed)
  credits_per_chat  int,
  test_payments     boolean,   -- plans activate without real money (never while Razorpay is live)
  chat_rate_min_paise      bigint,   -- per-minute chat: lowest rate a companion can set
  chat_rate_max_paise      bigint,   -- highest rate
  chat_rate_default_paise  bigint,   -- used until a companion sets her own
  razorpayx_account_test   text,     -- RazorpayX account number payouts are sent from (test mode)
  razorpayx_account_live   text,     -- and in live mode
  updated_by        uuid,
  updated_at        timestamp
);

-- ---------------- admin audit log ----------------
-- Every admin change (status, role, credits, plans, refunds, settings) is written here.

CREATE TABLE IF NOT EXISTS admin_audit (
  app          text,
  audit_id     timeuuid,
  admin_id     uuid,
  action       text,      -- e.g. 'user.status', 'member.credits', 'plan.update', 'order.refund'
  target_type  text,
  target_id    text,
  detail       text,      -- short JSON of what changed
  ip           text,
  request_id   text,      -- X-Request-ID, to find the matching log lines
  created_at   timestamp,
  PRIMARY KEY (app, audit_id)
) WITH CLUSTERING ORDER BY (audit_id DESC);

-- ---------------- sign-in protection ----------------
-- Failed sign-in codes per email and per IP; too many locks sign-in for a while.

CREATE TABLE IF NOT EXISTS login_failures (
  subject     text,       -- 'email:<app>:<email>' or 'ip:<address>'
  created_at  timestamp,
  PRIMARY KEY (subject, created_at)
) WITH default_time_to_live = 86400;

CREATE TABLE IF NOT EXISTS login_locks (
  subject       text PRIMARY KEY,
  locked_until  timestamp
) WITH default_time_to_live = 86400;

-- ---------------- background job queue ----------------
-- Slow work (sending emails) is queued here and done in batches by a worker, so a rush of
-- requests never waits on it. Workers in any copy of a service take jobs safely (no job runs twice).

CREATE TABLE IF NOT EXISTS jobs (
  job_id      uuid PRIMARY KEY,
  kind        text,       -- e.g. 'email.code'
  payload     text,       -- encrypted JSON; cleared when the job is done
  status      text,       -- 'queued' | 'running' | 'done' | 'failed'
  attempts    int,
  run_after   timestamp,  -- not before this time (back-off after a failure)
  locked_by   text,
  locked_at   timestamp,
  last_error  text,
  request_id  text,       -- X-Request-ID of the request that queued it
  created_at  timestamp,
  done_at     timestamp
);

-- ---------------- AI Saathi (AI companions) ----------------
-- AI characters users can chat with. They are always shown as AI (badge + notice in every chat),
-- can't be booked, and are kept apart from real companions. Admins manage them in Admin → AI Saathi.

CREATE TABLE IF NOT EXISTS ai_personas (
  app          text,       -- 'companion'
  persona_id   uuid,
  name         text,
  age          int,
  gender       text,       -- 'female' | 'male'
  city         text,
  languages    text,       -- e.g. 'Hinglish, English'
  style        text,       -- 'caring' | 'cheerful' | 'calm' | 'funny' | 'thoughtful'
  interests    text,
  bio          text,
  greeting     text,       -- first message shown in a new chat
  active       boolean,
  sort_order   int,
  created_at   timestamp,
  updated_at   timestamp,
  source_profile_id uuid,
  PRIMARY KEY (app, persona_id)
);

CREATE TABLE IF NOT EXISTS ai_settings (
  app             text PRIMARY KEY,
  enabled         boolean,   -- AI Saathi on or off for the whole site
  daily_messages  int,       -- messages one user can send to AI per day (all personas together)
  hide_ai_chat     boolean,  -- hide the AI chat pages
  hide_ai_profiles boolean,  -- hide AI characters from lists
  updated_at      timestamp,
  updated_by      uuid
);

CREATE TABLE IF NOT EXISTS ai_chats_by_user (    -- one row per user per AI persona, for the chat list
  user_id          uuid,
  persona_id       uuid,
  app              text,
  last_message_at  timestamp,
  preview          text,
  PRIMARY KEY (user_id, persona_id)
);

CREATE TABLE IF NOT EXISTS ai_messages (
  user_id     uuid,
  persona_id  uuid,
  message_id  timeuuid,
  role        text,       -- 'user' | 'ai'
  body        text,
  flagged     boolean,    -- safety rule triggered (crisis, under 18, contact details, unsafe reply replaced)
  model       text,       -- which AI model wrote the reply
  PRIMARY KEY ((user_id, persona_id), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

CREATE TABLE IF NOT EXISTS ai_usage (           -- messages sent to AI per user per day
  user_id  uuid,
  day      date,
  count    int,
  PRIMARY KEY (user_id, day)
) WITH default_time_to_live = 259200;

-- ---------------- error log ----------------
-- Server errors (with the full stack trace) and errors in people's browsers (a blank or broken page),
-- kept 30 days. Admin → Error log shows them; each has the request id to find the matching log lines.

CREATE TABLE IF NOT EXISTS error_log (
  day         date,
  error_id    timeuuid,
  source      text,       -- 'server' | 'browser'
  service     text,       -- e.g. chat-service, or the app for browser errors
  level       text,       -- 'error' | 'warning'
  request_id  text,
  user_id     text,
  method      text,
  path        text,       -- no query string
  status      int,
  message     text,
  detail      text,       -- stack trace (trimmed)
  user_agent  text,
  created_at  timestamp,
  PRIMARY KEY (day, error_id)
) WITH CLUSTERING ORDER BY (error_id DESC)
  AND default_time_to_live = 2592000;

-- ---------------- wallet (Saathi) ----------------
-- People keep money in a wallet: plans add to it, recharges add to it, per-minute chat and bookings take from it.
-- A booking request holds the amount; the companion accepting it charges it; declining or expiry releases it.
-- Companions' earnings from paid chat go to their own wallet; admins pay it out to their UPI ID.

CREATE TABLE IF NOT EXISTS wallets (
  user_id        uuid PRIMARY KEY,
  balance_paise  bigint,     -- all money in the wallet, held amounts included
  held_paise     bigint,     -- set aside for booking requests waiting for the companion
  version        int,        -- every change is UPDATE ... IF version = ? so two at once can't both spend the same money
  updated_at     timestamp
);

CREATE TABLE IF NOT EXISTS wallet_ledger (
  user_id        uuid,
  entry_id       timeuuid,
  kind           text,       -- 'recharge' | 'plan' | 'chat' | 'chat_earning' | 'booking_hold' | 'booking_release' | 'booking' | 'refund' | 'payout' | 'admin'
  amount_paise   bigint,     -- + money in, - money out (holds change held_paise, shown with 0 here)
  balance_after  bigint,
  ref            text,       -- booking id, chat session id, recharge order id …
  note           text,
  created_at     timestamp,
  PRIMARY KEY (user_id, entry_id)
) WITH CLUSTERING ORDER BY (entry_id DESC);

CREATE TABLE IF NOT EXISTS wallet_holds (          -- one per booking request
  ref           text PRIMARY KEY,
  user_id       uuid,
  amount_paise  bigint,
  status        text,      -- 'held' | 'charged' | 'released'
  created_at    timestamp,
  updated_at    timestamp
);

CREATE TABLE IF NOT EXISTS wallet_recharges (
  order_id             uuid PRIMARY KEY,
  user_id              uuid,
  amount_paise         bigint,
  provider             text,     -- 'razorpay' | 'test_card'
  mode                 text,     -- 'test' | 'live'
  provider_order_id    text,
  provider_payment_id  text,
  card_last4           text,
  status               text,     -- 'created' | 'paid' | 'failed'
  created_at           timestamp,
  paid_at              timestamp
);

CREATE TABLE IF NOT EXISTS wallet_recharges_by_provider_order (
  provider_order_id  text PRIMARY KEY,
  order_id           uuid
);

-- ---------------- paid chat sessions (Saathi) ----------------

CREATE TABLE IF NOT EXISTS chat_sessions (
  session_id        uuid PRIMARY KEY,
  conversation_id   uuid,
  seeker_id         uuid,
  companion_id      uuid,
  rate_paise        bigint,     -- per minute, fixed for the session
  requested_at      timestamp,  -- the person asked; the companion has REQUEST_SECONDS to accept
  started_at        timestamp,  -- she accepted: the meter starts here
  minutes_billed    int,        -- paid up to started_at + minutes_billed minutes
  last_activity_at  timestamp,
  ended_at          timestamp,
  end_reason        text,       -- 'ended' | 'balance' | 'idle' | 'closed' | 'cancelled' | 'declined' | 'missed' | 'companion_left' | 'seeker_left'
  refunded_paise    bigint,     -- given back when the companion left mid-minute
  status            text        -- 'requested' | 'active' | 'ended'
);

CREATE TABLE IF NOT EXISTS deletion_requests (    -- a person asked to delete their account; only an admin deletes it
  user_id       uuid PRIMARY KEY,
  app           text,
  email         text,
  display_name  text,
  reason        text,
  status        text,        -- 'pending' | 'deleted' | 'restored'
  requested_at  timestamp,
  decided_by    uuid,
  decided_at    timestamp
);

CREATE TABLE IF NOT EXISTS favorites (            -- companions a person saved (❤️ on the card)
  user_id       uuid,
  companion_id  uuid,
  created_at    timestamp,
  PRIMARY KEY (user_id, companion_id)
);

CREATE TABLE IF NOT EXISTS chat_availability (  -- a companion's "Online for chat" switch
  user_id     uuid PRIMARY KEY,
  online      boolean,    -- she is taking chats (also needs the app open to show as online)
  missed      int,        -- chat requests missed in a row; 3 turn the switch off
  updated_at  timestamp
);

CREATE TABLE IF NOT EXISTS chat_sessions_active (  -- at most one running session per chat
  conversation_id  uuid PRIMARY KEY,
  session_id       uuid
);

-- ================= helper marketplace (verified helpers for everyday tasks) =================

CREATE TABLE IF NOT EXISTS feature_flags (         -- Admin → Features: switch a part of the website on or off
  app         text,
  key         text,
  enabled     boolean,
  updated_by  uuid,
  updated_at  timestamp,
  PRIMARY KEY (app, key)
);

CREATE TABLE IF NOT EXISTS task_settings (         -- Admin → Services & prices: the platform's margin, and the categories
  app             text PRIMARY KEY,
  margin_percent  int,       -- the platform keeps this share of every task; the helper gets the rest
  served_pincodes text,      -- pincodes, or their first 3 to 5 digits, with a space between; blank = everywhere
  category_order  text,      -- categories in the order the website shows them, with a space between; blank = as in the code
  categories_off  text,      -- categories hidden from the website, with a space between
  updated_by      uuid,
  updated_at      timestamp
);

CREATE TABLE IF NOT EXISTS service_items (         -- what customers can book, and its price
  slug              text PRIMARY KEY,
  name              text,
  category          text,      -- 'home' | 'care' | 'pets' | 'events' | 'tech' | 'business'
  description       text,
  price_type        text,      -- 'fixed' (one price per task) | 'hourly'
  price_paise       bigint,    -- the standard price: per task, or per hour
  min_price_paise   bigint,    -- the lowest and highest price a helper can set; empty = half and double the standard price
  max_price_paise   bigint,
  min_hours         int,       -- hourly services: the least that can be booked
  duration_minutes  int,       -- fixed services: about how long it takes
  needs_badge       boolean,   -- elder, child or pet care: only helpers the admin has cleared for it
  for_business      boolean,   -- shown to businesses (shifts) rather than households
  active            boolean,
  sort              int,
  updated_at        timestamp
);

CREATE TABLE IF NOT EXISTS service_names (         -- a service's name on the Hindi website, when typed in Admin
  slug              text PRIMARY KEY,   -- no row = the built-in name (web/shared/i18n/hi-site.js), else the English one
  name_hi           text
);

CREATE TABLE IF NOT EXISTS helper_profiles (       -- a person who does tasks (role 'companion' in the companion app)
  user_id         uuid PRIMARY KEY,
  status          text,      -- 'pending' | 'approved' | 'rejected' | 'paused'
  skills          set<text>, -- service slugs they can do
  badges          set<text>, -- slugs of badge services the admin cleared them for
  pincode         text,
  city            text,
  state           text,
  work_pincodes   set<text>, -- other areas they can work in, next to the one around their own pincode
  college         text,      -- students: college and course; others blank
  about           text,
  other_service   text,      -- a service they can do that isn't in our list, in their own words; an admin adds it or not
  phone_verified  boolean,
  tasks_done      int,
  rating_sum      int,
  rating_count    int,
  admin_note      text,
  applied_at      timestamp,
  decided_by      uuid,
  decided_at      timestamp,
  no_shows        int,       -- jobs where the customer said this helper didn't come
  photo_public    boolean,   -- the helper agreed to show their photo on the public "Browse helpers" page
  photo_public_at timestamp, -- when they agreed, or stopped
  photo_checked   text       -- the photo (storage key) our team looked at; another one isn't shown until checked
);

CREATE TABLE IF NOT EXISTS helper_prices (         -- a helper's own price for a service (no row = the standard price)
  user_id       uuid,
  service_slug  text,
  price_paise   bigint,    -- per hour or per task, as the service's price_type says
  updated_at    timestamp,
  PRIMARY KEY (user_id, service_slug)
);

CREATE TABLE IF NOT EXISTS tasks (                 -- one booking: a household task or a business shift
  task_id          uuid PRIMARY KEY,
  customer_id      uuid,
  kind             text,      -- 'task' | 'shift'
  service_slug     text,
  service_name     text,
  details          text,
  day              date,
  start_time       time,
  starts_at        timestamp,
  hours            int,       -- hourly services and shifts
  helpers_needed   int,
  address          text,
  area             text,
  landmark         text,
  pincode          text,
  city             text,
  state            text,
  price_type       text,
  unit_price_paise bigint,
  amount_paise     bigint,    -- what the customer pays (paid online and held when booking)
  margin_percent   int,       -- the platform margin when it was booked
  fee_paise        bigint,    -- the platform's share of amount_paise
  status           text,      -- 'open' | 'assigned' | 'in_progress' | 'done' | 'completed' | 'cancelled' | 'expired' | 'disputed'
  company_name     text,
  gstin            text,
  pay_mode         text,      -- 'wallet' (held online) | 'direct' (the customer pays the helper after the job); blank = wallet
  visit_for        text,      -- encrypted JSON: who the helper visits, when it isn't the customer (copied from care_people)
  chosen_helper    uuid,      -- the helper the customer picked, at that helper's price; blank = any helper, standard price
  respond_by       timestamp, -- a helper must accept by then, or the money goes back (blank = until the start)
  asked            set<uuid>, -- sent to every helper nearby: the helpers told about it so far
  ask_next_at      timestamp, -- when the next group of helpers is told, if nobody has accepted
  cancel_reason    text,
  cancelled_by     uuid,
  refund_paise     bigint,
  dispute_reason   text,
  created_at       timestamp,
  done_at          timestamp,
  completed_at     timestamp,
  person_id        uuid,      -- the saved person (care_people) it is for, so the family sharing them can follow it
  plan_id          uuid,      -- made by a regular-visit plan (care_plans)
  photos_ok        boolean,   -- the customer agreed to photos from this visit
  late_alert_at    timestamp, -- both sides were told that a helper hasn't started
  overdue_alert_at timestamp, -- both sides were told that the job was never finished
  code_alert_at    timestamp, -- both sides were reminded that the happy code is still missing
  settled_at       timestamp, -- completed, cancelled or expired, and every payment and refund for it went through
  updated_at       timestamp
);

CREATE TABLE IF NOT EXISTS care_people (           -- people a customer books for (a parent, say); everything personal is encrypted
  customer_id  uuid,
  person_id    uuid,
  details      text,          -- encrypted JSON: name, relation, phone, language, notes, emergency contact, address
  created_at   timestamp,
  updated_at   timestamp,
  PRIMARY KEY (customer_id, person_id)
);

CREATE TABLE IF NOT EXISTS tasks_by_customer (
  customer_id  uuid,
  created_at   timestamp,
  task_id      uuid,
  PRIMARY KEY (customer_id, created_at, task_id)
) WITH CLUSTERING ORDER BY (created_at DESC, task_id ASC);

CREATE TABLE IF NOT EXISTS task_assignments (      -- a helper on a task (a shift can have several)
  task_id       uuid,
  helper_id     uuid,
  status        text,      -- 'assigned' | 'started' | 'finished' | 'paid' | 'left'
  start_otp     text,      -- the customer reads it out when the helper arrives
  otp_tries     int,       -- wrong codes in a row; after 5 a new code is made and the customer is told
  finish_otp    text,      -- the happy code: made when the helper finishes, sent to the customer; entering it releases the pay
  finish_tries  int,       -- happy codes tried so far (all of them, so the code can't be guessed)
  code_ok_at    timestamp, -- the right happy code was entered
  share_paise   bigint,    -- what this helper earns (after the platform margin)
  assigned_at   timestamp,
  started_at    timestamp,
  finished_at   timestamp,
  finish_note   text,
  wellbeing     text,      -- encrypted JSON: how the visited person was (mood, meal, medicines, concern)
  PRIMARY KEY (task_id, helper_id)
);

CREATE TABLE IF NOT EXISTS assignments_by_helper (
  helper_id    uuid,
  task_id      uuid,
  starts_at    timestamp,
  PRIMARY KEY (helper_id, task_id)
);

CREATE TABLE IF NOT EXISTS task_reviews (
  task_id      uuid,
  helper_id    uuid,
  customer_id  uuid,
  rating       int,
  body         text,
  created_at   timestamp,
  PRIMARY KEY (task_id, helper_id)
);

CREATE TABLE IF NOT EXISTS customer_ratings (      -- helpers rate the customer after a job; only helpers (the average) and admins see it
  customer_id  uuid,
  task_id      uuid,
  helper_id    uuid,
  rating       int,
  body         text,      -- for admins only
  created_at   timestamp,
  PRIMARY KEY (customer_id, task_id, helper_id)
);

CREATE TABLE IF NOT EXISTS sites (                 -- Admin → Websites: each brand's website, with its own database and look
  site_key      text PRIMARY KEY,   -- 'main' = the first website (this database); others e.g. 'petcare'
  label         text,               -- the brand name shown in Admin
  domains       set<text>,          -- its addresses (lower case, without www.)
  schema_name   text,               -- its schema in the main database (site_<name>): a.table_name, the usual way
  db_name       text,               -- or its own PostgreSQL database (only for a very big business; blank usually)
  colors        text,               -- JSON: brand, brand2, bg, card, text, muted, line
  font_body     text,
  font_heading  text,
  radius        int,                -- corner rounding of buttons and cards, in px
  dark_mode     text,               -- 'auto' (follow the device) | 'off'
  custom_css    text,               -- extra CSS written by the admin (checked before saving)
  layout        text,               -- the design: 'helpers' (TimBuckDo-style) | 'care' (parent care) | 'companion' (old companion site); blank = Admin → Features decides
  active        boolean,
  test_site     boolean,            -- a private website to try things on: pretend payments, only admins sign in (common/test_site.py)
  created_at    timestamp,
  updated_by    uuid,
  updated_at    timestamp
);

CREATE TABLE IF NOT EXISTS helper_checks (         -- background checks our team did on a helper; no document is stored
  user_id      uuid,
  kind         text,      -- 'id' | 'address' | 'police' | 'references'
  status       text,      -- 'passed' | 'failed' | 'pending'
  checked_on   date,
  valid_until  date,      -- blank = doesn't run out
  note         text,      -- encrypted; seen by admins only
  checked_by   uuid,
  updated_at   timestamp,
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE IF NOT EXISTS helper_check_emails (   -- when our team last asked a helper by email to finish a check
  user_id   uuid,
  kind      text,      -- 'id' | 'face' | 'police'
  sent_at   timestamp,
  sent_by   uuid,
  PRIMARY KEY (user_id, kind)
);

CREATE TABLE IF NOT EXISTS helper_kyc (            -- a helper's ID and PAN; pictures are encrypted files in MEDIA_DIR/kyc
  user_id      uuid PRIMARY KEY,
  status       text,      -- 'submitted' | 'approved' | 'rejected'
  id_type      text,      -- 'aadhaar' | 'voter_id' | 'driving_licence' | 'passport'
  id_name      text,
  id_last4     text,      -- only the last 4: a private company may not store an Aadhaar number
  pan_name     text,
  pan_number   text,      -- encrypted
  id_key       text,      -- picture files; blank once refused
  pan_key      text,
  reason       text,      -- what to correct, shown to the helper
  agreed_at    timestamp, -- when the helper agreed that we keep these
  updated_at   timestamp,
  decided_by   uuid,
  decided_at   timestamp
);

CREATE TABLE IF NOT EXISTS helper_police (         -- what our team needs to apply for a helper's police check; the photo is next to the ID
  user_id            uuid PRIMARY KEY,
  status             text,      -- 'sent' | 'rejected' (to be sent again)
  relative_name      text,      -- father's or husband's; encrypted, like both addresses
  current_address    text,
  permanent_address  text,
  proof_type         text,
  proof_key          text,      -- picture files; blank once sent back
  photo_key          text,      -- the helper's face, like a passport photo
  reason             text,      -- what to correct, shown to the helper
  agreed_at          timestamp, -- when the helper agreed to the police check
  updated_at         timestamp
);

CREATE TABLE IF NOT EXISTS task_photos (           -- photos a helper sent from a visit; the files are in MEDIA_DIR/visits
  task_id     uuid,
  photo_id    uuid,
  helper_id   uuid,
  created_at  timestamp,
  PRIMARY KEY (task_id, photo_id)
);

CREATE TABLE IF NOT EXISTS task_alerts (           -- SOS pressed during a visit
  task_id     uuid,
  alert_id    uuid,
  user_id     uuid,
  who         text,       -- 'customer' | 'helper' | 'family'
  created_at  timestamp,
  PRIMARY KEY (task_id, alert_id)
);

CREATE TABLE IF NOT EXISTS care_circle (           -- family who may follow the visits to a person (care_people)
  owner_id    uuid,
  person_id   uuid,
  member_id   uuid,
  created_at  timestamp,
  PRIMARY KEY ((owner_id, person_id), member_id)
);

CREATE TABLE IF NOT EXISTS care_circle_by_member (
  member_id   uuid,
  owner_id    uuid,
  person_id   uuid,
  created_at  timestamp,
  PRIMARY KEY (member_id, owner_id, person_id)
);

CREATE TABLE IF NOT EXISTS care_invites (          -- a link that lets one family member in; works once
  code_hash   text PRIMARY KEY,
  owner_id    uuid,
  person_id   uuid,
  expires_at  timestamp
) WITH default_time_to_live = 604800;

CREATE TABLE IF NOT EXISTS care_plans (            -- regular visits: the same helper on the same weekdays
  plan_id           uuid PRIMARY KEY,
  customer_id       uuid,
  helper_id         uuid,
  person_id         uuid,     -- blank = the customer
  service_slug      text,
  service_name      text,
  weekdays          set<text>, -- '0' Monday to '6' Sunday
  start_time        time,
  hours             int,
  starts_on         date,
  details           text,
  place             text,     -- encrypted JSON: address, landmark
  area              text,
  pincode           text,
  city              text,
  state             text,
  price_type        text,
  unit_price_paise  bigint,
  visit_paise       bigint,   -- one visit; the customer pays the helper after each visit
  photos_ok         boolean,
  status            text,     -- 'asked' | 'active' | 'paused' | 'declined' | 'ended'
  round             int,      -- goes up each time a paused plan starts again
  respond_by        timestamp,
  created_at        timestamp,
  updated_at        timestamp
);

CREATE TABLE IF NOT EXISTS care_plans_by_user (    -- the plans of a customer or a helper
  user_id  uuid,
  plan_id  uuid,
  PRIMARY KEY (user_id, plan_id)
);

CREATE TABLE IF NOT EXISTS area_requests (         -- customers waiting for us to reach their pincode
  pincode       text,
  user_id       uuid,
  service_slug  text,
  created_at    timestamp,
  PRIMARY KEY (pincode, user_id)
);
