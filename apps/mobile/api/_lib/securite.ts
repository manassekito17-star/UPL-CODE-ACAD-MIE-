import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Mots de passe (scrypt salé) et jetons de session administrateur signés
 * (HMAC-SHA256 avec ADMIN_SESSION_SECRET, durée 12 h).
 */

export interface CompteAdmin {
  email: string;
  sel: string;
  empreinte: string;
  creeLe: string;
}

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const DUREE_SESSION_MS = 12 * 60 * 60 * 1000;

export const normaliserEmail = (email: string) => email.trim().toLowerCase();
export const emailValide = (email: string) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email);

export function hacher(motDePasse: string, sel = randomBytes(16).toString('base64url')) {
  const empreinte = scryptSync(motDePasse, sel, 32, SCRYPT).toString('base64url');
  return { sel, empreinte };
}

export function verifierMotDePasse(compte: CompteAdmin, motDePasse: string): boolean {
  const attendu = Buffer.from(compte.empreinte, 'base64url');
  const calcule = scryptSync(motDePasse, compte.sel, 32, SCRYPT);
  return attendu.length === calcule.length && timingSafeEqual(attendu, calcule);
}

/** Comparaison à durée constante de deux textes (codes, signatures). */
export function egaux(a: string, b: string): boolean {
  const ha = createHmac('sha256', 'zenora').update(a).digest();
  const hb = createHmac('sha256', 'zenora').update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

function secret(): string {
  const s = process.env.ADMIN_SESSION_SECRET ?? '';
  if (s.length < 32) throw new Error('ADMIN_SESSION_SECRET manquant');
  return s;
}

const signer = (payload: string) => createHmac('sha256', secret()).update(payload).digest('base64url');

/** Le jeton est lié à l'empreinte du mot de passe : la changer invalide les sessions. */
export function creerJeton(compte: CompteAdmin, now = Date.now()): { jeton: string; expire: number } {
  const expire = now + DUREE_SESSION_MS;
  const payload = Buffer.from(JSON.stringify({ e: compte.email, x: expire })).toString('base64url');
  return { jeton: `${payload}.${signer(`${payload}.${compte.empreinte}`)}`, expire };
}

export function verifierJeton(jeton: string, compte: CompteAdmin, now = Date.now()): boolean {
  const [payload, signature, reste] = jeton.split('.');
  if (!payload || !signature || reste !== undefined) return false;
  if (!egaux(signature, signer(`${payload}.${compte.empreinte}`))) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { e?: string; x?: number };
    return data.e === compte.email && typeof data.x === 'number' && data.x > now;
  } catch {
    return false;
  }
}

export const jetonDeLaRequete = (request: Request): string => {
  const h = request.headers.get('authorization') ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
};
