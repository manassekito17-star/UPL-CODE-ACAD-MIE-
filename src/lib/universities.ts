/**
 * Établissement universitaire déclaré par chaque inscrit. Les inscrits actuels étudient à l'UPL ;
 * d'autres universités rejoignent la plateforme : la liste propose les principales, et « Autre »
 * permet d'écrire le nom exact. Comme le reste du profil, c'est une information déclarative.
 */
export const DEFAULT_UNIVERSITY = "Université Protestante de Lubumbashi (UPL)";

export const UNIVERSITIES = [
  DEFAULT_UNIVERSITY,
  "Université de Lubumbashi (UNILU)",
  "Université Nouveaux Horizons (UNH)",
  "Université de Likasi (UNILI)",
  "Université de Kinshasa (UNIKIN)",
  "Université Pédagogique Nationale (UPN)",
  "Université Protestante au Congo (UPC)",
  "Université Catholique du Congo (UCC)",
  "Université Libre de Kinshasa (ULK)",
  "Université de Kisangani (UNIKIS)",
  "Université Officielle de Bukavu (UOB)",
  "Université Catholique de Bukavu (UCB)",
] as const;

/** Valeur spéciale de la liste : la personne écrit le nom de son université. */
export const OTHER_UNIVERSITY = "autre";

/** Université choisie dans la liste, ou écrite par la personne (« Autre »), nettoyée. */
export function resolveUniversity(choice: string | null | undefined, other: string | null | undefined): string {
  const raw = choice === OTHER_UNIVERSITY ? (other ?? "") : (choice ?? "");
  return raw.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 160);
}

/** Libellé court pour les tableaux (« UPL », « UNILU »… ou le nom complet). */
export function universityShort(name: string | null | undefined): string {
  if (!name) return "—";
  return /\(([^)]+)\)\s*$/.exec(name)?.[1] ?? name;
}
