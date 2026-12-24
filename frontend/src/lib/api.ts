export async function api(path: string, data?: object, key?: string) {
  const prefix =
    path === "/session" || key === "active" ? "/bridge" : "/bridge/demo";
  const res = await fetch(prefix + path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(key && path === "/session" ? { "x-test-key": key } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(60000),
  });
  if (res.ok && res.headers.get("content-type")?.includes("text/csv"))
    return res.blob();
  if (res.status === 403 && path !== "/session" && key)
    window.dispatchEvent(new Event("access-ended"));
  const r = await res.json();
  if (!res.ok)
    throw Error(
      res.status === 403
        ? "Check your access key or origin."
        : r.error || "Request failed",
    );
  return r;
}
export type Lead = {
  id: number;
  name: string;
  mobile: string;
  city: string;
  description: string;
  service: number;
  created: string;
  received: string;
  status: string;
  matches: string;
};
export type Provider = {
  id: number;
  name: string;
  active: boolean;
  services: number[];
  remaining: number;
  quota: number;
  total: number;
  subscribed: boolean;
  leads: Lead[];
};
export const stamp = (s: string) =>
  new Date(s).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const statuses = [
  "new",
  "contacted",
  "interested",
  "follow-up",
  "converted",
  "lost",
];
