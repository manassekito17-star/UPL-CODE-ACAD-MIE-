import { describe, expect, it } from "vitest";
import { EDITORS, languagesFor } from "./catalog";
import { cloudWorks, filterWorks, localWorks, type KeyStore } from "./recent";

function store(entries: Record<string, unknown>): KeyStore {
  const keys = Object.keys(entries);
  return { length: keys.length, key: (i) => keys[i] ?? null, getItem: (k) => (k in entries ? JSON.stringify(entries[k]) : null) };
}

describe("centre de travail : éditeur puis langages compatibles", () => {
  it("chaque éditeur propose seulement ses propres langages", () => {
    expect(languagesFor("ide").map((l) => l.id)).toEqual(["python", "javascript", "java", "c", "php", "sql", "kplus"]);
    expect(languagesFor("web").map((l) => l.id)).toEqual(["html", "css", "javascript", "php"]);
    expect(languagesFor("bdd").map((l) => l.id)).toEqual(["sql", "php"]);
    expect(languagesFor("algo").map((l) => l.id)).toContain("pseudocode");
    expect(languagesFor("larp").map((l) => l.id)).toEqual(["pseudocode"]);
    // Pas de langage d'un autre éditeur : aucun Python dans Web Studio ni de C dans la base de données.
    expect(languagesFor("web").some((l) => l.id === "python")).toBe(false);
    expect(languagesFor("bdd").some((l) => l.id === "c")).toBe(false);
  });
  it("chaque langage ouvre un vrai éditeur de la plateforme", () => {
    for (const e of EDITORS) for (const l of e.languages) expect(l.href, `${e.id}/${l.id}`).toMatch(/^\/(ide|editeur|flow|laboratoire|texte)\b/);
  });
});

describe("vos travaux récents", () => {
  const local = localWorks(
    store({
      "upl:ide:brouillon:local-python": { name: "Projet Python", at: "2026-11-30T10:00:00Z", snapshot: { files: [] } },
      "upl:ide:brouillon:local": { name: "Projet local", at: "2026-11-29T10:00:00Z", snapshot: { files: [] } },
      "zentech:algo:brouillon:langage:pseudocode": { files: [{ name: "algorithme.algo" }], at: "2026-11-28T10:00:00Z" },
      "upl:larp:courant": { name: "Factorielle", docs: [] },
      "autre:cle": { x: 1 },
    }),
  );
  const cloud = cloudWorks({
    projects: [{ id: "p1", name: "Site restaurant", template: "web", updated_at: "2026-11-30T12:00:00Z" }],
    programs: [{ id: "g1", title: "Moyenne", language_id: "pseudocode", updated_at: "2026-11-27T12:00:00Z" }],
  });

  it("brouillons de l'appareil et projets du compte, chacun avec son éditeur, son langage et sa reprise", () => {
    expect(local.map((w) => [w.editor, w.language, w.href])).toEqual([
      ["ide", "python", "/ide?langage=python"],
      ["web", "web", "/ide?langage=web"],
      ["algo", "pseudocode", "/editeur?langage=pseudocode"],
      ["larp", "pseudocode", "/flow/classique"],
    ]);
    expect(cloud.map((w) => [w.where, w.href, "api" in w.remove ? w.remove.api : ""])).toEqual([
      ["compte", "/ide?projet=p1", "/api/projects/p1"],
      ["compte", "/editeur?programme=g1", "/api/programs/g1"],
    ]);
  });

  it("recherche, filtre par éditeur, favoris en tête et tri par date", () => {
    const all = [...local, ...cloud];
    expect(filterWorks(all, { sort: "recent" }).map((w) => w.name).slice(0, 2)).toEqual(["Site restaurant", "Projet Python"]);
    expect(filterWorks(all, { query: "moy" }).map((w) => w.name)).toEqual(["Moyenne"]);
    expect(filterWorks(all, { editor: "algo" }).map((w) => w.name)).toEqual(["algorithme.algo", "Moyenne"]);
    const fav = new Set(["programme:g1"]);
    expect(filterWorks(all, { favorites: fav })[0].name).toBe("Moyenne");
    expect(filterWorks(all, { favorites: fav, onlyFavorites: true }).map((w) => w.name)).toEqual(["Moyenne"]);
    expect(filterWorks(all, { sort: "nom" })[0].name).toBe("algorithme.algo");
  });
});
