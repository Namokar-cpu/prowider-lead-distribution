import { checkJobs } from "./jobs.ts";
import { testOperations } from "./operations.ts";
import test from "node:test";
import assert from "node:assert/strict";
import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("isolated PostgreSQL allocation and recovery", async (t) => {
  let cleanup: () => Promise<void>;
  process.env.EMAIL_MODE = "simulate";
  if (process.env.NEON_INTEGRATION === "1") {
    const { default: pg } = await import("pg");
    const url = new URL(process.env.DIRECT_URL!);
    const schema = "prowider_test_" + randomBytes(10).toString("hex");
    const admin = new pg.Client({ connectionString: url.href });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + schema);
    cleanup = async () => {
      try {
        await admin.query("DROP SCHEMA " + schema + " CASCADE");
      } finally {
        await admin.end();
      }
    };
    url.searchParams.set("options", "-c search_path=" + schema);
    process.env.DATABASE_URL = url.href;
    const check = new pg.Client({ connectionString: url.href });
    await check.connect();
    try {
      assert.equal(
        (await check.query("SELECT current_schema() AS name")).rows[0].name,
        schema,
      );
    } finally {
      await check.end();
    }
  } else {
    const port = 50000 + Math.floor(Math.random() * 10000);
    const password = randomBytes(20).toString("hex");
    const server = new EmbeddedPostgres({
      databaseDir: mkdtempSync(join(tmpdir(), "prowider-")),
      port,
      user: "postgres",
      password,
      persistent: false,
      autoRehydrateSymlinks: true,
      onLog: () => {},
    });
    await server.initialise();
    await server.start();
    process.env.DATABASE_URL =
      "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
    cleanup = async () => {
      await server.stop();
    };
  }
  const { pool, migrate } = await import("../src/db/index.ts");
  t.after(async () => {
    await pool.end();
    await cleanup();
  });
  await migrate(process.env.DATABASE_URL);
  const { submit, retry } = await import("../src/modules/allocation/index.ts");
  const data = {
    name: "Test",
    city: "Delhi",
    description: "Move",
    service: 1,
    mobile: "9000000000",
  };
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      submit({ ...data, mobile: String(9000000000 + i) }),
    ),
  );
  assert.equal(results.filter((r) => r.reason).length, 10);
  assert.equal((await pool.query("select * from assignments")).rowCount, 30);
  assert.deepEqual(
    (
      await pool.query("select used from providers order by id limit 4")
    ).rows.map((p) => p.used),
    [10, 7, 7, 6],
  );
  const duplicates = await Promise.allSettled(
    Array.from({ length: 10 }, () => submit({ ...data, service: 2 })),
  );
  assert.equal(duplicates.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(submit(data), { status: 409 });
  await pool.query("UPDATE providers SET used=0 WHERE id=1");
  const pending = results.find((r) => r.reason)!;
  assert.equal((await retry(pending.id)).providers.length, 3);
  await assert.rejects(retry(pending.id), { status: 409 });
  process.env.TEST_ACCESS_KEY = "test";
  process.env.WEBHOOK_SECRET = "test-signing";
  const { createApp } = await import("../src/app.ts");
  const app = createApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => app.once("listening", resolve));
  t.after(() => {
    app.close();
  });
  const address = app.address();
  assert.ok(address && typeof address === "object");
  const api = "http://127.0.0.1:" + address.port + "/api/";
  if (process.env.NEON_INTEGRATION !== "1") {
    await migrate(process.env.DATABASE_URL, true);
    const before = (await pool.query("select count(*) from leads")).rows;
    const response = await fetch(api + "demo/leads", {
      method: "POST",
      body: JSON.stringify(data),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).providers.length, 3);
    assert.equal((await fetch(api + "demo/ops/leads")).status, 200);
    assert.equal((await fetch(api + "demo/session")).status, 404);
    assert.equal((await fetch(api + "ops/leads")).status, 403);
    assert.deepEqual(
      (await pool.query("select count(*) from leads")).rows,
      before,
    );
    assert.equal(
      (
        await pool.query(
          "select * from prowider_demo.notifications where status='simulated'",
        )
      ).rowCount,
      3,
    );
  }
  const sessionUrl = api + "session";
  assert.equal((await fetch(sessionUrl, { method: "POST" })).status, 403);
  const issue = async () =>
    (
      await (
        await fetch(sessionUrl, {
          method: "POST",
          headers: { "x-test-key": "test" },
        })
      ).json()
    ).session;
  const headers = { "x-session-id": await issue() };
  assert.equal((await fetch(api + "test/status", { headers })).status, 200);
  await fetch(sessionUrl, { method: "DELETE", headers });
  assert.equal((await fetch(api + "test/status", { headers })).status, 403);
  headers["x-session-id"] = await issue();
  await pool.query(
    "UPDATE management_sessions SET expires=now()-interval '1 minute'",
  );
  assert.equal((await fetch(api + "test/status", { headers })).status, 403);
  const post = (path: string, data: unknown) =>
    fetch(api + path, {
      method: "POST",
      headers: { "x-test-key": "test" },
      body: JSON.stringify(data),
    });
  assert.equal((await fetch(api + "test/status")).status, 403);
  assert.equal(
    (await post("test/payment", { provider: 1, mode: "invalid" })).status,
    401,
  );
  assert.deepEqual(
    await (await post("test/payment", { provider: 1, mode: "failed" })).json(),
    { duplicate: false, outcome: "failed" },
  );
  assert.equal(
    (await pool.query("select used from providers where id=1")).rows[0].used,
    1,
  );
  const oldest = (
    await pool.query(
      "SELECT id FROM leads WHERE reason IS NOT NULL ORDER BY created,id LIMIT 4",
    )
  ).rows;
  assert.deepEqual(
    await (
      await post("test/payment", { provider: 1, mode: "duplicate" })
    ).json(),
    [{ duplicate: false, outcome: "success" }, { duplicate: true }],
  );
  assert.equal(
    (await pool.query("select used from providers where id=1")).rows[0].used,
    4,
  );
  assert.deepEqual(
    (
      await pool.query(
        "SELECT lead AS id FROM activity WHERE kind='allocation.recovered' AND detail->>'source'='automatic' ORDER BY id",
      )
    ).rows,
    oldest,
  );
  await pool.query("UPDATE providers SET used=0 WHERE id BETWEEN 2 AND 4");
  const generated = await (
    await post("test/generate", { count: 1, service: 3, fail: true })
  ).json();
  assert.deepEqual(generated[0].providers, [1, 4, 2]);
  const failure = (
    await pool.query("select id from notifications where status='failed'")
  ).rows[0];
  assert.equal(
    (await (await post("test/notify", failure)).json()).status,
    "simulated",
  );
  assert.equal((await post("test/notify", failure)).status, 409);
  const dashboard = await (
    await fetch(api + "dashboard?service=3&search=Demo", {
      headers: { "x-test-key": "test" },
    })
  ).json();
  assert.equal(dashboard.length, 8);
  assert.equal(dashboard[0].leads.length, 1);
  assert.equal(dashboard[0].leads[0].name, "Demo");
  const publicRows = await (await fetch(api + "dashboard?service=3")).json();
  const item = publicRows[0].leads[0];
  assert.equal(item.mobile, null);
  assert.equal(item.description, null);
  assert.equal(item.city, null);
  assert.equal(item.name, "Lead #" + item.id);
  const hiddenSearch = await (
    await fetch(api + "dashboard?service=3&search=Demo")
  ).json();
  assert.equal(hiddenSearch[0].leads.length, 0);
  await pool.query("update providers set active=false where id=5");
  const blocked = await (
    await post("leads", { ...data, mobile: "8000000000", service: 2 })
  ).json();
  assert.equal(blocked.reason, "Provider 5 inactive");
  assert.equal(
    (await post("leads", { ...data, mobile: "8000000000", service: 2 })).status,
    409,
  );
  const { deliver } = await import("../src/modules/notifications/index.ts");
  const queued = (
    await pool.query(
      "SELECT id FROM notifications WHERE status='queued' LIMIT 1",
    )
  ).rows[0].id;
  process.env.EMAIL_MODE = "resend";
  process.env.RESEND_API_KEY = "mock-only";
  process.env.EMAIL_FROM = "sender@example.com";
  process.env.NOTIFICATION_TO = "recipient@example.com";
  const keys: string[] = [];
  const mock: typeof fetch = async (_, init) => {
    keys.push(new Headers(init?.headers).get("Idempotency-Key")!);
    return keys.length === 1
      ? new Response(null, { status: 429 })
      : Response.json({ id: "accepted" });
  };
  assert.equal((await deliver(queued, false, mock)).status, "failed");
  const attempts = await Promise.allSettled([
    deliver(queued, false, mock),
    deliver(queued, false, mock),
  ]);
  assert.equal(
    attempts.filter(
      (a) => a.status === "fulfilled" && a.value.status === "sent",
    ).length,
    1,
  );
  assert.ok(keys[0] && keys.length === 2 && keys[0] === keys[1]);
  const synthetic = (
    await pool.query(
      "SELECT id FROM notifications WHERE status='failed' LIMIT 1",
    )
  ).rows[0].id;
  assert.equal((await deliver(synthetic, false, mock)).status, "simulated");
  assert.equal(keys.length, 2);
  const status = await (
    await fetch(api + "test/status", { headers: { "x-test-key": "test" } })
  ).json();
  assert.deepEqual(status.email, {
    mode: "resend",
    configured: true,
    generatedLeads: "simulate",
  });
  assert.ok(
    status.deliveryCounts.some(
      (r: { status: string; count: number }) =>
        r.status === "sent" && r.count === 1,
    ),
  );
  assert.ok(!JSON.stringify(status).includes("recipient@example.com"));
  assert.ok(!JSON.stringify(status).includes("mock-only"));
  const originalFetch = globalThis.fetch;
  const recipients: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith(api)) return originalFetch(url, init);
    if (String(url) !== "https://api.resend.com/emails")
      throw Error("Unexpected request");
    recipients.push(JSON.parse(String(init?.body)).to[0]);
    return Response.json({ id: "mock" });
  };
  try {
    const lead = await (
      await post("leads", { ...data, mobile: "8222222222", service: 3 })
    ).json();
    assert.equal(lead.providers.length, 3);
    assert.deepEqual(recipients, Array(3).fill("recipient@example.com"));
    await post("test/generate", { service: 3, count: 1 });
    assert.equal(recipients.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
  process.env.EMAIL_MODE = "simulate";
  await testOperations(api, blocked.id);
  await checkJobs(api, pool);
});
