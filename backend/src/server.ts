import { createApp } from "./app.ts";
import { pool } from "./db/index.ts";
import { config } from "./config/env.ts";
const { host, port } = config();
pool.on("error", () => console.error("Idle database connection lost"));
const server = createApp();
server.requestTimeout = 30000;
server.headersTimeout = 15000;
server.listen(port, host, () =>
  console.log("Backend listening on " + host + ":" + port),
);
function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 25000);
  deadline.unref();
  server.close(async () => {
    await pool.end();
    clearTimeout(deadline);
  });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
