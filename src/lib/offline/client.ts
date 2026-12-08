"use client";

/**
 * Utilisation sans Internet de ZENTECH IDE (côté navigateur) : enregistrement du
 * service worker et préparation (téléchargement) des fichiers nécessaires.
 */

export const OFFLINE_READY_KEY = "upl:hors-ligne:pret";

export function offlineSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "caches" in window;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!offlineSupported()) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

/** Fichiers déjà chargés par la page (scripts, styles, polices, éditeur) à garder sur l'appareil. */
function loadedResources(): string[] {
  const urls = new Set<string>(["/ide", "/editeur", "/laboratoire", "/flow", "/flow/classique", "/workers/python-worker.mjs", "/workers/kplus-worker.mjs", "/workers/kplus-moteur.json", "/favicon.ico", "/ide.webmanifest", "/icons/ide-192.png", "/icons/ide-512.png", "/editeur.webmanifest", "/icons/editeur-v2-192.png", "/icons/editeur-v2-512.png"]);
  for (const e of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) {
    const u = e.name;
    if (u.startsWith(`${location.origin}/_next/static/`) || u.startsWith("https://cdn.jsdelivr.net/npm/monaco-editor@") || u.startsWith("https://cdn.jsdelivr.net/npm/pyodide@") || u.startsWith("https://cdn.jsdelivr.net/npm/skulpt@")) urls.add(u);
  }
  return [...urls];
}

/**
 * Enregistre les adresses des workers créés pendant la préparation (moteurs d'exécution).
 * Les fichiers qu'un worker charge ne passent pas toujours par le service worker :
 * on lit leur liste dans l'adresse du worker pour les télécharger explicitement.
 */
function trackWorkers(): () => string[] {
  const Original = window.Worker;
  const seen: string[] = [];
  class Tracked extends Original {
    constructor(url: string | URL, options?: WorkerOptions) {
      seen.push(String(url));
      super(url, options);
    }
  }
  window.Worker = Tracked;
  return () => {
    window.Worker = Original;
    const files = new Set<string>();
    for (const raw of seen) {
      let u: URL;
      try {
        u = new URL(raw, location.href);
      } catch {
        continue;
      }
      if (u.origin !== location.origin) continue;
      files.add(u.pathname);
      // (Sans « matchAll », absent des anciens navigateurs.)
      for (const m of decodeURIComponent(u.hash).match(/\/_next\/static\/[^"',\]\s]+/g) || []) files.add(m);
    }
    return [...files];
  };
}

/**
 * Charge une page dans un cadre invisible pour que tous ses fichiers (y compris ceux
 * chargés à la demande, comme l'éditeur de code) passent par le service worker et soient gardés.
 */
function warmPage(path: string, timeoutMs = 25_000): Promise<void> {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.src = path;
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1024px;height:768px;border:0;visibility:hidden";
    const started = Date.now();
    const done = () => {
      clearInterval(timer);
      frame.remove();
      resolve();
    };
    // Prêt quand l'éditeur de code de la page est affiché (puis un court délai pour ses modules).
    const timer = setInterval(() => {
      let ready = false;
      try {
        // Éditeur de code (Monaco), fenêtre de l'interface LARP ou bibliothèque de Flow Studio.
        ready = Boolean(frame.contentDocument?.querySelector('.monaco-editor, [data-testid="larp-fenetre"], [data-testid="bibliotheque"]'));
      } catch {
        /* cadre inaccessible */
      }
      if (ready) {
        clearInterval(timer);
        // Une exécution charge le moteur de la page (interpréteur, exécution pas à pas), qui est alors gardé lui aussi.
        try {
          const run = [...(frame.contentDocument?.querySelectorAll("button") ?? [])].find((el) => /^▶/.test(el.textContent?.trim() ?? ""));
          run?.click();
        } catch {
          /* bouton introuvable */
        }
        setTimeout(done, 4000);
      } else if (Date.now() - started > timeoutMs) done();
    }, 300);
    document.body.appendChild(frame);
  });
}

async function sendPrecache(urls: string[]): Promise<{ ok: number; total: number }> {
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active;
  if (!worker) throw new Error("Service hors ligne indisponible.");
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    // Le service worker peut être remplacé pendant l'envoi (mise à jour) : pas d'attente sans fin.
    const timer = setTimeout(() => reject(new Error("Le service hors ligne n'a pas répondu.")), 120_000);
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve({ ok: e.data.ok, total: e.data.total });
    };
    worker.postMessage({ type: "precache", urls }, [channel.port2]);
  });
}

