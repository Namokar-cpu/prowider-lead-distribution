import { z } from "zod";
import type { DB } from "../../db/index.ts";
export const status = z.enum([
  "new",
  "contacted",
  "interested",
  "follow-up",
  "converted",
  "lost",
]);
export const positive = z.number().int().min(1).max(2147483647);
export const provider = positive.max(8);
export const filters = z
  .object({
    lead: z.coerce.number().pipe(positive).optional(),
    provider: z.coerce.number().pipe(provider).optional(),
    service: z.coerce.number().pipe(positive.max(3)).optional(),
    status: status.optional(),
    city: z.string().trim().max(100).optional(),
    search: z.string().trim().max(100).optional(),
    allocation: z.enum(["pending", "assigned"]).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    sort: z.enum(["oldest", "newest"]).default("newest"),
    page: z.coerce.number().pipe(positive.max(100000)).default(1),
    kind: z.string().max(60).optional(),
    due: z
      .enum(["today", "overdue", "upcoming", "completed", "open"])
      .optional(),
    report: z
      .enum([
        "leads",
        "provider",
        "monthly",
        "payments",
        "pending",
        "performance",
      ])
      .optional(),
  })
  .strict()
  .refine((v) => !v.from || !v.to || v.from <= v.to);
export type Filters = z.infer<typeof filters>;

const performance = `SELECT p.id,p.name,p.active,p.subscribed,
 10-CASE WHEN period<date_trunc('month',current_date) THEN 0 ELSE used END AS remaining,
 count(a.lead)::int AS assignments,count(*) FILTER(WHERE a.status='converted')::int AS converted,
 coalesce(round(100.0*count(*) FILTER(WHERE a.status='converted')/nullif(count(a.lead),0),2),0) AS conversion_pct
 FROM providers p LEFT JOIN assignments a ON a.provider=p.id GROUP BY p.id ORDER BY p.id`;

export async function analytics(db: DB) {
  const rows = async (sql: string) => (await db.query(sql)).rows;
  const overview = (
    await rows(`SELECT count(*)::int AS total,count(reason)::int AS pending,(count(*)-count(reason))::int AS assigned,
 coalesce(round(100.0*count(reason)/nullif(count(*),0),2),0) AS pending_pct,
 count(*) FILTER (WHERE created>=current_date)::int AS today,
 count(*) FILTER (WHERE created>=date_trunc('week',now()))::int AS week,
 count(*) FILTER (WHERE created>=date_trunc('month',now()))::int AS month FROM leads`)
  )[0];
  const providers = await rows(performance);
  const quota = providers.length * 10;
  const used = providers.reduce((n, p) => n + 10 - p.remaining, 0);
  const trend = (unit: "day" | "month") =>
    rows(`SELECT date_trunc('${unit}',created) AS period,count(*)::int AS enquiries,
 count(*) FILTER(WHERE reason IS NULL)::int AS assigned FROM leads GROUP BY 1 ORDER BY 1`);
  const services = await rows(
    `SELECT s.id,s.name,count(l.id)::int AS total,count(l.reason)::int AS pending FROM services s LEFT JOIN leads l ON s.id=l.service GROUP BY s.id ORDER BY s.id`,
  );
  const cities =
    await rows(`WITH city_leads AS (SELECT lower(trim(l.city)) city,l.service,date_trunc('month',l.created) AS month,
 EXISTS(SELECT 1 FROM assignments a WHERE a.lead=l.id AND a.status='converted') AS won FROM leads l)
 SELECT city,service,month,count(*)::int AS demand,count(*) FILTER(WHERE won)::int AS converted,
 round(100.0*avg(won::int),2) AS conversion_pct FROM city_leads
 GROUP BY GROUPING SETS ((city),(city,service),(city,month)) ORDER BY demand DESC,city,service,month`);
  const rotation =
    await rows(`WITH counts AS (SELECT e.service,e.provider,count(a.lead)::int AS received FROM eligibility e
 LEFT JOIN leads l ON l.service=e.service LEFT JOIN assignments a ON a.lead=l.id AND a.provider=e.provider
 WHERE NOT e.mandatory GROUP BY e.service,e.provider)
 SELECT *,max(received) OVER(PARTITION BY service)-min(received) OVER(PARTITION BY service) AS spread FROM counts ORDER BY service,provider`);
  return {
    overview,
    providers,
    quota: {
      used,
      total: quota,
      utilization: quota ? (100 * used) / quota : 0,
    },
    services,
    cities,
    rotation,
    daily: await trend("day"),
    monthly: await trend("month"),
  };
}

