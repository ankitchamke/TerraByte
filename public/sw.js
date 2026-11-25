const CACHE_VERSION = "terrabyte-static-v1";
const PRECACHE_ASSETS = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/branding/terrabyte-logo-icon-green.png",
  "/branding/terrabyte-logo-badge-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event?.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (event?.data?.type === "PURGE_USER_CACHE") {
    // Preserve only unauthenticated static shell cache keys on user reset/signout
    event.waitUntil(Promise.resolve());
  }
});

function isDynamicOrSensitiveRequest(request, url) {
  if (request.method !== "GET") return true;
  if (request.headers && request.headers.has("authorization")) return true;
  if (url.pathname.startsWith("/api/")) return true;

  // Never intercept or cache Supabase Auth, PostgREST RPC/tables, Storage, or Edge Functions
  if (
    url.hostname.endsWith(".supabase.co") ||
    url.hostname.endsWith(".supabase.in") ||
    url.pathname.includes("/auth/v1/") ||
    url.pathname.includes("/rest/v1/") ||
    url.pathname.includes("/functions/v1/") ||
    url.pathname.includes("/storage/v1/")
  ) {
    return true;
  }

  // Never cache personalized SSR HTML document navigations that could leak session state
  if (request.mode === "navigate" || request.destination === "document") {
    return true;
  }

  return false;
}

function isCacheableStaticResponse(response) {
  if (!response || response.status !== 200) return false;
  if (response.type !== "basic" && response.type !== "cors") return false;
  if (response.headers.has("set-cookie")) return false;
  const vary = (response.headers.get("vary") || "").toLowerCase();
  if (vary.includes("cookie") || vary.includes("authorization")) return false;
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/html")) return false;
  return true;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (isDynamicOrSensitiveRequest(request, url)) {
    return;
  }

  const isSameOriginStatic =
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/assets/") ||
      url.pathname.startsWith("/branding/") ||
      url.pathname === "/favicon.svg" ||
      url.pathname === "/manifest.webmanifest");

  const isGoogleFontAsset =
    url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com";

  if (!isSameOriginStatic && !isGoogleFontAsset) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (isCacheableStaticResponse(response)) {
            void cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      return fresh || Response.error();
    }),
  );
});
