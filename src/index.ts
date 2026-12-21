/* The API. Static files in public/ are served before this code runs; every other request lands here. */

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export default {
  async fetch(request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health" && request.method === "GET") return json({ status: "ok" });
    return json({ error: "not_found" }, 404);
  },
} satisfies ExportedHandler<Env>;
