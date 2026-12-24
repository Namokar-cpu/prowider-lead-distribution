import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
const databaseDir = resolve(".local-postgres");
if (!process.env.TEST_ACCESS_KEY)
  throw Error("Set TEST_ACCESS_KEY for the local demo");
const password = createHash("sha256")
  .update("local-db:" + process.env.TEST_ACCESS_KEY)
  .digest("hex");
const port = 55438;
const db = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password,
  port,
  persistent: true,
  autoRehydrateSymlinks: true,
  onLog: () => {},
});
if (!existsSync(resolve(databaseDir, "PG_VERSION"))) await db.initialise();
await db.start();
process.env.DATABASE_URL =
  "postgres://postgres:" + password + "@127.0.0.1:" + port + "/postgres";
try {
  const { migrate, pool } = await import("./db/index.ts");
  await migrate(process.env.DATABASE_URL);
  await migrate(process.env.DATABASE_URL, true);
  const { createApp } = await import("./app.ts");
  const server = createApp().listen(
    Number(process.env.PORT || 4000),
    "127.0.0.1",
    () => console.log("Local PostgreSQL demo ready"),
  );
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    for (const s of ["SIGINT", "SIGTERM"] as const)
      process.once(s, () => server.close(() => done()));
  });
  await pool.end();
} finally {
  await db.stop();
}
