# Prowider

[**Open the live demo**](https://prowider-leads.onrender.com/) · [View leads](https://prowider-leads.onrender.com/leads) · [Try the test tools](https://prowider-leads.onrender.com/test-tools) · [API reference](backend/README.md)

Prowider distributes moving enquiries among eight providers across three services. Each enquiry goes to three eligible providers. If there is too little capacity, the enquiry stays in a queue with a reason the team can inspect.

**No sign-in or access key is required for the demo.** Visitors share the same workspace. Use fictional names and phone numbers. Demo emails and payments are simulated.

[![Prowider dashboard showing provider capacity and lead distribution](docs/desktop.png)](https://prowider-leads.onrender.com/)

[View the mobile layout](docs/mobile.png)

## Try it in two minutes

1. Open [Test tools](https://prowider-leads.onrender.com/test-tools), choose a service and select **Generate 1**. You can also [submit a sample enquiry](https://prowider-leads.onrender.com/request-service).
2. Open the newest entry in [Leads](https://prowider-leads.onrender.com/leads). Check which providers were selected, review the allocation decision and add a follow-up.
3. Check [Providers](https://prowider-leads.onrender.com/agents) for remaining quota. If the lead is pending, open [Distribution](https://prowider-leads.onrender.com/distribution) to see what blocked it.
4. Visit [Reports](https://prowider-leads.onrender.com/reports) to compare provider performance or download a CSV.

To test a repeated webhook, select a provider in **Test tools → Payment simulation** and choose **duplicate**. The same successful payment event is delivered twice. Only the first delivery renews the quota.

## How allocation works

Each provider has a monthly quota of 10 leads. The allocator reserves the required providers first, then fills the remaining places by round robin. Each service remembers where its last rotation ended.

| Service | Required providers | Rotating providers | Places filled by rotation |
| --- | --- | --- | --- |
| 1 | 1 | 2, 3, 4 | 2 |
| 2 | 5 | 6, 7, 8 | 2 |
| 3 | 1, 4 | 2, 3, 5, 6, 7, 8 | 1 |

For example, with all providers available and a fresh rotation, the first Service 1 lead goes to providers 1, 2 and 3. The next goes to 1, 4 and 2. If provider 1 runs out of quota, Service 1 waits. No partial assignment consumes quota. Renewing or reactivating a provider triggers a retry of eligible pending leads, oldest first.

### Concurrent submissions

The [allocator](backend/src/modules/allocation/index.ts) locks the service row and then locks eligible provider rows in ascending ID order. This keeps simultaneous requests from spending the same quota or advancing the same rotation independently. PostgreSQL commits the assignments, quota changes and queued notifications together. Unique constraints prevent duplicate mobile and service combinations and repeated assignments to the same provider.

### Webhook idempotency

The [payment handler](backend/src/modules/payments/index.ts) verifies the HMAC-SHA256 signature over the raw request body. In one transaction it locks the payment row, records the event ID under a unique constraint and applies the result only if the payment is pending. A repeated event ID or another event for a completed payment cannot reset quota again.

## Run locally

Use **Node.js 24**, **pnpm 11** and two terminals. The local option starts an embedded PostgreSQL instance. You can run the demo without Neon, Resend or QStash accounts.

### 1. Start the backend

Run these PowerShell commands from the directory where you want to clone the repository.

```powershell
git clone https://github.com/Namokar-cpu/prowider-lead-distribution.git
cd prowider-lead-distribution/backend
pnpm install
Copy-Item .env.example .env
node -e "for (const key of ['TEST_ACCESS_KEY','WEBHOOK_SECRET']) console.log(key+'='+require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the two generated values into the matching entries in `backend/.env`. Keep `EMAIL_MODE=simulate`. Keep the local test key stable because the embedded database password depends on it. Never commit the environment file.

```powershell
pnpm local
```

Check [API readiness](http://127.0.0.1:4000/api/ready). Local data persists in `backend/.local-postgres`. The database runs on port 55438.

### 2. Start the frontend

In the second terminal, start at the repository root.

```powershell
cd frontend
pnpm install
Copy-Item .env.example .env.local
pnpm dev
```

Open [localhost:3000](http://localhost:3000). The example sets `NEXT_PUBLIC_API_URL=http://localhost:4000/api`. Without this setting the frontend defaults to the hosted API. A fresh database starts with providers and services. Use **Test tools** to generate leads.

### 3. Run the checks

From `backend/`, run `pnpm typecheck` and `pnpm test`. Tests use a temporary PostgreSQL database and cover concurrent allocation, duplicate submissions, payment retries and demo isolation. From `frontend/`, run `pnpm build` to check the production build.

## Architecture and deployment

| Component | Implementation |
| --- | --- |
| [Frontend](frontend/src) | Next.js, React and TypeScript. The dashboard refreshes every five seconds. |
| [Backend](backend/src) | Node.js HTTP API with Zod validation and PostgreSQL transactions. |
| [Database](backend/src/db) | PostgreSQL with separate tables in the `prowider_demo` schema for public demo activity. |
| [Background jobs](backend/src/jobs.ts) | Optional QStash schedules for retries, follow-ups and quota resets. Resend handles configured email delivery outside the demo. |

The frontend and API run on Render. The [Render blueprint](render.yaml) covers the backend. For hosted PostgreSQL, set `DATABASE_URL` to the pooled connection and `DIRECT_URL` to the direct connection for the same database. Run `pnpm db:setup` and `pnpm dev` in `backend/` instead of `pnpm local`.

The public interface uses `/api/demo` endpoints. **Settings → Private workspace** optionally unlocks the separate management tools for seven days in that browser. Keep the test key and webhook secret on the server. See the [backend guide](backend/README.md) for API requests, deployment settings and scheduled jobs.
