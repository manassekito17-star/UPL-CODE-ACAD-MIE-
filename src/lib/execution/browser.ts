"use client";

import { pythonHint } from "./python-hints";
import type { LanguageId } from "@/content/types";
import { runKPlus, runKPlusTest } from "@/lib/kplus";
import type { ExecutionResult, SourceFile } from "./types";

// Python : 30 s (programmes longs) ; la personne peut l'arrêter à tout moment (bouton « Arrêter »).
const TIMEOUT_MS: Record<string, number> = { pseudocode: 8000, javascript: 5000, python: 30_000, php: 10000, sql: 8000 };

/** Suivi d'une exécution : sortie au fur et à mesure, et arrêt demandé par la personne. */
export interface RunControls {
  /** Morceau de sortie reçu pendant l'exécution ; « reset » : la sortie affichée repart de zéro. */
  onOutput?: (text: string, stream: "stdout" | "stderr" | "reset") => void;
  signal?: AbortSignal;
}

const stopped = (stdout: string, timeMs: number | null = null): ExecutionResult => ({
  status: "arrete",
  stdout,
  stderr: "Programme arrêté.",
  compileOutput: "",
  timeMs,
  memoryKb: null,
  engine: "navigateur",
});
/** Chargement d'un moteur lourd (Python ≈ 12 Mo, PHP…) la première fois : au-delà, on arrête et on explique. */
export const LOAD_TIMEOUT_MS = 120_000;
const ENGINE_NAMES: Partial<Record<LanguageId, string>> = { python: "Python", php: "PHP", sql: "SQLite" };

/** Langages pour lesquels le serveur a indiqué d'exécuter dans le navigateur (pendant cette visite). */
const BROWSER_ONLY = new Set<LanguageId>();

/** Moteurs chargés une fois puis réutilisés (Pyodide, PHP, SQLite). */
const PERSISTENT: Partial<Record<LanguageId, Worker | null>> = {};
/** Python complet (Pyodide) chargé dans cette page : il répond alors tout de suite. */
let pythonReady = false;
/** Chargement : arrêt seulement si plus rien n'arrive pendant ce délai (le téléchargement avance sinon). */
const STALL_MS = 60_000;
const isPersistent = (l: LanguageId) => l === "python" || l === "php" || l === "sql";

function createWorker(language: LanguageId): Worker {
  switch (language) {
    case "pseudocode":
      return new Worker(new URL("../../workers/pseudocode.worker.ts", import.meta.url), { type: "module" });
    case "javascript":
      return new Worker(new URL("../../workers/javascript.worker.ts", import.meta.url), { type: "module" });
    case "python":
      // Fichier statique (public/workers) : Pyodide exige un worker de type module.
      if (!PERSISTENT.python) {
        pythonReady = false;
        const w = new Worker("/workers/python-worker.mjs", { type: "module" });
        w.addEventListener("message", (e: MessageEvent) => {
          if (e.data?.type === "pret" && PERSISTENT.python === w) pythonReady = true;
        });
        PERSISTENT.python = w;
      }
      return PERSISTENT.python;
    case "php":
      // Vrai PHP 8.3 compilé en WebAssembly (php-wasm), avec PDO SQLite.
      return (PERSISTENT.php ??= new Worker("/workers/php-worker.mjs", { type: "module" }));
    case "sql":
      // Vrai moteur SQLite compilé en WebAssembly (sql.js).
      return (PERSISTENT.sql ??= new Worker("/workers/sql-worker.js"));
    default:
      throw new Error("Langage non exécutable dans le navigateur");
  }
}

/** Précharge un moteur lourd (Python, PHP, SQLite) pour accélérer la première exécution. */
export function warmupEngine(language: LanguageId) {
  if (!isPersistent(language)) return;
  try {
    createWorker(language).postMessage({ files: [], stdin: "", warmup: true });
  } catch {
    /* ignoré */
  }
}

