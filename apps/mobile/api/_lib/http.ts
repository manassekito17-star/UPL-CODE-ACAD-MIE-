/**
 * Outils communs des fonctions serveur de ZENORA DESIGN (Vercel Functions).
 * Les fichiers de _lib ne sont pas exposés comme routes.
 */

export const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export const erreur = (status: number, message: string): Response => json(status, { erreur: message });

/** Lit un corps JSON de taille limitée ; null s'il est absent, trop gros ou illisible. */
export async function lireCorps(request: Request, max = 4096): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (text.length === 0 || text.length > max) return null;
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const texte = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Adresse du client telle que transmise par le réseau de Vercel. */
export const adresseIp = (request: Request): string =>
  (request.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'inconnue';

/**
 * Limite de fréquence en mémoire. Elle vaut pour une instance de fonction
 * (Vercel en réutilise tant qu'elles sont actives) : c'est un frein contre
 * les abus simples, pas une garantie globale.
 */
export function limiteur(max: number, fenetreMs: number) {
  const hits = new Map<string, number[]>();
  return (cle: string, now = Date.now()): boolean => {
    const recent = (hits.get(cle) ?? []).filter((t) => now - t < fenetreMs);
    if (recent.length >= max) {
      hits.set(cle, recent);
      return false;
    }
    recent.push(now);
    hits.set(cle, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}
