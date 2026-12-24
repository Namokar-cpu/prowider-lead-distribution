import { NextRequest, NextResponse } from "next/server";
async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname.slice("/bridge".length);
  if (
    !/^\/(session|(?:demo\/)?(?:dashboard|ready|leads|ops\/[a-z]+|test\/[a-z]+))$/.test(
      path,
    )
  )
    return new Response(null, { status: 404 });
  if (
    request.method !== "GET" &&
    (request.headers.get("sec-fetch-site") === "cross-site" ||
      new URL(request.headers.get("origin") || request.url).host !==
        request.headers.get("host"))
  )
    return Response.json({ error: "Origin denied" }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 16384)
    return Response.json({ error: "Body too large" }, { status: 413 });
  const cookie = "prowider-session";
  if (request.method === "DELETE" && path !== "/session")
    return new Response(null, { status: 405 });
  if (
    path === "/session" &&
    request.method === "GET" &&
    !request.cookies.has(cookie)
  )
    return Response.json(
      { active: false },
      { headers: { "cache-control": "no-store" } },
    );
  const base =
    process.env.NEXT_PUBLIC_API_URL || "https://prowider-api.onrender.com/api";
  try {
    const r = await fetch(base + path + request.nextUrl.search, {
      cache: "no-store",
      redirect: "error",
      method: request.method,
      headers: {
        "content-type": "application/json",
        "x-test-key": request.headers.get("x-test-key") || "",
        "x-session-id": request.cookies.get(cookie)?.value || "",
      },
      body: request.method === "POST" ? await request.text() : undefined,
      signal: AbortSignal.timeout(55000),
    });
    if (path === "/session" && request.method !== "GET" && r.ok) {
      const { session } = await r.json();
      const res = NextResponse.json(
        { active: !!session },
        { headers: { "cache-control": "no-store" } },
      );
      res.cookies.set(cookie, session || "", {
        httpOnly: true,
        sameSite: "strict",
        secure:
          request.nextUrl.protocol === "https:" ||
          request.headers.get("x-forwarded-proto") === "https",
        path: "/bridge",
        maxAge: session ? 604800 : 0,
      });
      return res;
    }
    return new Response(r.body, {
      status: r.status,
      headers: {
        "content-type": r.headers.get("content-type") || "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return Response.json(
      { error: "Backend unavailable. Try again shortly." },
      { status: 503 },
    );
  }
}
export { proxy as GET, proxy as POST, proxy as DELETE };
