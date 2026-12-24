import { chromium } from "playwright-core";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const req = createRequire(new URL("../backend/package.json", import.meta.url));
const { default: Postgres } = await import(
  pathToFileURL(req.resolve("embedded-postgres")).href
);
const port = 50000 + Math.floor(Math.random() * 10000),
  password = randomBytes(20).toString("hex");
const db = new Postgres({
  databaseDir: mkdtempSync(join(tmpdir(), "prowider-ui-")),
  port,
  user: "postgres",
  password,
  persistent: false,
  autoRehydrateSymlinks: true,
  onLog: () => {},
});
await db.initialise();
await db.start();
process.env.DATABASE_URL =
  "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
process.env.TEST_ACCESS_KEY = "smoke";
process.env.EMAIL_MODE = "simulate";
const { pool, migrate } = await import("../backend/src/db/index.ts");
let b, app;
try {
  await migrate(process.env.DATABASE_URL);
  const { createApp } = await import("../backend/src/app.ts");
  app = createApp().listen(0, "127.0.0.1");
  await once(app, "listening");
  b = await chromium.launch({ channel: "chrome" });
  const context = await b.newContext({
    viewport: { width: 1366, height: 800 },
  });
  let session = "";
  await context.route("**/bridge/**", async (route) => {
    const url = route.request().url().split("/bridge/")[1];
    const response = await route.fetch({
      headers: { ...route.request().headers(), "x-session-id": session },
      url: "http://127.0.0.1:" + app.address().port + "/api/" + url,
    });
    if (
      url === "session" &&
      route.request().method() !== "GET" &&
      response.ok()
    )
      session = (await response.json()).session || "";
    await route.fulfill({ response });
  });
  const p = await context.newPage();
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => console.log("Browser error", e.message));
  await p.goto("http://localhost:3000/");
  await p.waitForSelector(".node");
  await p.getByRole("button", { name: "Service 1", exact: true }).click();
  assert.equal(await p.locator(".node").count(), 4);
  await p.getByText("All services").click();
  for (let n = 0; n < 8; n++) {
    await p.locator(".node").nth(n).click();
    assert.equal(
      await p.locator(".providerTitle h2").innerText(),
      "Provider " + (n + 1),
    );
  }
  await p.locator(".node").first().click();
  const f = await context.newPage();
  await f.goto("http://localhost:3000/request-service");
  await f.waitForLoadState("networkidle");
  for (const [k, v] of Object.entries({
    name: "Demo lead",
    city: "Delhi",
    mobile: "9012345678",
    description: "Moving house",
  }))
    await f.locator("form [name=" + k + "]").fill(v);
  await f.locator("select").selectOption("1");
  await f.locator("form button").click();
  await f.getByText(/shared with three/).waitFor({ timeout: 9000 });
  await f.close();
  await p.bringToFront();
  await p.locator(".assignment").first().click();
  await p.getByText("Manage lead").click();
  await p.getByPlaceholder("Test access key").fill("smoke");
  await p.getByRole("button", { name: "Unlock", exact: true }).click();
  await p.getByRole("button", { name: "Details" }).click();
  await p.getByLabel("Provider 1 status").selectOption("converted");
  await p.getByText("Changes saved").waitFor();
  await p.getByLabel("Close details").click();
  for (const [title, check] of [
    ["Providers", "Save changes"],
    ["Reports", "Download CSV"],
    ["Distribution", "Pending leads"],
    ["Test tools", "Generate 10"],
    ["Settings", "Lock management tools"],
  ]) {
    await p.locator('nav a[title="' + title + '"]').click();
    await p.getByText(check, { exact: true }).first().waitFor();
    console.log(title, "OK");
  }
  console.log("Browser workflow passed");
} finally {
  await b?.close();
  app?.close();
  await pool.end();
  await db.stop();
}
