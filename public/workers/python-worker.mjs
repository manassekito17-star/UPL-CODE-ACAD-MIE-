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
  // Sortie envoyée au fur et à mesure (le programme tourne dans ce worker : la page reste fluide).
  const live = { stdout: new TextDecoder(), stderr: new TextDecoder() };
  const pending = { stdout: [], stderr: [] };
  let lastFlush = -Infinity;
  let later = 0;
  const flush = () => {
    clearTimeout(later);
    for (const stream of ["stdout", "stderr"]) {
      if (!pending[stream].length) continue;
      const text = live[stream].decode(new Uint8Array(pending[stream]), { stream: true });
      pending[stream] = [];
      if (text) self.postMessage({ type: "sortie", stream, text });
    }
    lastFlush = performance.now();
  };
  const write = (stream, list) => (c) => {
    list.push(c);
    pending[stream].push(c);
    const dt = performance.now() - lastFlush;
    // Fin de ligne : envoi presque immédiat ; sinon au plus toutes les 100 ms (pas de messages par caractère).
    if ((c === 10 && dt > 30) || dt > 100) flush();
    // Reste en attente : envoyé dès que Python laisse la main (fin, input…).
    else if (pending[stream].length === 1) later = setTimeout(flush, 40);
  };
  // time.sleep() : la sortie déjà écrite s'affiche avant la pause, sans attendre la ligne suivante.
  self.__ztFlush = flush;
  py.setStdin({ stdin: () => (pos < lines.length ? lines[pos++] + "\n" : null), autoEOF: true });
  py.setStdout({ raw: write("stdout", out) });
  py.setStderr({ raw: write("stderr", err) });
  const dec = (bytes) => new TextDecoder().decode(new Uint8Array(bytes));
  const [main, ...others] = e.data.files;
  for (const f of others) py.FS.writeFile(f.name, f.content);
  if (!self.__ztSleepPatched) {
    py.runPython("import time as _zt_t\nimport js as _zt_js\n_zt_sleep = _zt_t.sleep\ndef _zt_pause(s):\n    _zt_js.__ztFlush()\n    _zt_sleep(s)\n_zt_t.sleep = _zt_pause\ndel _zt_pause");
    self.__ztSleepPatched = true;
  }
  self.postMessage({ type: "debut" });
  const started = performance.now();
  try {
    // Réinitialise l'espace de noms entre deux exécutions
    await py.runPythonAsync(main.content, { filename: main.name, globals: py.toPy({ __name__: "__main__" }) });
    flush(); // aucun envoi en retard après le résultat (il arriverait pendant l'exécution suivante)
    self.postMessage({ type: "resultat", ok: true, stdout: dec(out), stderr: dec(err), timeMs: Math.round(performance.now() - started) });
  } catch (x) {
    flush();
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
