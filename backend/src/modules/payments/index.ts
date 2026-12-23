import { onCapacity } from "../operations/recovery.ts";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { transaction, HttpError } from "../../db/index.ts";
export function matches(a: string, b: string) {
  return (
    !!a &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
export function sign(raw: string) {
  if (!process.env.WEBHOOK_SECRET)
    throw new HttpError(503, "Webhook secret missing");
  return createHmac("sha256", process.env.WEBHOOK_SECRET)
    .update(raw)
    .digest("hex");
}
export function subscribe(provider: number) {
  return transaction(
    async (db) =>
      (
        await db.query(
          "INSERT INTO payments(id,provider) VALUES($1,$2) RETURNING *",
          [randomUUID(), provider],
        )
      ).rows[0],
  );
}
export async function webhook(raw: string, signature: string) {
  if (!matches(sign(raw), signature))
    throw new HttpError(401, "Invalid signature");
  const { event, payment, outcome } = z
    .object({
      event: z.uuid(),
      payment: z.uuid(),
      outcome: z.enum(["success", "failed"]),
    })
    .parse(JSON.parse(raw));
  let renewed: number | undefined;
  const result = await transaction(async (db) => {
    const p = (
      await db.query("SELECT * FROM payments WHERE id=$1 FOR UPDATE", [payment])
    ).rows[0];
    if (!p) throw new HttpError(404, "Unknown payment");
    const insert = await db.query(
      "INSERT INTO payment_events VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING",
      [event, payment, outcome],
    );
    if (!insert.rowCount || p.status !== "pending") return { duplicate: true };
    await db.query("UPDATE payments SET status=$1 WHERE id=$2", [
      outcome,
      payment,
    ]);
    if (outcome === "success")
      await db.query(
        "UPDATE providers SET used=0,period=date_trunc('month',current_date),subscribed=true,active=true WHERE id=$1",
        [p.provider],
      );
    if (outcome === "success") renewed = p.provider;
    return { duplicate: false, outcome };
  });
  if (renewed) await onCapacity(renewed);
  return result;
}
