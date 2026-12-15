# Boulevard architecture

How the platform works, what makes it different, and the system-design decisions behind it.

```
                ┌──────────────────────── React 19 + Vite (static) ────────────────────────┐
                │ Home · Concierge (search | agent) · Property (insights, co-living, Q&A)  │
                │ Checkout · Sign in (email code | password) · Daily photo carousel        │
                └───────────────┬──────────────────────────────────────────────────────────┘
                                │ JSON over HTTPS (X-Request-Id on every response)
┌───────────────────────────────▼──────────────────── Express 5 API ─────────────────────────────┐
│ requestContext → helmet → compression → CORS → rate limits → DB-ready guard → routes         │
│                                                                                              │
│  /api/ai/agent ──► agent loop ──► tools: search · details · availability · hold              │
│  /api/ai/concierge ─► RAG: query parser → BM25F index → hybrid re-rank → grounded answer      │
│  /api/bookings ──► inventory service (room-level holds, optimistic concurrency)               │
│  /api/auth/otp ──► OTP service ──► email outbox                                               │
│  /api/insights · /api/media · /api/seo · /api/health                                          │
│                                                                                              │
│  in-process: LRU+TTL caches · search index (stale-while-revalidate) · circuit breaker        │
│              mail worker (inline mode) · cron (hold cleanup, daily heartbeat)                 │
└──────────────┬───────────────────────────────────────────────┬───────────────────────────────┘
               │                                               │
        MongoDB Atlas  ◄──── outbox (EmailJob) ────►  Mailer service (optional, workers/mailer.js)
               ▲
               └──── event log (InventoryEvent) ──►  Stay Radar service (optional, workers/radar.js)
               ▲                                               │ nodemailer → SMTP / Gmail / Ethereal
               │
   GitHub Action heartbeat (1st and 15th of each month): writes to Mongo + pings /api/health/heartbeat
```

## 1. Keep-alive heartbeat (why the last deploy failed)

Free Atlas clusters pause after a stretch with no activity, and a Render deploy then fails its health check. The fix has three layers:

| Layer | What it does | Where |
|---|---|---|
| GitHub Action, twice a month | Connects **directly to Atlas** and writes a `Heartbeat` document, so the cluster stays active even if the API is asleep. Then POSTs `/api/health/heartbeat` to wake Render. Re-enables its own schedule, because GitHub turns off scheduled workflows in repos inactive for 60 days. | `.github/workflows/heartbeat.yml`, `backend/scripts/heartbeat.js` |
| GitHub Action, every 10 minutes | `GET /api/health` so Render's free plan never reaches its 15-minute sleep. Keeps the in-process cron jobs (holds, refunds, review requests) running and spares visitors the ~50 s cold start. | `.github/workflows/keep-awake.yml` |
| Daily in-process cron | One beat a day while the server is awake. | `backend/index.js` |
| Resilient boot | The API starts even when the DB is down: it retries with backoff and answers `503 warming up` instead of crashing. The Render health check uses liveness (`/api/health`). | `backend/config/db.js` |

### Keeping it awake

GitHub runs scheduled workflows on a best-effort basis: a run can start late, or rarely be skipped. For a guarantee, also add a free external monitor (UptimeRobot or cron-job.org) that requests `https://<your-api>.onrender.com/api/health` every 5 minutes. One always-on free service uses about 744 of the 750 instance hours Render gives an account each month, so keep any second service on the same account on a paid plan.

**Setup:** in GitHub → Settings → Secrets and variables → Actions, add `MONGODB_URI` and `HEARTBEAT_TOKEN`. Optionally add the variable `API_BASE_URL`. Set the same `HEARTBEAT_TOKEN` on Render. If the cluster is already paused, resume it once in the Atlas UI. Run the workflow manually ("Run workflow") to check it.

## 2. Booking agent ("Plan & book for me")

A multi-step, tool-using agent. Say "book a quiet stay in Delhi under ₹8k from 20 to 23 Dec" and it searches, checks dates, prices the stay and **holds** it.

