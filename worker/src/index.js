// Cloudflare Worker — HLS Accelerator + Proxy
// يدعم: Range, CORS, HLS TS segments, Cache ذكي

const ALLOWED_HOSTS = [
  "github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "vz-4a6ad8a9-344.b-cdn.net",
  "vod.oxygen-academy.online",
];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type, Origin",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
};

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS });
    }

    // Health check
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({
        status: "ok",
        service: "lectures-hls-accelerator",
        version: "2.0",
        allowed_hosts: ALLOWED_HOSTS,
        endpoints: {
          proxy: "/?url=<encoded-url>",
          health: "/health",
        },
      }, null, 2), {
        headers: { "Content-Type": "application/json", ...CORS },
      });
    }

    const target = url.searchParams.get("url");
    if (!target) {
      return new Response("Missing ?url= parameter", { status: 400, headers: CORS });
    }

    let targetUrl;
    try {
      targetUrl = new URL(target);
    } catch {
      return new Response("Invalid URL", { status: 400, headers: CORS });
    }

    if (!ALLOWED_HOSTS.includes(targetUrl.hostname)) {
      return new Response(`Host not allowed: ${targetUrl.hostname}`, { status: 403, headers: CORS });
    }

    // ===== بناء الطلب الأصلي =====
    const upstreamHeaders = new Headers();
    if (request.headers.get("Range")) {
      upstreamHeaders.set("Range", request.headers.get("Range"));
    }
    if (request.headers.get("Referer")) {
      upstreamHeaders.set("Referer", request.headers.get("Referer"));
    } else {
      // Referer افتراضي للمصادر التي تحتاجه
      if (targetUrl.hostname.includes("oxygen-academy")) {
        upstreamHeaders.set("Referer", "https://app.oxygen-academy.online/");
      }
    }
    upstreamHeaders.set("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");

    // ===== fetch مع Cache ذكي =====
    let upstream;
    try {
      upstream = await fetch(targetUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        redirect: "follow",
        cf: {
          cacheEverything: true,
          cacheTtl: 86400,          // يوم كامل
          cacheTtlByStatus: {
            "200-299": 86400,
            "301-302": 3600,
            "404": 60,
            "500-599": 0,
          },
          // تفضيل Cache على الحافة القريبة من المستخدم
          cacheKey: targetUrl.toString(),
        },
      });
    } catch (e) {
      return new Response(`Upstream fetch failed: ${e.message}`, {
        status: 502, headers: CORS,
      });
    }

    // ===== بناء الـ Response =====
    const respHeaders = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(CORS)) respHeaders.set(k, v);

    // Cache-Control حسب نوع المحتوى
    const ct = (upstream.headers.get("Content-Type") || "").toLowerCase();
    if (ct.includes("mpegurl") || targetUrl.pathname.endsWith(".m3u8")) {
      respHeaders.set("Cache-Control", "public, max-age=300, s-maxage=300");
    } else if (ct.includes("video") || targetUrl.pathname.endsWith(".ts") || targetUrl.pathname.endsWith(".mp4")) {
      respHeaders.set("Cache-Control", "public, max-age=86400, immutable");
    } else {
      respHeaders.set("Cache-Control", "public, max-age=3600");
    }

    respHeaders.set("X-Accelerator", "cf-worker-v2");
    respHeaders.set("X-Original-Host", targetUrl.hostname);

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  },
};
