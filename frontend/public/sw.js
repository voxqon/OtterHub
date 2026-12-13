const CACHE_NAME = "otterhub-shell-v4";
const OFFLINE_URL = "/offline.html";
const SHELL_PAGES = new Set([
  "/",
  "/login",
  "/file-upload",
  "/api-docs",
  "/api-keys",
]);
const PRECACHE_URLS = [
  "/",
  "/login",
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/favicon.ico",
  "/favicon.svg",
  "/apple-icon.png",
  "/icons/pwa-192.png",
  "/icons/pwa-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith("otterhub-shell-") && key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

async function handleNavigation(request, page, event) {
  try {
    const response = await fetch(request);
    if (
      response.status === 200 &&
      !response.redirected &&
      response.headers.get("Content-Type")?.startsWith("text/html") &&
      !/\b(no-store|private)\b/i.test(
        response.headers.get("Cache-Control") || ""
      )
    ) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(CACHE_NAME)
          .then((cache) => cache.put(page, copy))
          .catch(() => undefined)
      );
    }
    return response;
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const cachedPage = await cache.match(page);
    if (cachedPage) {
      return cachedPage;
    }

    const offlinePage = await cache.match(OFFLINE_URL);
    if (offlinePage) {
      return offlinePage;
    }

    throw error;
  }
}

async function handleStaticAsset(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) return cached;

  const response = await fetch(request);
  if (response.status === 200 && !response.redirected) {
    event.waitUntil(
      cache.put(request, response.clone()).catch(() => undefined)
    );
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (
    request.method !== "GET" ||
    request.headers.has("range") ||
    request.headers.has("authorization")
  ) {
    return;
  }

  const requestUrl = new URL(request.url);

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  if (request.mode === "navigate") {
    // Direct file links can stream hundreds of MB. Never clone or persist
    // these responses, share tokens or arbitrary query strings in the shell.
    const page = requestUrl.pathname.replace(/\/+$/, "") || "/";
    if (SHELL_PAGES.has(page))
      event.respondWith(handleNavigation(request, page, event));
    return;
  }

  if (
    requestUrl.pathname.startsWith("/_next/static/") ||
    (PRECACHE_URLS.includes(requestUrl.pathname) &&
      !SHELL_PAGES.has(requestUrl.pathname))
  ) {
    event.respondWith(handleStaticAsset(request, event));
  }
});