- **Tools** (`services/ai/agentTools.js`): `search_stays`, `get_stay_details`, `check_availability`, `hold_booking`. The UI renders each tool's `card` (stay list, hold card) and shows a "What Nest did" trace.
- **Human in the loop:** the agent can only *hold*. It cannot pay. The guest reviews and pays on `/checkout/:id`, and the same link is emailed. Holds cost nothing and expire on their own.
- **Two planners, one toolset:**
  - With `GEMINI_API_KEY` or `ANTHROPIC_API_KEY`: a model tool loop. Gemini is tried first by default (`AI_PROVIDERS`). On Claude: a Claude tool loop (`claude-opus-5-5`, Messages API, manual loop, at most 8 steps). Responses are echoed back unchanged, and server-side refusal fallback is on. It uses the same circuit breaker as the concierge.
  - Without a key, or when the breaker is open: a deterministic planner that parses dates ("next weekend", "5–8 jan", "for 3 nights"), budget, city and "single room", and handles follow-ups like "book the second one".
- **Sessions** live in Mongo (`AgentSession`, 24 h TTL) and are bound to the user who started them.
- **Safety:** tool results (host descriptions, reviews) are marked as data, not instructions. Per-user rate limit. Only signed-in guest accounts can hold.

## 3. Co-living: book one room of a home *(not offered by Airbnb)*

Hosts of 2+ bedroom homes can let guests book **individual rooms**, and the other rooms stay bookable by other guests.

- **Inventory model:** a home has `beds` rooms. An entire-home booking takes all of them; a room booking takes N. For a date range, free rooms = total minus the busiest night's usage (`minFreeRooms`). Entire-home and room bookings block each other correctly.
- **Housemate vibes:** guests can tag themselves ("Early riser", "Works from home"…). Others see them **anonymously** and get a vibe-match score before booking.
- Turn it on for existing 3+ bedroom homes with `npm run coliving:enable -- --dry-run` (drop `--dry-run` to apply).

## 4. Holds and double-booking protection

- Creating a booking places a **hold** (`pending` + `holdExpiresAt`, 15 min). Holds count against inventory, so two people paying at once can't both get the last room. A janitor job releases expired holds every minute, after a 5-minute grace period for payments in flight, and publishes an event for each release so Stay Radar can pass the dates on.
- **Optimistic concurrency control:** read `listing.bookingVersion` → check capacity → insert the hold → compare-and-swap the version. If someone else got there first, undo and retry. No multi-document transactions are needed. In a test, 5 concurrent requests for 2 free rooms gave exactly 2 successes and 3 clean `409`s.
- If a hold lapsed before payment, confirmation re-checks capacity before accepting.

## 5. Payments

- `POST /api/bookings/:id/checkout` creates the Razorpay order **on the server**, priced from server-side bookings. The old flow trusted a client-sent amount.
- Confirmation requires Razorpay's HMAC signature (`order_id|payment_id`), checks the order belongs to the booking, and is idempotent.
- `PAYMENTS_MODE=simulate` (refused when `NODE_ENV=production`) runs the whole flow locally without keys.

## 6. Email: transactional outbox and mailer service

- API code calls `sendEmail` / `enqueueEmail`, which **writes a job to Mongo** (`EmailJob`). It never talks to SMTP in the request path, so a mail outage can't fail a booking (it used to).
- A worker leases jobs atomically (`findOneAndUpdate` + lease timeout, safe with several workers), sends via nodemailer, and retries with exponential backoff and jitter (30 s → 1 h, 5 attempts, then `dead`).
- `dedupeKey` makes sends idempotent: a replayed confirmation never emails twice.
- OTP email bodies are scrubbed from the outbox once sent.
- **Deployment modes:** `MAIL_WORKER=inline` (default; the API process delivers) or run `npm run mailer` as a **separate service** with `MAIL_WORKER=external` on the API. The mailer exposes `GET /health`.
- **Transports:** `SMTP_URL` > `SMTP_HOST`… > Gmail (`EMAIL_USER` + app password). In development with none set, it uses an Ethereal test inbox, and preview links appear in the logs.
- **Check it:** `npm run mail:test -- you@example.com` (SMTP verify + one real send), and `GET /api/health/mail` (queue depth, last error).

## 7. Email-code (OTP) sign-in

