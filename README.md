# Boulevard (EcoNest)

A booking platform for homes across India. Guests search in plain words, book a whole home or a single room, and check in without a front desk. Hosts list homes, review guests' IDs and manage stays. Every home has a **Fidelity score**: how reliably it delivers what its listing and price promised.

**Live:** [econest-frontend.onrender.com](https://econest-frontend.onrender.com) (API: [econest-70qt.onrender.com/api/health](https://econest-70qt.onrender.com/api/health))

- [What it does](#what-it-does)
- [How it fits together](#how-it-fits-together)
- [Run it locally](#run-it-locally)
- [The backend](#the-backend)
- [The Fidelity scorer](#the-fidelity-scorer)
- [The frontend](#the-frontend)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Tests](#tests)
- [More documentation](#more-documentation)

## What it does

**For guests**
- Search by city, dates and price, or ask the concierge: "quiet stay in Delhi under ₹8k with fast wifi".
- Let the booking agent find and *hold* a stay. Paying is always the guest's own step.
- Book an entire home, or one room of a co-living home.
- Join a waitlist (**Stay Radar**) when dates are taken. If they free up, the next guest in line gets a 30-minute hold and a pay link.
- Pay with Razorpay. Cancelling a paid stay refunds it in full.
- Send IDs before arrival (**pre check-in**), then see the host's arrival instructions on the trip page once approved.
- Sign in with a password or a 6-digit email code.

**For hosts**
- List a home with grouped amenities and kitchen details. A live preview shows which promises guests will be asked about.
- Review guests' IDs, approve them or ask for a new photo, and share encrypted self check-in instructions.
- See each home's Fidelity score, which promises guests confirmed or contradicted, and what would raise it.

**On every listing:** Fidelity score, guest-rated Eco Score, a fair-price check against similar homes, an estimated carbon footprint, and answers drawn from reviews.

## How it fits together

```mermaid
flowchart LR
  web["Frontend<br/>React 19 + Vite"] -->|JSON over HTTPS| api["API<br/>Express 5"]
  api <--> db[("MongoDB Atlas")]
  api --> rzp["Razorpay"]
  api --> cdn["Cloudinary<br/>photos, private IDs"]
  api --> llm["Gemini or Claude<br/>(optional)"]
  api --> mail["Brevo or Resend<br/>email"]
  scorer["Fidelity scorer<br/>Python, nightly"] <--> db
  gha["GitHub Actions"] --> scorer
  gha -->|keep awake| api
```

| Folder | What's in it |
|---|---|
| `frontend/` | React 19, Vite 6, Tailwind 3, react-router 7 |
| `backend/` | Express 5, Mongoose 8, background workers, tests |
| `scorer/` | Python scorer: the LAED model, text extraction, simulation, tests |
| `.github/workflows/` | Nightly scoring, keep-awake ping, database heartbeat |
| `project-documentation/` | Architecture and older feature notes |

The API and the scorer never call each other to do their work. The scorer reads reviews and writes scores to MongoDB; the API only reads them. The site keeps working if the scorer, the AI provider or the email provider is down.

## Run it locally

You need Node 20+, a MongoDB database and, for the scorer, Python 3.11+ with [uv](https://docs.astral.sh/uv/).

```bash
# 1. API on http://localhost:8000
cd backend
npm install
cp .env.example .env      # set MONGODB_URI and JWT_SECRET; uncomment PAYMENTS_MODE=simulate
npm run dev

# 2. Frontend on http://localhost:5173
cd frontend
npm install
npm run dev

# 3. Scorer (optional)
cd scorer
uv sync --group dev
MONGODB_URI="mongodb://127.0.0.1:27017/econest" uv run python -m boulevard_scorer run --extractor heuristic
```

`PAYMENTS_MODE=simulate` lets you book without Razorpay keys; it is refused in production. With no email provider set, mail goes to an Ethereal test inbox and the preview link appears in the API log. Uploading listing photos needs Cloudinary keys.

## The backend

### Main design decisions

| Problem | Approach |
|---|---|
| Two people booking the same dates | A booking starts as a 15-minute **hold**. The API checks capacity, then compares and swaps `listing.bookingVersion`; the loser retries or gets a `409`. |
| Trusting the browser with prices | The server prices the order and checks Razorpay's signature. Paid orders the browser never reported are found and confirmed every minute. |
| Refunding twice, or never | Cancelling claims the booking first and marks its refund `due`. A failed refund is retried every minute until it's `done`. |
| Email provider outages | Email is written to an **outbox** in MongoDB, then sent by a worker with retries (5 attempts). Dedupe keys stop repeats. |
| AI outages or quotas | Gemini first, then Claude, each behind a circuit breaker. With neither, search and the agent use rules. |
| Guests' ID documents | Private storage, readable only by the booking's guest and host. Views are watermarked and logged. Images are deleted 30 days after checkout, or on cancellation. |

### Background jobs

| When | Job |
|---|---|
| Every minute | Confirm paid orders, release expired holds, retry refunds |
| Every 5 to 15 seconds | Stay Radar events, email outbox |
| Hourly | Ask for reviews after checkout, pre check-in reminders, delete expired ID images |
| Daily | Database heartbeat |

Email and Stay Radar run inside the API by default. Each can run as its own service: `npm run mailer` with `MAIL_WORKER=external`, and `npm run radar` with `RADAR_WORKER=external`.

### API

All routes start with `/api`. Signed-in routes need `Authorization: Bearer <token>`.

| Route | Access | Purpose |
|---|---|---|
| `POST /auth/register`, `/auth/login` | public | Password account and sign-in |
| `POST /auth/otp/request`, `/auth/otp/verify` | public | Email-code sign-in |
| `GET /listings`, `/listings/popular`, `/listings/availability` | public | Search and browse |
| `GET /listings/:id`, `/listings/host/:hostId` | public | One home; a host's homes |
| `POST /listings` | signed in | Create a listing |
| `PUT`, `DELETE /listings/:id` | owner | Edit or delete it |
| `GET /bookings/availability/:listingId` | public | Free rooms and a quote for dates |
| `POST /bookings` | guest account | Hold a stay |
| `POST /bookings/:id/checkout` | guest | Create the payment order |
| `POST /bookings/:id/confirm`, `/confirm-payment-order` | guest | Confirm after payment |
| `POST /bookings/:id/payment-failed` | guest | Release the hold |
| `GET /bookings`, `/bookings/:id` | guest (host for one booking) | Trips |
| `DELETE /bookings/:id` | guest | Cancel |
| `PATCH /bookings/:id/reject` | host | Cancel as host |
| `GET /bookings/listing/:listingId`, `/bookings/property/:propertyId` | owner | Bookings at a home |
| `POST /bookings/cleanup-expired` | public | Release holds that have already expired |
| `GET /checkin/mine`, `/checkin/host` | signed in | Pre check-in statuses |
| `GET`, `POST /checkin/:bookingId` | guest, host reads | Status; send IDs |
| `POST /checkin/:bookingId/review` | host | Approve, or ask for a new photo |
| `GET /checkin/:bookingId/files/:fileId` | guest, host | View one ID image |
| `GET`, `PUT /checkin/listing/:listingId/self-checkin` | owner | Arrival instructions |
| `GET /reviews/listing/:listingId` | public | Reviews and rating breakdown |
| `POST /reviews`, `/reviews/:id/helpful`, `GET /reviews/user/my-reviews` | signed in | Write and manage reviews |
| `GET /feedback/pending`, `/feedback/mine`, `/feedback/stay/:bookingId`, `POST /feedback` | guest | Private post-stay feedback |
| `GET /scores/listing/:id`, `/scores/status` | public | A home's Fidelity score; last scorer run |
| `GET /scores/host/mine` | signed in | Scores for your own homes |
| `GET /insights/listings/:id` | public | Eco Score, fair price, footprint, review themes |
| `POST /ai/concierge`, `/ai/agent`, `/ai/listings/:id/ask`, `GET /ai/suggestions` | public, rate limited | Search, booking agent, review questions |
| `POST`, `GET /radar/watches`, `DELETE /radar/watches/:id`, `POST /radar/watches/:id/resume` | guest account | Waitlist |
| `GET /radar/demand/:listingId` | public | How many guests are waiting |
| `GET /stats/cities`, `/stats/cities/popular`, `/stats/overview` | public | Catalogue totals |
| `POST /contact/submit`, `/newsletter/subscribe`, `/newsletter/unsubscribe` | public | Forms |
| `GET /contact/admin`, `PUT /contact/admin/:id`, `GET /newsletter/stats` | `ADMIN_EMAIL` only | Messages and subscribers |
| `GET /media/auth-images`, `/seo/sitemap.xml` | public | Sign-in photos; sitemap |
| `GET /health`, `/health/ready`, `/health/metrics`, `/health/mail`, `/health/radar`, `/health/heartbeat` | public | Status |
| `POST /health/heartbeat` | token | Keep the database active |
| `POST /payments/create-order` | signed in | Old checkout; new code uses `/bookings/:id/checkout` |

## The Fidelity scorer

Star ratings cluster near five, so they say little about which home will let you down. The scorer asks a narrower question: **how reliably does this home deliver what its listing and its price led guests to expect?**

The model is **LAED** (loss-averse expectation disconfirmation). For each home it works in five steps:

1. **Find the promises.** The title, tags and description are matched against a fixed list: fast wifi, power backup, outdoor space, quiet area and so on.
2. **Read what guests wrote.** A local Qwen model, or a rule-based reader, turns each review into sentiment per aspect and marks promises *confirmed* or *contradicted*.
3. **Compare with expectations.** A pricier home, or one that makes a promise, is held to a higher bar. Falling short counts 2.25 times as much as beating it.
4. **Correct for bias.** Generous reviewers are adjusted, stars count less when the text disagrees, private feedback counts 1.5 times a public review, and stays with no review count as weak evidence.
5. **Combine.** Recent stays weigh more (270-day half-life). Homes with little evidence stay close to their city's average.

| Part of the score | Weight |
|---|---|
| The home (cleanliness, comfort, host) | 30% |
| Amenities | 20% |
| Location | 20% |
| Reliability (completed stays, repeat guests, host cancellations) | 15% |
| Value | 15% |

Pages show the score with an 80% range. Ranking uses a slightly lower, cautious figure, so two glowing reviews don't beat forty very good ones.

**Does it work?** In simulated data with known true quality, LAED's ranking correlates 0.74 with the truth, against 0.55 for average stars. The simulation was written by the same people as the model, so this shows the idea holds under its own assumptions, not that it is proven on real stays. Private feedback and promise checks bring most of the gain; loss aversion and the generosity correction made no measurable difference. Full results, formula and references: [`scorer/README.md`](scorer/README.md).

**Where it runs:** every night at 03:00 IST in GitHub Actions, because Render's free plan is too small for a language model. Until a home is scored it shows a provisional score based on its stars. After editing `scorer/boulevard_scorer/claims.py`, regenerate the frontend's copy (a test checks that they match):

```bash
cd scorer
uv run python -m boulevard_scorer claims-js > ../frontend/src/utils/claims.js
```

## The frontend

| Page | Route |
|---|---|
| Home, search, cities, contact | `/`, `/bookings`, `/cities`, `/contact` |
| Concierge and booking agent | `/concierge` |
| One home | `/listing/:id` |
| Sign in, create an account | `/login`, `/register` |
| Checkout | `/checkout/:bookingId` |
| Trips, one trip | `/my-bookings`, `/booking/:id` |
| Pre check-in | `/booking/:id/check-in` |
| Review a stay | `/review/:bookingId` |
| Waitlist | `/radar` |
| List a home, edit homes | `/createListing`, `/listing` |
| Hosting, review IDs | `/owner-bookings`, `/hosting/check-in/:bookingId` |

Pages load on demand. Private pages send signed-out visitors to sign in, then back to where they were going.

## Configuration

Copy `backend/.env.example`, which explains every common setting. Never commit real values.

| Variable | Needed | Notes |
|---|---|---|
| `MONGODB_URI`, `JWT_SECRET`, `SESSION_SECRET` | always | |
| `FRONTEND_URL` | production | Used in email links and the sitemap |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | production | Or `PAYMENTS_MODE=simulate` locally |
| `CLOUDINARY_CLOUD_NAME`, `_API_KEY`, `_API_SECRET` | production | Without them, ID uploads are refused |
| `BREVO_API_KEY` or `RESEND_API_KEY`, and `MAIL_FROM` | production | Render's free plan blocks SMTP |
| `DATA_ENCRYPTION_KEY` | recommended | Encrypts arrival instructions. Falls back to `JWT_SECRET`, so set it before rotating that |
| `ADMIN_EMAIL` | recommended | The one account that can read contact messages and subscribers |
| `HEARTBEAT_TOKEN` | recommended | Same value as the GitHub secret |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` | optional | Either, both or neither |
| `SCORER_URL` | optional | Only if you run the scorer as a service |

The frontend reads `VITE_API_BASE_URL` and `VITE_SITE_URL` at build time. Both default to the live site.

## Deployment

The live site runs on Render's free plan, with MongoDB Atlas. `render.yaml` describes the same setup under different service names (`boulevard-api`, `boulevard-frontend`), so applying it creates new services instead of updating the live ones.

| Service | Root | Build | Start or publish |
|---|---|---|---|
| API (web service) | `backend` | `npm install` | `node index.js`, health check `/api/health` |
| Frontend (static site) | `frontend` | `npm install && npm run build` | publish `dist` |

**Once per environment**

1. **Render, static site → Redirects/Rewrites:** add a *Rewrite* from `/*` to `/index.html`. Without it, direct links still open the right page, but with a 404 status, so search engines skip them.
2. **Brevo → Security → Authorised IPs:** turn off IP blocking for API keys. Render's outgoing address can change, and Brevo rejects addresses it doesn't know.
3. **GitHub → Settings → Secrets and variables → Actions:** add the secrets `MONGODB_URI` and `HEARTBEAT_TOKEN`, and optionally the variable `API_BASE_URL`.
4. **Uptime monitor:** have UptimeRobot or similar request `/api/health` every 5 minutes. GitHub's scheduled ping can run late or be skipped.

**After each deploy,** check `/api/health/ready` (database), `/api/health/mail` (email queue and last error) and `/api/scores/status` (last scorer run).

| Workflow | When | What |
|---|---|---|
| `scorer.yml` | nightly, and tests on scorer changes | Scores every home |
| `keep-awake.yml` | every 10 minutes | Stops Render from sleeping |
| `heartbeat.yml` | 1st and 15th of the month | Stops Atlas from pausing |

## Tests

```bash
cd backend && npm test                  # booking, search, payments, email and waitlist logic
cd scorer && uv run pytest -q           # model, promise matching, frontend sync
cd frontend && npm run build            # production build
```

## More documentation

- [Architecture](project-documentation/ARCHITECTURE.md): each system in depth
- [Scorer](scorer/README.md): formula, validation and references
- [All documents](project-documentation/TABLE_OF_CONTENTS.md): includes older notes that may describe earlier versions
