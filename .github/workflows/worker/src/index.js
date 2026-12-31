const ALLOWED_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
  "release-assets.githubusercontent.com",
];

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({
        status: "ok", service: "lectures-accelerator", allowed_hosts: ALLOWED_HOSTS,
      }), { headers: { "Content-Type": "application/json", ...corsHeaders } });
    }

    const target = url.searchParams.get("url");
    if (!target) return new Response("Missing ?url= parameter", { status: 400, headers: corsHeaders });

    let targetUrl;
    try { targetUrl = new URL(target); }
    catch { return new Response("Invalid URL", { status: 400, headers: corsHeaders }); }

    if (!ALLOWED_HOSTS.includes(targetUrl.hostname)) {
      return new Response(`Host not allowed: ${targetUrl.hostname}`, { status: 403, headers: corsHeaders });
    }

    const upstreamHeaders = new Headers();
    if (request.headers.get("Range")) upstreamHeaders.set("Range", request.headers.get("Range"));
    upstreamHeaders.set("User-Agent", "Mozilla/5.0 (compatible; CF-Worker/1.0)");

    const upstream = await fetch(targetUrl.toString(), {
      method: request.method, headers: upstreamHeaders, redirect: "follow",
      cf: {
        cacheEverything: true, cacheTtl: 86400,
        cacheTtlByStatus: { "200-299": 86400, "301-302": 3600, "404": 60, "500-599": 0 },
      },
    });

    const respHeaders = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(corsHeaders)) respHeaders.set(k, v);
    respHeaders.set("Cache-Control", "public, max-age=86400, immutable");
    respHeaders.set("X-Accelerator", "cf-worker");

    return new Response(upstream.body, {
      status: upstream.status, statusText: upstream.statusText, headers: respHeaders,
    });
  },
};
