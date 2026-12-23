import { transaction, HttpError, type DB } from "../../db/index.ts";
import { z } from "zod";
const field = z.string().trim().min(1).max(100);
const enquiry = z.object({
  name: field,
  city: field,
  description: field.max(2000),
  mobile: z
    .string()
    .trim()
    .transform((v) => v.replace(/[ ()-]/g, "").replace(/^\+91/, ""))
    .pipe(z.string().regex(/^\d{10}$/)),
  service: z.number().int().min(1).max(3),
});
export function submit(input: unknown, synthetic = false) {
  const { name, mobile, city, description, service } = enquiry.parse(input);
  return transaction(async (db) => {
    const { rows } = await db.query(
      "INSERT INTO leads(name,mobile,city,description,service,synthetic) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",
      [name, mobile, city, description, service, synthetic],
    );
    if (!rows.length)
      throw new HttpError(409, "Mobile already registered for this service");
    return allocate(db, rows[0].id, service);
  });
}
export function retry(id: number) {
  return transaction(async (db) => {
    const { rows } = await db.query(
      "SELECT service,reason FROM leads WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!rows[0]?.reason)
      throw new HttpError(409, "No pending lead with this ID");
    return allocate(db, id, rows[0].service);
  });
}
async function allocate(db: DB, id: number, service: number) {
  // Serialize each rotation and lock shared providers in the same order across services.
  const cursor = (
    await db.query(
      "SELECT cursor_id FROM services WHERE id=$1 FOR NO KEY UPDATE",
      [service],
    )
  ).rows[0].cursor_id;
  const { rows } = await db.query(
    `SELECT p.id,active,mandatory,
   CASE WHEN period<date_trunc('month',current_date) THEN 0 ELSE used END AS used
   FROM providers p JOIN eligibility e ON p.id=e.provider WHERE service=$1 ORDER BY p.id FOR UPDATE OF p`,
    [service],
  );
  const fixed = rows.filter((p) => p.mandatory);
  const blocked = fixed.find((p) => !p.active || p.used >= 10);
  const rotating = rows.filter((p) => !p.mandatory && p.active && p.used < 10);
  const next = [
    ...rotating.filter((p) => p.id > cursor),
    ...rotating.filter((p) => p.id <= cursor),
  ].slice(0, 3 - fixed.length);
  const providers: number[] = [...fixed, ...next].map((p) => p.id);
  const reason = blocked
    ? "Provider " +
      blocked.id +
      (blocked.active ? " quota exhausted" : " inactive")
    : providers.length !== 3
      ? "Insufficient eligible providers"
      : null;
  if (reason) {
    await db.query("UPDATE leads SET reason=$2 WHERE id=$1", [id, reason]);
    return { id, reason, providers: [] };
  }
  await db.query(
    `WITH
  resolved AS (UPDATE leads SET reason=NULL WHERE id=$1 AND reason IS NOT NULL),
  charged AS (UPDATE providers SET used=CASE WHEN period<date_trunc('month',current_date) THEN 1 ELSE used+1 END,
      period=date_trunc('month',current_date) WHERE id=ANY($2::int[]) RETURNING id),
  rotated AS (UPDATE services SET cursor_id=$3 WHERE id=$4),
  assigned AS (INSERT INTO assignments(lead,provider) SELECT $1,id FROM charged RETURNING *)
  INSERT INTO notifications(lead,provider) SELECT lead,provider FROM assigned`,
    [id, providers, next.at(-1).id, service],
  );
  return { id, reason, providers };
}