- `POST /api/auth/otp/request` sends a 6-digit code (`crypto.randomInt`). Only an HMAC of it is stored, with a 10 min TTL, a 60 s resend cooldown and a send cap. The response is identical whether or not the account exists, so accounts can't be enumerated.
- `POST /api/auth/otp/verify` compares in constant time, allows 5 attempts and then locks, and codes are single-use. New emails get an account on the spot (passwordless sign-up), marked `emailVerified`.

## 8. RAG concierge and insights

- **Retrieval:** natural-language query parser (budget, bedrooms, guests, city, intents) → BM25F index over listings and guest reviews with field weights and synonym expansion → hybrid re-rank (relevance, rating, Eco Score, value) → filter relaxation ladder.
- **Generation:** grounded answer with `[n]` citations. Falls back to a retrieval-only answer.
- **Insights:** guest-verified Eco Score, Fair Price Index, Stay Footprint, Review Pulse, "Ask the reviews".

## 9. Other system-design pieces

LRU+TTL cache with single-flight coalescing · token-bucket rate limiting (`RateLimit-*`, `Retry-After`) · circuit breaker · structured JSON logs with request IDs · p50/p95/p99 per route (`/api/health/metrics`) · liveness vs readiness · graceful SIGTERM shutdown · MongoDB indexes for hot paths · N+1 removal · route-level code splitting.

## 10. SEO

Per-page `<title>`/meta/canonical/OG via `<Seo>`, JSON-LD (WebSite SearchAction, Organization, VacationRental), `robots.txt`, a dynamic sitemap (`/api/seo/sitemap.xml`, also written into `dist/` at build), font preconnect, and a JPEG hero.

## 11. Sign-in photo carousel

`GET /api/media/auth-images` returns a new set each day (UTC), the same for everyone, cached until midnight. It uses Unsplash with photographer credit when `UNSPLASH_ACCESS_KEY` is set, and otherwise shows real Boulevard stays linked to their pages. The carousel crossfades, pauses on hover/focus, and doesn't autoplay with reduced motion.

## 12. Stay Radar: the waitlist microservice *(not offered by Airbnb or OYO)*

**The problem.** On Airbnb or OYO, a sold-out stay is a dead end. When someone cancels, the room goes back on sale silently and whoever happens to refresh first gets it. Guests who wanted it most never hear about it.

**What Stay Radar does.** A guest joins a waitlist for a stay, or for *any* stay in a city under a budget, with flexible dates (± up to 3 days). The moment inventory frees up, Radar finds the guest who has waited longest, **holds the stay for them for 30 minutes** and emails a pay link. If they don't pay, the hold lapses and passes to the next guest automatically.

```
 API (producer)                          MongoDB                         Radar service (consumer)
 ──────────────                          ───────                         ────────────────────────
 cancel booking ──┐
 release hold ────┤   publish()      ┌──────────────────┐   claimNext()   ┌─────────────────────────┐
 hold expired ────┼────────────────► │ InventoryEvent   │ ──────────────► │ handleEvent()           │
 (janitor, 1/min) │   (idempotent    │ queued→processing│   (lease 60 s)  │  • matchListing (FIFO)  │
 new / cheaper ───┤    dedupeKey)    │ →done | dead     │                 │  • tryOffer → createHold│
 listing          │                  └──────────────────┘                 │  • offerLapsed / booked │
 payment confirmed┘                  ┌──────────────────┐                 │ sweep() every 5 min     │
 POST /api/radar/watches ──────────► │ Watch            │ ◄───────────────┤  (reconciliation)       │
                                     └──────────────────┘                 └────────────┬────────────┘
                                                                                       │ enqueueEmail
                                                                                       ▼
                                                                       EmailJob outbox → mailer
```

**Lifecycle of a watch:** `active → offered → booked`. On a lapsed offer it goes `offered → active`, back of the line with one strike, and two strikes make it `paused`. Releasing an offer yourself makes it `cancelled`. It becomes `expired` once even the latest flexible check-in date has passed.

**Design decisions (interview talking points)**

