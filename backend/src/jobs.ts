import { Receiver } from "@upstash/qstash";
import { transaction, HttpError } from "./db/index.ts";
import { deliver, flush } from "./modules/notifications/index.ts";
import { recover } from "./modules/operations/recovery.ts";

export const schedules = {
  retries: "*/15 * * * *",
  pending: "5,35 * * * *",
  followups: "10 * * * *",
  quotas: "1 0 * * *",
};
export function backendUrl() {
  return (
    process.env.BACKEND_URL || "https://prowider-api.onrender.com"
  ).replace(/\/$/, "");
}
export function configured() {
  return Boolean(
    process.env.QSTASH_CURRENT_SIGNING_KEY &&
    process.env.QSTASH_NEXT_SIGNING_KEY,
  );
}
export async function handleJob(name: string, signature: string, body: string) {
  if (!Object.hasOwn(schedules, name)) throw new HttpError(404, "Unknown job");
  if (!configured()) throw new HttpError(503, "Scheduling not configured");
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY!,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY!,
  });
  const valid =
    signature &&
    (await receiver
      .verify({ signature, body, url: backendUrl() + "/api/jobs/" + name })
      .catch(() => false));
  if (!valid) throw new HttpError(401, "Invalid job signature");
  return runJob(name as keyof typeof schedules);
}
export async function runJob(name: keyof typeof schedules) {
  if (name === "pending") {
    const ids = await recover(null);
    await Promise.all(ids.map((id) => flush(id)));
    return { recovered: ids.length };
  }
  if (name === "retries") {
    const jobs = await transaction(
      async (db) =>
        (
          await db.query(`SELECT id,attempts FROM notifications
 WHERE attempts<5 AND ((status='queued' AND updated<now()-interval '2 minutes')
 OR (status='sending' AND updated<now()-interval '2 minutes')
 OR (status='failed' AND updated<=now()-interval '15 minutes'*power(2,greatest(0,attempts-1))))
 ORDER BY updated,id LIMIT 15`)
        ).rows,
    );
    let processed = 0;
    for (const job of jobs) {
      try {
        await deliver(job.id, false, fetch, job.attempts);
        processed++;
      } catch (e) {
        if (!(e instanceof HttpError && e.status === 409)) throw e;
      }
    }
    return { processed };
  }
  return transaction(async (db) => {
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    if (name === "quotas") {
      const result =
        await db.query(`UPDATE providers SET used=0,period=date_trunc('month',current_date)
 WHERE period<date_trunc('month',current_date)`);
      return { reset: result.rowCount };
    }
    await db.query("SELECT pg_advisory_xact_lock(904221)");
    const due =
      await db.query(`SELECT record_event('followup.due',i.lead,i.provider,jsonb_build_object('id',i.id,'due',i.due),true)
 FROM interactions i WHERE i.completed IS NULL AND i.due<=now()
 AND NOT EXISTS(SELECT 1 FROM activity a WHERE a.kind='followup.due' AND a.lead=i.lead AND a.detail->>'id'=i.id::text)
 ORDER BY i.due LIMIT 100 FOR UPDATE OF i`);
    return { reminders: due.rowCount };
  });
}