/** Précharge Python (Pyodide) pour accélérer la première exécution. */
export function warmupPython() {
  warmupEngine("python");
}

/** Nom affiché du moteur navigateur. */
const ENGINE_LABELS: Partial<Record<LanguageId, string>> = { php: "PHP 8.3 (WebAssembly)" };

/**
 * Exécute un programme dans un Web Worker isolé du reste de la page.
 * Le worker est détruit si le temps limite est dépassé.
 */
export function runInBrowser(
  language: LanguageId,
  files: SourceFile[],
  stdin: string,
  onStatus?: (message: string) => void,
  seed?: number,
  controls: RunControls = {},
): Promise<ExecutionResult> {
  // K+ : son moteur gère son propre worker ; ici, exécution « test »
  // (sortie, ou description de la page pour un programme web).
  if (language === "kplus") return runKPlusTest(files, stdin, onStatus);
  return new Promise((resolve) => {
    if (controls.signal?.aborted) return resolve(stopped(""));
    const worker = createWorker(language);
    const persistent = isPersistent(language);
    let streamed = "";
    let started = 0;
    const onAbort = () => {
      // Arrêt immédiat : le worker est détruit (un programme bloqué ne peut pas s'arrêter seul).
      worker.terminate();
      if (persistent) PERSISTENT[language] = null;
      if (language === "python") pythonReady = false;
      finish(stopped(streamed, started ? Math.round(performance.now() - started) : null));
    };
    controls.signal?.addEventListener("abort", onAbort, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const engine = ENGINE_NAMES[language];

    const finish = (r: ExecutionResult) => {
      controls.signal?.removeEventListener("abort", onAbort);
      if (timer) clearTimeout(timer);
      clearTimeout(loadTimer);
      clearTimeout(slowTimer);
      worker.onmessage = null;
      worker.onerror = null;
      if (!persistent) worker.terminate();
      resolve(r);
    };
    /** Moteur perdu (chargement trop long, plantage) : on l'arrête et le prochain essai repart de zéro. */
    const fail = (stderr: string) => {
      worker.terminate();
      if (persistent) PERSISTENT[language] = null;
      if (language === "python") pythonReady = false;
      finish({ status: "erreur_execution", stdout: "", stderr, compileOutput: "", timeMs: null, memoryKb: null, engine: "navigateur" });
    };
    // Chargement : jamais d'attente sans fin (connexion lente ou coupée pendant le téléchargement).
    if (engine) {
      slowTimer = setTimeout(() => onStatus?.(`Chargement de ${engine}… connexion lente : patientez (la première fois seulement, ensuite ${engine} reste sur l'appareil).`), 15_000);
      loadTimer = setTimeout(
        () => fail(`${engine} n'a pas pu se charger en ${LOAD_TIMEOUT_MS / 60_000} minutes : la connexion est trop lente ou a été coupée. Réessayez avec une meilleure connexion (Wi-Fi) : une fois chargé, ${engine} reste sur l'appareil et fonctionne même sans Internet.`),
        LOAD_TIMEOUT_MS,
      );
    }
    const arm = () => {
      timer = setTimeout(() => {
        worker.terminate();
        if (persistent) PERSISTENT[language] = null;
        finish({
          status: "temps_depasse",
          stdout: "",
          stderr: `Temps limite dépassé (${TIMEOUT_MS[language] / 1000} s) : le programme a été arrêté. Vérifiez qu'il n'y a pas de boucle infinie.`,
          compileOutput: "",
          timeMs: TIMEOUT_MS[language],
          memoryKb: null,
          engine: language === "pseudocode" ? "interpreteur" : "navigateur",
        });
      }, TIMEOUT_MS[language]);
    };

    worker.onmessage = (e: MessageEvent) => {
      const d = e.data;
      if (d?.type === "pret") return;
      if (d?.type === "sortie") {
        if (d.stream === "stdout") streamed += d.text;
        controls.onOutput?.(d.text, d.stream === "stderr" ? "stderr" : "stdout");
        return;
      }
      if (d?.type === "statut") {
        onStatus?.(d.message);
        // Le téléchargement avance : le délai repart (arrêt seulement si tout se bloque).
        if (d.progression && engine) {
          clearTimeout(slowTimer);
          clearTimeout(loadTimer);
          loadTimer = setTimeout(() => fail(`Le téléchargement de ${engine} s'est bloqué (connexion coupée ou trop faible). Réessayez : ce qui a déjà été téléchargé est gardé.`), STALL_MS);
        }
        return;
      }
      if (d?.type === "debut") {
        started = performance.now();
        clearTimeout(loadTimer);
        clearTimeout(slowTimer);
        arm();
        return;
      }
      if (language === "pseudocode") {
        const err = d.error as { kind: string; message: string; line: number; hint?: string } | null;
        const msg = err ? `${err.kind === "syntaxe" ? "Erreur de syntaxe" : "Erreur"}${err.line ? ` (ligne ${err.line})` : ""} : ${err.message}` : "";
        finish({
          status: d.ok ? "ok" : /Limite d'exécution/.test(err?.message ?? "") ? "temps_depasse" : err?.kind === "syntaxe" ? "erreur_compilation" : "erreur_execution",
          stdout: d.stdout,
          stderr: err && err.kind !== "syntaxe" ? msg : "",
          compileOutput: err?.kind === "syntaxe" ? msg : "",
          timeMs: d.timeMs,
          memoryKb: null,
          engine: "interpreteur",
          errorLine: err?.line || undefined,
          hint: err?.hint,
        });
        return;
      }
      // PHP : une erreur d'analyse (Parse error) est l'équivalent d'une erreur de compilation.
      const parse = language === "php" && d.parse;
      finish({
        status: d.ok ? "ok" : parse ? "erreur_compilation" : "erreur_execution",
        stdout: parse ? "" : d.stdout ?? "",
        stderr: parse ? "" : d.stderr ?? "",
        compileOutput: parse ? `${d.stdout ?? ""}${d.stderr ?? ""}`.trim() : "",
        timeMs: d.timeMs ?? null,
        memoryKb: null,
        engine: "navigateur",
        engineLabel: d.engineLabel ?? ENGINE_LABELS[language],
        errorLine: d.errorLine,
        // Python : explication en français des erreurs courantes (sous le message d'origine).
        hint: d.hint ?? (language === "python" && !d.ok ? pythonHint(d.stderr || d.stdout || "") : undefined),
        tables: d.tables,
        schema: d.schema,
        log: d.log,
      });
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      // Moteur lourd planté (mémoire du téléphone insuffisante…) : il est relancé au prochain essai.
      if (engine) return fail(`Le moteur ${engine} s'est arrêté (mémoire de l'appareil insuffisante ?). Fermez d'autres applications puis réessayez.${e.message ? `\n(${e.message})` : ""}`);
      finish({ status: "erreur_interne", stdout: "", stderr: e.message || "Erreur du moteur d'exécution.", compileOutput: "", timeMs: null, memoryKb: null, engine: "navigateur" });
    };

    if (language === "sql") {
      // Base neuve à chaque exécution ; la zone « Entrée » peut contenir des données de départ.
      worker.postMessage({ files, setup: stdin });
    } else if (persistent) {
      // Le délai ne démarre qu'au signal « debut » : le chargement du moteur peut prendre quelques secondes.
      worker.postMessage({ files, stdin });
    } else {
      arm();
      worker.postMessage({ code: files[0]?.content ?? "", stdin, seed });
    }
  });
}

export interface RunOutcome {
  result: ExecutionResult | null;
  error?: string;
}

/**
 * Exécute un programme : sur le serveur (Judge0) quand c'est possible,
 * sinon dans le navigateur pour le pseudocode, Python et JavaScript.
 */
export async function runProgram(
  language: LanguageId,
  files: SourceFile[],
  stdin: string,
  opts: { programId?: string; onStatus?: (m: string) => void; seed?: number } & RunControls = {},
): Promise<RunOutcome> {
  if (language === "pseudocode") {
    // L'interpréteur de la plateforme tourne directement dans le navigateur : réponse instantanée.
    return { result: await runInBrowser("pseudocode", files, stdin, undefined, opts.seed) };
  }
  if (language === "kplus") {
    // Le moteur K+ tourne dans le navigateur (même hors ligne) ; un programme
    // web renvoie aussi sa page, affichée et utilisable.
    return { result: await runKPlus(files, stdin, opts.onStatus) };
  }
  if (language === "php" || language === "sql") {
    // PHP et SQL ne sont jamais exécutés sur le serveur de la plateforme :
    // le code de l'étudiant tourne dans un Web Worker isolé de son navigateur.
    return { result: await runInBrowser(language, files, stdin, opts.onStatus) };
  }
  // Sans Internet : Python et JavaScript tournent sur l'appareil ; le C et le Java demandent le serveur.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    if (language === "python") return { result: await runPython(files, stdin, opts.onStatus, opts) };
    if (language === "javascript") return { result: await runInBrowser(language, files, stdin, opts.onStatus) };
    return { result: null, error: "Hors connexion : le C et le Java s'exécutent sur le serveur de la plateforme. Reconnectez-vous à Internet pour les lancer (le pseudocode, Python, JavaScript et les pages web fonctionnent sans Internet)." };
  }
  // Le serveur a déjà répondu « exécutez dans le navigateur » pour ce langage : pas de requête inutile.
  if (BROWSER_ONLY.has(language)) {
    return { result: language === "python" ? await runPython(files, stdin, opts.onStatus, opts) : await runInBrowser(language, files, stdin, opts.onStatus) };
  }
  try {
    const res = await fetch("/api/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language, files, stdin, programId: opts.programId }),
    });
    const data = await res.json();
    if (res.ok) return { result: data as ExecutionResult };
    if (data.fallback === "navigateur") {
      BROWSER_ONLY.add(language);
      return { result: language === "python" ? await runPython(files, stdin, opts.onStatus, opts) : await runInBrowser(language, files, stdin, opts.onStatus) };
    }
    return { result: null, error: data.error ?? "Exécution impossible." };
  } catch {
    if (language === "python") return { result: await runPython(files, stdin, opts.onStatus, opts) };
    if (language === "javascript") {
      return { result: await runInBrowser(language, files, stdin, opts.onStatus) };
    }
    return { result: null, error: "Connexion au serveur impossible. Le C et le Java demandent Internet ; le pseudocode, Python et JavaScript fonctionnent sans connexion." };
  }
}

