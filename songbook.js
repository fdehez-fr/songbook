/* SongBook autonome (GitHub Pages + Supabase) : remplace les services Claude */
(() => {
  "use strict";
  const CFG = window.SB_CONFIG || {};
  const LS = "sb-songs-cache", BUCKET = "songbook", TABLE = "songbook_songs";
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "songbook-auth" } });
  window.SBC = sb;
  let session = null, offline = false;

  /* ---- service worker : hors connexion + lecture des fichiers privés ---- */
  const swReady = (async () => {
    if (!("serviceWorker" in navigator)) return;
    try {
      await navigator.serviceWorker.register("sw.js");
      if (!navigator.serviceWorker.controller) await new Promise(r => { navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }); setTimeout(r, 5000); });
    } catch (e) { console.warn(e); }
  })();
  function sendAuth(s) {
    const m = { type: "sb-auth", token: s ? s.access_token : null, url: CFG.supabaseUrl, key: CFG.supabaseAnonKey, bucket: BUCKET };
    try { navigator.serviceWorker && navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage(m); } catch {}
  }
  sb.auth.onAuthStateChange((ev, s) => { session = s || session; if (s) sendAuth(s); });
  navigator.serviceWorker && navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.type === "sb-need-auth" && session) sendAuth(session); });

  /* ---- écran de connexion ---- */
  function loginForm(msg) {
    return new Promise(resolve => {
      const box = document.createElement("div");
      box.id = "sbLogin";
      box.innerHTML = `<style>#sbLogin{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#16131a;color:#f2ede6;font:16px/1.5 Inter,system-ui,sans-serif}
#sbLogin form{width:min(340px,90vw);display:grid;gap:12px}#sbLogin h1{margin:0 0 8px;font-size:26px;display:flex;align-items:center;gap:12px}
#sbLogin input{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid #3a333e;background:#221d26;color:inherit}
#sbLogin button{font:inherit;font-weight:700;padding:12px;border:0;border-radius:12px;background:#e0402a;color:#fff}#sbLogin p{color:#e58b7c;margin:0;min-height:1.5em}</style>
<form><h1><svg width="40" height="40" viewBox="0 0 44 44"><rect x="2" y="2" width="40" height="40" rx="10" fill="#e0402a"/><path d="M14 30V14l16 8-16 8z" fill="#fff"/></svg>SongBook live</h1>
<input name="email" type="email" placeholder="Adresse e-mail" autocomplete="username" required>
<input name="pass" type="password" placeholder="Mot de passe" autocomplete="current-password" required>
<button>Entrer</button><p></p></form>`;
      document.body.append(box);
      const f = box.querySelector("form"), p = box.querySelector("p"); p.textContent = msg || "";
      f.onsubmit = async e => {
        e.preventDefault(); p.textContent = "Connexion…";
        const { data, error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pass.value });
        if (error || !data.session) { p.textContent = navigator.onLine ? "Adresse ou mot de passe incorrect" : "Pas de connexion internet"; return; }
        box.remove(); resolve(data.session);
      };
    });
  }
  const cached = () => { try { return JSON.parse(localStorage.getItem(LS) || "null"); } catch { return null; } };
  const ready = (async () => {
    await swReady;
    try { const { data } = await sb.auth.getSession(); session = data.session; } catch {}
    if (!session) {
      if (cached() && !navigator.onLine) { offline = true; return null; }
      session = await loginForm();
    }
    sendAuth(session);
    return session;
  })();

  /* ---- base des morceaux ---- */
  const listeners = []; let last = null, timer = 0;
  const snap = (list, fromCache) => ({ docs: list.map(d => ({ id: d.id, exists: true, data: () => d.data })), metadata: { fromCache } });
  const emit = (list, fromCache) => listeners.forEach(l => { try { l.cb(snap(list, fromCache)); } catch (e) { console.error(e); } });
  const chk = r => { if (r.error) { const e = new Error(r.error.message || "erreur"); e.code = r.error.code; throw e; } return r.data; };
  async function refresh() {
    try {
      const rows = chk(await sb.from(TABLE).select("id,data"));
      last = rows.map(r => ({ id: r.id, data: r.data || {} }));
      try { localStorage.setItem(LS, JSON.stringify(last)); } catch {}
      emit(last, false);
    } catch (e) {
      if (!last) { const c = cached(); if (c) { last = c; emit(c, true); return; } listeners.forEach(l => l.err && l.err(e)); }
    }
  }
  const merge = (a, p) => { const o = { ...(a || {}) }; for (const [k, v] of Object.entries(p)) { if (v && typeof v === "object" && v.__delete__ === true) delete o[k]; else o[k] = v; } return o; };
  function applyLocal(id, fn) {
    if (!last) last = [];
    const i = last.findIndex(d => d.id === id), nd = fn(i >= 0 ? last[i].data : null);
    if (nd == null) { if (i >= 0) last.splice(i, 1); } else if (i >= 0) last[i] = { id, data: nd }; else last.push({ id, data: nd });
    try { localStorage.setItem(LS, JSON.stringify(last)); } catch {}
    emit(last, true);
  }
  const db = {
    collection: () => ({
      onSnapshot(cb, err) {
        listeners.push({ cb, err });
        const c = cached(); if (c) { last = c; setTimeout(() => cb(snap(c, true)), 0); }
        refresh();
        clearInterval(timer); timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 30000);
        addEventListener("focus", refresh); addEventListener("online", refresh);
        return () => {};
      },
      doc: id => ({
        async update(p) { chk(await sb.rpc("songbook_patch", { p_id: id, p_patch: p })); applyLocal(id, d => merge(d, p)); },
        async set(d) { chk(await sb.from(TABLE).upsert({ id, data: d, updated_at: new Date().toISOString() })); applyLocal(id, () => d); },
        async delete() { chk(await sb.from(TABLE).delete().eq("id", id)); applyLocal(id, () => null); }
      })
    })
  };
  const rid = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  async function putFile(id, blob, type, upsert) {
    const r = await sb.storage.from(BUCKET).upload(id, blob, { contentType: type || blob.type || "application/octet-stream", upsert: !!upsert, cacheControl: "31536000" });
    if (r.error) { const e = new Error(r.error.message); if (/size|large|exceed/i.test(r.error.message || "")) e.code = "quota_exceeded"; throw e; }
  }
  const assets = {
    async upload(blob) { const id = rid(); await putFile(id, blob, blob.type, false); return { id }; },
    async delete(id) { await sb.storage.from(BUCKET).remove([id]); }
  };
  const user = { id: async () => (session && session.user && session.user.email ? session.user.email.split("@")[0] : null) };
  const downloads = {
    async save({ filename, data }) {
      const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement("a"); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000); return { status: "saved" };
    }
  };
  window.claude = { use: async n => { await ready; if (offline && (n === "assets")) return null; return ({ db, assets, user, downloads })[n] || null; } };

  /* ---- déconnexion ---- */
  window.SBLogout = async () => { try { await sb.auth.signOut(); } catch {} try { localStorage.removeItem(LS); } catch {} location.reload(); };


  /* ---- dossier « Packs » surveillé (Chrome / Edge) ---- */
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open("songbook", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const kvGet = async k => { const d = await idb(); return new Promise(r => { const q = d.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); };
  const kvSet = async (k, v) => { const d = await idb(); return new Promise(r => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => r(); t.onerror = () => r(); }); };
  window.SBFolderSupported = !!window.showDirectoryPicker;
  window.SBPickFolder = async () => {
    const h = await window.showDirectoryPicker({ id: "songbook-packs", mode: "read" });
    await kvSet("packsDir", h); return h.name;
  };
  window.SBFolderName = async () => { const h = await kvGet("packsDir"); return h ? h.name : null; };
  window.SBSyncFolder = async (interactive, onStep) => {
    const h = await kvGet("packsDir"); if (!h) return { none: true };
    let perm = await h.queryPermission({ mode: "read" });
    if (perm !== "granted" && interactive) perm = await h.requestPermission({ mode: "read" });
    if (perm !== "granted") return { needPermission: true };
    const done = (await kvGet("packsDone")) || {};
    let added = 0, packs = 0;
    for await (const [name, e] of h.entries()) {
      if (e.kind !== "file" || !/\.zip$/i.test(name)) continue;
      const f = await e.getFile(), key = name + "|" + f.size + "|" + f.lastModified;
      if (done[key]) continue;
      onStep && onStep("Import de « " + name.replace(/\.zip$/i, "") + " »…");
      const r = await window.SBImportPack(f, onStep);
      added += r.added; packs++; done[key] = Date.now(); await kvSet("packsDone", done);
    }
    return { added, packs };
  };

  /* ---- import d'un pack (.zip préparé par Claude : pack.json + files/) ---- */
  async function unzip(file) {
    const buf = await file.arrayBuffer(), v = new DataView(buf), u8 = new Uint8Array(buf);
    let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("zip");
    const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const out = {};
    const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
      let data = u8.subarray(ds, ds + csize);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      else if (method !== 0) continue;
      out[name] = data;
    }
    return out;
  }
  window.SBImportPack = async (file, onStep) => {
    const z = await unzip(file);
    const pack = JSON.parse(new TextDecoder().decode(z["pack.json"]));
    const files = Object.entries(pack.files || {}), songs = Object.entries(pack.songs || {});
    const have = new Set((last || []).map(d => d.id));
    const todo = songs.filter(([id]) => !have.has(id));
    const need = new Set(); todo.forEach(([, s]) => JSON.stringify(s).replace(/"([0-9a-f]{32})"/g, (m, id) => { need.add(id); return m; }));
    let k = 0;
    for (const [id, f] of files) {
      if (!need.has(id)) continue;
      onStep && onStep(`Envoi des fichiers : ${++k} / ${need.size}`);
      await putFile(id, new Blob([z["files/" + f.name]], { type: f.type }), f.type, true);
    }
    for (const [id, s] of todo) { onStep && onStep("Ajout de « " + (s.title || id) + " »"); chk(await sb.from(TABLE).upsert({ id, data: s, updated_at: new Date().toISOString() })); }
    await refresh();
    return { added: todo.length, skipped: songs.length - todo.length };
  };
})();