export interface PrepareStep {
  label: string;
  done: boolean;
}

/**
 * Télécharge tout ce qu'il faut pour utiliser ZENTECH IDE sans Internet :
 * pages et fichiers de l'application, coloration et analyse de chaque langage
 * de l'éditeur, et (facultatif) Python.
 * `loadLanguages` crée un modèle par langage pour que l'éditeur charge ses modules ;
 * `warmPython` exécute un petit programme Python pour télécharger Python.
 */
export async function prepareOffline(opts: {
  loadLanguages: () => Promise<void>;
  warmPython?: () => Promise<void>;
  /** Autres moteurs à télécharger (PHP, SQLite…). */
  extraEngines?: Array<{ label: string; run: () => Promise<void> }>;
  onStep: (label: string) => void;
}): Promise<{ ok: number; total: number }> {
  if (!offlineSupported()) throw new Error("Ce navigateur ne permet pas l'utilisation hors ligne.");
  await registerServiceWorker();
  const stopTracking = trackWorkers();
  let workerFiles: string[] = [];
  try {
    opts.onStep("Langages de l'éditeur (coloration, suggestions, erreurs)…");
    await opts.loadLanguages();
    opts.onStep("ZENTECH Algo, interface LARP, Flow Studio et laboratoire…");
    for (const path of ["/editeur", "/flow/classique", "/flow", "/laboratoire"]) await warmPage(path);
    if (opts.warmPython) {
      opts.onStep("Python (environ 10 Mo)…");
      await opts.warmPython();
    }
    for (const engine of opts.extraEngines ?? []) {
      opts.onStep(engine.label);
      await engine.run();
    }
  } finally {
    workerFiles = stopTracking();
  }
  opts.onStep("Enregistrement sur cet appareil…");
  // Les fichiers chargés juste avant (page et moteurs d'exécution) sont gardés sur l'appareil.
  const r = await sendPrecache([...loadedResources(), ...workerFiles]);
  try {
    localStorage.setItem(OFFLINE_READY_KEY, JSON.stringify({ at: new Date().toISOString(), python: Boolean(opts.warmPython) }));
  } catch {
    /* facultatif */
  }
  return r;
}

export function offlineReadyInfo(): { at: string; python: boolean } | null {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_READY_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Réponse servie par la copie de l'appareil (pas de connexion Internet). */
export const isOfflineCopy = (res: Response) => res.headers.get("X-UPL-Hors-Ligne") === "1";

/**
 * Garde sur l'appareil des pages de projets / programmes du compte (ex. « /ide?projet=… »)
 * pour les rouvrir sans Internet. Sans effet hors ligne ou sans service worker.
 */
export function keepForOffline(urls: string[]) {
  if (!offlineSupported() || !navigator.onLine || !urls.length) return;
  void navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: "precache", urls })).catch(() => undefined);
}

/** Version du service worker : une nouvelle version garde de nouveau les éditeurs (copie précédente effacée). */
export const AUTO_OFFLINE_VERSION = "v6";
const AUTO_KEY = `upl:hors-ligne:auto:${AUTO_OFFLINE_VERSION}`;
const RETRY_KEY = "upl:hors-ligne:essai";
let autoRunning = false;

