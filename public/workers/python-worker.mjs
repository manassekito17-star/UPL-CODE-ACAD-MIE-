// Python dans le navigateur grâce à Pyodide (CPython compilé en WebAssembly).
// Fichier servi tel quel (worker de type « module », exigé par Pyodide) :
// il n'est pas transformé par le bundler.
// Utilisé quand le service d'exécution serveur n'est pas configuré, ou sans compte.
const PYODIDE_URL = "https://cdn.jsdelivr.net/npm/pyodide@314.0.7/";

// Gros fichiers téléchargés la première fois (tailles une fois décompressés) : la progression est affichée.
const BIG_FILES = [
  ["pyodide.asm.wasm", 9_598_218],
  ["python_stdlib.zip", 2_545_637],
];
const mo = (n) => (n / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 });

/**
 * Télécharge d'abord les gros fichiers en affichant la progression (« 42 % ») ; ils restent ensuite
 * dans le cache (service worker / navigateur) et Pyodide les relit aussitôt.
 */
async function prefetch() {
  const total = BIG_FILES.reduce((n, [, size]) => n + size, 0);
  const done = BIG_FILES.map(() => 0);
  let last = 0;
  const report = () => {
    const now = Date.now();
    if (now - last < 400) return;
    last = now;
    const got = Math.min(total, done.reduce((a, b) => a + b, 0));
    self.postMessage({ type: "statut", progression: true, message: `Téléchargement de Python : ${Math.floor((got / total) * 100)} % (${mo(got)} / ${mo(total)} Mo) — la première fois seulement.` });
  };
  await Promise.all(
    BIG_FILES.map(async ([name], i) => {
      const res = await fetch(PYODIDE_URL + name);
      if (!res.ok || !res.body) throw new Error(`${name} : ${res.status}`);
      const reader = res.body.getReader();
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        done[i] += value.byteLength;
        report();
      }
    }),
  );
}

let pyodidePromise = null;
function getPyodide() {
  pyodidePromise ??= prefetch()
    .catch(() => undefined) // Pyodide réessaiera lui-même et donnera l'erreur exacte.
    .then(() => {
      self.postMessage({ type: "statut", progression: true, message: "Démarrage de Python…" });
      return import(`${PYODIDE_URL}pyodide.mjs`);
    })
    .then((m) => m.loadPyodide({ indexURL: PYODIDE_URL }))
    .then((py) => {
      self.postMessage({ type: "pret" });
      return py;
    });
  return pyodidePromise;
}

self.onmessage = async (e) => {
  let py;
  try {
    self.postMessage({ type: "statut", message: "Chargement de Python…" });
    py = await getPyodide();
  } catch (x) {
    pyodidePromise = null;
    console.error("[python-worker]", x);
    self.postMessage({ type: "resultat", ok: false, stdout: "", stderr: "Impossible de charger Python dans le navigateur (connexion internet requise la première fois)." });
    return;
  }
  if (e.data.warmup) return;
  const out = [];
  const err = [];
  const lines = e.data.stdin.replace(/\r\n?/g, "\n").split("\n");
  let pos = 0;
  py.setStdin({ stdin: () => (pos < lines.length ? lines[pos++] + "\n" : null), autoEOF: true });
  py.setStdout({ raw: (c) => void out.push(c) });
  py.setStderr({ raw: (c) => void err.push(c) });
  const dec = (bytes) => new TextDecoder().decode(new Uint8Array(bytes));
  const [main, ...others] = e.data.files;
  for (const f of others) py.FS.writeFile(f.name, f.content);
  self.postMessage({ type: "debut" });
  const started = performance.now();
  try {
    // Réinitialise l'espace de noms entre deux exécutions
    await py.runPythonAsync(main.content, { filename: main.name, globals: py.toPy({ __name__: "__main__" }) });
    self.postMessage({ type: "resultat", ok: true, stdout: dec(out), stderr: dec(err), timeMs: Math.round(performance.now() - started) });
  } catch (x) {
    const message = String(x?.message ?? x);
    const idx = message.indexOf(`File "${main.name}"`);
    const trimmed = idx >= 0 ? `Traceback (most recent call last):\n  ${message.slice(idx)}` : message;
    const m = new RegExp(`File "${main.name.replace(".", "\\.")}", line (\\d+)`).exec(message);
    self.postMessage({
      type: "resultat",
      ok: false,
      stdout: dec(out),
      stderr: dec(err) + trimmed.trim(),
      errorLine: m ? Number(m[1]) : undefined,
      timeMs: Math.round(performance.now() - started),
    });
  }
};
