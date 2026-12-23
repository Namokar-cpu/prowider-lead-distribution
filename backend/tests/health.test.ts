import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.ts";

test("health responds and unknown routes return 404", async (t) => {
  const server = createApp().listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const base = `http://127.0.0.1:${addr.port}`;
  const result = await fetch(base + "/api/health");
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { status: "ok" });
  assert.equal((await fetch(base + "/missing")).status, 404);
});
