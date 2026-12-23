import { createHash, createHmac, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import type pg from "pg";

export async function checkJobs(api: string, pool: pg.Pool) {
  process.env.EMAIL_MODE = "simulate";
  process.env.BACKEND_URL = "https://demo.example.com";
  const key = randomBytes(32).toString("hex");
  process.env.QSTASH_CURRENT_SIGNING_KEY = key;
  process.env.QSTASH_NEXT_SIGNING_KEY = randomBytes(32).toString("hex");
  const encode = (val: object) =>
    Buffer.from(JSON.stringify(val)).toString("base64url");
  function sign(name: string, k = key) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: "Upstash",
      sub: process.env.BACKEND_URL + "/api/jobs/" + name,
      exp: now + 300,
      nbf: now - 5,
      iat: now,
      jti: randomBytes(10).toString("hex"),
      body: createHash("sha256").update("{}").digest("base64url"),
    };
    const parts = encode({ alg: "HS256", typ: "JWT" }) + "." + encode(claims);
    return (
      parts + "." + createHmac("sha256", k).update(parts).digest("base64url")
    );
  }
  const post = (name: string, sig = sign(name), body = "{}") =>
    fetch(api + "jobs/" + name, {
      method: "POST",
      headers: { "upstash-signature": sig },
      body,
    });
  assert.equal((await post("quotas", "bad")).status, 401);
  assert.equal((await post("quotas", sign("pending"))).status, 401);
  assert.equal(
    (await post("quotas", sign("quotas"), '{"changed":true}')).status,
    401,
  );
  await pool.query(
    "UPDATE providers SET period=current_date-interval '2 months',used=10 WHERE id=5",
  );
  assert.deepEqual(
    await (
      await post("quotas", sign("quotas", process.env.QSTASH_NEXT_SIGNING_KEY))
    ).json(),
    { reset: 1 },
  );
  assert.deepEqual(await (await post("quotas")).json(), { reset: 0 });
  await pool.query(
    "INSERT INTO interactions(lead,provider,note,due) SELECT lead,provider,'Due',now()-interval '1 minute' FROM assignments LIMIT 1",
  );
  const counts = await Promise.all(
    [1, 2].map(async () => (await (await post("followups")).json()).reminders),
  );
  assert.deepEqual(counts.sort(), [0, 1]);
  await pool.query(
    "UPDATE notifications SET status='failed',attempts=1,updated=now()-interval '20 minutes' WHERE id=(SELECT min(id) FROM notifications)",
  );
  assert.deepEqual(await (await post("retries")).json(), { processed: 1 });
  assert.deepEqual(await (await post("retries")).json(), { processed: 0 });
  assert.ok((await (await post("pending")).json()).recovered > 0);
}
