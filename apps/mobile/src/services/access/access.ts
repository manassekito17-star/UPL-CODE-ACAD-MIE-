import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { parseCachedProfile, toRow, type Profile, type ProfileInput, type ProvinceRdc } from './profile';
import { accessStorage } from './storage';

/**
 * Connexion à ZENORA DESIGN.
 *
 * Inscription par formulaire : une session Supabase anonyme est ouverte
 * (métadonnée app = 'zenora', qui empêche la création d'un compte de
 * l'académie), puis le profil est enregistré dans public.zenora_profils.
 * Seul son propriétaire peut le lire ou le modifier (règles RLS).
 *
 * Les projets et les photos ne sont jamais envoyés : ils restent sur l'appareil.
 */

/** Adresse publique du projet Supabase. */
export const SUPABASE_URL = 'https://csclwkrumkpbskeajbhu.supabase.co';
/** Clé publiable : conçue pour le navigateur, l'accès aux données dépend des règles RLS. */
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_ePFZ7pnbKZFsIHqGoieIuQ_mvioup_y';

/** Clé du profil mis en cache sur l'appareil. */
export const PROFILE_CACHE_KEY = 'zenora.acces.profil';

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storage: {
          getItem: (key) => accessStorage.get(key),
          setItem: (key, value) => accessStorage.set(key, value),
          removeItem: (key) => accessStorage.remove(key),
        },
        storageKey: 'zenora.acces.session',
      },
    });
  }
  return client;
}

/** Profil de cet appareil, ou null si personne n'est inscrit ici. */
export function readCachedProfile(): Profile | null {
  return parseCachedProfile(accessStorage.get(PROFILE_CACHE_KEY));
}

/** Erreur affichable telle quelle dans le formulaire. */
export class AccessError extends Error {}

function explain(error: unknown): AccessError {
  const status = (error as { status?: number } | null)?.status;
  const message = (error as { message?: string } | null)?.message ?? '';
  if (status === 429 || /rate limit/i.test(message))
    return new AccessError('Trop d’inscriptions depuis ce réseau. Réessayez dans quelques minutes.');
  if (/fetch|network|load failed|timeout/i.test(message) || status === 0 || status === undefined)
    return new AccessError('Connexion au serveur impossible. Vérifiez votre connexion Internet puis réessayez.');
  return new AccessError(`L’inscription a échoué (${status ?? 'erreur'}). Réessayez dans un instant.`);
}

/**
 * Enregistre le profil (formulaire déjà validé par validateProfile) et le
 * garde en cache. Lève une AccessError au message compréhensible.
 */
export async function registerWithForm(input: ProfileInput, now = new Date()): Promise<Profile> {
  const supabase = getClient();
  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    userId = data.session?.user.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) {
    const { data, error } = await supabase.auth.signInAnonymously({
      options: { data: { app: 'zenora', plateforme: Platform.OS } },
    });
    if (error || !data.user) throw explain(error);
    userId = data.user.id;
  }
  const row = toRow(userId, input, now);
  const { error } = await supabase.from('zenora_profils').upsert(row, { onConflict: 'id' });
  if (error) throw explain(error);
  const profile: Profile = {
    id: userId,
    nom: row.nom,
    prenom: row.prenom,
    poste: row.poste,
    province: row.province as ProvinceRdc,
    telephone: row.telephone,
    consentementLe: row.consentement_le,
  };
  accessStorage.set(PROFILE_CACHE_KEY, JSON.stringify(profile));
  return profile;
}

/** Déconnexion : oublie le profil et la session de cet appareil (les projets restent). */
export async function signOutDevice(): Promise<void> {
  accessStorage.remove(PROFILE_CACHE_KEY);
  try {
    await getClient().auth.signOut({ scope: 'local' });
  } catch {
    // Hors ligne : la session locale est quand même effacée ci-dessous.
  }
  accessStorage.remove('zenora.acces.session');
}