/** Erreurs du Python léger qui peuvent venir de ses limites (et non du programme) : on vérifie avec Python complet. */
const LIGHT_LIMITS = /^(SyntaxError|ImportError|ModuleNotFoundError|NotImplementedError|AttributeError|InternalError|ExternalError|SuspensionError)\b|not (yet )?(implemented|supported)/im;

interface LightOutcome {
  ok: boolean;
  /** Le moteur léger n'a pas pu se charger. */
  indisponible?: boolean;
  /** Arrêté par la personne. */
  arrete?: boolean;
  stdout: string;
  stderr: string;
  errorLine?: number;
  timeMs?: number;
}

/** Python léger (Skulpt) dans un worker à usage unique, limité dans le temps. */
function runLight(files: SourceFile[], stdin: string, controls: RunControls = {}): Promise<LightOutcome> {
  return new Promise((resolve) => {
    let worker: Worker;
    let streamed = "";
    try {
      worker = new Worker("/workers/python-leger-worker.js");
    } catch {
      resolve({ ok: false, indisponible: true, stdout: "", stderr: "" });
      return;
    }
    const onAbort = () => done({ ok: false, arrete: true, stdout: streamed, stderr: "" });
    const done = (r: LightOutcome) => {
      clearTimeout(timer);
      controls.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      resolve(r);
    };
    controls.signal?.addEventListener("abort", onAbort, { once: true });
    // Chargement (≈ 200 Ko) + exécution (30 s au plus) : au-delà, on passe au Python complet.
    const timer = setTimeout(() => done({ ok: false, indisponible: true, stdout: "", stderr: "" }), 40_000);
    worker.onmessage = (e: MessageEvent) => {
      if (e.data?.type === "sortie") {
        streamed += e.data.text;
        controls.onOutput?.(e.data.text, "stdout");
      } else if (e.data?.type === "resultat") done(e.data as LightOutcome);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      done({ ok: false, indisponible: true, stdout: "", stderr: "" });
    };
    worker.postMessage({ files, stdin });
  });
}

