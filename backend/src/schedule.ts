import { Client } from "@upstash/qstash";
import { configured, backendUrl, schedules } from "./jobs.ts";
if (!process.env.QSTASH_TOKEN || !configured())
  throw Error("Set QSTASH_TOKEN and both signing keys in backend/.env");
const url = new URL(backendUrl());
if (url.protocol !== "https:" || url.origin !== backendUrl())
  throw Error("Expected an HTTPS backend origin");
const client = new Client({ token: process.env.QSTASH_TOKEN });
try {
  for (const [name, cron] of Object.entries(schedules)) {
    await client.schedules.create({
      scheduleId: "prowider-" + name,
      destination: url.origin + "/api/jobs/" + name,
      cron,
      body: "{}",
      retries: 2,
    });
    console.log("Configured", name, cron);
  }
} catch {
  console.error(
    "Schedule setup failed. Check the token and region in Upstash.",
  );
  process.exitCode = 1;
}
