# Prowider

![Prowider dashboard](docs/desktop.png)

## Frontend

Open / or /dashboard to see the eight providers and select a service. The diagram represents available capacity, not physical positions. The amber counts show remaining slots. /request-service submits an enquiry. Use synthetic details because leads appear in the common dashboard.

The site opens directly into a shared public demo. Run pnpm db:setup in backend to initialize both schemas. The demo uses /api/demo routes, a separate prowider_demo schema and simulated email. Use fictional data only. Settings offers optional private workspace access with a test key and a revocable seven-day session. The demo dashboard uses GET /api/demo/dashboard?overview=1 for unique counts. The Next.js /bridge route forwards API requests to NEXT_PUBLIC_API_URL. Copy frontend/.env.example to frontend/.env.local for a local backend. When unset, the bridge defaults to the hosted backend. No secret is required in the frontend configuration.

With both packages installed and the frontend running on localhost port 3000, run node smoke.mjs from frontend for an isolated browser test. It requires Chrome and uses temporary PostgreSQL with simulated delivery.

[Mobile preview](docs/mobile.png) · [Backend API](backend/README.md)

## Backend setup

Use Node 24 and pnpm 11. Run from the project root.

```powershell
cd backend
pnpm install
pnpm typecheck
pnpm test
```

Tests start a temporary PostgreSQL server on loopback and use synthetic data. No Neon credentials are required.

For a new checkout copy backend/.env.example to backend/.env. Set DATABASE_URL to the Neon pooled URL, DIRECT_URL to the direct URL for the same database and set WEBHOOK_SECRET and TEST_ACCESS_KEY to different random secrets. Keep both server-side. There is no login. The public dashboard returns contact details, so use synthetic data only. Email delivery defaults to simulation.

```powershell
pnpm db:setup
pnpm dev
```

Setup applies src/db/schema.sql and seeds 8 providers and 3 services without resetting existing quotas. The API listens at http://127.0.0.1:4000/api. Health only checks HTTP availability. The Next.js dashboard refreshes every five seconds.

## HTTP API

POST requests take JSON. Example enquiry for POST /api/leads

```json
{"name":"Demo","mobile":"9000000000","city":"Delhi","service":1,"description":"Two bedroom move"}
```

GET /api/dashboard?service=1&search=Delhi&page=1 returns providers and ten matching leads per provider per page. Omit filters for all services. Poll this endpoint from the dashboard.

POST /api/webhook/payment-success requires x-signature containing the hex HMAC-SHA256 of the exact request bytes using WEBHOOK_SECRET. Supply event and payment UUIDs and outcome success or failed. Unique event IDs and locked payment status prevent repeated quota resets.

### Test endpoints

Send x-test-key matching TEST_ACCESS_KEY. Never place this key in public frontend configuration.

| Method | Route under /api | Fields |
|---|---|---|
| GET | /test/status | pending leads, failed or queued notifications, recent events |
| POST | /subscribe | provider (1–8) |
| POST | /test/payment | provider, mode (success, failed, duplicate, invalid) |
| POST | /test/generate | count (1, 10, 20), service (1–3), optional fail boolean for notifications |
| POST | /test/retry | id of pending lead |
| POST | /test/notify | id of queued or failed notification |

## Allocation

Each transaction locks the service rotation with FOR NO KEY UPDATE and locks eligible providers in ascending ID order. Mandatory providers must be active with quota. Rotate through the remaining eligible providers after the saved cursor. Save either three assignments and notification records together or a pending reason with no quota changes. Usage rolls over at the calendar month boundary in database time or on a successful simulated renewal. Unique constraints protect normalized mobile/service pairs and lead/provider pairs. Notification delivery happens after commit and retries never rerun allocation.

## Run the app locally

For a demo without Neon, run pnpm local in backend after installing dependencies and setting TEST_ACCESS_KEY and WEBHOOK_SECRET. This starts PostgreSQL on loopback port 55438 and the API on 4000. Data persists under backend/.local-postgres. The local database password derives from TEST_ACCESS_KEY, so keep this key stable for that cluster. Stop this process before switching to the Neon API on the same port.

In another terminal open frontend and run pnpm install, then pnpm dev. Open http://localhost:3000/dashboard or /request-service. Enter the backend TEST_ACCESS_KEY at /test-tools. Use synthetic data only. For a production build run pnpm build and pnpm start. Set NEXT_PUBLIC_API_URL before building and set FRONTEND_URL on the backend to the exact frontend origin.

