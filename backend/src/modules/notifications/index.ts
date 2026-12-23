import { transaction, HttpError } from "../../db/index.ts";
import { z } from "zod";

function recipient(provider: number) {
  return (
    process.env["PROVIDER_" + provider + "_EMAIL"] ||
    process.env.NOTIFICATION_TO
  );
}
export function emailStatus() {
  const mode = process.env.EMAIL_MODE || "simulate";
  const configured =
    Boolean(process.env.RESEND_API_KEY) &&
    z.email().safeParse(process.env.EMAIL_FROM).success &&
    Array.from({ length: 8 }, (_, i) => i + 1).every(
      (i) => z.email().safeParse(recipient(i)).success,
    );
  return { mode, configured, generatedLeads: "simulate" };
}
export async function deliver(
  id: number,
  fail = false,
  send: typeof fetch = fetch,
  expectedAttempts?: number,
) {
  // Claim once, then release the database connection before calling Resend.
  const job = await transaction(async (db) => {
    const result = await db.query(
      `UPDATE notifications n SET attempts=n.attempts+1,status='sending',updated=now()
 FROM leads l WHERE l.id=n.lead AND n.id=$1 AND ($2::int IS NULL OR n.attempts=$2) AND (n.status IN ('queued','failed') OR
 (n.status='sending' AND n.updated < now()-interval '2 minutes'))
 RETURNING n.*,l.service,l.created,l.synthetic,(SELECT email FROM providers WHERE id=n.provider) AS destination`,
      [id, expectedAttempts],
    );
    if (!result.rowCount) throw new HttpError(409, "Notification unavailable");
    return result.rows[0];
  });
  let status = "simulated",
    error: string | null = null;
  if (fail) error = "Simulated delivery failure";
  else if (process.env.EMAIL_MODE === "resend" && !job.synthetic) {
    const to = job.destination || recipient(job.provider);
    const from = process.env.EMAIL_FROM;
    if (
      !process.env.RESEND_API_KEY ||
      !z.email().safeParse(to).success ||
      !z.email().safeParse(from).success
    )
      error = "Missing or invalid email configuration";
    else
      try {
        const response = await send("https://api.resend.com/emails", {
          method: "POST",
          signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: "Bearer " + process.env.RESEND_API_KEY,
            "Content-Type": "application/json",
            "Idempotency-Key":
              "prowider/" + job.created.getTime() + "/" + job.id,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject: "New enquiry for Provider " + job.provider,
            text:
              "Enquiry #" +
              job.lead +
              " for Service " +
              job.service +
              " is available in your Prowider dashboard.",
          }),
        });
        if (response.ok && (await response.json()).id) status = "sent";
        else error = "Resend HTTP " + response.status;
      } catch {
        error = "Email service unavailable";
      }
  }
  return transaction(
    async (db) =>
      (
        await db.query(
          `UPDATE notifications SET status=$2,error=$3,updated=now()
 WHERE id=$1 AND attempts=$4 RETURNING *`,
          [id, error ? "failed" : status, error, job.attempts],
        )
      ).rows[0],
  );
}
export async function flush(lead: number, fail = false) {
  const ids = await transaction(
    async (db) =>
      (
        await db.query(
          `WITH simulated AS (
 UPDATE notifications n SET attempts=attempts+1,updated=now(),status=$2,error=$3
 FROM leads l WHERE l.id=n.lead AND n.lead=$1 AND n.status='queued' AND ($4 OR l.synthetic) RETURNING n.id)
 SELECT id FROM notifications WHERE lead=$1 AND status='queued' EXCEPT SELECT id FROM simulated`,
          [
            lead,
            fail ? "failed" : "simulated",
            fail ? "Simulated delivery failure" : null,
            fail || process.env.EMAIL_MODE !== "resend",
          ],
        )
      ).rows,
  );
  await Promise.allSettled(ids.map((row) => deliver(row.id)));
}
