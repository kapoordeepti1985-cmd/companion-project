# Spark and Saathi: a dating app and a companion booking app on one backend

Two web apps that share eight Python microservices and one PostgreSQL database:

- **Spark (dating app):** profiles with photos, swipe to like or pass, matches, live chat, and video calls once both people turn them on.
- **Saathi (companion app):** browse verified companions by city and service, book a time slot, pay online through Razorpay, chat with the companion, check in and out on the day, reviews, and payouts to the companion.

Everything uses free software. There are no paid APIs: sign-in codes go by any SMTP server, video calls use WebRTC with a free STUN server, and payments go through Razorpay (fees apply per payment).

The names Spark and Saathi are placeholders. Change them in `web/dating/index.html`, `web/companion/index.html` and the two `App.jsx` files.

## Layout

```
db/schema.cql              the table list (123 tables); db/postgres-schema.sql is the PostgreSQL it becomes
services/                  Python microservices (FastAPI), one folder each
  common/                  settings, database layer, tokens, helpers shared by all services
  auth_service/     :8001  email code sign-in, sign-up (18+ check), tokens, delete account
  profile_service/  :8002  profiles, photos, selfie verification, cities, activities, blocks, reports
  match_service/    :8003  discovery feed, swipes, matches, video-call consent (dating)
  chat_service/     :8004  conversations, messages, notifications, WebSocket for live chat and call signalling
  booking_service/  :8005  companion settings, availability, slots, bookings, check-ins, reviews, disputes
  payment_service/  :8006  Razorpay payments, wallet, payouts to bank accounts, refunds
  ai_service/       :8007  AI Saathi: AI companion characters (always labelled AI) that chat with users
  admin_service/    :8008  admin pages about the website itself: visits, growth, reports, messages, audit and error log, settings, features, websites
  services_catalogue.json  the 24 companion services (and the dating activities) with their rules
  run_all.py               starts all eight services
  tests/                   13 automated tests for both apps' main flows
web/                       React apps (Vite)
  shared/                  sign-in, profile editor, chat, video call, report/block, admin pages
  shared/site/             the public website (home, about, contact, safety, blog, city pages)
  dating/                  Spark screens
  companion/               Saathi screens
  proxy.js                 which service answers which path (used by the dev servers)
deploy/                    Dockerfiles, docker-compose and nginx for a server
scripts/smoke_e2e.py       end-to-end check against the running services
.env.example               every setting, with notes
```

## The public website

Signed-out visitors see a full website before the app. Both apps share the page code in `web/shared/site/`; the words for each live in one file per app: `web/dating/src/site.js` (Spark) and `web/companion/src/site.js` (Saathi), with the homepage text in `home.js` next to it.

| Page | Spark | Saathi |
|---|---|---|
| Home | `/` | `/` |
| About, Contact, Safety guide | `/about`, `/contact`, `/staying-safe` | same |
| Blog (3 starter articles each) | `/blog`, `/blog/<slug>` | same |
| City pages for search engines | `/dates`, `/dates/noida`, `/dates/noida/street-food` | `/companions-in`, `/companions-in/noida/city-tours` |
| Become a companion | | `/become-a-companion` |
| Privacy, Terms, Grievance officer, Delete account | `/legal/...` | same |
| Sign in | `/signin` | `/signin?role=seeker` or `?role=companion` |

Before launch: fill in every `[bracketed]` detail (company name, emails, grievance officer, commission), and have a lawyer review the `/legal/` pages.

Page paths must not start with an API path from the table above (for example `/safety` or `/companions/`), or the dev server and nginx send them to a service instead of the website.

The Contact page posts to `/site/contact` (no sign-in, 5 messages an hour per sender, with a hidden field that traps bots). Messages appear in **Admin > Messages** and are emailed to `CONTACT_EMAIL` (empty: the `SMTP_FROM` address); replying to that email answers the sender. **Admin > Overview** shows how many items wait in every admin list.

These pages are built in the browser. Google can read them, but for strong search ranking later, pre-render the city and blog pages to plain HTML.

## How the services fit together

Each service is its own process with its own port and REST API. The browser talks to one address; the Vite dev server (or nginx on a server) sends each path to the right service:

| Path starts with | Service |
|---|---|
| `/auth/` | auth (8001) |
| `/profiles`, `/media`, `/verification`, `/safety`, `/cities`, `/activities`, `/site/`, `/admin/verifications`, `/admin/photos` | profile (8002) |
| `/discovery`, `/swipes`, `/likes`, `/matches` | match (8003) |
| `/conversations`, `/notifications`, `/config`, `/ws` | chat (8004) |
| `/companions`, `/services`, `/bookings`, `/admin/companions`, `/admin/service-approvals`, `/admin/disputes` | booking (8005) |
| `/payments/`, `/admin/payments`, `/admin/payouts`, `/admin/refunds` | payment (8006) |
| `/ai/`, `/admin/ai/` | ai (8007) |
| `/admin/reports`, `/admin/contact`, `/admin/site-settings`, `/admin/audit`, `/admin/errors`, `/admin/site-visits`, `/admin/growth`, `/admin/features`, `/admin/sites` | admin (8008) |

Services call each other over HTTP on `/internal/...` paths, protected by a shared `INTERNAL_TOKEN`. Each service's full API, with a page to try every call, is at `http://127.0.0.1:<port>/docs` while it runs.

Sign-in tokens: a 30-minute access token (JWT) and a 30-day refresh token that changes every time it is used. The apps refresh automatically.

## Alerts on helpers' phones

A new request rings on the phone of every helper who is asked, like a ride on a driver's phone. Three layers, and email as before:

* **Website or app open:** the request fills the screen and rings for 30 seconds, with Accept (`web/companion/src/helpers/RequestAlert.jsx`).
* **Website closed, or on the home screen:** a phone notification (Web Push, `services/common/push.py`, `web/companion/public/sw.js`). It needs no account and no key: ours is made from `JWT_SECRET`. The helper taps "Turn on alerts" once. An iPhone allows it only from the home screen.
* **Android app closed:** the same through Firebase (free), when `FCM_SERVICE_ACCOUNT` is in `.env`: the base64 of the service account's key file. Without it the app says that alerts come later.

chat-service queues an alert for each phone with every request (`KINDS` in push.py); auth-service sends them from a queue of their own. From 22:00 to 8:00 it arrives without a sound, and rings at 8:00 if it is still open. When someone else takes the job, the other phones stop. A phone belongs to the person who signed in on it last, and signing out removes it.

## Run it on your computer

You need Python 3.11 or newer and Node.js 20 or newer.

**1. Backend**

