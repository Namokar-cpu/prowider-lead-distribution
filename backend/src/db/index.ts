import { AsyncLocalStorage } from "node:async_hooks";
export const demo = new AsyncLocalStorage<boolean>();
import pg from "pg";
import { readFile } from "node:fs/promises";
export type DB = pg.PoolClient;
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 30000,
});
export async function migrate(
  url = process.env.DIRECT_URL || process.env.DATABASE_URL,
  publicDemo = false,
) {
  if (!url) throw Error("Set DIRECT_URL or DATABASE_URL in backend/.env");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (publicDemo) {
      await client.query("CREATE SCHEMA IF NOT EXISTS prowider_demo");
      await client.query("SET search_path TO prowider_demo");
    }
    await client.query(
      await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
    );
    await client.query(
      await readFile(new URL("./operations.sql", import.meta.url), "utf8"),
    );
  } finally {
    await client.end();
  }
}
if (import.meta.main) {
  await migrate();
  await migrate(undefined, true);
}
export async function transaction<T>(fn: (db: DB) => Promise<T>) {
  if (!process.env.DATABASE_URL) throw new Error("Database not configured");
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (demo.getStore())
      await db.query("SET LOCAL search_path TO prowider_demo");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
