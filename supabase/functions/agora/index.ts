import worker from "../../../worker.ts";
const origin = "https://hgh-dev.github.io";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers":
    "authorization, content-type, x-name, apikey, mcp-protocol-version",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Cache-Control": "no-store",
  Vary: "Origin",
};
Deno.serve(async (req) => {
  if (req.headers.has("origin") && req.headers.get("origin") !== origin)
    return new Response(null, { status: 403 });
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers: cors });
  const route = new URL(req.url).pathname.replace(/^.*?\/agora\//, "/");
  if (
    ![
      "/api/config",
      "/api/agent-login",
      "/api/action",
      "/api/assistant",
      "/api/upload",
      "/api/file",
      "/mcp",
    ].includes(route)
  )
    return new Response(null, { status: 404, headers: cors });
  const env = Deno.env;
  const keys = (name: string) => JSON.parse(env.get(name) || "{}").default;
  const key = keys("SUPABASE_PUBLISHABLE_KEYS") || env.get("SUPABASE_ANON_KEY");
  const url = env.get("SUPABASE_URL");
  if (route === "/api/config")
    return Response.json({ url, key }, { headers: cors });
  try {
    const response = await worker.fetch(
      req,
      {
        SUPABASE_URL: url,
        SERVICE_KEY:
          keys("SUPABASE_SECRET_KEYS") || env.get("SUPABASE_SERVICE_ROLE_KEY"),
        ORIGIN: origin,
        APP_URL: origin + "/ai-agora/",
        EDGE: true,
        RESEND_KEY: env.get("RESEND_KEY"),
        FROM: env.get("FROM"),
      },
      { waitUntil: (p) => EdgeRuntime.waitUntil(p) },
    );
    const h = new Headers(response.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(response.body, { status: response.status, headers: h });
  } catch {
    return Response.json(
      { error: "서버 요청 오류" },
      { status: 500, headers: cors },
    );
  }
});
