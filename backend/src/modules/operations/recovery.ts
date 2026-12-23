import { transaction, HttpError } from "../../db/index.ts";
import { retry } from "../allocation/index.ts";
import { flush } from "../notifications/index.ts";

// A blocked lead also blocks younger leads for the same service.
// Re-check under the original allocator locks for every attempt.
export async function recover(provider: number | null) {
  const blocked: number[] = [];
  const recovered: number[] = [];
  while (true) {
    const row = await transaction(
      async (db) =>
        (
          await db.query(
            `SELECT l.id,l.service FROM leads l JOIN eligibility e ON l.service=e.service
 WHERE l.reason IS NOT NULL AND ($1::int IS NULL OR e.provider=$1) AND NOT (l.service=ANY($2::int[]))
 ORDER BY l.created,l.id LIMIT 1`,
            [provider, blocked],
          )
        ).rows[0],
    );
    if (!row) break;
    try {
      const result = await retry(row.id, "automatic");
      if (result.reason) blocked.push(row.service);
      else recovered.push(row.id);
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 409)) throw e;
    }
  }
  return recovered;
}
export async function onCapacity(provider: number) {
  try {
    const ids = await recover(provider);
    await Promise.allSettled(ids.map((id) => flush(id)));
  } catch {
    console.error("Automatic recovery interrupted. Check the pending queue.");
  }
}