```bash
cd services
python -m venv ../.venv
source ../.venv/bin/activate          # Windows: ..\.venv\Scripts\activate
pip install -r requirements.txt
python run_all.py                     # add --reload while changing code
```

The services need PostgreSQL: the easy way is Docker (below), which runs it for you. To run the services without Docker, install PostgreSQL 16 and set `DATABASE_URL=postgresql://user:pass@localhost:5432/platform` in `.env`. In development they print sign-in codes instead of emailing them and show the code on the sign-in screen.

To try payments locally, keep test payments on (Admin → Payments) and add your email to `ADMIN_EMAILS` so you can see the Admin page. Put these in a `.env` file in the top folder (copy `.env.example`).

**2. Front ends** (in a second terminal)

```bash
cd web
npm install
npm run dev:dating        # http://localhost:5173
npm run dev:companion     # http://localhost:5174 (in a third terminal)
```

Open each address, enter any email, and use the code shown on screen. In the companion app, sign up once as a companion and once (with another email) as someone booking.

**3. Tests**

```bash
cd services && TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/postgres python -m pytest -q   # 33 tests
# or, with Docker running:  docker compose -f deploy/docker-compose.yml run --rm auth python -m pytest -q -p no:cacheprovider
python ../scripts/smoke_e2e.py              # see below
```

`smoke_e2e.py` signs up test people and runs both apps' main flows through the dev servers. Run it on a fresh local database with `PAYMENT_PROVIDER=mock` and `ADMIN_EMAILS=admin@example.com`, with all services and both dev servers running.

## Hiring helpers first, then opening booking by area

The main website starts with **hiring helpers only** (`features.HIRING`): every page speaks to helpers
(`web/companion/src/helpers/Hiring.jsx`, words in `hiring.js`) and the API refuses every new booking. The customer pages are
hidden, not deleted. **Admin → Helpers by area** (`services/booking_service/launch.py`) shows the approved helpers of each
district and service, and opens booking in the districts you tick: their pincodes become "Where we work", the customer
website comes back, and the people and helpers there are told by email. The same page closes booking again. Added websites
and test websites start without hiring. A helper gets requests around the home pincode and in up to 10 other areas
(`helper_profiles.work_pincodes`). The customer website as it was before: branch `backup-customer-website-2026-12-29`.

## The camera that guides people to a good photo

Saathi opens its own camera for a selfie, a face photo, a profile photo, an ID, a PAN card and a proof of address
(`web/companion/src/camera/`). `GuidedCamera.jsx` shows an oval for a face and a frame for a card or a page, says what is still wrong
("No glare, please"), and after the photo offers "Try again" when it is dark, blurred, shiny or the face is missing. `look.js` decides
that and `face.js` finds the face; both run on the person's phone and send nothing. They only advise: "Use it anyway" is always
there, because the checks can be wrong. "Choose a photo" stays, also when there is no camera. Of a card only the frame is kept, and the Aadhaar
digits are covered afterwards as before. The dating website doesn't use this folder; `web/shared/Profile.jsx` takes a camera as `Camera`.

## Hindi and English

The helper website and a helper's own pages have a language drop-down (English / हिन्दी). The choice is kept on the device
(`saathi.lang`); a link with `?lang=hi` opens Hindi directly. Admin, the customer pages, the legal pages and the emails are
English only.