| Decision | Why |
|---|---|
| **Event-driven, communicating only through an event log** | The API never calls Radar. Producers write facts ("these dates freed up") and Radar decides what to do. Radar can be down, slow or scaled out without affecting bookings. |
| **Durable log in MongoDB, not Kafka/Redis** | One less moving part on a free-tier stack. It gives the guarantees needed here: durable, lease-based consumption, retries with exponential backoff and jitter, a dead-letter state, and lag metrics. The bus is a small module, so it could be swapped for Kafka or SQS. |
| **At-least-once delivery + idempotent handlers** | Each event has a `dedupeKey` (e.g. `released:<bookingId>`), and every state change is conditional (`status: 'active'` → `'offered'`), so replays are harmless. |
| **Reconciliation sweep** | There are no cross-document transactions, so an event write could be lost after the state change. Every 5 minutes Radar re-checks the longest-waiting watches and expires stale ones, so the system converges anyway. |
| **Offers are ordinary holds** | Radar calls the same `createHold` as checkout, with optimistic concurrency on `listing.bookingVersion`. It cannot oversell a room even with several Radar instances running. Tested: two instances, duplicate events, 4 freed rooms, 6 waiters → exactly 4 holds, to the first 4 in line. |
| **Fairness: FIFO with skip-to-back** | Ordered by `queuedAt`. A no-show goes to the back so one inactive guest can't block the line, and two misses pause the watch. |
| **Flexible dates** | Windows are tried closest-first (exact, −1, +1, −2, +2 …) with the same number of nights. |
| **Cascades come for free** | An unpaid offer expires → the janitor deletes it → that publishes a `released` event → Radar offers it to the next guest. No special case code. |
| **Human in the loop** | Radar only holds. Paying is always the guest's action, as with the booking agent. |

**Running it**
- Inline (default): the API process runs the consumer.
- As its own service: `npm run radar` (port 8020, `GET /health`, `GET /metrics`), with `RADAR_WORKER=external` on the API. Several instances can run at once.
- Status from the API: `GET /api/health/radar`, showing event backlog and lag and watches by status.
- API: `POST/GET /api/radar/watches`, `DELETE /api/radar/watches/:id`, `POST /api/radar/watches/:id/resume`, `GET /api/radar/demand/:listingId`.
- UI: a "Join the waitlist" card appears when dates are taken (on the property page and in the co-living panel). `/radar` shows each watch's place in line, live holds with a countdown, and city-wide watching.

## 13. Fidelity score: the Python scorer *(the score is not a star average)*

- **What it measures:** how reliably a home delivers what its listing and price led guests to expect. The model is LAED (loss-averse expectation disconfirmation). The formula, validation results and references are in [`scorer/README.md`](../scorer/README.md).
- **Split of work:** the scorer (`scorer/`, Python) reads reviews and private post-stay feedback with a local Qwen model, scores every home and writes `propertyscores`. The API (`/api/scores/*`, `withFidelity` on listings) only reads them, so Render's 512 MB free instance never loads a model.
- **Where it runs:** nightly in GitHub Actions (`.github/workflows/scorer.yml`, Ollama + `qwen3:4b`, needs the `MONGODB_URI` secret), or as a long-running `serve` on any machine. Set `SCORER_URL` on the API to nudge it after new feedback.
- **Hosts** see more than guests: on the Hosting page, the score, the five areas, which listing promises guests confirmed or contradicted, and "what would raise it".
- **Guests** feed it from Trips ("How was it?", private) and from public reviews. Reviews require a paid stay at that home that has begun.

## 14. Cancellations and refunds

- Guest cancel (`DELETE /api/bookings/:id`) and host cancel or decline (`PATCH /api/bookings/:id/reject`) go through one service, `services/booking/cancellation.js`.
- The booking is claimed with a conditional update before any money moves. A double click, a retry, or a guest and host cancelling together refund it once.
- A paid booking is marked `refund.status: due` in the same update. If Razorpay fails, the janitor retries it every minute until it is `done`.
- Emails (guest and host, in the branded layout) carry dedupe keys. An unpaid hold the guest lets go sends nothing.
- There is no host "approve": a booking is confirmed only by its payment.

## 15. Asking guests how it went

