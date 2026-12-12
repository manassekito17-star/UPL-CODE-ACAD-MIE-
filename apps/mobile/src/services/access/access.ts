import { Platform } from 'react-native';

import { appelApi, nouvelIdentifiant } from './api';
import { normalizePhone, parseCachedProfile, type Profile, type ProfileInput, type ProvinceRdc } from './profile';
import { accessStorage } from './storage';

/**
 * Connexion à ZENORA DESIGN.
 *
 * Inscription par formulaire : le profil est envoyé à la fonction serveur
 * /api/inscription (hébergée sur Vercel), qui le valide et l'enregistre dans
 * un stockage privé. Seul l'administrateur peut relire la liste des inscrits.
 * Les comptes de l'académie ne sont pas concernés.
 *
 * Les projets et les photos ne sont jamais envoyés : ils restent sur l'appareil.
 */

/** Clé du profil mis en cache sur l'appareil. */
export const PROFILE_CACHE_KEY = 'zenora.acces.profil';
/** Identifiant aléatoire de cet appareil (permet de corriger son profil sans doublon). */
export const DEVICE_ID_KEY = 'zenora.acces.appareil';

/** Profil de cet appareil, ou null si personne n'est inscrit ici. */
export function readCachedProfile(): Profile | null {
  return parseCachedProfile(accessStorage.get(PROFILE_CACHE_KEY));
}

/** Erreur affichable telle quelle dans le formulaire. */
export class AccessError extends Error {}

function deviceId(): string {
  const known = accessStorage.get(DEVICE_ID_KEY);
  if (known && /^[0-9a-f-]{36}$/.test(known)) return known;
  const id = nouvelIdentifiant();
  accessStorage.set(DEVICE_ID_KEY, id);
  return id;
}

/**
 * Enregistre le profil (formulaire déjà validé par validateProfile) et le
 * garde en cache. Lève une AccessError au message compréhensible.
 */
export async function registerWithForm(input: ProfileInput, now = new Date()): Promise<Profile> {
  const id = deviceId();
  const result = await appelApi<{ id: string; creeLe: string; telephone: string }>('inscription', {
    body: {
      id,
      nom: input.nom,
      prenom: input.prenom,
      poste: input.poste,
      province: input.province,
      telephone: input.telephone,
      consentement: input.consentement,
      plateforme: Platform.OS,
    },
  });
  if (result.status === 0)
    throw new AccessError('Connexion au serveur impossible. Vérifiez votre connexion Internet puis réessayez.');
  if (!result.data) throw new AccessError(result.erreur ?? `L’inscription a échoué (${result.status}). Réessayez dans un instant.`);
  const profile: Profile = {
    id,
    nom: input.nom.trim(),
    prenom: input.prenom.trim(),
    poste: input.poste.trim(),
    province: input.province as ProvinceRdc,
    telephone: result.data.telephone || normalizePhone(input.telephone) || '',
    consentementLe: now.toISOString(),
  };
  accessStorage.set(PROFILE_CACHE_KEY, JSON.stringify(profile));
  return profile;
}

/** Déconnexion : oublie le profil de cet appareil (les projets restent). */
export async function signOutDevice(): Promise<void> {
  accessStorage.remove(PROFILE_CACHE_KEY);
  // Session de l'ancien service d'inscription, devenue inutile.
  accessStorage.remove('zenora.acces.session');
}