export async function report(db: DB, f: Filters, download = false) {
  const params: unknown[] = [];
  const where: string[] = [];
  const add = (sql: string, v: unknown) => {
    if (v !== undefined) {
      params.push(v);
      where.push(sql.replaceAll("?", "$" + params.length));
    }
  };
  const mode = f.report || "leads";
  if (mode === "performance") return db.query(performance);
  if (mode === "payments") {
    add("p.provider=?", f.provider);
    add("p.created>=?::date", f.from);
    add("p.created<?::date+1", f.to);
    return db.query(
      "SELECT p.id,p.provider,p.status,p.created,e.id AS event,e.outcome,e.created AS received FROM payments p LEFT JOIN payment_events e ON e.payment=p.id WHERE " +
        (where.join(" AND ") || "true") +
        " ORDER BY p.created DESC",
      params,
    );
  }
  add("l.id=?", f.lead);
  add("l.service=?", f.service);
  add("a.provider=?", f.provider);
  add("a.status=?", f.status);
  add("lower(l.city)=lower(?)", f.city);
  add(
    "strpos(lower(concat_ws(' ',l.id,l.name,l.mobile,l.city,l.description)),lower(?))>0",
    f.search,
  );
  add("l.created>=?::date", f.from);
  add("l.created<?::date+1", f.to);
  const allocation = mode === "pending" ? "pending" : f.allocation;
  if (allocation)
    where.push(
      allocation === "pending" ? "l.reason IS NOT NULL" : "l.reason IS NULL",
    );
  const join =
    " FROM leads l LEFT JOIN assignments a ON l.id=a.lead WHERE " +
    (where.join(" AND ") || "true");
  if (mode === "monthly")
    return db.query(
      "SELECT date_trunc('month',a.received) AS month,a.provider,l.service,count(*) AS assignments" +
        join +
        " AND a.lead IS NOT NULL GROUP BY 1,2,3 ORDER BY 1 DESC,2,3",
      params,
    );
  const dir = f.sort === "oldest" ? "ASC" : "DESC";
  const detail = mode === "provider";
  const columns = !download
    ? "coalesce(jsonb_agg(jsonb_build_object('provider',a.provider,'status',a.status,'received',a.received,'updated',a.updated) ORDER BY a.provider) FILTER(WHERE a.provider IS NOT NULL),'[]'::jsonb) AS assignments"
    : detail
      ? "a.provider,a.status,a.received,a.updated"
      : "string_agg(a.provider::text||':'||a.status, ', ' ORDER BY a.provider) AS assignments";
  return db.query(
    `SELECT l.id,l.name,l.mobile,l.city,l.description,l.service,l.created,l.synthetic,l.reason,${columns}
 ${download ? "" : ",count(*) OVER() AS matches"} ${join} ${detail ? "" : "GROUP BY l.id"} ORDER BY l.created ${dir},l.id ${dir}
 ${download ? "" : "LIMIT 25 OFFSET " + (f.page - 1) * 25}`,
    params,
  );
}
export class Csv {
  filename: string;
  content: string;
  constructor(name: string, fields: string[], rows: Record<string, unknown>[]) {
    this.filename = name + ".csv";
    const cell = (value: unknown) => {
      let v = value instanceof Date ? value.toISOString() : String(value ?? "");
      if (/^[\s\u0000-\u001f]*[=+@-]/.test(v)) v = "'" + v;
      return '"' + v.replaceAll('"', '""') + '"';
    };
    this.content =
      [
        fields.map(cell).join(","),
        ...rows.map((row) => fields.map((k) => cell(row[k])).join(",")),
      ].join("\r\n") + "\r\n";
  }
}
