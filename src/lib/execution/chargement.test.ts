import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Moteur lourd (Python) dont le chargement ne se termine jamais, ou qui plante : plus d'attente sans fin. */
class SilentWorker {
  static last: SilentWorker | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  terminated = false;
  url: string;
  listeners: Array<(e: MessageEvent) => void> = [];
  constructor(url: string) {
    this.url = url;
    SilentWorker.last = this;
  }
  addEventListener(_type: string, fn: (e: MessageEvent) => void) {
    this.listeners.push(fn);
  }
  emit(data: unknown) {
    const e = { data } as MessageEvent;
    this.listeners.forEach((fn) => fn(e));
    this.onmessage?.(e);
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- signature de Worker.postMessage
  postMessage(_msg?: unknown) {
    this.onmessage?.({ data: { type: "statut", message: "Chargement de Python…" } } as MessageEvent);
  }
  terminate() {
    this.terminated = true;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", SilentWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("chargement d'un moteur lourd", () => {
  it("connexion trop lente : message clair après 2 minutes (et statut « connexion lente » avant)", async () => {
    const { runInBrowser, LOAD_TIMEOUT_MS } = await import("./browser");
    const statuts: string[] = [];
    const p = runInBrowser("python", [{ name: "main.py", content: "print(1)" }], "", (m) => statuts.push(m));
    await vi.advanceTimersByTimeAsync(16_000);
    expect(statuts.at(-1)).toMatch(/connexion lente/);
    await vi.advanceTimersByTimeAsync(LOAD_TIMEOUT_MS);
    const r = await p;
    expect(r.status).toBe("erreur_execution");
    expect(r.stderr).toMatch(/Python n'a pas pu se charger/);
    expect(SilentWorker.last?.terminated).toBe(true);
  });

  it("plantage du moteur : message au lieu d'une attente sans fin", async () => {
    const { runInBrowser } = await import("./browser");
    const p = runInBrowser("python", [{ name: "main.py", content: "print(1)" }], "");
    SilentWorker.last!.onerror!({ preventDefault() {} });
    const r = await p;
    expect(r.stderr).toMatch(/s'est arrêté/);
  });

  it("téléchargement qui avance : pas d'arrêt à 2 minutes ; arrêt seulement s'il se bloque", async () => {
    const { runInBrowser, LOAD_TIMEOUT_MS } = await import("./browser");
    const statuts: string[] = [];
    const p = runInBrowser("python", [{ name: "main.py", content: "print(1)" }], "", (m) => statuts.push(m));
    const w = SilentWorker.last!;
    let settled = false;
    void p.then(() => (settled = true));
    // Progression toutes les 30 s pendant plus de 2 minutes : on attend.
    for (let i = 1; i <= 6; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      w.emit({ type: "statut", progression: true, message: `Téléchargement de Python : ${i * 15} %` });
    }
    expect(settled).toBe(false);
    expect(statuts.at(-1)).toMatch(/90 %/);
    expect(LOAD_TIMEOUT_MS).toBeLessThan(180_000);
    // Plus rien pendant 1 minute : arrêt avec explication.
    await vi.advanceTimersByTimeAsync(61_000);
    const r = await p;
    expect(r.stderr).toMatch(/s'est bloqué/);
  });
});

/** Python léger (Skulpt) puis Python complet (Pyodide) : workers simulés selon leur adresse. */
describe("Python : réponse rapide pendant le téléchargement", () => {
  class FakeWorker extends SilentWorker {
    static light: (msg: { files: { content: string }[] }) => unknown = () => ({ type: "resultat", ok: true, stdout: "1\n", stderr: "" });
    postMessage(raw?: unknown) {
      const msg = raw as { files: { content: string }[]; warmup?: boolean };
      if (this.url.includes("leger")) {
        const reply = FakeWorker.light(msg);
        queueMicrotask(() => this.onmessage?.({ data: reply } as MessageEvent));
        return;
      }
      if (msg.warmup) return;
      // Python complet : charge puis exécute.
      queueMicrotask(() => {
        this.emit({ type: "pret" });
        this.emit({ type: "debut" });
        this.emit({ type: "resultat", ok: true, stdout: "complet\n", stderr: "" });
      });
    }
  }
  beforeEach(() => vi.stubGlobal("Worker", FakeWorker));

  it("première exécution : Python léger répond tout de suite", async () => {
    const { runPython } = await import("./browser");
    const r = await runPython([{ name: "main.py", content: "print(1)" }], "");
    expect(r.status).toBe("ok");
    expect(r.stdout).toBe("1\n");
    expect(r.engineLabel).toMatch(/léger/);
  });

  it("fonction que Python léger ne connaît pas : relancé avec Python complet", async () => {
    FakeWorker.light = () => ({ type: "resultat", ok: false, stdout: "", stderr: "SyntaxError: bad input on line 1" });
    const { runPython } = await import("./browser");
    const r = await runPython([{ name: "main.py", content: "match x:\n  case 1: pass" }], "");
    expect(r.stdout).toBe("complet\n");
  });

  it("erreur du programme (NameError) : affichée tout de suite, avec l'explication", async () => {
    FakeWorker.light = () => ({ type: "resultat", ok: false, stdout: "", stderr: "NameError: name 'x' is not defined on line 1", errorLine: 1 });
    const { runPython } = await import("./browser");
    const r = await runPython([{ name: "main.py", content: "print(x)" }], "");
    expect(r.status).toBe("erreur_execution");
    expect(r.stderr).toMatch(/NameError/);
    expect(r.errorLine).toBe(1);
  });
});

describe("Python : sortie au fur et à mesure et bouton « Arrêter »", () => {
  it("la sortie arrive morceau par morceau pendant l'exécution", async () => {
    const { runInBrowser } = await import("./browser");
    const chunks: string[] = [];
    const p = runInBrowser("python", [{ name: "main.py", content: "print(1)" }], "", undefined, undefined, { onOutput: (t) => chunks.push(t) });
    const w = SilentWorker.last!;
    w.emit({ type: "debut" });
    w.emit({ type: "sortie", stream: "stdout", text: "étape 0\n" });
    expect(chunks).toEqual(["étape 0\n"]);
    w.emit({ type: "sortie", stream: "stdout", text: "étape 1\n" });
    w.emit({ type: "resultat", ok: true, stdout: "étape 0\nétape 1\n", stderr: "" });
    const r = await p;
    expect(chunks).toEqual(["étape 0\n", "étape 1\n"]);
    expect(r.stdout).toBe("étape 0\nétape 1\n");
  });

  it("« Arrêter » détruit le moteur tout de suite et garde la sortie déjà affichée", async () => {
    const { runInBrowser } = await import("./browser");
    const ac = new AbortController();
    const p = runInBrowser("python", [{ name: "main.py", content: "while True: print(1)" }], "", undefined, undefined, { signal: ac.signal });
    const w = SilentWorker.last!;
    w.emit({ type: "debut" });
    w.emit({ type: "sortie", stream: "stdout", text: "1\n1\n" });
    ac.abort();
    const r = await p;
    expect(r.status).toBe("arrete");
    expect(r.stdout).toBe("1\n1\n");
    expect(w.terminated).toBe(true);
  });
});
