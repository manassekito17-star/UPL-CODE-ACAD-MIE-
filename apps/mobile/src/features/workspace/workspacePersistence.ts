import { getSettingsRepository } from '@/services/projects';
import { layoutOf, normalizeLayout } from '@/stores/workspaceLayout';
import { BUILTIN_WORKSPACES, DEFAULT_PAINT, DEFAULT_WORKSPACE, WORKSPACE_NAME_MAX, useWorkspaceStore, type PaintSettings, type SavedWorkspace, type WorkspaceLayout } from '@/stores/workspaceStore';

/**
 * Espaces de travail conservés sur l'appareil (table des réglages) : la
 * disposition en cours, l'espace actuel et les espaces enregistrés. Lus une
 * fois par lancement, puis réécrits peu après chaque changement.
 */

const KEY = 'workspaces';
const FORMAT = 1;
const WRITE_DELAY_MS = 300;

export interface StoredWorkspaces {
  current: string;
  /** Interface sur téléphone (absente des réglages anciens : studio). */
  phoneInterface?: 'studio' | 'simple';
  live: WorkspaceLayout;
  saved: SavedWorkspace[];
  /** Nuancier de l'utilisateur. */
  palette?: string[];
  /** Paramètres prédéfinis d'outils. */
  toolPresets?: { name: string; paint: PaintSettings }[];
}

/** Lecture prudente : un espace mal formé est ignoré ; rien de lisible → null. */
export function parseStoredWorkspaces(json: string | null): StoredWorkspaces | null {
  if (!json) return null;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.format !== FORMAT) return null;
  const live = normalizeLayout(o.live);
  if (!live) return null;
  const saved: SavedWorkspace[] = [];
  for (const w of Array.isArray(o.saved) ? o.saved : []) {
    if (typeof w !== 'object' || w === null) continue;
    const name = (w as { name?: unknown }).name;
    const layout = normalizeLayout((w as { layout?: unknown }).layout);
    if (typeof name !== 'string' || name.trim() === '' || name.length > WORKSPACE_NAME_MAX || name === DEFAULT_WORKSPACE || !layout) continue;
    if (saved.some((s) => s.name === name)) continue;
    saved.push({ name, layout });
  }
  const current = typeof o.current === 'string' && (saved.some((s) => s.name === o.current) || o.current in BUILTIN_WORKSPACES) ? o.current : DEFAULT_WORKSPACE;
  const palette = (Array.isArray(o.palette) ? o.palette : []).filter((c): c is string => typeof c === 'string' && /^#[0-9A-F]{6}$/.test(c)).slice(0, 200);
  const toolPresets: { name: string; paint: PaintSettings }[] = [];
  for (const p of Array.isArray(o.toolPresets) ? o.toolPresets : []) {
    if (typeof p !== 'object' || p === null) continue;
    const { name, paint } = p as { name?: unknown; paint?: unknown };
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || typeof paint !== 'object' || paint === null) continue;
    // Réglages incomplets (version précédente) : complétés par les valeurs par défaut.
    const merged = { ...DEFAULT_PAINT } as Record<string, unknown>;
    for (const [k, v] of Object.entries(paint)) if (k in DEFAULT_PAINT && typeof v === typeof (DEFAULT_PAINT as unknown as Record<string, unknown>)[k]) merged[k] = v;
    toolPresets.push({ name, paint: merged as unknown as PaintSettings });
  }
  return { current, live, saved, phoneInterface: o.phoneInterface === 'simple' ? 'simple' : 'studio', palette, toolPresets };
}

export function serializeWorkspaces(s: StoredWorkspaces): string {
  return JSON.stringify({ format: FORMAT, current: s.current, live: s.live, saved: s.saved, phoneInterface: s.phoneInterface ?? 'studio', palette: s.palette ?? [], toolPresets: s.toolPresets ?? [] });
}

let loading: Promise<void> | null = null;
let unsubscribe: (() => void) | null = null;

/** Charge les espaces enregistrés (une fois), puis enregistre chaque changement. */
export function loadWorkspaces(): Promise<void> {
  loading ??= (async () => {
    try {
      const stored = parseStoredWorkspaces(await getSettingsRepository().get(KEY));
      if (stored)
        useWorkspaceStore.setState({
          ...stored.live,
          savedWorkspaces: stored.saved,
          workspaceName: stored.current,
          phoneInterface: stored.phoneInterface ?? 'studio',
          palette: stored.palette ?? [],
          toolPresets: stored.toolPresets ?? [],
        });
    } catch {
      // Réglages illisibles : on garde la disposition par défaut.
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = '';
    unsubscribe = useWorkspaceStore.subscribe((s) => {
      const json = serializeWorkspaces({
        current: s.workspaceName,
        live: layoutOf(s),
        saved: [...s.savedWorkspaces],
        phoneInterface: s.phoneInterface,
        palette: [...s.palette],
        toolPresets: [...s.toolPresets],
      });
      if (json === last) return;
      last = json;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        getSettingsRepository()
          .set(KEY, json)
          .catch(() => undefined);
      }, WRITE_DELAY_MS);
    });
  })();
  return loading;
}

/** Oublie le chargement (tests). */
export function resetWorkspacePersistence(): void {
  unsubscribe?.();
  unsubscribe = null;
  loading = null;
}
