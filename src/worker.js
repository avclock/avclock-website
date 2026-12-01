// avclockapp.com's Worker entry (wrangler.jsonc "main"). index.js is the
// shared site Worker (same file in not-yet-privacy); this adds what only
// this site runs: the daily all-products summary (summary.js).
//   GET  /api/stats?summary=1   the latest summary, for analytics.html.
//        Same path as /api/stats, so the same Cloudflare Access login
//        protects it; a query string never changes Access's match.
//   POST /api/feed/refresh      runs the collector now. Needs
//        "Authorization: Bearer <FEED_TOKEN>"; "Set Up Dashboard.command"
//        calls it after saving the keys.
//   scheduled                   the daily run (wrangler.jsonc "triggers").
import site, { tokenMatches } from "./index.js";
import { collectAll } from "./summary.js";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/stats" && request.method === "GET" && url.searchParams.has("summary")) {
      // Belt and braces: Cloudflare Access adds this header to every
      // request it let through. Without it (Access not covering this
      // URL, for whatever reason), the summary is never served.
      if (!request.headers.get("cf-access-jwt-assertion") && !tokenMatches(request, env)) {
        return new Response("Not found", { status: 404 });
      }
      const s = await env.ANALYTICS_KV.get("summary:latest");
      return new Response(s || JSON.stringify({ empty: true }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    if (url.pathname === "/api/feed/refresh" && request.method === "POST") {
      if (!tokenMatches(request, env)) return new Response("Not found", { status: 404 });
      const s = await collectAll(env);
      const status = Object.fromEntries(Object.entries(s.sources).map(([k, v]) => [k, v.ok === true ? "ok" : v.ok === false ? "error: " + v.error : "not connected: " + (v.missing || []).join(", ")]));
      return new Response(JSON.stringify({ ok: true, status, alerts: s.alerts }, null, 2), {
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    return site.fetch(request, env, ctx);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(collectAll(env));
  }
};
