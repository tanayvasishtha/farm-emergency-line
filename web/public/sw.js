// Offline cache: the app shell, language packs, keywords and hospital list.
// Network first for everything, cache as the fallback, so updates show up
// when online and the line still works with no signal.
const CACHE = "fel-v2";
const SHELL = [
  "/",
  "/icon.svg",
  "/manifest.webmanifest",
  "/data/keywords.json",
  "/data/emergencies.json",
  "/data/hospitals.csv",
  "/data/packs/mr.json",
  "/data/packs/hi.json",
  "/data/packs/kn.json",
];
// Built JS, CSS and font files have hashed names, so they are cached on first load by the fetch handler below.

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match("/")))
  );
});
