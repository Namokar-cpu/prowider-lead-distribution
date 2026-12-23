import assert from "node:assert/strict";
export async function testOperations(api: string, lead: number) {
  const call = async (path: string, data?: object) =>
    fetch(api + "ops/" + path, {
      method: data ? "POST" : "GET",
      headers: { "x-test-key": "test" },
      body: data ? JSON.stringify(data) : undefined,
    });
  const json = async (path: string, data?: object) => {
    const r = await call(path, data);
    assert.equal(r.status, 200, path);
    return r.json();
  };
  assert.equal((await fetch(api + "ops/analytics")).status, 403);
  assert.equal((await fetch(api + "ops/export?report=leads")).status, 403);
  const pair = { lead, provider: 5 };
  const update = await json("provider", {
    provider: 5,
    name: "Updated",
    phone: "1234567890",
    email: "test@example.com",
    active: true,
  });
  assert.equal(update.name, "Updated");
  const decisions = await json("decisions?lead=" + lead);
  assert.equal(decisions[0].kind, "allocation.recovered");
  assert.equal(decisions[0].detail.source, "automatic");
  assert.equal(decisions[1].detail.candidates[0].explanation, "inactive");
  assert.equal(
    (await call("status", { ...pair, status: "unknown" })).status,
    400,
  );
  assert.equal(
    (await call("status", { lead, provider: 1, status: "lost" })).status,
    404,
  );
  await json("status", { ...pair, status: "converted" });
  const results = await json(
    "leads?city=Delhi&status=converted&provider=5&allocation=assigned&service=2&search=8000000000",
  );
  assert.equal(results[0].id, lead);
  assert.equal(results[0].assignments[0].status, "converted");
  assert.equal((await json("leads?status=converted&provider=6")).length, 0);
  assert.equal(
    (await json("activity?kind=status.changed&lead=" + lead))[0].detail.from,
    "new",
  );
  const note = await json("note", {
    ...pair,
    note: "Call",
    due: "2020-01-01T00:00:00Z",
  });
  assert.equal((await json("interactions?due=overdue"))[0].id, note.id);
  await json("complete", { id: note.id });
  assert.equal((await json("interactions?due=overdue")).length, 0);
  const alerts = await json("alerts?provider=5");
  await json("read", { id: alerts.items[0].id });
  assert.equal((await json("alerts?provider=5")).unread, alerts.unread - 1);
  const stats = await json("analytics");
  assert.equal(stats.providers[4].converted, 1);
  assert.equal(
    stats.overview.total,
    stats.overview.pending + stats.overview.assigned,
  );
  assert.equal(stats.services.length, 3);
  assert.equal(stats.rotation.length, 12);
  assert.ok(
    stats.cities.some((r: any) => r.converted === 1 && r.city === "delhi"),
  );
  assert.equal((await json("providers"))[4].email, "test@example.com");
  for (const report of [
    "leads",
    "pending",
    "payments",
    "provider&provider=5",
    "monthly",
    "performance",
  ]) {
    const r = await call("export?report=" + report);
    assert.equal(r.status, 200, report);
    assert.match(r.headers.get("content-type")!, /text\/csv/);
    assert.ok((await r.text()).includes(","));
  }
}
