/* The API. Static files in public/ are served before this code runs; every other request lands here. */
import { createList } from "./shared-list";

// Durable Objects are reached through ctx.exports, which lists what this file exports.
export { Budget, SharedList } from "./shared-list";

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export default {
  async fetch(request, _env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health" && request.method === "GET") return json({ status: "ok" });
    if (pathname === "/api/listes" && request.method === "POST") {
      const [status, error] = await createList(request, ctx.exports);
      return json(error ? { error } : { ok: true }, status);
    }
    // Only what has the shape of a list's name wakes an object.
    const id = request.method === "GET" ? /^\/api\/listes\/([0-9a-f]{64})\/direct$/.exec(pathname)?.[1] : undefined;
    if (id && request.headers.get("upgrade")?.toLowerCase() !== "websocket") return json({ error: "upgrade" }, 426);
    if (id) return ctx.exports.SharedList.getByName(id).fetch(request);
    return json({ error: "not_found" }, 404);
  },
} satisfies ExportedHandler<Env>;
