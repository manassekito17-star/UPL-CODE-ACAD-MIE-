import { describe, expect, it, vi } from "vitest";

describe("compléments pour les anciens téléphones", () => {
  it("matchAll fonctionne même si le navigateur ne l'a pas", async () => {
    const original = String.prototype.matchAll;
    // @ts-expect-error simulation d'un ancien navigateur
    delete String.prototype.matchAll;
    try {
      vi.resetModules();
      await import("./polyfills");
      const found = [..."a1 b22 c".matchAll(/\d+/g)].map((m) => [m[0], m.index]);
      expect(found).toEqual([["1", 1], ["22", 4]]);
      expect([..."x".matchAll(/(?:)/g)].length).toBe(2);
    } finally {
      Object.defineProperty(String.prototype, "matchAll", { configurable: true, writable: true, value: original });
    }
  });
});
