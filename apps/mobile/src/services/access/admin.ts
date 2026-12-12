import { appelApi } from './api';
import { type Registrant } from './adminStats';
import { accessStorage } from './storage';

/**
 * Administration : création unique du compte (code de création), connexion
 * par e-mail et mot de passe, puis lecture de la liste des inscrits. C'est le
 * serveur qui décide : la liste n'est envoyée qu'avec un jeton valide (12 h).
 */

const SESSION_KEY = 'zenora.admin.jeton';

interface Session {
  email: string;
  jeton: string;
  expire: number;
}

export class AdminError extends Error {}

function explain(status: number, message: string | null): AdminError {
  if (status === 0) return new AdminError('Connexion au serveur impossible. Vérifiez votre connexion Internet.');
  return new AdminError(message ?? `Opération refusée par le serveur (${status}).`);
}

function readSession(now = Date.now()): Session | null {
  try {
    const s = JSON.parse(accessStorage.get(SESSION_KEY) ?? 'null') as Partial<Session> | null;
    if (s && typeof s.email === 'string' && typeof s.jeton === 'string' && typeof s.expire === 'number' && s.expire > now)
      return s as Session;
  } catch {
    // Session illisible : ignorée.
  }
  return null;
}

function keep(data: Session): string {
  accessStorage.set(SESSION_KEY, JSON.stringify({ email: data.email, jeton: data.jeton, expire: data.expire }));
  return data.email;
}

/** E-mail de la session administrateur encore valide sur cet appareil, sinon null. */
export async function currentAdminEmail(): Promise<string | null> {
  return readSession()?.email ?? null;
}

/** Vrai si le compte administrateur a déjà été créé sur le serveur. */
export async function adminConfigured(): Promise<boolean> {
  const r = await appelApi<{ configure: boolean }>('admin/etat');
  if (!r.data) throw explain(r.status, r.erreur);
  return r.data.configure === true;
}

/** Création unique du compte administrateur ; ouvre aussitôt la session. */
export async function adminSetup(code: string, email: string, password: string): Promise<string> {
  const r = await appelApi<Session>('admin/configuration', { body: { code: code.trim(), email: email.trim(), motDePasse: password } });
  if (!r.data) throw explain(r.status, r.erreur);
  return keep(r.data);
}

export async function adminSignIn(email: string, password: string): Promise<string> {
  const r = await appelApi<Session>('admin/connexion', { body: { email: email.trim(), motDePasse: password } });
  if (!r.data) throw explain(r.status, r.erreur);
  return keep(r.data);
}

export async function adminSignOut(): Promise<void> {
  accessStorage.remove(SESSION_KEY);
}

/** Tous les inscrits, du plus récent au plus ancien. Une session expirée lève une AdminError. */
export async function listRegistrants(): Promise<Registrant[]> {
  const session = readSession();
  if (!session) throw new AdminError('Session expirée. Reconnectez-vous.');
  const r = await appelApi<{ inscrits: Registrant[] }>('admin/inscrits', { jeton: session.jeton });
  if (r.status === 401) accessStorage.remove(SESSION_KEY);
  if (!r.data) throw explain(r.status, r.erreur);
  return r.data.inscrits.map((i) => ({
    id: i.id,
    nom: i.nom,
    prenom: i.prenom,
    poste: i.poste,
    province: i.province,
    telephone: i.telephone,
    creeLe: i.creeLe,
  }));
}

/** Supprime une inscription (vérifié par le serveur avec le jeton). */
export async function deleteRegistrant(id: string): Promise<void> {
  const session = readSession();
  if (!session) throw new AdminError('Session expirée. Reconnectez-vous.');
  const r = await appelApi<{ supprime: string }>('admin/inscrits', { method: 'DELETE', body: { id }, jeton: session.jeton });
  if (r.status === 401) accessStorage.remove(SESSION_KEY);
  if (!r.data) throw explain(r.status, r.erreur);
}
