const ports = new Map([
  ["CTR-001", 4200],
  ["CTR-002", 4201],
]);

const loopbackHosts = new Set(["localhost:3000", "127.0.0.1:3000", "[::1]:3000"]);

async function forwardCentreRequest(
  request: Request,
  context: { params: Promise<{ centre: string; segments: string[] }> }
) {
  const host = request.headers.get("host") ?? "";
  const forwardedHost = request.headers.get("x-forwarded-host") ?? host;
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.EXAM_DEMO_SCHEDULE !== "1" ||
    !loopbackHosts.has(host) ||
    forwardedHost !== host ||
    request.headers.has("cf-connecting-ip")
  ) {
    return new Response("Not found", { status: 404 });
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== `http://${host}`) {
    return new Response("Use the local demo origin", { status: 403 });
  }

  const { centre, segments } = await context.params;
  const port = ports.get(centre);
  if (!port) return new Response("Centre not found", { status: 404 });
  const path = segments.join("/");
  if (!/^(?:terminal|operator|terminal\.js|terminal\.css|local\/(?:health|(?:operator|workstation)\/[a-z-]+))$/.test(path)) {
    return new Response("Not found", { status: 404 });
  }

  const headers = new Headers();
  for (const name of ["authorization", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const deviceCookie = request.headers.get("cookie")?.split(";")
    .map((part) => part.trim()).find((part) => part.startsWith("gp-device="));
  if (deviceCookie) headers.set("cookie", deviceCookie);

  try {
    const upstream = await fetch(`http://127.0.0.1:${port}/demo-centres/${centre}/${path}`, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    for (const name of ["content-type", "content-security-policy", "x-content-type-options", "set-cookie"]) {
      const value = upstream.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch {
    return Response.json({
      error: { message: `${centre} is waiting for its encrypted bundle or its runtime is stopped.` },
    }, { status: 503 });
  }
}

export const GET = forwardCentreRequest;
export const POST = forwardCentreRequest;
export const PUT = forwardCentreRequest;
