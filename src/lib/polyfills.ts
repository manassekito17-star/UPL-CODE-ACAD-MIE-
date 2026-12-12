/**
 * Compléments pour les anciens téléphones (iOS 12, Android Chrome < 73) : fonctions récentes
 * utilisées par l'application et absentes de ces navigateurs. (Next.js fournit déjà les autres.)
 */
if (typeof String.prototype.matchAll !== "function") {
  Object.defineProperty(String.prototype, "matchAll", {
    configurable: true,
    writable: true,
    value: function matchAll(this: string, re: RegExp) {
      const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
      const copy = new RegExp(re.source, flags);
      const found: RegExpExecArray[] = [];
      let m: RegExpExecArray | null;
      while ((m = copy.exec(String(this))) !== null) {
        found.push(m);
        if (m[0] === "") copy.lastIndex++;
      }
      return found[Symbol.iterator]();
    },
  });
}

export {};
