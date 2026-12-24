import { randomBytes, createHmac } from "node:crypto";
import { pool, HttpError } from "../db/index.ts";
import { matches } from "../modules/payments/index.ts";
import type { IncomingMessage } from "node:http";

function digest(id: string) {
  return createHmac("sha256", process.env.TEST_ACCESS_KEY!)
    .update("management:" + id)
    .digest("hex");
}
export async function access(req: IncomingMessage, action: string) {
  const secret = process.env.TEST_ACCESS_KEY;
  const id = String(req.headers["x-session-id"] || "");
  const validId = !!secret && /^[a-f0-9]{64}$/.test(id);
  if (action === "POST /api/session") {
    if (!secret || !matches(secret, String(req.headers["x-test-key"] || "")))
      throw new HttpError(403, "Invalid key");
    const session = randomBytes(32).toString("hex");
    await pool.query("DELETE FROM management_sessions WHERE expires<=now()");
    await pool.query(
      "INSERT INTO management_sessions VALUES($1,now()+interval '7 days')",
      [digest(session)],
    );
    return { session };
  }
  if (action === "DELETE /api/session") {
    if (validId)
      await pool.query("DELETE FROM management_sessions WHERE digest=$1", [
        digest(id),
      ]);
    return { active: false };
  }
  if (secret && matches(secret, String(req.headers["x-test-key"] || "")))
    return true;
  return (
    validId &&
    !!(
      await pool.query(
        "SELECT 1 FROM management_sessions WHERE digest=$1 AND expires>now()",
        [digest(id)],
      )
    ).rowCount
  );
}