/** Éditeurs utilisables sans Internet (mêmes adresses que dans le service worker). */
export const OFFLINE_EDITORS = [
  { path: "/ide", name: "ZENTECH IDE" },
  { path: "/editeur", name: "ZENTECH Algo" },
  { path: "/flow/classique", name: "Interface LARP" },
  { path: "/flow", name: "ZENTECH Flow Studio" },
  { path: "/laboratoire", name: "Laboratoire d'algorithmique" },
] as const;

export type OfflineState = { status: "inactif" | "en-cours" | "pret" | "erreur"; current?: string; ready: string[] };
export const OFFLINE_EVENT = "upl:hors-ligne";
const emit = (detail: OfflineState) => window.dispatchEvent(new CustomEvent<OfflineState>(OFFLINE_EVENT, { detail }));

/** Éditeurs dont la page est réellement gardée sur cet appareil (lecture directe de la copie). */
export async function editorsOnDevice(): Promise<string[]> {
  if (!offlineSupported()) return [];
  const found = await Promise.all(OFFLINE_EDITORS.map(async (e) => ((await caches.match(e.path).catch(() => undefined)) ? (e.path as string) : null)));
  return found.filter((p): p is string => Boolean(p));
}

/**
 * Garde automatiquement les éditeurs sur l'appareil : à chaque visite avec Internet d'un étudiant
 * connecté, si un éditeur manque dans la copie de l'appareil (première visite, nouvelle version,
 * copie effacée par le téléphone), chaque éditeur manquant est chargé en arrière-plan dans un cadre
 * invisible pour que ses fichiers passent par le service worker. `force` : demandé par l'étudiant
 * (bouton « Garder les éditeurs »), sans attente entre deux essais.
 */
