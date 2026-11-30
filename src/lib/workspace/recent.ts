import type { EditorId } from "./catalog";

/**
 * « Vos travaux récents » : les brouillons gardés sur cet appareil par chaque éditeur
 * et les projets / programmes enregistrés dans le compte. Rien n'est inventé : chaque
 * élément correspond à une donnée réellement enregistrée.
 */
export interface RecentWork {
  /** Clé stable (favoris, suppression). */
  key: string;
  name: string;
  editor: EditorId;
  language: string;
  /** Date de dernière modification (ISO), si l'éditeur l'enregistre. */
  at: string | null;
  /** « compte » : enregistré dans le compte ; « appareil » : brouillon de cet appareil. */
  where: "compte" | "appareil";
  href: string;
  /** Suppression : clé de stockage local ou adresse de l'API du compte. */
  remove: { local: string } | { api: string };
}

/** Accès minimal au stockage (localStorage ou faux stockage dans les tests). */
export interface KeyStore {
  length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
}

const LANG_NAMES: Record<string, string> = {
  web: "HTML / CSS / JS",
  python: "Python",
  javascript: "JavaScript",
  java: "Java",
  c: "C",
  php: "PHP",
  sql: "SQL",
  kplus: "K+",
  algorithmique: "Pseudocode",
  pseudocode: "Pseudocode",
  html: "HTML",
  css: "CSS",
  vierge: "Projet vierge",
  import: "Projet importé",
};
export const languageName = (id: string) => LANG_NAMES[id] ?? id;

function json<T>(s: string | null): T | null {
  try {
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

const editorOfTemplate = (t: string): EditorId => (t === "web" ? "web" : t === "sql" ? "bdd" : "ide");

/** Brouillons gardés sur l'appareil par les éditeurs. */
export function localWorks(store: KeyStore): RecentWork[] {
  const out: RecentWork[] = [];
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k) keys.push(k);
  }
  for (const k of keys) {
    // ZENTECH IDE : un projet local par langage (« local » = site web).
    const ide = /^upl:ide:brouillon:(local(?:-([a-z+]+))?)$/.exec(k);
    if (ide) {
      const d = json<{ name?: string; at?: string; snapshot?: { files?: unknown[] } }>(store.getItem(k));
      if (!d?.snapshot) continue;
      const lang = ide[2] ?? "web";
      out.push({ key: `local:${k}`, name: d.name || "Projet local", editor: editorOfTemplate(lang), language: lang, at: d.at ?? null, where: "appareil", href: `/ide?langage=${lang}`, remove: { local: k } });
      continue;
    }
    // ZENTECH Algo : brouillon par langage.
    const algo = /^zentech:algo:brouillon:langage:([a-z+]+)$/.exec(k);
    if (algo) {
      const d = json<{ files?: { name: string }[]; at?: string }>(store.getItem(k));
      if (!d?.files?.length) continue;
      out.push({ key: `local:${k}`, name: d.files[0].name, editor: "algo", language: algo[1], at: d.at ?? null, where: "appareil", href: `/editeur?langage=${algo[1]}`, remove: { local: k } });
      continue;
    }
    if (k === "upl:larp:courant") {
      const d = json<{ name?: string; docs?: unknown[] }>(store.getItem(k));
      if (d?.docs) out.push({ key: `local:${k}`, name: d.name || "Projet LARP", editor: "larp", language: "pseudocode", at: null, where: "appareil", href: "/flow/classique", remove: { local: k } });
      continue;
    }
    if (k === "zentech:labo:brouillon") {
      const d = json<{ code?: string }>(store.getItem(k));
      if (d?.code) out.push({ key: `local:${k}`, name: "Algorithme du laboratoire", editor: "labo", language: "pseudocode", at: null, where: "appareil", href: "/laboratoire", remove: { local: k } });
      continue;
    }
    if (k === "upl:flow:projets") {
      const list = json<{ id: string; name: string; updatedAt?: string }[]>(store.getItem(k)) ?? [];
      // Un seul élément pour Flow Studio : il rouvre ses organigrammes (le plus récent en premier).
      const last = [...list].sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))[0];
      if (last) out.push({ key: `local:${k}`, name: list.length > 1 ? `${last.name} (+${list.length - 1})` : last.name, editor: "flow", language: "pseudocode", at: last.updatedAt ?? null, where: "appareil", href: "/flow", remove: { local: k } });
    }
  }
  return out;
}

export interface CloudRows {
  projects?: { id: string; name: string; template?: string | null; updated_at: string }[];
  larp?: { id: string; name: string; updated_at: string }[];
  programs?: { id: string; title: string; language_id: string; updated_at: string }[];
}

/** Projets et programmes enregistrés dans le compte. */
export function cloudWorks(rows: CloudRows): RecentWork[] {
  const out: RecentWork[] = [];
  for (const p of rows.projects ?? []) {
    const t = p.template ?? "import";
    out.push({ key: `projet:${p.id}`, name: p.name || "Sans titre", editor: editorOfTemplate(t), language: t, at: p.updated_at, where: "compte", href: `/ide?projet=${p.id}`, remove: { api: `/api/projects/${p.id}` } });
  }
  for (const p of rows.larp ?? []) {
    out.push({ key: `larp:${p.id}`, name: p.name || "Sans titre", editor: "larp", language: "pseudocode", at: p.updated_at, where: "compte", href: `/flow/classique?projet=${p.id}`, remove: { api: `/api/projects/${p.id}` } });
  }
  for (const p of rows.programs ?? []) {
    out.push({ key: `programme:${p.id}`, name: p.title || "Sans titre", editor: "algo", language: p.language_id, at: p.updated_at, where: "compte", href: `/editeur?programme=${p.id}`, remove: { api: `/api/programs/${p.id}` } });
  }
  return out;
}

export type SortOrder = "recent" | "ancien" | "nom";

/** Recherche, filtre par éditeur, favoris d'abord, puis tri. */
export function filterWorks(list: RecentWork[], opts: { query?: string; editor?: EditorId | "tous"; favorites?: Set<string>; onlyFavorites?: boolean; sort?: SortOrder }): RecentWork[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const fav = opts.favorites ?? new Set<string>();
  const rows = list.filter(
    (w) =>
      (!opts.editor || opts.editor === "tous" || w.editor === opts.editor) &&
      (!opts.onlyFavorites || fav.has(w.key)) &&
      (!q || w.name.toLowerCase().includes(q) || languageName(w.language).toLowerCase().includes(q)),
  );
  const sort = opts.sort ?? "recent";
  rows.sort((a, b) => {
    const fa = fav.has(a.key) ? 0 : 1;
    const fb = fav.has(b.key) ? 0 : 1;
    if (fa !== fb) return fa - fb;
    if (sort === "nom") return a.name.localeCompare(b.name, "fr");
    const da = a.at ?? "";
    const db = b.at ?? "";
    return sort === "recent" ? db.localeCompare(da) : da.localeCompare(db);
  });
  return rows;
}
