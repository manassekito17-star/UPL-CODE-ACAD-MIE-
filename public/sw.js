// Service worker de ZENTECH : garde ZENTECH IDE sur l'appareil pour l'utiliser sans Internet.
// - Pages hors ligne autorisées (ZENTECH IDE, ZENTECH Algo, interface LARP, Flow Studio, laboratoire) : réseau d'abord, copie locale si pas de connexion.
// - Fichiers de l'application (/_next/static, versionnés) : copie locale d'abord.
// - Éditeur de code (Monaco) et Python (Pyodide), sur le CDN jsdelivr, versions figées : copie locale d'abord.
// - Projets et programmes enregistrés dans le compte (liste et contenu, pages ?projet= / ?programme=) :
//   réseau d'abord, copie sur l'appareil pour les consulter sans Internet ; effacée à la déconnexion.
// - Autres API, comptes, administration : jamais mis en cache (toujours le réseau).
const VERSION = "v6";
const PAGES = `upl-pages-${VERSION}`;
const STATIC = `upl-static-${VERSION}`;
const CDN = `upl-cdn-${VERSION}`;
const DATA = `upl-donnees-${VERSION}`;
const KEEP = [PAGES, STATIC, CDN, DATA];
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** API des projets et programmes du compte (lecture) gardées pour une consultation hors ligne. */
const DATA_API = new RegExp(`^/api/(projects|programs)(/${UUID})?$`);
/** Page d'un projet ou d'un programme précis : gardée avec son adresse complète. */
function userPageKey(url) {
  if (url.pathname === "/ide" && new RegExp(`^${UUID}$`).test(url.searchParams.get("projet") || "")) return `/ide?projet=${url.searchParams.get("projet")}`;
  if (url.pathname === "/editeur" && new RegExp(`^${UUID}$`).test(url.searchParams.get("programme") || "")) return `/editeur?programme=${url.searchParams.get("programme")}`;
  return null;
}

/** Déconnexion (ou nouvelle connexion) : les copies des projets du compte sont effacées de l'appareil. */
async function clearUserData() {
  await caches.delete(DATA);
  const pages = await caches.open(PAGES);
  // Pages du compte (avec paramètres) et pages du site affichées avec le compte connecté.
  for (const req of await pages.keys()) {
    const u = new URL(req.url);
    if (u.search || SITE_PAGES.some((p) => p.path === u.pathname)) await pages.delete(req);
  }
}

const offlineJson = (msg) => new Response(JSON.stringify({ error: msg }), { status: 503, headers: { "Content-Type": "application/json; charset=utf-8" } });

