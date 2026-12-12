/**
 * Page d'administration : calculs sur la liste des inscrits (fonctions pures).
 */

export interface Registrant {
  id: string;
  nom: string;
  prenom: string;
  poste: string;
  province: string;
  telephone: string;
  creeLe: string;
}

/** Ligne brute de public.zenora_profils. */
export interface RegistrantRow {
  id: string;
  nom: string;
  prenom: string;
  poste: string;
  province: string;
  telephone: string;
  cree_le: string;
}

export const fromRow = (r: RegistrantRow): Registrant => ({
  id: r.id,
  nom: r.nom,
  prenom: r.prenom,
  poste: r.poste,
  province: r.province,
  telephone: r.telephone,
  creeLe: r.cree_le,
});

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Recherche (nom, prénom, poste, téléphone ; sans accents ni casse) et filtre de province. */
export function filterRegistrants(list: readonly Registrant[], query: string, province: string | null): Registrant[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const digits = query.replace(/\D/g, '');
  return list.filter((r) => {
    if (province && r.province !== province) return false;
    if (words.length === 0) return true;
    const hay = fold(`${r.nom} ${r.prenom} ${r.poste} ${r.telephone}`);
    if (words.every((w) => hay.includes(w))) return true;
    return digits.length >= 3 && r.telephone.replace(/\D/g, '').includes(digits);
  });
}

/** Clé de jour AAAA-MM-JJ dans le fuseau de l'appareil. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface AdminSummary {
  total: number;
  today: number;
  last7Days: number;
  /** Les `days` derniers jours, du plus ancien au plus récent (aujourd'hui inclus). */
  perDay: { day: string; count: number }[];
  /** Provinces présentes, de la plus représentée à la moins représentée. */
  perProvince: { province: string; count: number }[];
}

export function summarize(list: readonly Registrant[], now: Date, days = 14): AdminSummary {
  const counts = new Map<string, number>();
  const provinces = new Map<string, number>();
  for (const r of list) {
    const key = dayKey(new Date(r.creeLe));
    counts.set(key, (counts.get(key) ?? 0) + 1);
    provinces.set(r.province, (provinces.get(r.province) ?? 0) + 1);
  }
  const perDay: { day: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    perDay.push({ day: key, count: counts.get(key) ?? 0 });
  }
  return {
    total: list.length,
    today: perDay[perDay.length - 1]?.count ?? 0,
    last7Days: perDay.slice(-7).reduce((sum, d) => sum + d.count, 0),
    perDay,
    perProvince: [...provinces.entries()]
      .map(([province, count]) => ({ province, count }))
      .sort((a, b) => b.count - a.count || a.province.localeCompare(b.province, 'fr')),
  };
}

/** Export CSV (séparateur « ; », lisible par Excel en français ; BOM UTF-8 pour les accents). */
export function toCsv(list: readonly Registrant[]): string {
  const cell = (v: string) => {
    // Une cellule qui commence par = + - @ serait interprétée comme une formule par un tableur.
    const safe = /^[=+\-@]/.test(v) && !/^\+[0-9]+$/.test(v) ? `'${v}` : v;
    return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ['Nom', 'Prénom', 'Poste', 'Province', 'Téléphone', 'Inscrit le'];
  const lines = list.map((r) =>
    [r.nom, r.prenom, r.poste, r.province, r.telephone, r.creeLe].map(cell).join(';'),
  );
  return '﻿' + [header.join(';'), ...lines].join('\r\n');
}
