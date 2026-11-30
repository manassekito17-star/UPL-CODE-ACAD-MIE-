// Python « léger » (Skulpt, ≈ 200 Ko) : répond tout de suite, même sur une connexion lente,
// pendant que le vrai Python (Pyodide, ≈ 6 Mo) se télécharge pour les exécutions suivantes.
// Si le programme utilise quelque chose que Skulpt ne connaît pas, il est relancé avec Pyodide.
// Worker classique (importScripts), fichier servi tel quel.
const SKULPT_URL = "https://cdn.jsdelivr.net/npm/skulpt@1.2.0/dist/";
let loaded = false;

/** Écriture d'un réel exactement comme Python (0.1 + 0.2 → 0.30000000000000004, 1e-05, 1e+16, 3.0). */
function pyFloatRepr(v) {
  if (Number.isNaN(v)) return "nan";
  if (!Number.isFinite(v)) return v > 0 ? "inf" : "-inf";
  if (v === 0) return Object.is(v, -0) ? "-0.0" : "0.0";
  // Chiffres les plus courts qui redonnent le même nombre (même règle que Python).
  const [mant, expStr] = v.toExponential().split("e");
  const exp = Number(expStr);
  const neg = mant.startsWith("-");
  const digits = mant.replace("-", "").replace(".", "");
  const sign = neg ? "-" : "";
  if (exp < -4 || exp >= 16) {
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  if (exp < 0) return `${sign}0.${"0".repeat(-exp - 1)}${digits}`;
  const int = digits.slice(0, exp + 1).padEnd(exp + 1, "0");
  const frac = digits.slice(exp + 1);
  return `${sign}${int}.${frac || "0"}`;
}

/** Arrondi décimal exact au demi pair (règle de Python), à partir des chiffres exacts du réel. */
function roundHalfEven(v, nd) {
  const neg = v < 0;
  const [ip, fp = ""] = Math.abs(v).toFixed(Math.min(100, nd + 60)).split(".");
  const rest = fp.slice(nd);
  let n = BigInt(ip + fp.slice(0, nd));
  const first = rest[0] ?? "0";
  const tie = first === "5" && !/[1-9]/.test(rest.slice(1));
  if (first > "5" || (first === "5" && !tie) || (tie && n % 2n === 1n)) n += 1n;
  const s = n.toString().padStart(nd + 1, "0");
  const r = Number(nd ? `${s.slice(0, -nd)}.${s.slice(-nd)}` : s);
  return neg ? -r : r;
}

function load() {
  if (loaded) return;
  importScripts(`${SKULPT_URL}skulpt.min.js`, `${SKULPT_URL}skulpt-stdlib.js`);
  const proto = self.Sk.builtin.float_.prototype;
  const repr = function () {
    return new self.Sk.builtin.str(pyFloatRepr(this.v));
  };
  proto.tp$repr = repr;
  proto.tp$str = repr;
  if (proto.$r) proto.$r = repr;
  // round(x, n) comme Python : valeur binaire exacte, égalité parfaite → chiffre pair (round(2.675, 2) = 2.67).
  const Sk = self.Sk;
  const original = Sk.builtins.round;
  Sk.builtins.round = new Sk.builtin.func(function (number, ndigits) {
    const nd = ndigits === undefined || ndigits === Sk.builtin.none.none$ ? null : Sk.ffi.remapToJs(ndigits);
    if (number instanceof Sk.builtin.float_ && Number.isInteger(nd) && nd >= 0 && nd <= 40 && Number.isFinite(number.v) && Math.abs(number.v) < 1e21) {
      return new Sk.builtin.float_(roundHalfEven(number.v, nd));
    }
    if (number instanceof Sk.builtin.float_ && nd === null && Number.isFinite(number.v) && Math.abs(number.v) < 1e21) {
      return new Sk.builtin.int_(roundHalfEven(number.v, 0));
    }
    return Sk.misceval.callsimArray(original, ndigits === undefined ? [number] : [number, ndigits]);
  });
  loaded = true;
}

/** Erreur Skulpt → texte proche de Python (« NameError: name 'x' is not defined on line 3 »). */
function describe(e) {
  try {
    if (e && e.tp$name !== undefined) return String(e.toString());
  } catch {
    /* ignoré */
  }
  return String(e?.message ?? e);
}

self.onmessage = async (e) => {
  try {
    load();
  } catch (x) {
    self.postMessage({ type: "resultat", ok: false, indisponible: true, stdout: "", stderr: String(x?.message ?? x) });
    return;
  }
  const Sk = self.Sk;
  const files = new Map();
  for (const f of e.data.files.slice(1)) files.set(f.name.replace(/^\.\//, ""), f.content);
  const main = e.data.files[0];
  const lines = e.data.stdin.replace(/\r\n?/g, "\n").split("\n");
  let pos = 0;
  let out = "";
  // Sortie envoyée au fur et à mesure (au plus toutes les 30 ms).
  let pending = "";
  let lastFlush = -Infinity;
  let later = 0;
  const flush = () => {
    clearTimeout(later);
    if (pending) self.postMessage({ type: "sortie", stream: "stdout", text: pending });
    pending = "";
    lastFlush = performance.now();
  };
  Sk.configure({
    __future__: Sk.python3,
    output: (t) => {
      out += t;
      pending += t;
      if (performance.now() - lastFlush > 30) flush();
      // Reste envoyé dès que Skulpt laisse la main (time.sleep, fin du programme).
      else later = setTimeout(flush, 30);
    },
    inputfunTakesPrompt: true,
    // input("Nom : ") : l'invite s'affiche comme avec Python, la réponse vient des « Entrées du programme ».
    inputfun: (prompt) => {
      out += prompt ?? "";
      pending += prompt ?? "";
      if (pos >= lines.length) throw new Sk.builtin.EOFError("EOF when reading a line");
      return lines[pos++];
    },
    read: (path) => {
      const name = String(path).replace(/^(\.\/|src\/builtin\/|src\/lib\/)/, "");
      if (files.has(name)) return files.get(name);
      if (Sk.builtinFiles?.files[path] !== undefined) return Sk.builtinFiles.files[path];
      throw new Sk.builtin.ImportError(`No module named ${name}`);
    },
    // Même limite que Python complet (programmes longs) ; la personne peut aussi arrêter.
    execLimit: 30_000,
    yieldLimit: null,
  });
  self.postMessage({ type: "debut" });
  const started = performance.now();
  try {
    await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody(main.name.replace(/\.py$/, "") || "__main__", false, main.content, true));
    flush(); // aucun envoi en retard après le résultat (il arriverait pendant l'exécution suivante)
    self.postMessage({ type: "resultat", ok: true, stdout: out, stderr: "", timeMs: Math.round(performance.now() - started) });
  } catch (x) {
    flush();
    const line = x?.traceback?.[0]?.lineno;
    self.postMessage({ type: "resultat", ok: false, stdout: out, stderr: describe(x), errorLine: typeof line === "number" ? line : undefined, timeMs: Math.round(performance.now() - started) });
  }
};
