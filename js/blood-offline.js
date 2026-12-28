// blood-offline.js — lets a `web_build` site open without a connection. Pages load it as a script, which registers
// the same file as their service worker. `web_build` appends the call: `__bw_offline({ id, pages, assets })`.
globalThis.__bw_offline = (build) => {
  if (typeof document !== "undefined") {
    navigator.serviceWorker?.register(document.currentScript.src)
      .catch((err) => console.warn("blood-offline: not available", err));
    return;
  }
  const { scope } = self.registration;
  const prefix = `bw-offline:${scope}:`;
  const cacheName = prefix + build.id;
  const pages = new Set(build.pages.map((p) => new URL(p, scope).href));
  const assets = new Set(build.assets.map((p) => new URL(p, scope).href));
  const cached = (url) => caches.match(url, { cacheName });

  // `addAll` stores everything or nothing, so a failed update leaves the build before it in place.
  self.addEventListener("install", (ev) => ev.waitUntil(caches.open(cacheName)
    .then((c) => c.addAll([...pages, ...assets].map((url) => new Request(url, { cache: "reload" }))))));

  // Runs once no tab uses the previous build any more.
  self.addEventListener("activate", (ev) => ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(prefix) && k !== cacheName).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())));

  self.addEventListener("fetch", (ev) => {
    const { request } = ev;
    if (request.method !== "GET" || request.headers.has("range")) return;
    const url = request.url.split(/[?#]/)[0];
    if (request.mode === "navigate") {
      const page = [url, `${url}/`].find((u) => pages.has(u));
      // The network comes first, so nobody online is stuck on an old page.
      if (page) ev.respondWith(fetch(request).catch(async (err) => (await cached(page)) || Promise.reject(err)));
    } else if (assets.has(request.url)) {
      // The name holds the content's hash, so the stored copy can't be out of date.
      ev.respondWith(cached(request.url).then((res) => res || fetch(request)));
    }
  });
};
