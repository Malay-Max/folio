const CACHE_NAME = "folio-offline-v3";
const CORE_PRECACHE = ["/offline", "/manifest.json", "/icon.svg"];
const SHELL_PRECACHE = ["/", "/practice", "/error-notebook", "/settings"];

async function cacheStaticAsset(cache, assetUrl) {
  try {
    const existing = await cache.match(assetUrl);
    if (existing) return existing;
    const res = await fetch(assetUrl, { credentials: "same-origin" });
    if (res && res.ok) {
      await cache.put(assetUrl, res.clone());
      if (assetUrl.endsWith(".css")) {
        const cssText = await res.clone().text();
        const fontMatches = cssText.match(/\/_next\/static\/[^)"'\s]+/g) || [];
        await Promise.all(
          Array.from(new Set(fontMatches)).map((u) => cacheStaticAsset(cache, u))
        );
      }
      return res;
    }
  } catch {
    // ignore individual static asset failure
  }
  return null;
}

async function cacheUrlAndDependencies(cache, targetUrl) {
  try {
    const res = await fetch(targetUrl, { credentials: "same-origin" });
    if (!res || !res.ok) return;
    await cache.put(targetUrl, res.clone());
    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      const html = await res.clone().text();
      const staticMatches = html.match(/\/_next\/static\/[^"'\s<>\\)]+/g) || [];
      await Promise.all(
        Array.from(new Set(staticMatches)).map((u) => cacheStaticAsset(cache, u))
      );
    } else if (targetUrl.endsWith(".css")) {
      const cssText = await res.clone().text();
      const fontMatches = cssText.match(/\/_next\/static\/[^)"'\s]+/g) || [];
      await Promise.all(
        Array.from(new Set(fontMatches)).map((u) => cacheStaticAsset(cache, u))
      );
    }
  } catch {
    // ignore individual failure
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(
          CORE_PRECACHE.map((url) => cacheUrlAndDependencies(cache, url))
        );
        await Promise.all(
          SHELL_PRECACHE.map((url) => cacheUrlAndDependencies(cache, url))
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "CACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(CACHE_NAME).then((cache) =>
        Promise.all(
          data.urls.map((u) => cacheUrlAndDependencies(cache, u))
        )
      )
    );
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache downloaded raw assets (note maps, images, PDFs) using cache-first with network fallback
  if (url.pathname.startsWith("/api/repos/") && url.pathname.endsWith("/raw")) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // Never cache dynamic auth, admin, or quiz API calls
  if (url.pathname.startsWith("/api/")) return;

  // Cache-first for immutable Next static chunks, fonts, & icons
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.json"
  ) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  if (url.pathname === "/favicon.ico") {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).catch(() => new Response("", { status: 204 }))
      )
    );
    return;
  }

  // Network-first with offline cache fallback for pages & visited/downloaded notes
  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          const offlineFallback = await caches.match("/offline");
          if (offlineFallback) return offlineFallback;
          return new Response("Offline", {
            status: 503,
            headers: { "Content-Type": "text/plain" },
          });
        })
    );
  }
});