export async function autoPrepareOffline(loggedIn: boolean, opts: { force?: boolean; resume?: boolean } = {}) {
  if (!loggedIn || autoRunning || !offlineSupported() || !navigator.onLine || window !== window.top) return;
  let forcedTest = false;
  try {
    forcedTest = localStorage.getItem("upl:test:auto-hors-ligne") === "1";
  } catch {
    return;
  }
  // Tests automatisés : seulement sur demande (sinon chaque test téléchargerait tous les éditeurs).
  if (navigator.webdriver && !forcedTest && !opts.force) return;
  // Économiseur de données activé : on n'utilise pas le forfait sans demande.
  if (!opts.force && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
  autoRunning = true;
  try {
    await navigator.serviceWorker.ready;
    let ready = await editorsOnDevice();
    const missing = OFFLINE_EDITORS.filter((e) => !ready.includes(e.path));
    if (!missing.length) {
      localStorage.setItem(AUTO_KEY, localStorage.getItem(AUTO_KEY) ?? new Date().toISOString());
      emit({ status: "pret", ready });
      return;
    }
    // Échec récent : nouvel essai automatique au plus toutes les 10 minutes.
    // (Sauf au retour d'Internet : un téléchargement coupé par la perte de connexion reprend tout de suite.)
    if (!opts.force && !opts.resume) {
      const last = Number(sessionStorage.getItem(RETRY_KEY) ?? 0);
      if (Date.now() - last < 10 * 60_000) return;
    }
    sessionStorage.setItem(RETRY_KEY, String(Date.now()));
    const stopTracking = trackWorkers();
    let workerFiles: string[] = [];
    let interrupted = false;
    try {
      for (const e of missing) {
        if (!navigator.onLine) {
          interrupted = true;
          break;
        }
        emit({ status: "en-cours", current: e.name, ready });
        await warmPage(e.path);
        ready = await editorsOnDevice();
      }
    } finally {
      workerFiles = stopTracking();
    }
    // Pages des éditeurs comprises : gardées même si leur cadre n'a pas fini de charger.
    await sendPrecache([...loadedResources(), ...workerFiles, "/reprendre"]);
    ready = await editorsOnDevice();
    const complete = ready.length === OFFLINE_EDITORS.length;
    if (complete || interrupted) sessionStorage.removeItem(RETRY_KEY);
    if (complete) localStorage.setItem(AUTO_KEY, new Date().toISOString());
    emit({ status: complete ? "pret" : "erreur", ready });
  } catch {
    emit({ status: "erreur", ready: await editorsOnDevice().catch(() => []) });
  } finally {
    autoRunning = false;
  }
}

const FILES_KEY = "upl:hors-ligne:fichiers";
const FILES_COUNT_KEY = "upl:hors-ligne:fichiers:nb";
let filesRunning = false;

export type SavedFilesState = { status: "inactif" | "en-cours" | "pret" | "erreur"; count: number };
export const FILES_EVENT = "upl:hors-ligne:fichiers";
const emitFiles = (detail: SavedFilesState) => window.dispatchEvent(new CustomEvent<SavedFilesState>(FILES_EVENT, { detail }));

/** Nombre de fichiers sauvegardés gardés sur l'appareil lors de la dernière mise à jour. */
export function savedFilesCount(): number {
  try {
    return Number(localStorage.getItem(FILES_COUNT_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

/**
 * Garde sur l'appareil les fichiers sauvegardés du compte, pour les regarder et les ouvrir sans
 * Internet : listes « Mes programmes » (ZENTECH Algo), projets de ZENTECH IDE et de l'interface LARP,
 * puis le contenu des plus récents. Au plus toutes les 15 minutes (ou tout de suite avec `force`).
 */
export async function keepSavedFilesOffline(loggedIn: boolean, opts: { force?: boolean } = {}) {
  if (!loggedIn || filesRunning || !offlineSupported() || !navigator.onLine || window !== window.top) return;
  try {
    if (navigator.webdriver && !opts.force && localStorage.getItem("upl:test:auto-hors-ligne") !== "1") return;
    if (!opts.force && Date.now() - Number(localStorage.getItem(FILES_KEY) ?? 0) < 15 * 60_000) return;
  } catch {
    return;
  }
  filesRunning = true;
  emitFiles({ status: "en-cours", count: savedFilesCount() });
  try {
    await navigator.serviceWorker.ready;
    // Lecture par le service worker : chaque liste est gardée au passage (copie « hors ligne »).
    const list = async <T,>(url: string, key: string): Promise<T[]> => {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`${url} : ${res.status}`);
      if (isOfflineCopy(res)) throw new Error("Pas de connexion Internet.");
      return (((await res.json()) as Record<string, T[]>)[key] ?? []) as T[];
    };
    type Row = { id: string };
    const programs = (await list<Row>("/api/programs", "programs")).slice(0, 30);
    const projects = (await list<Row>("/api/projects", "projects")).slice(0, 20);
    const larp = (await list<Row>("/api/projects?type=larp", "projects")).slice(0, 20);
    // Listes comprises : gardées explicitement (pas seulement au passage de la lecture ci-dessus).
    const lists = ["/api/programs", "/api/projects", "/api/projects?type=larp"];
    const urls = [...lists, ...programs.map((p) => `/editeur?programme=${p.id}`), ...projects.map((p) => `/ide?projet=${p.id}`), ...larp.map((p) => `/api/projects/${p.id}`)];
    await sendPrecache(urls);
    // Vérification : ce qui manque dans la copie de l'appareil est demandé une seconde fois.
    const missing = async () => (await Promise.all(urls.map(async (u) => ((await caches.match(u).catch(() => undefined)) ? null : u)))).filter((u): u is string => Boolean(u));
    let absent = await missing();
    if (absent.length) {
      await sendPrecache(absent);
      absent = await missing();
    }
    const r = { ok: urls.length - lists.length - absent.filter((u) => !lists.includes(u)).length };
    localStorage.setItem(FILES_KEY, String(Date.now()));
    localStorage.setItem(FILES_COUNT_KEY, String(r.ok));
    emitFiles({ status: "pret", count: r.ok });
  } catch {
    // Nouvel essai à la prochaine visite (ou avec le bouton « Mettre à jour »).
    emitFiles({ status: "erreur", count: savedFilesCount() });
  } finally {
    filesRunning = false;
  }
}
