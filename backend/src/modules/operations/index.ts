import { z } from "zod";
import { transaction, HttpError } from "../../db/index.ts";
import {
  analytics,
  Csv,
  filters,
  positive,
  provider,
  report,
  status,
} from "./reports.ts";
import { onCapacity } from "./recovery.ts";
const assignment = z.object({ lead: positive, provider });
function found(rows: Record<string, any>[]) {
  if (!rows.length) throw new HttpError(404, "Record unavailable");
  return rows[0];
}
export async function read(path: string, q: URLSearchParams) {
  const f = filters.parse(Object.fromEntries(q));
  const offset = (f.page - 1) * 25;
  return transaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    const pair = [f.lead ?? null, f.provider ?? null];
    switch (path) {
      case "analytics":
        return analytics(db);
      case "providers":
        return (
          await db.query(`SELECT p.id,p.name,p.active,p.phone,p.email,p.subscribed,p.period,
 CASE WHEN period<date_trunc('month',current_date) THEN 0 ELSE used END AS used,10 AS quota,
 (SELECT max(created) FROM payments WHERE provider=p.id AND status='success') AS last_renewal
 FROM providers p ORDER BY p.id`)
        ).rows;
      case "leads":
        return (await report(db, { ...f, report: "leads" })).rows;
      case "export": {
        if (!f.report || (f.report === "provider" && !f.provider))
          throw new HttpError(
            400,
            "Choose a report and a provider for provider exports",
          );
        const r = await report(db, f, true);
        return new Csv(
          f.report,
          r.fields.map((c) => c.name),
          r.rows,
        );
      }
      case "activity":
      case "decisions": {
        if (path === "decisions" && !f.lead)
          throw new HttpError(400, "Lead required");
        return (
          await db.query(
            `SELECT * FROM activity WHERE ($1::int IS NULL OR lead=$1) AND ($2::int IS NULL OR provider=$2)
 AND ($3::text IS NULL OR kind=$3) AND ($4::boolean=false OR kind LIKE 'allocation.%') ORDER BY id DESC LIMIT 25 OFFSET $5`,
            [...pair, f.kind ?? null, path === "decisions", offset],
          )
        ).rows;
      }
      case "alerts": {
        const unread = (
          await db.query(
            "SELECT count(*)::int AS n FROM alerts WHERE read_at IS NULL AND ($1::int IS NULL OR provider=$1)",
            [f.provider],
          )
        ).rows[0].n;
        const items = (
          await db.query(
            `SELECT a.id,a.provider,a.read_at,e.created,e.kind,e.lead,e.detail FROM alerts a JOIN activity e ON a.event=e.id
 WHERE ($1::int IS NULL OR a.provider=$1) ORDER BY a.id DESC LIMIT 25 OFFSET $2`,
            [f.provider, offset],
          )
        ).rows;
        return { unread, items };
      }
      case "interactions": {
        const condition = {
          today: "completed IS NULL AND due::date=current_date",
          overdue: "completed IS NULL AND due<now()",
          upcoming: "completed IS NULL AND due>=now()",
          open: "completed IS NULL AND due IS NOT NULL",
          completed: "completed IS NOT NULL",
        };
        return (
          await db.query(
            `SELECT * FROM interactions WHERE ($1::int IS NULL OR lead=$1) AND ($2::int IS NULL OR provider=$2)
 AND ${f.due ? condition[f.due] : "true"} ORDER BY due ASC NULLS LAST,id DESC LIMIT 25 OFFSET $3`,
            [...pair, offset],
          )
        ).rows;
      }
      default:
        throw new HttpError(404, "Not found");
    }
  });
}

export async function write(path: string, input: unknown) {
  if (path === "provider") {
    const v = z
      .object({
        provider,
        name: z.string().trim().min(1).max(100).optional(),
        phone: z
          .string()
          .regex(/^\+?\d{7,15}$/)
          .nullable()
          .optional(),
        email: z.email().nullable().optional(),
        active: z.boolean().optional(),
      })
      .strict()
      .refine((x) => Object.keys(x).length > 1)
      .parse(input);
    const result = await transaction(async (db) => {
      const old = found(
        (
          await db.query(
            "SELECT * FROM providers WHERE id=$1 FOR NO KEY UPDATE",
            [v.provider],
          )
        ).rows,
      );
      const data = { ...old, ...v };
      const updated = await db.query(
        "UPDATE providers SET name=$2,email=$3,phone=$4,active=$5 WHERE id=$1 RETURNING id,name,email,phone,active",
        [v.provider, data.name, data.email, data.phone, data.active],
      );
      return { value: updated.rows[0], activated: !old.active && data.active };
    });
    if (result.activated) await onCapacity(v.provider);
    return result.value;
  }
  return transaction(async (db) => {
    switch (path) {
      case "status": {
        const v = assignment.extend({ status }).strict().parse(input);
        return found(
          (
            await db.query(
              "UPDATE assignments SET status=$3,updated=now() WHERE lead=$1 AND provider=$2 RETURNING *",
              [v.lead, v.provider, v.status],
            )
          ).rows,
        );
      }
      case "note": {
        const v = assignment
          .extend({
            note: z.string().trim().min(1).max(2000),
            due: z.iso.datetime({ offset: true }).optional(),
          })
          .strict()
          .parse(input);
        return found(
          (
            await db.query(
              "INSERT INTO interactions(lead,provider,note,due) SELECT lead,provider,$3,$4 FROM assignments WHERE lead=$1 AND provider=$2 RETURNING *",
              [v.lead, v.provider, v.note, v.due],
            )
          ).rows,
        );
      }
      case "complete":
      case "read": {
        const { id } = z.object({ id: positive }).strict().parse(input);
        return found(
          (
            await db.query(
              path === "read"
                ? "UPDATE alerts SET read_at=coalesce(read_at,now()) WHERE id=$1 RETURNING *"
                : "UPDATE interactions SET completed=now() WHERE id=$1 AND due IS NOT NULL AND completed IS NULL RETURNING *",
              [id],
            )
          ).rows,
        );
      }
      default:
        throw new HttpError(404, "Not found");
    }
  });
}
