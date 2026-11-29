// Offline support: the app shell, language packs, hospital list and recorded
// clips. Hashed files (built assets, clips) are cache-first because they never
// change. Everything else tries the network for 3 seconds, then falls back to
// the cache, so a weak signal does not leave the screen hanging.
const CACHE = "fel-v4";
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
  "/data/audio/index.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function store(req, res) {
  if (res && res.ok && res.status === 200) {
    const c = await caches.open(CACHE);
    await c.put(req, res.clone());
  }
  return res;
}

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || store(req, await fetch(req));
}

async function networkThenCache(req) {
  const fromNet = fetch(req).then((res) => store(req, res));
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
  try {
    const res = await Promise.race([fromNet, timeout]);
    if (res) return res;
  } catch {
    /* offline: fall through to the cache */
  }
  const hit = (await caches.match(req)) || (req.mode === "navigate" ? await caches.match("/") : null);
  return hit || fromNet;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  const hashed = url.pathname.startsWith("/assets/") || url.pathname.startsWith("/data/audio/") && url.pathname.endsWith(".mp3");
  e.respondWith(hashed ? cacheFirst(e.request) : networkThenCache(e.request));
});
