import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "acorn";
import { describe, expect, it } from "vitest";

// Le service worker (public/sw.js) est servi tel quel, sans transformation : il doit rester lisible
// par les anciens téléphones (iOS 12, anciens Android). Sinon il ne s'installe pas et rien ne marche hors ligne.
describe("service worker compatible avec les anciens navigateurs", () => {
  it("s'écrit en JavaScript 2017 (sans ?., ??, catch sans variable, 8_000, {...objet})", () => {
    const code = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
    expect(() => parse(code, { ecmaVersion: 2017 })).not.toThrow();
  });
});
