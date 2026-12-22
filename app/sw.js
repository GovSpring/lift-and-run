// Offline support. Online, every file comes fresh from the site (so updates show straight
// away) and a copy is kept. Offline, or if the network takes too long, the copy is used.
const CACHE = "lift-run-v4";
const FILES = ["./", "index.html", "styles.css", "plan.js", "app.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];
const NETWORK_WAIT_MS = 3500;

self.addEventListener("install", (e) => {
  // cache: "reload" skips the browser's own HTTP cache, so the saved copy is the new version
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(new Request(req.url, { cache: "no-cache" })).then((r) => {
      if (r.ok) cache.put(req, r.clone());
      return r;
    });
    net.catch(() => {}); // an offline failure is handled below
    try {
      const r = await Promise.race([net, new Promise((res) => setTimeout(res, NETWORK_WAIT_MS))]);
      if (r) return r;
    } catch (err) { /* offline: use the saved copy */ }
    const hit = await cache.match(req, { ignoreSearch: true });
    return hit || net;
  })());
});
