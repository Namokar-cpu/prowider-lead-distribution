export async function api(path: string, data?: object, key?: string) {
  const res = await fetch(
    (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api") + path,
    {
      method: data ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "x-test-key": key } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Request failed");
  return result;
}
export type Provider = {
  id: number;
  name: string;
  active: boolean;
  services: number[];
  total: number;
  remaining: number;
  quota: number;
  subscribed: boolean;
  leads: {
    id: number;
    name: string;
    mobile: string;
    city: string;
    description: string;
    service: number;
    received: string;
    matches: string;
  }[];
};
