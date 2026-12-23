/* SongBook : hors connexion + lecture des fichiers privés Supabase */
const V = "sb-web-v2", SHELL = "sb-shell-" + V, BLOBS = "sb-blobs", AUTHC = "sb-auth";
const SCOPE = new URL(self.registration.scope).pathname;           // ex. /songbook/
const PRE = ["./", "index.html", "config.js", "songbook.js", "manifest.webmanifest", "vendor/supabase.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "lib/jspdf.umd.min.js", "icons/icon-192.png", "icons/icon-512.png"];
let AUTH = null;
self.addEventListener("install", e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRE).catch(() => {}))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith("sb-shell-") && k !== SHELL) await caches.delete(k); await self.clients.claim(); })()); });
self.addEventListener("message", e => {
  if (e.data && e.data.type === "sb-auth") { AUTH = e.data; caches.open(AUTHC).then(c => c.put("auth", new Response(JSON.stringify(AUTH)))); }
});
async function getAuth() {
  if (AUTH && AUTH.token) return AUTH;
  const r = await (await caches.open(AUTHC)).match("auth"); if (r) AUTH = await r.json();
  if (!AUTH || !AUTH.token) { for (const c of await self.clients.matchAll()) c.postMessage({ type: "sb-need-auth" }); await new Promise(r => setTimeout(r, 400)); }
  return AUTH;
}
async function netFirst(req, key) {
  const c = await caches.open(SHELL);
  try { const r = await fetch(req); if (r.ok) c.put(key || req, r.clone()); return r; }
  catch (e) { const m = await c.match(key || req, { ignoreSearch: true }); if (m) return m; throw e; }
}
async function fetchBlob(id) {
  for (let i = 0; i < 2; i++) {
    const a = await getAuth();
    if (!a || !a.token) return new Response("auth", { status: 401 });
    const r = await fetch(`${a.url}/storage/v1/object/authenticated/${a.bucket}/${encodeURIComponent(id)}`, { headers: { authorization: "Bearer " + a.token, apikey: a.key } });
    if (r.status === 400 || r.status === 401 || r.status === 403) { if (i === 0) { AUTH = null; await caches.open(AUTHC).then(c => c.delete("auth")); continue; } }
    return r;
  }
}
async function blob(req, id) {
  const key = self.registration.scope + "_blob/" + id;
  const c = await caches.open(BLOBS);
  let res = await c.match(key);
  if (!res) {
    const net = await fetchBlob(id);
    if (!net.ok) return new Response(null, { status: net.status });
    const b = await net.blob();
    res = new Response(b, { headers: { "content-type": net.headers.get("content-type") || b.type || "application/octet-stream", "content-length": String(b.size) } });
    await c.put(key, res.clone());
  }
  const range = req.headers.get("range");
  if (!range) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range); let a = m && m[1] ? +m[1] : 0, b = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (m && !m[1] && m[2]) { a = Math.max(0, size - +m[2]); b = size - 1; }
  if (a >= size) return new Response(null, { status: 416, headers: { "content-range": "bytes */" + size } });
  return new Response(buf.slice(a, b + 1), { status: 206, headers: { "content-type": res.headers.get("content-type") || "application/octet-stream", "content-range": `bytes ${a}-${b}/${size}`, "content-length": String(b - a + 1), "accept-ranges": "bytes" } });
}
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.host)) return e.respondWith(caches.open("sb-fonts").then(async c => { const m = await c.match(req); if (m) return m; const r = await fetch(req); if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }));
  if (url.origin !== location.origin || !url.pathname.startsWith(SCOPE)) return;
  const rel = url.pathname.slice(SCOPE.length);
  if (rel.startsWith("_blob/")) return e.respondWith(blob(req, decodeURIComponent(rel.slice(6))));
  if (req.mode === "navigate") return e.respondWith(netFirst(req, "./"));
  e.respondWith(netFirst(req));
});
