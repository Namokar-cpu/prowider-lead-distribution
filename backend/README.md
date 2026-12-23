# Backend operation

Use Node 24 and pnpm. In backend run pnpm install, pnpm db:setup and pnpm start. GET /api/ready checks PostgreSQL availability. The shared dashboard is public and displays contact data. Use synthetic records for the assessment.

## Email
EMAIL_MODE=simulate is the default. Enable resend only after configuring RESEND_API_KEY, EMAIL_FROM and either PROVIDER_1_EMAIL through PROVIDER_8_EMAIL or NOTIFICATION_TO for a shared test inbox. With onboarding@resend.dev use the account holder's verified test inbox. Restart the API after changes. Generated test leads always simulate delivery. A sent record indicates API acceptance, not inbox delivery.

The assignment transaction queues notifications. The API attempts delivery after commit. Failed, queued or abandoned attempts are listed by GET /api/test/status. POST /api/test/notify with an id retries one record. Both require x-test-key. Concurrent retries use a two-minute claim and the same Resend idempotency key. Resend retains those keys for 24 hours. Check the provider log before retrying an ambiguous delivery after that period.

## Verification
pnpm test uses a temporary PostgreSQL cluster. For a separate Neon integration test set NEON_INTEGRATION=1 only for node --env-file=.env --test tests/database.test.ts. This creates and removes a random schema using DIRECT_URL and mocks outbound email.
GET /api/test/status includes email.mode, email.configured and deliveryCounts. Configuration checks only validate local settings. They do not verify Resend credentials or inbox delivery.

## Render deployment

1. From backend run pnpm install, pnpm typecheck and pnpm test. Apply pnpm db:setup once per database and again for schema changes. Use DIRECT_URL for setup and the matching pooled DATABASE_URL at runtime. The existing Neon database has already been initialized.
2. Connect a Git repository containing render.yaml at its root as a Render Blueprint. It builds the backend directory only. Set DATABASE_URL and FRONTEND_URL in Render. FRONTEND_URL must be an HTTPS origin without a trailing slash, path or query. Use the final frontend origin when available. Set NEXT_PUBLIC_API_URL in the frontend to the deployed service URL ending in /api.
3. The blueprint generates separate test and webhook keys. Keep both private. Give the evaluator the test key separately. The service uses the assigned PORT, listens on all interfaces in production and checks /api/ready. The public demo defaults to simulated email to prevent external sends from generated traffic. For live delivery configure the email settings above separately in Render.
4. Check GET /api/health, GET /api/ready and GET /api/dashboard. Confirm /api/test/status returns 403 without the key. Use only synthetic enquiries on this public dashboard. A browser origin check does not restrict direct API clients.
5. The limiter tracks each client per server process in one-minute windows. TRUST_PROXY=1 relies on a trusted reverse proxy appending the client address as the rightmost X-Forwarded-For entry. Keep it off for direct access. Limits reset on restart and are independent across instances. Use a shared limiter before scaling out.

## API reference

POST bodies are JSON up to 16 KiB. Send x-test-key on protected requests. The public enquiry body is shown below.

```json
{"name":"Demo","mobile":"9000000000","city":"Delhi","description":"Move household items","service":1}
```

| Method and route | Access | Request and response |
|---|---|---|
| GET /api/health | Public | Process health |
| GET /api/ready | Public | Database and schema availability, 503 on failure |
| GET /api/dashboard | Public | Optional search up to 100 characters, service 0–3 and page starting at 1. Ten leads per provider per page |
| POST /api/leads | Public | Returns id, providers and reason. Empty providers with a reason means pending. Mobile and service duplicates return 409 |
| POST /api/subscribe | Test key | provider 1–8 creates a pending payment |
| POST /api/webhook/payment-success | Signature | event and payment UUIDs plus outcome success or failed. Send x-signature as hex HMAC-SHA256 of raw JSON using WEBHOOK_SECRET. Replays return duplicate true |
| GET /api/test/status | Test key | Pending allocations, notifications for retry, delivery counts, email mode and last 50 payment events |
| POST /api/test/generate | Test key | count 1, 10 or 20, service 1–3, optional boolean fail to simulate notification failures |
| POST /api/test/payment | Test key | provider 1–8 and mode success, failed, duplicate or invalid |
| POST /api/test/retry | Test key | id of pending lead |
| POST /api/test/notify | Test key | id of retryable notification |

Per minute per client the limits are 30 public lead submissions, 6 test generation requests, 240 reads and 90 other writes. Health is exempt. Errors include an error message and validation failures may include fields. Expect 400 for malformed data, 401 for invalid signatures, 403 for a disallowed origin or test key, 404 for missing resources, 409 for conflicts, 413 for large bodies and 429 with Retry-After for limits.
