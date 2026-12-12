import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './access';
import { fromRow, type Registrant, type RegistrantRow } from './adminStats';
import { accessStorage } from './storage';

/**
 * Administration : connexion par e-mail et mot de passe, puis lecture de la
 * liste des inscrits. Le serveur décide : seule une adresse inscrite dans
 * public.zenora_admins peut lire les profils des autres (règle RLS).
 * Session séparée de celle des visiteurs (autre clé de stockage).
 */

let client: SupabaseClient | null = null;

function getAdminClient(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'zenora.admin.session',
        storage: {
          getItem: (key) => accessStorage.get(key),
          setItem: (key, value) => accessStorage.set(key, value),
          removeItem: (key) => accessStorage.remove(key),
        },
      },
    });
  }
  return client;
}

export class AdminError extends Error {}

function explain(error: unknown): AdminError {
  const status = (error as { status?: number } | null)?.status;
  const message = (error as { message?: string } | null)?.message ?? '';
  if (/invalid login credentials/i.test(message)) return new AdminError('E-mail ou mot de passe incorrect.');
  if (/email not confirmed/i.test(message))
    return new AdminError('Adresse e-mail non confirmée : ouvrez le lien reçu par e-mail, ou confirmez-la dans Supabase.');
  if (status === 429 || /rate limit/i.test(message)) return new AdminError('Trop de tentatives. Réessayez dans quelques minutes.');
  if (/fetch|network|load failed|timeout/i.test(message) || status === 0)
    return new AdminError('Connexion au serveur impossible. Vérifiez votre connexion Internet.');
  return new AdminError(`Opération refusée par le serveur${status ? ` (${status})` : ''}.`);
}

/** E-mail de la session administrateur ouverte sur cet appareil, sinon null. */
export async function currentAdminEmail(): Promise<string | null> {
  try {
    const { data } = await getAdminClient().auth.getSession();
    return data.session?.user.email ?? null;
  } catch {
    return null;
  }
}

export async function adminSignIn(email: string, password: string): Promise<string> {
  const { data, error } = await getAdminClient().auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.user) throw explain(error);
  return data.user.email ?? email.trim();
}

export async function adminSignOut(): Promise<void> {
  try {
    await getAdminClient().auth.signOut({ scope: 'local' });
  } finally {
    accessStorage.remove('zenora.admin.session');
  }
}

/** Vrai si le compte connecté a les droits d'administration (vérifié par le serveur). */
export async function isAdmin(): Promise<boolean> {
  const { data, error } = await getAdminClient().rpc('zenora_est_admin');
  if (error) throw explain(error);
  return data === true;
}

/** Tous les inscrits, du plus récent au plus ancien (par pages de 1 000). */
export async function listRegistrants(): Promise<Registrant[]> {
  const page = 1000;
  const all: Registrant[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await getAdminClient()
      .from('zenora_profils')
      .select('id, nom, prenom, poste, province, telephone, cree_le')
      .order('cree_le', { ascending: false })
      .range(from, from + page - 1);
    if (error) throw explain(error);
    const rows = (data ?? []) as RegistrantRow[];
    all.push(...rows.map(fromRow));
    if (rows.length < page) return all;
  }
}
