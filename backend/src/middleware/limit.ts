import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { HttpError } from "../db/index.ts";

export function limiter() {
  const buckets = new Map<string, number>();
  let expires = Date.now() + 60000;
  return (req: IncomingMessage, path: string) => {
    const now = Date.now();
    if (now >= expires) {
      buckets.clear();
      expires = now + 60000;
    }
    const forwarded = req.headers["x-forwarded-for"]
      ?.toString()
      .split(",")
      .at(-1)
      ?.trim();
    const ip =
      process.env.TRUST_PROXY === "1" && forwarded && isIP(forwarded)
        ? forwarded
        : req.socket.remoteAddress;
    const group =
      path === "/api/leads"
        ? "leads"
        : path === "/api/test/generate"
          ? "generate"
          : req.method === "GET"
            ? "read"
            : "write";
    const limit = { leads: 30, generate: 6, read: 240, write: 90 }[group];
    const key = group + ":" + ip;
    const count = buckets.get(key) ?? 0;
    if (count >= limit || (!count && buckets.size >= 20000))
      throw new HttpError(429, "Too many requests. Try again in a minute.");
    buckets.set(key, count + 1);
  };
}