/**
 * Python dans le navigateur. Tant que le vrai Python (≈ 6 Mo) n'est pas encore chargé, le programme
 * tourne aussitôt avec Python léger (≈ 200 Ko) pendant que le vrai Python se télécharge en arrière-plan ;
 * si le programme dépasse ce que sait faire Python léger, il est relancé avec le vrai Python.
 */
export async function runPython(files: SourceFile[], stdin: string, onStatus?: (message: string) => void, controls: RunControls = {}): Promise<ExecutionResult> {
  if (pythonReady) return runInBrowser("python", files, stdin, onStatus, undefined, controls);
  warmupEngine("python");
  onStatus?.("Exécution rapide (Python léger) pendant le téléchargement de Python complet…");
  const light = await runLight(files, stdin, controls);
  if (light.arrete) return stopped(light.stdout, light.timeMs ?? null);
  if (/^TimeLimitError\b/m.test(light.stderr)) {
    // Programme trop long (ou boucle infinie) : même limite qu'avec Python complet, sans tout relancer.
    return { status: "temps_depasse", stdout: light.stdout, stderr: `Temps limite dépassé (${TIMEOUT_MS.python / 1000} s) : le programme a été arrêté. Vérifiez qu'il n'y a pas de boucle infinie.`, compileOutput: "", timeMs: TIMEOUT_MS.python, memoryKb: null, engine: "navigateur", engineLabel: "Python léger" };
  }
  if (light.ok) {
    return { status: "ok", stdout: light.stdout, stderr: "", compileOutput: "", timeMs: light.timeMs ?? null, memoryKb: null, engine: "navigateur", engineLabel: "Python léger (Python complet en téléchargement)" };
  }
  const limit = light.indisponible || LIGHT_LIMITS.test(light.stderr);
  if (!limit) {
    // Erreur du programme lui-même (NameError, ZeroDivisionError…) : affichée tout de suite.
    return {
      status: "erreur_execution",
      stdout: light.stdout,
      stderr: light.stderr,
      compileOutput: "",
      timeMs: light.timeMs ?? null,
      memoryKb: null,
      engine: "navigateur",
      engineLabel: "Python léger",
      errorLine: light.errorLine,
      hint: pythonHint(light.stderr),
    };
  }
  // Fonction avancée ou erreur de syntaxe : le vrai Python décide (avec la progression du téléchargement).
  controls.onOutput?.("", "reset");
  const full = await runInBrowser("python", files, stdin, onStatus, undefined, controls);
  const notLoaded = !pythonReady && full.status === "erreur_execution" && !full.stdout && /charger|téléchargement/i.test(full.stderr);
  if (notLoaded && !light.indisponible) {
    return { status: "erreur_execution", stdout: light.stdout, stderr: `${light.stderr}\n\n(${full.stderr})`, compileOutput: "", timeMs: light.timeMs ?? null, memoryKb: null, engine: "navigateur", engineLabel: "Python léger", errorLine: light.errorLine, hint: pythonHint(light.stderr) };
  }
  return full;
}
