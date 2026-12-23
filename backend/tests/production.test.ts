import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { config } from "../src/config/env.ts";
import { createApp } from "../src/app.ts";

test("production config and redacted startup errors", () => {
  Object.assign(process.env, {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://db.example.com/db",
    FRONTEND_URL: "https://app.example.com",
    WEBHOOK_SECRET: "w".repeat(32),
    TEST_ACCESS_KEY: "k".repeat(32),
    PORT: "10000",
    EMAIL_MODE: "simulate",
  });
  assert.deepEqual(config(), { port: 10000, host: "0.0.0.0" });
  process.env.DATABASE_URL = "bad-secret-url";
  assert.throws(config, {
    message: "Check environment variables: DATABASE_URL",
  });
  process.env.DATABASE_URL = "postgresql://db.example.com/db";
  process.env.FRONTEND_URL = "http://app.example.com";
  assert.throws(config, /FRONTEND_URL/);
});

test("request validation, CORS, rate limit and spoofed headers", async (t) => {
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://db.example.com/db",
    FRONTEND_URL: "https://app.example.com",
    TRUST_PROXY: "0",
  });
  const app = createApp().listen(0, "127.0.0.1");
  t.after(() => app.close());
  await once(app, "listening");
  const addr = app.address();
  assert.ok(addr && typeof addr === "object");
  const base = "http://127.0.0.1:" + addr.port + "/api/";
  const submit = (body: string, headers: Record<string, string> = {}) =>
    fetch(base + "leads", { method: "POST", body, headers });
  assert.equal(
    (await submit("{}", { origin: "https://wrong.example.com" })).status,
    403,
  );
  assert.equal((await submit("{")).status, 400);
  const invalid = await submit("{}");
  assert.ok(
    (await invalid.json()).fields.some(
      (x: { field: string }) => x.field === "mobile",
    ),
  );
  assert.equal((await submit("x".repeat(16385))).status, 413);
  for (let i = 4; i < 30; i++) assert.equal((await submit("{}")).status, 400);
  const limited = await submit("{}", { "x-forwarded-for": "192.0.2.12" });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal((await fetch(base + "health")).status, 200);
  assert.equal((await fetch(base + "dashboard?page=-2")).status, 400);
  assert.equal((await fetch(base + "test/status")).status, 403);
});