- An hourly cron (`services/booking/reviewRequests.js`) emails each guest once, a few hours into checkout day: "How was {home}?". Each star in the email links to `/review/:bookingId?stars=N`, so one tap starts the review with the rating filled in.
- Each booking is claimed (`reviewRequestedAt`) before its email is queued, and the email has a dedupe key, so two instances never both send it. Stays that ended more than 7 days ago are skipped, and so are guests who already left feedback or a review.
- The review page saves two things. The **public review** (stars and text) shows on the listing. The **private feedback** (overall, seven aspects, "would you return", problems, a note) is never shown to the host.
- The scorer weights private feedback above public stars. Its ablation showed private feedback is the signal that matters most (ρ drops from 0.738 to 0.604 without it). More post-stay answers are the cheapest way to improve the score.

## 16. Pre check-in

Guests send their government IDs before arrival; the host checks them and can let the guest in without being there.

- **Guest** (`/booking/:id/check-in`): one card per adult with name, ID type (masked Aadhaar, passport, driving licence, voter ID), the last 4 characters, and front and back photos or a PDF. Foreign guests must use a passport and give a nationality. The guest also picks an arrival window and ticks a consent box.
- **Host** (`/hosting/check-in/:bookingId`): sees each ID, a hint when the name doesn't match the booking, and a Form C reminder for foreign guests. The host can **Approve** or **Ask for a new photo** with a note. The Hosting page shows an "IDs to review" banner and a status on every upcoming stay.
- **Self check-in**: each home can store arrival instructions (key box code, flat, wifi), encrypted with AES-256-GCM (`lib/seal.js`). They never appear in the listing API. A guest sees them on the trip page only when their IDs are approved, from the morning of check-in until 12 hours after checkout.
- **Emails**: the booking confirmation links to pre check-in. The host is emailed on every submission. The guest is emailed on approval or a request for a new photo. An hourly cron reminds the guest 48 hours before check-in and the host 24 hours before if IDs are still waiting. Each email is sent once (claimed fields and dedupe keys).

**Privacy**

| Rule | How |
|---|---|
| Who can see an ID | Only the booking's guest and the home's owner. Anyone else gets a 404, so they can't learn the booking exists. |
| Storage | Cloudinary `authenticated` (private) assets. The API fetches each one with a short signed URL and streams it back, so the browser never gets a storage URL. Without Cloudinary, production refuses uploads (503). Development stores files in `backend/.private-uploads/` (git-ignored). |
| Leaks | Every image is served with the booking reference and date written across it. Every view is logged (who, when, which file). Responses are `no-store`. |
| Files | Type checked from the file's bytes (JPEG, PNG, WebP, HEIC, PDF), 8 MB each, rate limited. |
| Deletion | Images are deleted 30 days after checkout (hourly cron) or as soon as the booking is cancelled. The register (names, ID types, last 4 characters) is kept. |
| Aadhaar | The guest page asks for the masked Aadhaar only, as UIDAI advises. |

`DATA_ENCRYPTION_KEY` encrypts the instructions. If it's unset, the key comes from `JWT_SECRET`, so **set `DATA_ENCRYPTION_KEY` before you rotate `JWT_SECRET`**, or hosts must re-enter their instructions (the page says so when this happens).

## 17. Amenities and promises

- A listing's amenities are shown in groups (essentials, kitchen and laundry, outdoors, the building, good for). Hosts who pick Kitchen say what's in it; the API keeps only items from `KITCHEN_ITEMS`.
- A tick marks amenities the scorer checks. The frontend decides this with `claims.js`, generated from the scorer's `claims.py`, so the host's preview and the score always agree. Balconies, terraces and gardens count as the "Outdoor space" promise.

## 18. Direct links

Emails link straight to pages such as `/booking/:id/check-in`. A static host without a rewrite rule answers those with `404.html`, so the build (`frontend/scripts/spa-fallback.mjs`) makes that file the app itself and the right page opens. The status is still 404, so add the rewrite rule from the main README for search engines.

## Tests

`cd backend && npm test` runs 34 unit tests: BM25, query parsing, caches, rate limiter, insights, room inventory, date parsing, Razorpay signatures, OTP hashing, mail backoff and Stay Radar matching (date windows, overlap, budget, capacity).
