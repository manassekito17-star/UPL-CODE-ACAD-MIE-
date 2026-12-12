import { del, get, list, put } from '@vercel/blob';

/**
 * Stockage Vercel Blob privé (magasin « zenora-inscriptions »). Lecture et
 * écriture uniquement côté serveur, avec BLOB_READ_WRITE_TOKEN.
 */

export const DOSSIER_INSCRITS = 'inscrits/';
export const COMPTE_ADMIN = 'admin/compte.json';

export async function lireJson<T>(pathname: string): Promise<T | null> {
  const result = await get(pathname, { access: 'private', useCache: false });
  if (!result || result.statusCode !== 200) return null;
  return JSON.parse(await new Response(result.stream).text()) as T;
}

export async function ecrireJson(pathname: string, value: unknown, allowOverwrite: boolean): Promise<void> {
  await put(pathname, JSON.stringify(value), {
    access: 'private',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite,
    cacheControlMaxAge: 60,
  });
}

/** Tous les chemins sous un préfixe (pages de 1 000). */
export async function listerChemins(prefix: string): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    out.push(...page.blobs.map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/** Lit plusieurs fichiers JSON, par lots pour ne pas saturer le stockage. */
export async function lireTous<T>(paths: readonly string[], parLot = 25): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < paths.length; i += parLot) {
    const lot = await Promise.all(paths.slice(i, i + parLot).map((p) => lireJson<T>(p).catch(() => null)));
    for (const v of lot) if (v) out.push(v);
  }
  return out;
}

export async function supprimer(pathname: string): Promise<void> {
  await del(pathname);
}