/** Réseau d'abord ; sans connexion, dernière copie gardée (marquée « X-UPL-Hors-Ligne »). */
async function dataFirst(request, event) {
  const url = new URL(request.url);
  const key = url.pathname + url.search;
  try {
    const res = await fetch(request);
    if (res.ok) event.waitUntil(put(DATA, key, res.clone()));
    if (res.status === 401 || res.status === 403) event.waitUntil(clearUserData());
    return res;
  } catch (_e) {
    const hit = await caches.match(key, { cacheName: DATA });
    if (!hit) return offlineJson("Pas de connexion Internet : ce contenu n'a pas encore été gardé sur cet appareil.");
    const headers = new Headers(hit.headers);
    headers.set("X-UPL-Hors-Ligne", "1");
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  }
}
// Éditeurs utilisables sans Internet (nom affiché sur la page « Pas de connexion Internet »).
const EDITORS = [
  { path: "/ide", name: "ZENTECH IDE", info: "Python, JavaScript, PHP, SQL, HTML…" },
  { path: "/editeur", name: "ZENTECH Algo", info: "Éditeur d'algorithmes (pseudo-code)" },
  { path: "/flow/classique", name: "Interface LARP", info: "Pseudo-code et organigrammes comme sur LARP" },
  { path: "/flow", name: "ZENTECH Flow Studio", info: "Organigrammes" },
  { path: "/laboratoire", name: "Laboratoire d'algorithmique", info: "Exécution pas à pas" },
];
// « /reprendre » : page d'ouverture de l'application, qui renvoie à la dernière page de travail.
const OFFLINE_PAGES = [...EDITORS.map((e) => e.path), "/reprendre"];
// Pages du site gardées à chaque visite (réseau d'abord) pour être proposées sans connexion.
const SITE_PAGES = [
  { path: "/", name: "Page d'accueil", info: "Retour à l'accueil de ZENTECH", icon: "🏠" },
  { path: "/formations", name: "Langages de programmation", info: "Python, HTML, CSS, C, Java, JavaScript, algorithmique…", icon: "📚" },
];
// Au-delà de ce délai sans réponse du serveur, la page « connexion trop lente » propose où aller.
// (Assez long pour un réseau 3G faible : avec Internet, le site doit s'ouvrir normalement.)
const SLOW_MS = 15000;
// Éditeurs déjà gardés sur l'appareil : si le réseau ne répond pas vite, la copie s'ouvre tout de suite
// (et se met à jour en arrière-plan) : pas d'attente ni de forfait consommé pour rien.
const EDITOR_FAST_MS = 2500;
const CDN_PREFIXES = [
  "https://cdn.jsdelivr.net/npm/monaco-editor@",
  "https://cdn.jsdelivr.net/npm/pyodide@",
  // Python léger (Skulpt) : première exécution immédiate pendant le téléchargement de Pyodide.
  "https://cdn.jsdelivr.net/npm/skulpt@",
  // PHP 8.3 (php-wasm, PDO SQLite) et SQLite (sql.js) : moteurs WebAssembly, versions figées.
  "https://cdn.jsdelivr.net/npm/php-wasm@",
  "https://cdn.jsdelivr.net/npm/php-wasm-sqlite@",
  "https://cdn.jsdelivr.net/npm/sql.js@",
];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("upl-") && !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function put(cacheName, request, response) {
  // Réponse « opaque » (script chargé sans CORS) : acceptée seulement pour le CDN, dont les versions sont figées.
  if (!response || (response.type === "opaque" ? cacheName !== CDN : !response.ok)) return;
  const cache = await caches.open(cacheName);
  await cache.put(request, response);
}

