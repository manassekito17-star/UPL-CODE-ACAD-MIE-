import { getSettingsRepository } from '@/services/projects';
import { layoutOf, normalizeLayout } from '@/stores/workspaceLayout';
import { BUILTIN_WORKSPACES, DEFAULT_PAINT, DEFAULT_WORKSPACE, WORKSPACE_NAME_MAX, useWorkspaceStore, type PaintSettings, type SavedWorkspace, type UserPalette, type WorkspaceLayout } from '@/stores/workspaceStore';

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
  /** Palettes de l'utilisateur et palette affichée. */
  userPalettes?: UserPalette[];
  activePalette?: string;
  /** Couleurs récentes du sélecteur. */
  recentColors?: string[];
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
  const colorsOf = (list: unknown) => (Array.isArray(list) ? list : []).filter((c): c is string => typeof c === 'string' && /^#[0-9A-F]{6}$/.test(c)).slice(0, 500);
  const userPalettes: UserPalette[] = [];
  for (const p of Array.isArray(o.userPalettes) ? o.userPalettes : []) {
    if (typeof p !== 'object' || p === null) continue;
    const name = (p as { name?: unknown }).name;
    if (typeof name !== 'string' || !name.trim() || name.length > 60 || userPalettes.some((u) => u.name === name)) continue;
    userPalettes.push({ name, colors: colorsOf((p as { colors?: unknown }).colors) });
  }
  // Format précédent : une seule palette (« palette »).
  if (userPalettes.length === 0) userPalettes.push({ name: 'Ma palette', colors: colorsOf(o.palette) });
  const activePalette = typeof o.activePalette === 'string' && o.activePalette.length <= 60 ? o.activePalette : 'Essentiels';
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
  const recentColors = colorsOf(o.recentColors).slice(0, 16);
  return { current, live, saved, phoneInterface: o.phoneInterface === 'simple' ? 'simple' : 'studio', userPalettes, activePalette, toolPresets, recentColors };
}

export function serializeWorkspaces(s: StoredWorkspaces): string {
  return JSON.stringify({ format: FORMAT, current: s.current, live: s.live, saved: s.saved, phoneInterface: s.phoneInterface ?? 'studio', userPalettes: s.userPalettes ?? [], activePalette: s.activePalette ?? 'Essentiels', toolPresets: s.toolPresets ?? [], recentColors: s.recentColors ?? [] });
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
          userPalettes: stored.userPalettes ?? [],
          activePalette: stored.activePalette ?? 'Essentiels',
          recentColors: stored.recentColors ?? [],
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
        userPalettes: [...s.userPalettes],
        activePalette: s.activePalette,
        recentColors: [...s.recentColors],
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
