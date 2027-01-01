// Lets the website install as an app and open offline with the last edition it loaded.
// The network always wins when it answers, so an online reader never sees a stale copy.
const CACHE = "parallax-v1";
const SHELL = [
  "./", "styles.css", "prefs.js", "data.js", "live.js", "ui.js", "search.js", "lightfall.js", "app.js",
  "manifest.webmanifest", "assets/icon.svg", "assets/icon.png", "assets/capitol.svg"
];
const DATA = /\/api\/(news|markets)$/;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const inShell = SHELL.some((f) => new URL(f, registration.scope).pathname === url.pathname);
  if (!inShell && !DATA.test(url.pathname)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy)));
        }
        return res;
      })
      .catch(async () => (await caches.match(url.pathname)) || Response.error())
  );
});
