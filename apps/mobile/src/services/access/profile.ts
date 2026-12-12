/**
 * Profil d'accès à ZENORA DESIGN (inscription obligatoire avant l'éditeur).
 * Fonctions pures : validation et normalisation des champs du formulaire.
 * Les contraintes reprennent celles de la table Supabase public.zenora_profils.
 */

/** Les 26 provinces de la République démocratique du Congo. */
export const PROVINCES_RDC = [
  'Kinshasa',
  'Kongo-Central',
  'Kwango',
  'Kwilu',
  'Mai-Ndombe',
  'Kasaï',
  'Kasaï-Central',
  'Kasaï-Oriental',
  'Lomami',
  'Sankuru',
  'Maniema',
  'Sud-Kivu',
  'Nord-Kivu',
  'Ituri',
  'Haut-Uele',
  'Tshopo',
  'Bas-Uele',
  'Nord-Ubangi',
  'Mongala',
  'Sud-Ubangi',
  'Équateur',
  'Tshuapa',
  'Tanganyika',
  'Haut-Lomami',
  'Lualaba',
  'Haut-Katanga',
] as const;

export type ProvinceRdc = (typeof PROVINCES_RDC)[number];

export interface ProfileInput {
  nom: string;
  prenom: string;
  poste: string;
  province: string;
  telephone: string;
  consentement: boolean;
}

export interface Profile {
  id: string;
  nom: string;
  prenom: string;
  poste: string;
  province: ProvinceRdc;
  telephone: string;
  consentementLe: string;
}

export type ProfileField = keyof ProfileInput;
export type ProfileErrors = Partial<Record<ProfileField, string>>;

/**
 * Numéro au format international : « 0812345678 » et « 243 81 234 5678 »
 * deviennent « +243812345678 ». Espaces, points, tirets et parenthèses sont
 * ignorés. Renvoie null si le numéro n'a pas 9 à 15 chiffres.
 */
export function normalizePhone(raw: string): string | null {
  const compact = raw.replace(/[\s.\-()]/g, '');
  let value = compact;
  if (/^00[0-9]+$/.test(value)) value = `+${value.slice(2)}`;
  else if (/^0[0-9]{9}$/.test(value)) value = `+243${value.slice(1)}`;
  else if (/^243[0-9]{9}$/.test(value)) value = `+${value}`;
  return /^\+?[0-9]{9,15}$/.test(value) ? value : null;
}

const between = (value: string, min: number, max: number) => {
  const length = value.trim().length;
  return length >= min && length <= max;
};

/** Contrôle le formulaire ; un objet vide signifie que tout est valide. */
export function validateProfile(input: ProfileInput): ProfileErrors {
  const errors: ProfileErrors = {};
  if (!between(input.nom, 1, 60)) errors.nom = 'Indiquez votre nom (60 caractères au plus).';
  if (!between(input.prenom, 1, 60)) errors.prenom = 'Indiquez votre prénom (60 caractères au plus).';
  if (!between(input.poste, 2, 80)) errors.poste = 'Indiquez votre poste ou métier (2 à 80 caractères).';
  if (!(PROVINCES_RDC as readonly string[]).includes(input.province)) errors.province = 'Choisissez votre province.';
  if (normalizePhone(input.telephone) === null)
    errors.telephone = 'Numéro invalide. Exemple : 0812345678 ou +243812345678.';
  if (!input.consentement) errors.consentement = 'Vous devez accepter l’enregistrement de ces informations.';
  return errors;
}

/** Ligne à enregistrer dans public.zenora_profils. */
export function toRow(id: string, input: ProfileInput, now: Date) {
  return {
    id,
    nom: input.nom.trim(),
    prenom: input.prenom.trim(),
    poste: input.poste.trim(),
    province: input.province,
    telephone: normalizePhone(input.telephone) ?? '',
    consentement_le: now.toISOString(),
    maj_le: now.toISOString(),
  };
}

/** Lecture prudente d'un profil mis en cache (données venant du stockage local). */
export function parseCachedProfile(text: string | null): Profile | null {
  if (!text) return null;
  try {
    const p = JSON.parse(text) as Partial<Profile>;
    if (
      typeof p.id === 'string' &&
      typeof p.nom === 'string' &&
      typeof p.prenom === 'string' &&
      typeof p.poste === 'string' &&
      typeof p.telephone === 'string' &&
      typeof p.consentementLe === 'string' &&
      (PROVINCES_RDC as readonly string[]).includes(p.province ?? '')
    ) {
      return p as Profile;
    }
  } catch {
    // Contenu illisible : traité comme absent.
  }
  return null;
}
