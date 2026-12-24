import { access } from "./middleware/session.ts";
import { handleJob, configured } from "./jobs.ts";
import { read, write } from "./modules/operations/index.ts";
import { Csv } from "./modules/operations/reports.ts";
import { limiter } from "./middleware/limit.ts";
import { createServer, type IncomingMessage } from "node:http";
import { randomUUID, randomInt } from "node:crypto";
import { z } from "zod";
import { demo, HttpError, transaction } from "./db/index.ts";
import { submit, retry } from "./modules/allocation/index.ts";
import { dashboard } from "./modules/providers/index.ts";
import { subscribe, webhook, sign } from "./modules/payments/index.ts";
import { deliver, flush, emailStatus } from "./modules/notifications/index.ts";

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new HttpError(413, "Body too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}
async function finish(
  result: Awaited<ReturnType<typeof submit>>,
  fail = false,
) {
  if (!result.reason)
    await flush(result.id, fail).catch(() =>
      console.warn("Notification queued for retry"),
    );
  return result;
}
const id = z.number().int().positive().max(2147483647);
const service = id.max(3);
async function route(req: IncomingMessage, limit: ReturnType<typeof limiter>) {
  if (!req.url?.startsWith("/") || req.url.startsWith("//"))
    throw new HttpError(400, "Invalid path");
  let { pathname, searchParams: q } = new URL("http://localhost" + req.url);
  const preview = demo.getStore() === true;
  if (preview) {
    pathname = pathname.replace(/^\/api\/demo\//, "/api/");
    if (!/^\/api\/(dashboard|leads|ops\/[a-z]+|test\/[a-z]+)$/.test(pathname))
      throw new HttpError(404, "Unknown demo route");
  }
  if (pathname !== "/api/health") limit(req, pathname);
  if (
    req.method === "POST" &&
    req.headers.origin &&
    req.headers.origin !== (process.env.FRONTEND_URL || "http://localhost:3000")
  )
    throw new HttpError(403, "Origin not allowed");
  const key = req.method + " " + pathname;
  if (key === "GET /api/ready") {
    try {
      await transaction((db) =>
        db.query("SELECT id,synthetic FROM leads LIMIT 1"),
      );
    } catch {
      throw new HttpError(503, "Database unavailable");
    }
    return { status: "ready" };
  }
  if (key === "GET /api/health") return { status: "ok" };
  if (!pathname.startsWith("/api/")) throw new HttpError(404, "Not found");
  if (!process.env.DATABASE_URL)
    throw new HttpError(503, "Database not configured");
  if (req.method === "POST" && pathname.startsWith("/api/jobs/"))
    return handleJob(
      pathname.slice(10),
      String(req.headers["upstash-signature"] || ""),
      await body(req),
    );
  if (key === "POST /api/session" || key === "DELETE /api/session")
    return access(req, key);
  if (key === "GET /api/session") return { active: await access(req, key) };
  if (key === "GET /api/dashboard")
    return dashboard(
      z
        .string()
        .max(100)
        .parse(q.get("search") || ""),
      z
        .number()
        .int()
        .min(0)
        .max(3)
        .parse(Number(q.get("service") || 0)),
      id.max(100000).parse(Number(q.get("page") || 1)),
      q.get("overview") === "1",
      preview || (await access(req, key)) === true,
    );
  if (key === "POST /api/leads")
    return finish(await submit(JSON.parse(await body(req)), preview));
  if (key === "POST /api/webhook/payment-success")
    return webhook(await body(req), String(req.headers["x-signature"] || ""));
  if (!preview && !(await access(req, key)))
    throw new HttpError(403, "Test key required");
  if (req.method === "GET" && pathname.startsWith("/api/ops/"))
    return read(pathname.slice(9), q);
  if (key === "GET /api/test/status")
    return transaction(async (db) => ({
      email: preview ? { mode: "simulate" } : emailStatus(),
      schedulerConfigured: !preview && configured(),
      deliveryCounts: (
        await db.query(
          "SELECT status,count(*)::int AS count FROM notifications GROUP BY status ORDER BY status",
        )
      ).rows,
      pending: (
        await db.query(
          "SELECT id,service,reason FROM leads WHERE reason IS NOT NULL ORDER BY id DESC",
        )
      ).rows,
      notifications: (
        await db.query(
          "SELECT * FROM notifications WHERE status IN ('failed','queued') OR (status='sending' AND updated < now()-interval '2 minutes') ORDER BY id DESC",
        )
      ).rows,
      events: (
        await db.query(
          "SELECT * FROM payment_events ORDER BY created DESC LIMIT 50",
        )
      ).rows,
    }));
  const input = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse((await body(req)) || "{}"));
  if (req.method === "POST" && pathname.startsWith("/api/ops/"))
    return write(pathname.slice(9), input);
  switch (key) {
    case "POST /api/subscribe":
      return subscribe(id.max(8).parse(input.provider));
    case "POST /api/test/retry":
      return finish(await retry(id.parse(input.id)));
    case "POST /api/test/notify":
      return deliver(id.parse(input.id));
    case "POST /api/test/generate": {
      const count = z
        .union([z.literal(1), z.literal(10), z.literal(20)])
        .parse(input.count);
      const s = service.parse(input.service);
      const simulateFailure = z.boolean().default(false).parse(input.fail);
      return Promise.allSettled(
        Array.from({ length: count }, async () =>
          finish(
            await submit(
              {
                name: "Demo",
                mobile: "0" + String(randomInt(1e9)).padStart(9, "0"),
                city: "Delhi",
                description: "Test enquiry",
                service: s,
              },
              true,
            ),
            simulateFailure,
          ),
        ),
      ).then((results) =>
        results.map((r) =>
          r.status === "fulfilled" ? r.value : { error: "Submission failed" },
        ),
      );
    }
    case "POST /api/test/payment": {
      const mode = z
        .enum(["success", "failed", "duplicate", "invalid"])
        .parse(input.mode);
      const payment = await subscribe(id.max(8).parse(input.provider));
      const raw = JSON.stringify({
        event: randomUUID(),
        payment: payment.id,
        outcome: mode === "failed" ? "failed" : "success",
      });
      const signature = mode === "invalid" ? "invalid" : sign(raw);
      const result = await webhook(raw, signature);
      return mode === "duplicate"
        ? [result, await webhook(raw, signature)]
        : result;
    }
    default:
      throw new HttpError(404, "Not found");
  }
}
export function createApp() {
  const limit = limiter();
  return createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Access-Control-Allow-Origin",
      process.env.FRONTEND_URL || "http://localhost:3000",
    );
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,X-Test-Key");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    try {
      const result = await demo.run(
        req.url?.startsWith("/api/demo/") === true,
        () => route(req, limit),
      );
      if (result instanceof Csv) {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          "attachment; filename=" + result.filename,
        );
        res.end(result.content);
      } else res.end(JSON.stringify(result));
    } catch (e) {
      if (e instanceof HttpError && e.status === 429)
        res.setHeader("Retry-After", "60");
      const invalid = e instanceof z.ZodError || e instanceof SyntaxError;
      res.statusCode = e instanceof HttpError ? e.status : invalid ? 400 : 500;
      res.end(
        JSON.stringify({
          ...(e instanceof z.ZodError
            ? {
                fields: e.issues.map((i) => ({
                  field: i.path.join(".") || "input",
                  code: i.code,
                })),
              }
            : {}),
          error:
            e instanceof HttpError
              ? e.message
              : invalid
                ? e instanceof SyntaxError
                  ? "Malformed JSON"
                  : "Invalid request"
                : "Server error",
        }),
      );
    }
  });
}
