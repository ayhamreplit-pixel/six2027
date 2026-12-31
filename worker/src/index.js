const ALLOWED_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "vz-4a6ad8a9-344.b-cdn.net",
  "vod.oxygen-academy.online",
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
    if (request.headers.get("Referer")) upstreamHeaders.set("Referer", request.headers.get("Referer"));
    upstreamHeaders.set("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");

    const upstream = await fetch(targetUrl.toString(), {
      method: request.method, headers: upstreamHeaders, redirect: "follow",
      cf: {
        cacheEverything: true, cacheTtl: 3600,
        cacheTtlByStatus: { "200-299": 3600, "301-302": 300, "404": 60, "500-599": 0 },
      },
    });

    const respHeaders = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(corsHeaders)) respHeaders.set(k, v);
    respHeaders.set("Cache-Control", "public, max-age=3600");
    respHeaders.set("X-Accelerator", "cf-worker");

    return new Response(upstream.body, {
      status: upstream.status, statusText: upstream.statusText, headers: respHeaders,
    });
  },
};
