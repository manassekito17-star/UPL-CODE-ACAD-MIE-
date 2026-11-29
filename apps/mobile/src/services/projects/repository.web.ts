import { createTextProjectRepository, createTextSettingsRepository, mapStorage, type TextStorage } from './memoryRepository';
import type { ProjectRepository, SettingsRepository } from './types';

/**
 * Sur le web (aperçu, application web installable), les projets sont gardés
 * dans IndexedDB, au même format que sur l'appareil. IndexedDB accepte des
 * centaines de Mo, là où le stockage simple du navigateur (localStorage)
 * plafonne à quelques Mo : indispensable pour les images et les calques de
 * pixels.
 *
 * Les dépôts gardent une interface synchrone de stockage : une copie en
 * mémoire est chargée au démarrage, puis chaque écriture est envoyée à
 * IndexedDB dans l'ordre. Les projets laissés par une version précédente
 * dans localStorage y sont recopiés une fois.
 */

const DB_NAME = 'zenora-design';
const STORE = 'kv';
/** Préfixe des clés de l'application (format inchangé depuis la première version). */
const APP_PREFIX = 'zentech-design/';
/** Les miniatures restent dans localStorage (services/projects/thumbnails.web.ts). */
const THUMBNAIL_PREFIX = 'zentech-design/thumbnail/';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('IndexedDB indisponible'));
  });
}

interface LoadedStorage {
  storage: TextStorage;
}

async function loadIndexedDbStorage(): Promise<LoadedStorage> {
  const db = await openDatabase();
  const map = new Map<string, string>();
  {
    const store = db.transaction(STORE, 'readonly').objectStore(STORE);
    const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
    keys.forEach((k, i) => {
      const v = values[i];
      if (typeof k === 'string' && typeof v === 'string') map.set(k, v);
    });
  }

  // Écritures dans l'ordre, une transaction à la fois.
  let queue: Promise<unknown> = Promise.resolve();
  const write = (apply: (store: IDBObjectStore) => IDBRequest) => {
    queue = queue
      .then(() => request(apply(db.transaction(STORE, 'readwrite').objectStore(STORE))))
      .catch((error: unknown) => {
        // Quota dépassé ou base fermée : la copie en mémoire reste juste pour cette session.
        console.error('ZENORA DESIGN : écriture IndexedDB impossible', error);
      });
  };

  // Reprise des projets enregistrés par une version précédente (localStorage).
  try {
    const ls = globalThis.localStorage;
    const legacy = ls
      ? Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => !!k && k.startsWith(APP_PREFIX) && !k.startsWith(THUMBNAIL_PREFIX))
      : [];
    for (const key of legacy) {
      const value = ls?.getItem(key);
      if (value !== null && value !== undefined && !map.has(key)) {
        map.set(key, value);
        write((s) => s.put(value, key));
      }
    }
    await queue;
    for (const key of legacy) ls?.removeItem(key);
  } catch {
    // localStorage inaccessible : rien à reprendre.
  }

  return {
    storage: {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
        write((s) => s.put(v, k));
      },
      removeItem: (k) => {
        map.delete(k);
        write((s) => s.delete(k));
      },
      keys: () => [...map.keys()],
    },
  };
}

let loading: Promise<LoadedStorage> | null = null;

/** Stockage chargé (IndexedDB, ou mémoire si le navigateur le refuse : navigation privée stricte). */
function storage(): Promise<TextStorage> {
  loading ??= (typeof indexedDB === 'undefined' ? Promise.reject(new Error('IndexedDB absent')) : loadIndexedDbStorage()).catch(
    () => ({ storage: mapStorage() }),
  );
  return loading.then((l) => l.storage);
}

/** Dépôt dont chaque méthode attend le chargement du stockage. */
function deferred<T extends object>(make: (s: TextStorage) => T): T {
  let inner: T | null = null;
  const get = () => storage().then((s) => (inner ??= make(s)));
  return new Proxy({} as T, {
    get: (_target, prop) =>
      // « then » absent : le dépôt n'est pas une promesse (await du dépôt lui-même).
      prop === 'then'
        ? undefined
        : async (...args: unknown[]) => {
            const repo = (await get()) as Record<PropertyKey, unknown>;
            const fn = repo[prop];
            if (typeof fn !== 'function') throw new Error(`Méthode de dépôt inconnue : ${String(prop)}`);
            return (fn as (...a: unknown[]) => unknown).apply(repo, args);
          },
  });
}

let repository: ProjectRepository | null = null;
let settings: SettingsRepository | null = null;

export function getSettingsRepository(): SettingsRepository {
  settings ??= deferred(createTextSettingsRepository);
  return settings;
}

export function getProjectRepository(): ProjectRepository {
  repository ??= deferred(createTextProjectRepository);
  return repository;
}