// Copie locale d'abord. Le téléchargement est indépendant de la page ou du worker demandeur
// (un worker d'exécution se ferme dès la fin du programme) : la copie est terminée même s'il disparaît.
// Un même fichier de worker sert plusieurs moteurs, distingués par la fin de l'adresse (#params=…).
// Le worker lit son adresse dans la réponse : on renvoie une réponse sans adresse propre pour qu'il
// garde exactement celle demandée (sinon le moteur JavaScript recevrait celle du pseudocode).
function forClient(request, response) {
  if (request.destination !== "worker" && request.destination !== "sharedworker") return response;
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

const withoutHash = (u) => u.split("#")[0];

async function cacheFirst(cacheName, request, event) {
  const hit = await caches.match(withoutHash(request.url));
  if (hit) return forClient(request, hit);
  const res = await fetch(withoutHash(request.url), { credentials: "same-origin" });
  event.waitUntil(put(cacheName, withoutHash(request.url), res.clone()));
  return forClient(request, res);
}

const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Page « Pas de connexion Internet » : propose les éditeurs déjà gardés sur l'appareil. */
/** Fichiers sauvegardés du compte gardés sur l'appareil (ceux qu'on peut ouvrir sans Internet). */
async function savedFiles() {
  const data = await caches.open(DATA);
  const pages = await caches.open(PAGES);
  const read = async (key, field) => {
    const r = await data.match(key);
    if (!r) return [];
    try {
      const list = (await r.json())[field];
      return Array.isArray(list) ? list : [];
    } catch (_e) {
      return [];
    }
  };
  const rows = [];
  for (const p of await read("/api/programs", "programs"))
    if (await pages.match(`/editeur?programme=${p.id}`)) rows.push({ href: `/editeur?programme=${p.id}`, name: p.title || "Sans titre", tool: "ZENTECH Algo", date: p.updated_at });
  for (const p of await read("/api/projects", "projects"))
    if (await pages.match(`/ide?projet=${p.id}`)) rows.push({ href: `/ide?projet=${p.id}`, name: p.name || "Sans titre", tool: "ZENTECH IDE", date: p.updated_at });
  for (const p of await read("/api/projects?type=larp", "projects"))
    if (await data.match(`/api/projects/${p.id}`)) rows.push({ href: `/flow/classique?projet=${p.id}`, name: p.name || "Sans titre", tool: "Interface LARP", date: p.updated_at });
  return rows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

const shortDate = (d) => {
  try {
    return new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  } catch (_e) {
    return "";
  }
};

async function offlineHtml(reason = "hors_ligne") {
  const cache = await caches.open(PAGES);
  const mark = async (e) => Object.assign({}, e, { ready: Boolean(await cache.match(e.path)) });
  const rows = await Promise.all(EDITORS.map(mark));
  const site = await Promise.all(SITE_PAGES.map(mark));
  const ready = rows.filter((r) => r.ready);
  const missing = rows.filter((r) => !r.ready);
  const card = (r, icon) =>
    `<a class="carte${r.ready ? "" : " absente"}" href="${r.path}"><span class="icone">${icon}</span><span><b>${esc(r.name)}</b><small>${esc(r.ready ? r.info : "Demande Internet : pas encore gardé sur cet appareil")}</small></span></a>`;
  const later = missing.length
    ? `<p class="note">Pas encore sur cet appareil : ${missing.map((r) => esc(r.name)).join(", ")}. Avec Internet, ouvrez votre tableau de bord ZENTECH et touchez « Garder les éditeurs sur cet appareil ». Sur iPhone, faites-le dans l'application de l'écran d'accueil si vous l'utilisez : elle garde sa propre copie.</p>`
    : "";
  const saved = await savedFiles().catch(() => []);
  const fileLink = (f) =>
    `<a class="carte fichier" href="${esc(f.href)}" data-fichier><span class="icone">📄</span><span><b>${esc(f.name)}</b><small>${esc(f.tool)}${f.date ? ` · ${esc(shortDate(f.date))}` : ""}</small></span></a>`;
  const files = saved.length ? `<h2>Mes fichiers sauvegardés (${saved.length})</h2><div data-testid="fichiers-hors-ligne">${saved.map(fileLink).join("")}</div>` : "";
  // Le téléphone dit être connecté : on ne parle pas de « hors ligne » (le site n'a simplement pas répondu).
  const slow = reason === "lent" || self.navigator.onLine !== false;
  const title = reason === "lent" ? "La connexion est trop lente" : slow ? "Le site ne répond pas pour le moment" : "Pas de connexion Internet";
  const intro = slow
    ? "Le site met trop de temps à répondre (forfait épuisé ou réseau faible ?). La page se rouvre toute seule dès que le site répond. En attendant, les pages gardées sur cet appareil s'ouvrent tout de suite."
    : "Votre forfait est peut-être épuisé ou le réseau est coupé. La page se rouvre toute seule au retour d'Internet. En attendant, les pages gardées sur cet appareil s'ouvrent sans Internet.";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0b1020"><title>${title} — ZENTECH</title>
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-family:system-ui,-apple-system,sans-serif;color:#e5e7eb;background:#0b1020;padding:max(20px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom))}
body:before{content:"";position:fixed;inset:0;z-index:-2;background:radial-gradient(circle at 12% 18%,rgba(56,189,248,.28),transparent 45%),radial-gradient(circle at 88% 82%,rgba(168,85,247,.28),transparent 45%),radial-gradient(circle at 70% 10%,rgba(34,197,94,.12),transparent 35%)}
body:after{content:"";position:fixed;inset:0;z-index:-1;opacity:.07;background-image:linear-gradient(rgba(255,255,255,.7) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.7) 1px,transparent 1px);background-size:32px 32px}
main{max-width:440px;margin:0 auto}
.logo{display:inline-flex;align-items:center;gap:8px;font-weight:800;letter-spacing:.08em;color:#7dd3fc}
.signal{width:64px;height:64px;border-radius:20px;display:grid;place-items:center;font-size:32px;margin:22px 0 10px;background:linear-gradient(135deg,#2563eb,#9333ea);box-shadow:0 10px 30px rgba(37,99,235,.35)}
h1{font-size:24px;margin:0 0 6px;color:#fff}
p{margin:0;line-height:1.5;color:#cbd5e1}
h2{font-size:15px;margin:24px 0 8px;color:#fff;text-transform:none}
.carte{display:flex;align-items:center;gap:12px;margin:8px 0;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#fff;text-decoration:none;backdrop-filter:blur(6px)}
.carte:active{transform:scale(.99)}
.carte b{display:block}
.carte small{display:block;color:#a5b4c8;margin-top:2px}
.carte.absente{opacity:.55}
.icone{width:42px;height:42px;flex:none;border-radius:12px;display:grid;place-items:center;font-size:20px;background:rgba(255,255,255,.08)}
.reessayer{display:block;width:100%;margin-top:18px;padding:13px;border:0;border-radius:14px;font:inherit;font-weight:700;color:#fff;background:#2563eb;cursor:pointer}
.note{margin-top:18px;font-size:13px;color:#94a3b8}
</style></head>
<body><main data-testid="page-hors-ligne" data-raison="${reason}">
<span class="logo">ZENTECH</span>
<div class="signal" aria-hidden="true">${slow ? "🐢" : "📡"}</div>
<h1>${title}</h1>
<p>${intro}</p>
<button class="reessayer" type="button" onclick="location.reload()">↻ Réessayer</button>
<h2>Où voulez-vous aller ?</h2>
${site.map((r) => card(r, r.icon)).join("")}
<h2>${ready.length ? "Éditeurs disponibles sans Internet" : "Éditeurs"}</h2>
${rows.map((r) => card(r, "⌨️")).join("")}${files}${later}
</main>
<script>
// Dès que le site répond de nouveau, la page demandée se rouvre toute seule (plus de page « hors ligne » avec Internet).
(function () {
  var busy = false;
  function essai() {
    if (busy || navigator.onLine === false || document.visibilityState === "hidden") return;
    busy = true;
    fetch("/api/version", { cache: "no-store" })
      .then(function (r) {
        // Au plus 3 rechargements de suite (pas de boucle si la page elle-même reste trop lente).
        var n = 0;
        try { n = Number(sessionStorage.getItem("zt:reessai") || 0); } catch (e) {}
        if (r.ok && n < 3) {
          try { sessionStorage.setItem("zt:reessai", String(n + 1)); } catch (e) {}
          location.reload();
        }
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }
  setInterval(essai, 4000);
  window.addEventListener("online", essai);
  document.addEventListener("visibilitychange", essai);
})();
</script></body></html>`;
}

async function page(request, event) {
  const url = new URL(request.url);
  const key = url.pathname; // une copie par page, sans les paramètres
  const offlineOk = OFFLINE_PAGES.includes(url.pathname) || SITE_PAGES.some((p) => p.path === url.pathname);
  const editor = OFFLINE_PAGES.includes(url.pathname) && !url.search;
  // Projet / programme précis : copie à son adresse complète (contenu du compte).
  const userKey = userPageKey(url);
  const saved = async () => (userKey ? await caches.match(userKey) : null) || (offlineOk ? await caches.match(key) : null);
  const choices = async (reason) => new Response(await offlineHtml(reason), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  // Lien ouvert depuis l'extérieur (WhatsApp, adresse tapée…) vers l'accueil : page « Où voulez-vous
  // travailler ? ». (Le service worker relaie la demande : c'est lui qui sait d'où vient la personne.)
  let fromOutside = true;
  try {
    fromOutside = !request.referrer || new URL(request.referrer).origin !== self.location.origin;
  } catch (_e) {
    /* adresse illisible : extérieure */
  }
  const portal = url.pathname === "/" && !url.search && fromOutside;
  const keep = async (res) => {
    // Une page redirigée (vers la connexion) ou la page de bienvenue ne remplace jamais la page demandée.
    if (portal || !res.ok || res.redirected || res.headers.has("X-ZT-Portail")) return;
    if (offlineOk && !url.search) await put(PAGES, key, res.clone());
    if (userKey) await put(PAGES, userKey, res.clone());
  };
  // Coupure passagère (passage Wi-Fi / données mobiles) : un second essai avant d'annoncer « pas de connexion ».
  const get = () => fetch(portal ? new Request("/bienvenue", { credentials: "include" }) : request);
  const retry = () => new Promise((resolve) => setTimeout(resolve, 1500)).then(get);
  const network = get().catch((err) => (self.navigator.onLine === false ? Promise.reject(err) : retry())).then(async (res) => {
    await keep(res);
    return res;
  });
  // Serveur trop lent (forfait épuisé, réseau faible) : copie gardée ou page de choix, sans attendre indéfiniment.
  const copy = editor ? await saved() : null;
  let timer;
  const TIMEOUT = Symbol("lent");
  const slow = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), copy ? EDITOR_FAST_MS : SLOW_MS);
  });
  try {
    const res = await Promise.race([network, slow]);
    clearTimeout(timer);
    if (res !== TIMEOUT) return res;
    // La réponse du réseau, si elle arrive, met la copie à jour pour la prochaine fois.
    if (event) event.waitUntil(network.catch(() => undefined));
    return copy || (await saved()) || (await choices("lent"));
  } catch (_e) {
    clearTimeout(timer);
    return copy || (await saved()) || (await choices("hors_ligne"));
  }
}

self.addEventListener("fetch", (e) => {
  const r = e.request;
  const url = new URL(r.url);
  // Déconnexion : les copies des projets du compte sont effacées de l'appareil.
  if (r.method === "POST" && url.origin === self.location.origin && url.pathname === "/auth/deconnexion") {
    e.waitUntil(clearUserData());
    return;
  }
  if (r.method !== "GET") return;
  // Nouvelle connexion (Google) : on repart sans les copies d'un éventuel autre compte.
  if (url.origin === self.location.origin && url.pathname === "/auth/callback") e.waitUntil(clearUserData());
  if (url.origin === self.location.origin && DATA_API.test(url.pathname)) return e.respondWith(dataFirst(r, e));
  if (CDN_PREFIXES.some((p) => r.url.startsWith(p))) return e.respondWith(cacheFirst(CDN, r, e));
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/admin")) return;
  if (r.mode === "navigate") return e.respondWith(page(r, e));
  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(cacheFirst(STATIC, r, e));
  // Données de navigation de Next.js (RSC) : réseau uniquement.
  if (url.searchParams.has("_rsc") || r.headers.get("RSC")) return;
  if (url.pathname.startsWith("/workers/") || url.pathname.startsWith("/icons/") || url.pathname === "/favicon.ico" || url.pathname.endsWith(".webmanifest")) {
    // Réseau d'abord (mises à jour), copie locale si hors ligne.
    return e.respondWith(
      fetch(r)
        .then((res) => {
          e.waitUntil(put(STATIC, r, res.clone()));
          return res;
        })
        .catch(() => caches.match(r).then((hit) => hit || Response.error())),
    );
  }
});

// « Préparer pour une utilisation sans Internet » : la page envoie la liste des fichiers à garder.
self.addEventListener("message", (e) => {
  const data = e.data || {};
  if (data.type === "precache" && Array.isArray(data.urls)) {
    const port = e.ports && e.ports[0];
    e.waitUntil(
      (async () => {
        let ok = 0;
        for (const u of data.urls) {
          try {
            const url = new URL(u, self.location.origin);
            const sameOrigin = url.origin === self.location.origin;
            const userKey = sameOrigin ? userPageKey(url) : null;
            // Liste / contenu des projets du compte : copie toujours rafraîchie.
            const isData = sameOrigin && DATA_API.test(url.pathname);
            const isPage = sameOrigin && (OFFLINE_PAGES.includes(url.pathname) || Boolean(userKey));
            const cacheName = isData ? DATA : CDN_PREFIXES.some((p) => url.href.startsWith(p)) ? CDN : isPage ? PAGES : STATIC;
            const key = isData ? url.pathname + url.search : userKey !== null ? userKey : isPage ? url.pathname : withoutHash(url.href);
            if (!isPage && !isData && (await caches.match(key))) {
              ok++;
              continue;
            }
            const res = await fetch(withoutHash(url.href), { credentials: "same-origin" });
            if (res.ok && !res.redirected) {
              await (await caches.open(cacheName)).put(key, res);
              ok++;
            }
          } catch (_e) {
            /* fichier ignoré : il sera mis en cache à sa prochaine utilisation */
          }
        }
        if (port) port.postMessage({ type: "precache-done", ok, total: data.urls.length });
      })(),
    );
  }
  if (data.type === "clear-pages") e.waitUntil(caches.delete(PAGES));
  if (data.type === "clear-user-data") e.waitUntil(clearUserData());
});
