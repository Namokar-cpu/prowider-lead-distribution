import { transaction } from "../../db/index.ts";
export function dashboard(
  search: string,
  service: number,
  page: number,
  overview = false,
  privateView = false,
) {
  return transaction(async (db) => {
    await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const providers = (
      await db.query(`SELECT p.id,name,active,subscribed,10 AS quota,
  10-CASE WHEN period<date_trunc('month',current_date) THEN 0 ELSE used END AS remaining,
  ARRAY(SELECT service FROM eligibility WHERE provider=p.id ORDER BY service) AS services,
  (SELECT count(*)::int FROM assignments WHERE provider=p.id) AS total
  FROM providers p ORDER BY p.id`)
    ).rows;
    const leads = (
      await db.query(
        `WITH ranked AS (
 SELECT a.provider,l.id,l.service,l.created,l.synthetic,
 CASE WHEN $5 THEN l.name ELSE 'Lead #'||l.id END AS name,
 CASE WHEN $5 THEN l.mobile END AS mobile,
 CASE WHEN $5 THEN l.city END AS city,
 CASE WHEN $5 THEN l.description END AS description,a.received,a.status,a.updated,row_number() OVER(PARTITION BY provider ORDER BY received DESC,l.id DESC) AS position,
 count(*) OVER(PARTITION BY provider) AS matches
 FROM assignments a JOIN leads l ON a.lead=l.id WHERE ($1::int=0 OR service=$1)
 AND concat_ws(' ', 'Lead #'||l.id, CASE WHEN $5 THEN concat_ws(' ',name,mobile,city,description) END) ILIKE '%'||$2||'%')
 SELECT * FROM ranked WHERE position BETWEEN $3::int AND $4::int ORDER BY position`,
        [service, search, (page - 1) * 10 + 1, page * 10, privateView],
      )
    ).rows;
    const result = providers.map((p) => ({
      ...p,
      leads: leads.filter((l) => l.provider === p.id),
    }));
    if (!overview) return result;
    const counts = (
      await db.query(`SELECT count(*)::int total,count(reason)::int pending,(count(*)-count(reason))::int assigned,
 count(*) FILTER (WHERE EXISTS (SELECT 1 FROM assignments a WHERE a.lead=l.id AND a.status='converted'))::int converted FROM leads l`)
    ).rows[0];
    return { providers: result, counts };
  });
}