- The code stays in English. `web/shared/i18n/` swaps a text for its Hindi one when the page is drawn: `hi-site.js` (public
  pages) and `hi-app.js` (sign-in, registration, a helper's pages, error messages). `{}` stands for any text, `{#}` for a number.
- **When you change an English text, change its line there too**, else the page shows that sentence in English.
  `window.i18nMissing` in the browser console lists what has no Hindi yet.
- The Hindi name of a service is set in Admin → Services & prices (table `service_names`).
- Mark what people typed themselves (messages, names) with `translate="no"`.

## Admin → Growth

`services/profile_service/growth.py` counts visitors, new customers and helpers, bookings and people served from the real
tables each time the page opens (nothing is stored twice), by day, week or month in `APP_TZ`. Test accounts, admins, deleted
accounts and robots are left out. A visitor is one browser at one internet address; no extra cookie is used.

## Database: PostgreSQL

Docker runs PostgreSQL 16 for you (`postgres` service, data in the `pgdata` volume). Every table in
`db/schema.cql` becomes a real PostgreSQL table with typed columns and a primary key, plus:

* **91 foreign keys** (for example `bookings.seeker_id → users.user_id`, `booking_payments.booking_id → bookings`,
  `memberships.order_id → membership_orders`), listed and explained in `services/common/pg_schema.py`.
* **Check constraints** the database enforces whatever the code does: allowed statuses and roles,
  amounts never negative, credits never below zero, ratings 1–5, a valid 6-digit pincode, booking end after start.
* Indexes for the admin screens.

See every table at once in `db/postgres-schema.sql` (generated: `cd services && python -m common.pg_schema > ../db/postgres-schema.sql`).
The services create and update the tables on start-up, once per schema version.

* Run the tests on PostgreSQL: `TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/postgres pytest`
  (a throwaway database is created and dropped). In Docker the `.env` database settings are used.
* `users.is_fake`: `true` for test/sample accounts, `false` for real people. Before launch every sign-up is a
  test account; set `SIGNUPS_ARE_TEST=false` in `.env` when you go live (with `APP_ENV=production` it is always false).
  Admin → Users shows Test/Real, filters by it, and lets you change it.

## Security

* **Only nginx is reachable.** The eight services and PostgreSQL have no open ports and sit on an internal Docker
  network (`backend`). Only `auth` (emails) and `payment` (Razorpay) can reach the internet. nginx never forwards
  `/internal/*` paths, and services refuse internal calls without `INTERNAL_TOKEN`.
* **Sign-in**: email code → JWT in **httpOnly, SameSite=Strict cookies** (page scripts can't read them; set
  `COOKIE_SECURE=1` with HTTPS). Changes sent with the cookie need the `X-Requested-With: fetch` header our pages add
  (blocks cross-site requests). Refresh tokens rotate on every use; sign-out deletes the session.
* **Lockout**: 10 wrong codes for an email (or 30 from one IP) in 15 minutes locks sign-in for 30 minutes; at most
  30 code requests per IP an hour; nginx also rate-limits `/auth/` and the API. All adjustable in `.env`.
* **Nothing personal in URLs**: searches, pincodes, user filters and the chat socket send data in the request body
  or cookie, never the address bar, so it doesn't land in logs or browser history.
* **Encrypted at rest**: addresses and GSTINs are encrypted with `DATA_ENCRYPTION_KEY` before they are stored.
  Back this key up and never change it, or that data can't be read.
* **Audit log**: every admin change (status, role, test/real, credits, plans, refunds, payouts, settings) is recorded
  with who, when and from which IP: Admin → Audit log.
* **Headers**: Content-Security-Policy, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy (add HSTS with HTTPS).
* **Every API address is locked**: an automated test (`tests/test_api_lockdown.py`) calls all 132 routes without
  signing in, as a normal user against the 33 admin routes, and without the internal token against the 21 internal
  routes, and fails if any of them answers. Only 18 routes are public on purpose (sign-in steps, cities, services,
  plans, contact form, pincode lookup, the signed Razorpay webhook). Opening an API address directly in a browser,
  or calling it from another website, gets `403 Not allowed`. Profile photos need sign-in too.
* **Start-up checks**: the services refuse to start with weak secrets, and with
  `APP_ENV=production` also without HTTPS cookies, real email (SMTP) and an encryption key. API docs are off in production.
* Containers run as a normal user, read-only, with `no-new-privileges`.

**Before going live:** `APP_ENV=production`, HTTPS (certbot), `COOKIE_SECURE=1`, `MAIL_MODE=smtp`,
`SIGNUPS_ARE_TEST=false`, Admin → Payments: test payments **off**, Razorpay Live keys, and a backup plan for the
`pgdata` volume (e.g. a daily `pg_dump`).

## Bookings before online payment is switched on (Saathi helpers)

**Admin → Features → "Online payment for bookings"** is off by default. While it is off:

* Customers book without a wallet and **pay the helper directly (UPI or cash) after the job**. The platform holds no money
  and takes no margin. Cancelling is free until the job starts.
* **Only the customer's happy code completes the job.** When the helper marks the job finished, the customer gets the amount
  to pay and a 4-digit code (email and booking page), pays, and gives the helper the code to enter. There is no confirm
  button and no timer. After `PAYOUT_HOLD_HOURS` without the code both sides get one reminder and the job shows in Admin →
  Helper tasks → Needs attention, where your team can mark it completed or close it.
* A phone number is needed to book, and a customer can have at most 5 bookings waiting or upcoming.
* Wallet pages, bank details and "money held" wording are hidden.

Switch it on when Razorpay is ready: customers then pay when they book, as described under **Money** in "Helper marketplace".
In production the switch is refused until Razorpay is enabled with Live keys, and test payments stop counting once it is on. Bookings already made keep the way
they were booked (`tasks.pay_mode`).

**Booking for a parent.** The booking form asks "Who is it for?". Customers can save up to 10 people (`care_people`: name,
phone, language, notes, emergency contact, address). These details, phone numbers and booking addresses are stored encrypted.
The helper sees them only after accepting; once the job is over, the person's details and the customer's phone are hidden again.

## Care for elders

Each part has its own switch in **Admin → Features**. If you switch one off, take its promise off the parent-care page too
(`careHome` in `web/companion/src/helpers/content.js`).

* **ID and PAN of helpers, and their bank account while online payment is on** (`booking_service/kyc.py`, `common/kyc.py`, `helper_kyc`; switch: Admin → Features):
  the helper sends the last 4 digits and a photo of the Aadhaar, the PAN with a photo, and a bank account; the three names
  must match. UIDAI's rules don't let a private company store the Aadhaar number, so the page covers the first 8 digits
  before the photo is sent; an admin refuses a photo that still shows them, which deletes it. Photos are encrypted files in
  `MEDIA_DIR/kyc`. New helpers can't be approved, and nobody can withdraw, before an admin approved these in Admin →
  Helper approvals; a new bank account is checked again. While
  online payment is off, the bank account isn't asked for and isn't needed for approval. Switching it on asks every helper without one,
  also those already approved; they keep getting jobs, and withdrawals wait for the check. **Admin → Features → "Checks before
  approving a helper"** (off for now) decides whether the selfie, ID and PAN checks must be done before an approval. While it is
  off, Admin shows what is missing, and "Helpers by area" counts the approved helpers who still need the checks before booking opens.
* **What a helper's registration needs** (`registration_missing` in `booking_service/tasks.py`, `helpers/Registration.jsx`): services,
  ID and PAN, the details for the police check, and a selfie, all required. The server answers what is missing in `registration_missing` (`services`, `papers`, `police`,
  `selfie`; empty = complete), the same list for the website and the app. Until it is empty the helper sees the open step instead of
  "Approval pending". Nothing is refused, so older app versions keep working. Admin marks these helpers "Registration not
  finished", lists them last, and can still approve them. Helpers approved earlier are not asked.
* **Details for the police check** (`booking_service/police.py`, `helpers/Police.jsx`, `helper_police`): father's or husband's name,
  current and permanent address, a photo of an address proof, a photo of the helper and the helper's consent. Our team applies to the police with them; helpers
  are never asked for a certificate. Stored encrypted, each look is in the audit log, deleted with the account. Admin → Helper approvals
  shows them on one page and can send them back, which deletes the photos.
* **Background checks** (`booking_service/checks.py`, `helper_checks`): your team does the checks and records them in
  Admin → Helper approvals: ID, address, police, references, with the date, until when it counts and a private note. No ID
  numbers or documents are stored. Care services (every service with "Needs care clearance") go only to helpers with a passed
  ID check and police check that are in date, plus your clearance. **Helpers cleared before this was added get no new care
  tasks until their checks are recorded.**
* **Asking for a check by email** (`booking_service/check_emails.py`, `helper_check_emails`): in Admin → Helper approvals the
  buttons "ID check", "Face check" and "Police check" email one helper, or everyone in the list who still has to do it. The
  words are in `common/notices.py` (`check_needed`), the name is filled in, and you see the email before it goes. Emailing the
  list leaves out whoever was asked in the last 24 hours. Replies go to CONTACT_EMAIL. The police check is done by
  our team, so its email asks for no certificate.
* **Photos** (`visits.py`, `task_photos`): only when the customer ticked "Send me photos". Up to 8 a visit. They are re-saved
  without the camera's location and phone details, in `MEDIA_DIR/visits`: back this folder up with the database.
* **How the person was**: after a care visit booked for someone, the helper can note mood, meal, medicines and a concern
  (`task_assignments.wellbeing`, encrypted). A low mood, missed medicines or a concern sends a notice at once.
* **Family sharing** (`family.py`, `care_circle`): a link that works once for 7 days. Family see visits, reports and photos,
  not prices, start codes, addresses or health notes, and can't book or cancel.
* **Regular visits** (`plans.py`, `care_plans`): same helper, same weekdays, paid after each visit. The helper accepts once;
  the background loop keeps the next 14 days booked. New plans are refused while online payment is on.
* **SOS** (`task_alerts`): shows 112 and 108 first, then alerts the people on the visit, the family and Admin → Reports, in the
  app and by email. Nobody is phoned, so someone on your team must watch Reports before you promise a help line.
* A helper can no longer take two jobs at the same time.

## How people pay (Saathi app)

Plans and bookings are paid **online only**, so every payment is checked automatically and has a reference:

* **Razorpay** (Admin → Payments & Razorpay, keys in `.env`): the Razorpay checkout. The page and the webhook both
  confirm the payment; no one checks payments by hand.
* **Test payments** (while setting up): a test card form, no money moves. Any number works; a card ending 0002 is declined.
* No money moves by hand: paying a UPI ID and typing a reference, sending payouts or refunds from a UPI app, are all removed.

Everyone sees their history in **Payments** (`/transactions`): plans, booking payments, refunds, with the payment
reference. Companions see their earnings in Dashboard → Payments. Admins see everything in Booking payments and
Membership payments. Companions are paid to their bank account by Razorpay (Admin → Payouts).

## Meeting place and Google Maps (Saathi app)

A booking needs the full meeting place: place name, full address, area, city and pincode (state and district come
from the pincode on the server), plus an optional landmark. With `GOOGLE_MAPS_API_KEY` in `.env` the booking form
also shows a Google search box and a map: pick the place, or tap the map to drop the pin. Booking pages show the
address with an "Open in Google Maps" link (that link is free and needs no key).

Google Maps has a free monthly allowance per feature (for example 10,000 map loads and 10,000 autocomplete
requests), then charges per use, and needs a Google Cloud billing account. To set it up: in Google Cloud, enable
**Maps JavaScript API** and **Places API (New)**, create an API key, restrict it to your website addresses
(e.g. `http://companion.localhost/*` and your live domain) and to those two APIs, set a budget alert, and put it in
`.env`. Restart the services.

## Chats and notifications

In Saathi, a seeker and a companion always share one chat: "Message" and every booking between them use the same
chat, and the Booking button in it opens their latest booking. Chats from older versions (one per booking) are
merged automatically when the chat service starts (`python -m chat_service.merge_pairs` does it by hand; run it
once on a live server). The bell at the top shows new replies and updates, also live while the page is open.

## Services that stand on their own

Eight services, each its own container on its own port (8001 to 8008). When one stops, the others go on; its own pages say
"This part of our website isn't answering right now". A crashed service is back in seconds, one that hangs is restarted after
about two minutes (`services/common/healthcheck.py`). Each service watches the next one and writes in the error log when it
stops and when it is back (`services/common/watch.py`). A service that is down is not asked again and again by the others
(`services/common/internal.py`). All eight share one database and one server: those two are not doubled.

## Logs and the error log

The eight services talk to each other over REST (HTTP and JSON, `services/common/internal.py`), and every request keeps
one id through all of them.

* **Admin → Error log**, last 30 days, searchable. On top: is each service running, and its errors in 24 hours. Below:
  failed requests (with the stack trace), a service that could not reach another one (which, and why), background work
  that failed (emails, clean-ups, payouts), and crashes in people's browsers. "Whole request" shows one request through all
  services, first thing first. The reference a customer sees in an error message can be searched here.
  Anything a service logs with `log.error` or `log.exception` gets here by itself (`services/common/errorlog.py`).
  The same background error is kept at most once a minute; errors from while the database was away are saved when it is back.
  Emails and long numbers (phone, Aadhaar, account) are taken out of the error texts. A crashed page shows "Something went wrong" with Reload instead of a blank screen.
* **`/service-status`**: public and read-only, for a regular check from outside. Says which services run, and for the last
  48 hours which types of errors there were, how often, and where in the code. Never the error text, who it happened to,
  or ids: anyone can open this address, and error texts can quote what a person typed.
* **Alert emails** (`services/common/alerts.py`): an email to `ALERT_EMAIL` (empty: `CONTACT_EMAIL`, then `SMTP_FROM`) at once
  when a service, the database or the web server is down or an error happens, and another one when it works again. The same
  fault is one email: repeats are counted and mentioned after an hour, then every 6 hours; at most 10 emails an hour and 40 a
  day. No personal details, codes, keys or ids: those stay in Admin → Error log. It uses neither the database nor the job
  queue: errors go through a shared folder (`/data/alerts`), and auth, payment and ai can each send. While an update replaces the copies, a service may be away
  for up to 5 minutes before an email goes out. It can't report that the
  mail server refuses our emails (Admin → Error log does) or that the whole server is off (only a check from outside can).
* **Service logs**: every request is one line with its request id, user, path, status and time; refused requests
  also log the reason; calls between services, AI model failures and background clean-ups are logged too.
  `docker compose -f deploy/docker-compose.yml logs -f chat` (or auth, profile, match, booking, payment, ai, admin, web).
  Each copy keeps its last 30 MB; an update replaces the copies and their logs, the admin error log stays.
  Find one request everywhere: `docker compose -f deploy/docker-compose.yml logs | findstr REQUEST_ID`.
* More detail: `LOG_LEVEL=DEBUG` in `.env` (default `INFO`). Logs never contain message text, emails or passwords.

## AI Saathi (Saathi app)

AI characters that chat with signed-in users for free, in Hinglish, Hindi or English (page `/ai-saathi`, and
"AI Saathi" in the app menu). They are honest by design:

* Every card, chat header and message screen says **AI**, and each chat shows "Aap AI se baat kar rahe hain".
* The model is told it is an AI and must say so when asked. A reply that claims to be human, flirts, asks for money,
  shares links or contact details, or suggests meeting is replaced automatically.
* Crisis messages (suicide, self-harm) get the Tele-MANAS 14416 / 112 numbers at once; someone who says they are
  under 18 is told the site is 18+. Phone numbers and emails users type are hidden before storing.
* AI characters can't be booked and are kept apart from real companions (`ai_personas` table, not `users`).

Admin → **AI Saathi**: switch it on or off, set free messages per user per day (default 50), test the model, and
add, edit, hide or delete characters (12 fictional ones are added on first start).

Pick the AI model in `.env` (the key stays in `.env`, never in the admin page):

| Option | `.env` | Cost |
|---|---|---|
| Ollama on your own computer | `AI_PROVIDER=openai`, `AI_BASE_URL=http://127.0.0.1:11434/v1` (Docker: `http://host.docker.internal:11434/v1`), `AI_MODEL=qwen2.5:7b-instruct` | Free; slow without a GPU |
| Groq | `AI_PROVIDER=openai`, `AI_BASE_URL=https://api.groq.com/openai/v1`, `AI_MODEL=llama-3.3-70b-versatile`, `AI_API_KEY=...` | Free tier, then pay per use |
| OpenAI | `AI_PROVIDER=openai`, `AI_BASE_URL=https://api.openai.com/v1`, `AI_MODEL=gpt-4o-mini`, `AI_API_KEY=...` | Pay per use |
| Claude | `AI_PROVIDER=anthropic`, `AI_MODEL=claude-haiku-5-5`, `AI_API_KEY=...` | Pay per use |
| Test replies | `AI_PROVIDER=mock` | Free; fixed replies, not in production |

`AI_MAX_CONCURRENT` (default 8) caps replies being written at once per process; extra messages wait, then get a
polite "try again". After changing `.env`, restart the services (`docker compose ... up -d` again).

Each normal AI reply now drafts up to three alternatives, filters each through the existing safety rules, then
uses a judge call to score relevance, naturalness, profile fit, and language match before selecting the highest
weighted score. Set `AI_JUDGE_MODEL` in `.env` to use a different model through the same provider and API key;
leave it blank to use `AI_MODEL` for both calls. This uses more tokens and one additional model request per reply.

## Sign-in emails

Sign-in uses a 6-digit code sent by email (5 codes per 10 minutes, 5 tries per code). Set `MAIL_MODE=smtp` and the `SMTP_*` settings. Free choices:

- **Gmail:** turn on 2-step verification, make an App Password, then `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, your Gmail address as user and `SMTP_FROM`, the App Password as `SMTP_PASSWORD`. Gmail limits sending to about 500 a day.
- **Brevo free plan:** 300 emails a day; use the SMTP details from its dashboard.
- Your own mail server works too, but new servers often land in spam.

In smtp mode the code is never shown on screen.

## Video calls (dating app)

Calls are WebRTC, signalled over the chat WebSocket. A call is possible only between matched people who have both turned on video calls for that match (Matches page). The free Google STUN server connects most people; some mobile and office networks need a TURN relay. You can run your own free coturn server and set `TURN_URL`, `TURN_USERNAME` and `TURN_PASSWORD`.

Browsers allow the camera only on `https://` addresses (or `localhost`), so a public server needs HTTPS.

## Payments (companion app)

Every rupee goes through the payment gateway (Razorpay); nobody sends money by hand.

1. The person pays from the wallet (topped up through Razorpay) or in the Razorpay checkout.
2. The platform keeps `COMMISSION_PERCENT` (**10%**) of each booking and each paid chat minute. The companion's share waits
   `PAYOUT_HOLD_HOURS` (24 by default) after the booking ends, in case of a problem report.
3. Each companion adds her bank account (name, account number, IFSC) in Dashboard → Payments. The number is stored
   encrypted and only the last 4 digits are ever shown.
4. **Admin → Payouts → Send via Razorpay** (or **Send all due payouts**) sends her share by RazorpayX to that bank account
   (IMPS). Chat earnings in her wallet are sent the same way from Admin → Wallets. Set the RazorpayX account number in
   Admin → Payments, and add the webhook URL in RazorpayX with payout.failed / payout.reversed / payout.rejected: a failed
   payout comes back to the list with the reason, and wallet payouts are put back in her wallet.
5. Refunds go back automatically: to the wallet, or through Razorpay to the card or bank that paid. Only refunds Razorpay
   couldn't do wait in **Admin → Refunds** to try again.

While test payments are on (and Razorpay is off), payouts are simulated: nothing real is sent.

### Wallet, paid chat and booking holds (Saathi)

- **Free sign-up.** No plan is needed to chat or book; plans are optional. Without a plan a person can send up to 5 booking requests a day (`FREE_REQUESTS_PER_DAY`).
- **Wallet.** Buying a plan adds money to the wallet (the plan's "added to wallet" amount, or its price). People can also recharge from ₹50 on the Wallet page (Razorpay, or the test card when test payments are on). Every rupee in and out is in the wallet log, shown to the person, to the companion (Earnings) and to admins (Admin → Wallets, where admins can also adjust a wallet or record a payout).
- **Online switch.** Everyone in Saathi has an Online switch in the top bar. Someone shows as *online* only while the switch is on **and** the app is open; a companion in a paid chat (or with a request waiting) shows as *busy*. Companions start switched off; people who book start switched on and can hide. Profiles, lists and the public site show this live (refreshed every 20 seconds).
- **Paid chat (like AstroTalk).** Each companion sets her own per-minute rate inside the admin range (Admin → Payments & Razorpay → Paid chat). The person sends a **chat request** (only when she is online and the wallet covers a minute). She gets a ringing pop-up and has 60 seconds to accept; nothing is charged until she does. Then the first minute is taken and one more each minute; the timer turns red in the last minute with a Recharge button, and the chat stops when the money runs out. If the companion leaves (app closed for 30 seconds) the chat ends and the running minute is refunded; if the person leaves, it ends too. Three missed requests in a row switch her offline. The companion gets the rate minus `COMMISSION_PERCENT`. Chat about an accepted booking is free.
- **Asking for money.** Starting a chat with less than a minute in the wallet opens a pop-up with ₹50 / ₹100 / ₹200 / ₹500, each showing how many minutes it buys at her rate. Booking first shows the cost (her rate × the hours chosen = total, and the wallet balance) and asks for exactly the amount missing.
- **Bookings.** A request is refused unless the wallet has rate × hours (the server works this out from her rate and checks the hours are within her limits). That amount is **held** (shown on the booking). If the companion accepts it is charged and the booking is paid; if she declines, or does not answer within `BOOKING_ACCEPT_HOURS` (24), the request is turned down automatically and the money returns to the wallet.
- **Emails.** Every step sends a bell notice and an email (request to accept, held money, accepted, declined, auto-rejected, low balance, recharge, refunds). With `MAIL_MODE=console` emails are only printed in the auth service log; set `MAIL_MODE=smtp` and the SMTP settings to really send them.

Set `PAYMENT_PROVIDER=mock` only for local testing; every payment is then a test payment.

## Cancellations and disputes

Placeholder rules, all in `.env`:

- The person booking cancels a paid booking 24 hours or more ahead: full refund. Later: 50% refund, and the companion gets the rest after the platform's share.
- The companion cancels: full refund.
- Requests not accepted before the start, and accepted bookings not paid by the deadline, expire and free the slot.
- Either side can report a problem from the start time on. The payout is held, and **Admin > Disputes** settles it with a full refund, half refund or full payment to the companion.

The Saathi screens describe the 24-hour and 50% rules in words, so change those texts in `web/companion/src/Bookings.jsx` if you change the numbers.

## The 24 services and their rules

All 24 services from Rent My Partner, KoPartner and Hire a Partner are in `services/services_catalogue.json`, grouped as everyday outings, events and fun, night and travel, and care and help. Each can be switched off with `"enabled": false`. Some have rules the booking service enforces:

| Service | Rule |
|---|---|
| Clubbing and nightlife | Must end by 11 pm, licensed venues only |
| Travel partner | Day trips only, no overnight stays |
| Elder care, medical appointment support, errands | You approve each companion for these first (Admin > Care services) |
| Reels and YouTube co-star | Both people must agree to filming |

Every booking requires the person booking to confirm a public place and platonic company.

## Safety and admin

- Contact details (phone numbers, emails, social handles) are hidden in bios and chats until both people choose to share contacts.
- Selfie verification: the person takes a selfie doing a random pose; an admin compares it with their photos (Admin > Selfie checks).
- Dating photos wait for a check (Admin > Photo checks). Until an admin approves a photo, only its owner and admins can open it.
- Dating members can like people, and are shown to others, only after an approved photo and an approved selfie. A selfie can be approved only when at least one photo is approved, and the badge goes away if no approved photo is left.
- One admin panel for every website: on Saathi, open Admin and set "Managing" to Dating website to see its members, photo checks, selfie checks, reports, messages and website settings.
- AI chat works only with the built-in sample companions of the companion website. It never speaks as a real person, and the dating website has none.
- Companions are listed only after you approve them (Admin > Companions), and only after their selfie is verified. Check each companion's government ID yourself by video call or in person; the app deliberately does not store ID documents.
- Report and block are on every profile and chat. Blocking closes any chat between the two people.
- During a booking there is an SOS button: it shows 112 and the women's helpline 181, and alerts the admin with the location if shared.
- Admin > Reports lets you dismiss, warn, suspend or ban.
- People must be 18 or older at sign-up.
- "Book a helper" opens a popup (`web/companion/src/helpers/BookPopup.jsx`) with two screens: choose the service (`ServicePicker.jsx`, also the homepage), then confirm (`BookForm.jsx`: time, address, phone, name and email together; the best rated helper near the pincode is picked by itself). A visitor types only the code from the email (or a password) after pressing Confirm, then pays if online payment is on. Helpers still sign up with every field.
- Sign-in is by emailed code or, for people who set one, a password (Profile > Password). Admin accounts use a code only.

The Admin page appears only for emails in `ADMIN_EMAILS`.

## Put it on a server

`deploy/` has a `docker-compose.yml` that builds one image for the eight services and an nginx image that serves both built apps and routes API paths (`deploy/api_locations.conf`, the same map as above). Replace the two `server_name` values in `deploy/nginx.conf` with your domains, set up `.env`, then from the top folder:

```bash
docker compose -f deploy/docker-compose.yml up --build -d
```

Add HTTPS (for example with certbot) before going live. Photos and selfies are stored on the server's disk in the `appdata` volume; back it up.

### On a server: install once, then update from GitHub by itself

* **Install**: `bash deploy/server/setup.sh` on a fresh Ubuntu server (adds swap on a small one).
* **Ubuntu's own security updates** run at about 3 AM India time with low priority (`deploy/server/night-upgrades.sh`): on a
  1 GB server they slow the website for a minute.
* **Sign-in email**: `bash deploy/server/set-mail-password.sh info@mera-saathi.com` asks for the mailbox password, sends a
  test email to the admin, and saves it on the server only. Works with Hostinger mailboxes, Gmail (App password) and others.
* **Website address**: point the DNS to the server, then `bash deploy/server/set-domain.sh mera-saathi.com`. Older addresses
  keep working. Domains and their certificates: `MAIN_DOMAINS` in `.env`, `deploy/server/Caddyfile`.
* **Automatic updates**: `bash deploy/server/enable-auto-update.sh` once. Every 5 minutes the server looks for a new
  commit on the `provider-pricing` branch, see the next section.
* **After a restart** of the server everything starts again by itself (about 2 minutes on a 1 GB server).
* **See or start an update**: `journalctl -u saathi-update -n 100`, `sudo systemctl start saathi-update`.

### From a change to the live website

1. **Work and test on a branch** (never directly on `provider-pricing`). Every push to any branch runs
   `.github/workflows/test-and-release.yml` on GitHub: all tests on PostgreSQL, then the real website is built, started
   the way the server starts it, and opened. Results: the repository's **Actions** tab.
2. **The owner looks at the change and says yes.**
3. **Push it to `provider-pricing`.** GitHub tests it once more. Only a commit that passed gets its images on `ghcr.io`,
   tagged with the commit (`scripts/ci/images.sh`).
4. **The server takes it by itself** (`deploy/server/auto-update.sh`): it ignores a commit without images, backs up the
   database to `~/backups` (last 7 kept), then replaces the running copies one by one, a new one starting before the old
   one stops, so the website stays open (only live chat reconnects, a few seconds). Then it checks the website, and goes
   back to the previous version if anything fails. Undoing covers the code, not database changes, so a database change
   must also work with the previous version.

Whoever can push to `provider-pricing` can change the live website. The images are for normal (x86) servers; for an ARM
server (Oracle Ampere) add that platform to `scripts/ci/images.sh` first.

## Several businesses (Admin → Settings → Websites)

One set of services and one admin panel run several businesses. **Each business has its own data, in its own
schema of the main database** (`site_<name>.users`, `site_<name>.tasks`…; the main website is `public`): its own accounts (the same email is a separate account on each), services and prices, margin,
helpers, tasks, wallets, feature switches and website settings. Code: `services/common/sites.py`.

* **Add a website** in Admin → Websites (brand name, short name, addresses). A new schema `site_<name>` is
  created with all the tables, the built-in services and the default switches. Every connection taken for a
  business is pointed at its schema only (`SET search_path`), so a query can't reach another business's tables.
  All businesses share one set of database connections. A very big business can get its own database instead
  ("Its own database" when adding it).
* **Footer** (`web/companion/src/helpers/Footer.jsx`): the email is the support email in Admin → Website settings, or
  info@mera-saathi.com until one is saved there. Phone and WhatsApp show once saved there.
* **Browse helpers** (`/browse-helpers`, `services/booking_service/browse.py`): every approved helper, best rated first, with
  filters. No prices: these show in the booking popup, after a service and a helper are chosen. A helper's photo is public only
  after they agreed (Helper profile) and you looked at it (Admin → Helper approvals → "Photos to look at"); a new photo is looked
  at again. Switch the page off in Admin → Features.
* **Test website**: tick "Test website" when adding one, to try a paid booking on the live server without touching real
  data. Payments are always pretend (any card number; ending 0002 is declined), Razorpay is never used, withdrawals are
  pretend, and it is hidden from search engines. Only admins can sign in, with their own email as the customer and
  `name+helper@…` as the ready, approved helper. A job can start before its time. It can't become a real website
  (`services/common/test_site.py`).
* **Look**: colours, fonts, corner rounding, dark mode and extra CSS per website (extra CSS can't load anything
  from other sites). The logo and buttons follow the colours.
* **Managing a website**: the "Managing" box at the top of Admin picks the website every admin page works on
  (sent as `X-Admin-Site`, honoured only for admins on `/admin/...`). A sign-in is valid only on the website it
  was made on.
* **Which website**: the browser's address (nginx passes it); unknown addresses show the main website.
  Calls between services carry `X-Site` (trusted only with the internal token). Background work (expiring tasks,
  emails, paid-chat billing) runs for every website's database.
* **Going online**: point the domain's A record at the server and add it to the website. Caddy fetches its HTTPS
  certificate on the first visit, only for addresses listed in Admin (`/site/domain-allowed`).
* **Limits**: schemas cost no extra connections, so hundreds of businesses fit. Only a business with its own
  database adds `SITE_DB_POOL_MAX` (3) connections per service.
* **Backups**: `db\export-data.ps1` saves the main database with every business's schema in `db\backup.sql`
  (plus `db\backup-site_<name>.sql` for a business with its own database).

## Helper marketplace (Saathi, on by default)

Saathi is now a marketplace of verified local helpers for everyday tasks (errands, company for elders, kids,
pets, events, tech help) and staff for businesses by the shift. The old companion-booking site is still in the
code, switched off: **Admin → Settings → Features** turns every part on or off (nothing is deleted; a part that is
off is hidden and its API calls are refused). Code: `services/booking_service/tasks.py`, `services/common/features.py`,
`web/companion/src/helpers/`.

* **Services & prices** (Admin): each service has a fixed price or an hourly rate (with a minimum), and can need a
  care clearance (elders, children, pets) or be a business shift. **Our margin %** (default 20) is the platform's
  share; helpers get the rest. A new margin applies to new bookings only.
  Each service has a standard price and a lowest and highest price (half and double until you set them). Helpers start at the
  standard price and can set their own within the limits (`helper_prices`), any time, on their helper profile; bookings already
  made keep their price. A helper can also tick "Other" and name a service we don't have (`helper_profiles.other_service`): it
  comes to `CONTACT_EMAIL` and Admin → Messages (`common/inbox.py`), and is offered only once you add it. The website shows a price once the customer has a service and a helper, not under the services.
  ▲ and ▼ set the order of categories and services on the website, and a switch shows or hides each one; a hidden one
  can't be booked, and bookings already made are not touched.
* **Money** (online payment on): the customer pays when booking and the price is held → a nearby approved helper with that
  skill takes it and sees "paid and confirmed" → the helper starts with the customer's 4-digit start code → finishes with a
  report → the customer gets a thank-you email with their **happy code** (also on their booking) → the helper enters it
  (`POST /tasks/{id}/finish-code`). Only then is the job complete and each helper's share, less our margin, in their wallet
  to withdraw. Nothing completes a paid job by itself.
  * Helpers see two amounts: what they can withdraw now, and what is **locked** until the happy code. Locked money is worked
    out from the jobs and is never part of the balance, so it can't be withdrawn.
  * Five wrong codes make a new one, 15 block the job. Blocked jobs and jobs still without a code are listed under
    Admin → Needs attention, where a person decides.
  * Pay-outs of a finished job can be repeated safely; if one stops half-way, the background loop finishes it
    (`tasks.settled_at`).
  * Free cancel until `CANCEL_FULL_REFUND_HOURS` before the start, while nobody took the task, or when the helper has not
    started 15 minutes after the start time; otherwise `LATE_CANCEL_REFUND_PERCENT` comes back. Unfilled places are refunded,
    and untaken tasks are cancelled with a full refund at the start time. Refunds go to the customer's Saathi wallet.
* **Work with us** (`/become-a-helper`) is always in view at the top of the website. Someone signed in as a customer can turn the
  same email into a helper account (`POST /auth/me/become-helper`), once they have no open booking and no wallet money.
* **Helpers** are role `companion` accounts: helper profile (skills, pincode, college), selfie check, then
  **Admin → Helper approvals** (call them and check an ID first; tick care clearances). Helpers see only the area
  until they take a task.
* **Problems**: the customer reports one on the task; **Admin → Helper tasks** pays the helpers or refunds in full.
* **Where you work** (Admin → Services & prices → Where we work): the pincodes you serve, or their first 3 to 5 digits. Blank
  means everywhere, so **fill this in before launch**. Someone at another pincode can't book; they can ask to be told, and
  get a notice when you add their pincode. The card also shows where people are waiting.
* **When a helper can work** (`booking_service/hours.py`, `helpers/FreeTimes.jsx`): asked at registration and changed any time under
  **My free times** (`/free-times`): any time (also when they never said anything), or certain days and hours, plus dates off and extra
  days. A helper is asked only for jobs that fit completely; one picked by name can't be booked at another time. Jobs already accepted
  stay, and the page lists the ones that no longer fit. A regular visit on a day off becomes a request they accept or decline. Admin
  sees the times under Helper approvals. Tables `availability_rules` and `availability_exceptions` (shared with the old companion site).
* **Alerts to helpers**: when a job or business shift opens, or a helper steps back, every approved helper nearby who does that
  service and is free then gets a notice (in the app and by email, best rated first, 200 at most).
* **Time to answer**: a helper picked by the customer has `BOOKING_ACCEPT_HOURS` (24) to accept. A job that starts sooner closes 2 hours
  before the start, or halfway to it. Then the request leaves the helper's list, the customer is told and any money comes back.
* **Who gets a booking**: customers don't choose a helper in a normal booking. It costs the service's standard price and goes to every
  suitable helper nearby who is free then, `HELPERS_ASKED_AT_ONCE` (10) at a time, best rated first (helpers this customer gave 4 stars
  come before them). The first to accept gets it. They have `ACCEPT_TODAY_MINUTES` (30) for a job today, `ACCEPT_TOMORROW_MINUTES` (120)
  for tomorrow and `BOOKING_ACCEPT_HOURS` for later; 10 pm to 8 am doesn't count for today and tomorrow. With nobody free the booking is
  refused before any payment. At half the time it shows under **Admin → Helper tasks → Needs attention** with the phone numbers of
  the helpers who were asked. A helper picked in Browse Helpers is asked alone, at their own price.
* **No-shows and unfinished jobs**: 15 minutes after the start the customer can say a helper didn't come. That helper is off the
  job, it is counted on their row in Admin → Helper approvals, and a booking with nobody left is cancelled in full. A job not
  started after 30 minutes, or with no report 2 hours after its end, sends one reminder to both sides and shows under
  **Admin → Helper tasks → Needs attention**. A day after that reminder, jobs paid directly close by themselves; jobs paid online
  wait for your team.
* A helper can be approved only after their selfie check is approved.

## Put Saathi online on one server (Oracle Cloud free tier, Hostinger, any Ubuntu VPS)

The cheapest way: the whole Docker setup on one small server, with Caddy in front for HTTPS
(`deploy/server/`). Works on ARM (Oracle Ampere) and normal (x86) servers.

1. Point your address at the server's public IP (a domain, or a free DuckDNS name like `my-saathi.duckdns.org`).
2. Open ports 80 and 443 in the cloud's firewall (Oracle: VCN → Security List → Ingress rules).
3. On the server: `git clone` this repo, `cd` into it, `bash deploy/server/setup.sh`. The first run asks for
   the address, the admin email and a Gmail App password, writes `.env` with fresh secrets, opens the server's
   own firewall, installs Docker if needed and starts everything. Run it again after `git pull` to update.
4. Keep a copy of `.env` somewhere safe: `DATA_ENCRYPTION_KEY` can never change.

## Put Saathi online: Netlify (website) + Railway (backend)

Netlify serves the website; it can't run the services, the database or the live-chat socket, so those run on
Railway in one container (`deploy/railway/`: the eight services plus a small nginx, same routing as Docker).

1. **Railway**: new project from this GitHub repo (it reads `railway.json`), add a **PostgreSQL** database and a
   **volume** mounted at `/data` (photos). Variables on the backend service:
   `APP_ENV=production`, `DATABASE_URL=${{Postgres.DATABASE_URL}}`, `JWT_SECRET`, `INTERNAL_TOKEN`,
   `DATA_ENCRYPTION_KEY`, `EDGE_SIGN_SECRET` (long random values), `ADMIN_EMAILS`, `MAIL_MODE=smtp` with the
   `SMTP_*` settings, `CORS_ORIGINS=https://<site>.netlify.app`, `PUBLIC_URL_COMPANION=https://<site>.netlify.app`,
   `WS_PUBLIC_URL=wss://<backend>.up.railway.app/ws`, `AI_PROVIDER=off`. Give it a public domain.
2. **netlify.toml**: `python deploy/netlify/make_netlify_toml.py https://<backend>.up.railway.app > netlify.toml`,
   commit it. Run it again whenever API routes change (`tests/test_routing.py` fails until you do).
3. **Netlify**: new site from this repo (it reads `netlify.toml`); set `EDGE_SIGN_SECRET` to the same value as on
   Railway (scope must include Runtime). Netlify signs every API request it passes on, so the backend can trust
   its "real visitor address" header for sign-in limits.

The browser opens live chat straight on Railway with a one-minute ticket (`POST /chat/ws-ticket`), because Netlify
doesn't pass sockets on. Locally and on one server (Docker) nothing changes: it's still `/ws` with the cookie.

## What was tested, and what wasn't

Tested here:

- 12 automated tests: the database layer (conditional writes, the no-double-booking batch, sort order, expiry), the dating flow (sign-up, 18+ check, swipe to match, chat with hidden contacts, contact sharing, live messages, video-call signalling blocked until both allow it, unmatch, block, report, admin access) and the companion flow (companion approval, care-service approval, slots, double-booking refused, service rules, accept, UPI payment by mock and by admin check, check-in and check-out, payout, review, cancellation refund, dispute, SOS).
- An end-to-end run with all six services as separate processes and both apps' dev servers, going through the dev proxies, including live chat and call signalling over the WebSocket.
- Both React apps build without errors.

Not tested:

- **The screens in a real browser.** No browser was available here, so the React screens were built but not clicked through. Expect some layout fixes.
- **Real video calls** between two cameras, and calls across strict networks.
- **Docker and nginx files.**
- **Real SMTP sending.**

## Known limits of this first version

- The chat service keeps live connections in memory, so run exactly one copy of it. More copies need a shared message bus.
- Nearby search reads several geohash cells per request; fine for thousands of people, slower for very large cities.
- Payment checks, payouts and refunds are by hand.
- Photos are stored on the server's disk, not in a cloud bucket.
- There is no push notification to phones; notifications show while the app is open.
- Booking expiry happens when a booking is next read, not on a timer. A slot held by an expired booking frees itself on the next booking attempt.

### Saved companions, availability and help (Saathi)

- **Saved (❤️):** people who book can save companions from any card or profile; **Saved** in the menu lists them.
- **Availability chips:** listing cards show "Available today" / "This weekend" from the companion's free hours and bookings.
- **Refund rules at checkout:** the booking cost pop-up shows the cancellation rules with this booking's amounts
  (`CANCEL_FULL_REFUND_HOURS`, `LATE_CANCEL_REFUND_PERCENT`).
- **Help button:** set a WhatsApp number and/or Telegram username in Admin → Website settings; a "Help" button then
  appears on every page.
- **Grievance page:** acknowledges complaints within 24 hours and resolves them within 15 days (IT Rules 2021), with the
  appeal route to gac.gov.in. Fill the grievance officer's name, designation and email in Admin → Website settings.

### Deleting an account

People ask to delete their own account from Profile → "Delete my account" (Spark: Settings). Open bookings must be
finished or cancelled and the wallet emptied first (support refunds what's left); companions wait until their earnings
are paid out. The account is **deactivated** straight away: signed out everywhere, hidden from every list, and it can't
sign in. Nothing is erased yet. An admin reviews it in Admin → People → Deletion requests and either presses
**Delete for good** (name, photos and profile text erased, email free again; booking, payment and safety records kept
without the name, as the law requires) or **Restore**. The person gets an email at each step; the first one says
deletion usually happens within 7 days, so review the list at least weekly. Only an admin can delete an account.

### Backing up the database

`db/postgres-schema.sql` is the full structure (every table). To save the data too, with Docker running:

```
powershell -ExecutionPolicy Bypass -File db\export-data.ps1            # writes db\backup.sql
powershell -ExecutionPolicy Bypass -File db\export-data.ps1 -Restore   # loads it back
```

The backup contains personal data (emails, chats, bookings, payments). Keep it off GitHub once real people use the site.
