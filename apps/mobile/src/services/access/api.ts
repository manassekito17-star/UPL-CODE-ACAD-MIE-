import { Platform } from 'react-native';

/**
 * Appels aux fonctions serveur de ZENORA DESIGN hébergées sur Vercel (/api).
 * Sur le web, l'adresse est relative (même site) ; dans l'application
 * installée, elle vise le site de production.
 */

export const SITE_PRODUCTION = 'https://zenora-design.vercel.app';

export const apiUrl = (path: string) => `${Platform.OS === 'web' ? '' : SITE_PRODUCTION}/api/${path}`;

export interface ApiResult<T> {
  status: number;
  data: T | null;
  erreur: string | null;
}

/** status 0 : pas de réponse du serveur (hors ligne, réseau coupé, délai dépassé). */
export async function appelApi<T>(path: string, init: { method?: string; body?: unknown; jeton?: string } = {}, delaiMs = 20000): Promise<ApiResult<T>> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), delaiMs) : null;
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    if (init.jeton) headers.Authorization = `Bearer ${init.jeton}`;
    const response = await fetch(apiUrl(path), {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller?.signal,
    });
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const message = (payload as { erreur?: unknown } | null)?.erreur;
    return {
      status: response.status,
      data: response.ok ? (payload as T) : null,
      erreur: typeof message === 'string' ? message : null,
    };
  } catch {
    return { status: 0, data: null, erreur: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** UUID v4 aléatoire (crypto du système quand il existe). */
export function nouvelIdentifiant(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
