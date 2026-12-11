import { DOCUMENT_LIMITS } from '@/engine/documents/limits';
import { DOCUMENT_FORMAT_VERSION, type DocumentBackground, type GraphicDocument } from '@/engine/documents/types';
import { GUIDE_POSITION_LIMIT, MAX_GUIDES, type Guide } from '@/engine/guides';
import { COLOR_LABELS, TEXT_FONTS, type LayerEffects,
  PIXEL_TILE_SIZE,
  type Adjustment,
  type AdjustmentKind,
  type BlendMode,
  type GradientDef,
  type GradientKind,
  type GradientStop,
  type ImageAsset,
  type Layer,
  type ShapeKind,
  type ShapeLayer,
  type TextAlignment,
} from '@/engine/layers/types';
import { layerFiles } from '@/engine/layers/files';
import { ADJUSTMENT_RANGES, BLEND_MODES, LayerError, normalizeGradient } from '@/engine/layers/operations';

/**
 * Format de projet ZENORA DESIGN : JSON versionné.
 *
 * { "kind": "zentech-design/project", "formatVersion": 1, "document": { … } }
 *
 * Lecture stricte : chaque champ est vérifié et le document est reconstruit
 * champ par champ (un champ inconnu est ignoré, un champ invalide fait
 * refuser le projet entier avec un message). Les anciennes versions sont
 * migrées pas à pas ; une version plus récente que l'application est refusée
 * plutôt que lue de travers.
 */

export const PROJECT_KIND = 'zentech-design/project';

export type ParseResult = { ok: true; document: GraphicDocument; migratedFrom: number | null } | { ok: false; message: string };

/** Migrations : MIGRATIONS[v] transforme un document de la version v en version v + 1. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 2 : résolution (72 ppp jusque-là) et couleur de fond explicite.
  1: (raw) => ({ ...raw, resolution: 72, backgroundColor: raw.background === 'black' ? '#000000' : '#FFFFFF' }),
  // Version 3 : repères.
  2: (raw) => ({ ...raw, guides: [] }),
  // Version 4 : modes de fusion, fond, verrous fins, groupes (et nouveaux types de calques).
  3: (raw) => ({
    ...raw,
    layers: Array.isArray(raw.layers)
      ? raw.layers.map((l) => (isObject(l) ? { blendMode: 'normal', fillOpacity: 1, locks: { position: false, pixels: false }, parentId: null, ...l } : l))
      : raw.layers,
  }),
};

/** Résolution acceptée, en pixels par pouce. */
export const RESOLUTION_RANGE = { min: 1, max: 9999 } as const;

export function serializeDocument(doc: GraphicDocument): string {
  return JSON.stringify({ kind: PROJECT_KIND, formatVersion: DOCUMENT_FORMAT_VERSION, document: doc });
}

class InvalidProject extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function str(o: Record<string, unknown>, key: string, where: string, max = 10_000): string {
  const v = o[key];
  if (typeof v !== 'string' || v.length > max) throw new InvalidProject(`${where} : « ${key} » invalide.`);
  return v;
}
function num(o: Record<string, unknown>, key: string, where: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new InvalidProject(`${where} : « ${key} » invalide.`);
  return v;
}
function bool(o: Record<string, unknown>, key: string, where: string): boolean {
  const v = o[key];
  if (typeof v !== 'boolean') throw new InvalidProject(`${where} : « ${key} » invalide.`);
  return v;
}
function oneOf<T extends string>(o: Record<string, unknown>, key: string, values: readonly T[], where: string): T {
  const v = o[key];
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new InvalidProject(`${where} : « ${key} » invalide.`);
  return v as T;
}
const HEX = /^#[0-9A-Fa-f]{6}$/;
function color(o: Record<string, unknown>, key: string, where: string): string {
  const v = str(o, key, where, 7);
  if (!HEX.test(v)) throw new InvalidProject(`${where} : couleur « ${key} » invalide.`);
  return v.toUpperCase();
}

/** Longueur maximale d'une image intégrée « data: » (aperçu web) ; un chemin de fichier reste court. */
export const MAX_DATA_URI_LENGTH = 200_000_000;

/** Adresse d'un fichier d'image : chemin court, ou image intégrée « data: » (web), qui peut peser des dizaines de Mo. */
function fileUri(o: Record<string, unknown>, key: string, where: string): string {
  const v = o[key];
  const max = typeof v === 'string' && v.startsWith('data:') ? MAX_DATA_URI_LENGTH : 10_000;
  return str(o, key, where, max);
}

function parseAsset(raw: unknown, where: string): ImageAsset {
  if (!isObject(raw)) throw new InvalidProject(`${where} : image manquante.`);
  const fileName = raw.fileName;
  if (fileName !== null && typeof fileName !== 'string') throw new InvalidProject(`${where} : nom de fichier invalide.`);
  return {
    uri: fileUri(raw, 'uri', where),
    width: num(raw, 'width', where),
    height: num(raw, 'height', where),
    originalUri: fileUri(raw, 'originalUri', where),
    originalWidth: num(raw, 'originalWidth', where),
    originalHeight: num(raw, 'originalHeight', where),
    fileName: fileName as string | null,
  };
}

const BLEND_MODE_IDS: readonly BlendMode[] = ['pass-through', ...BLEND_MODES];
const GRADIENT_KINDS: readonly GradientKind[] = ['linear', 'radial', 'angle', 'reflected', 'diamond'];

function inRange(o: Record<string, unknown>, key: string, where: string, min: number, max: number): number {
  const v = num(o, key, where);
  if (v < min || v > max) throw new InvalidProject(`${where} : « ${key} » hors limites.`);
  return v;
}

function parseAdjustment(raw: unknown, where: string): Adjustment {
  if (!isObject(raw)) throw new InvalidProject(`${where} : réglage manquant.`);
  const kind = oneOf<AdjustmentKind>(raw, 'kind', ['brightness-contrast', 'hue-saturation', 'exposure', 'black-white', 'invert', 'levels', 'channel-mixer', 'photo-filter', 'color-balance'], where);
  const r = (key: keyof typeof ADJUSTMENT_RANGES) => inRange(raw, key, where, ADJUSTMENT_RANGES[key][0], ADJUSTMENT_RANGES[key][1]);
  switch (kind) {
    case 'brightness-contrast':
      return { kind, brightness: r('brightness'), contrast: r('contrast') };
    case 'hue-saturation':
      return { kind, hue: r('hue'), saturation: r('saturation'), lightness: r('lightness') };
    case 'exposure':
      return { kind, exposure: r('exposure'), offset: r('offset') };
    case 'black-white':
    case 'invert':
      return { kind };
    case 'levels':
      return { kind, inBlack: r('inBlack'), inWhite: r('inWhite'), outBlack: r('outBlack'), outWhite: r('outWhite') };
    case 'channel-mixer':
      return { kind, rr: r('rr'), rg: r('rg'), rb: r('rb'), gr: r('gr'), gg: r('gg'), gb: r('gb'), br: r('br'), bg: r('bg'), bb: r('bb') };
    case 'photo-filter':
      return { kind, filterR: r('filterR'), filterG: r('filterG'), filterB: r('filterB'), density: r('density') };
    case 'color-balance':
      return { kind, cyanRed: r('cyanRed'), magentaGreen: r('magentaGreen'), yellowBlue: r('yellowBlue') };
  }
}

function parseGradient(raw: unknown, where: string): GradientDef {
  if (!isObject(raw) || !Array.isArray(raw.stops)) throw new InvalidProject(`${where} : dégradé manquant.`);
  const stops: GradientStop[] = raw.stops.map((stop, i) => {
    const w = `${where}, point ${i + 1}`;
    if (!isObject(stop)) throw new InvalidProject(`${w} : format invalide.`);
    return { offset: inRange(stop, 'offset', w, 0, 1), color: color(stop, 'color', w), opacity: inRange(stop, 'opacity', w, 0, 1) };
  });
  try {
    return normalizeGradient({
      kind: oneOf(raw, 'kind', GRADIENT_KINDS, where),
      stops,
      angle: num(raw, 'angle', where),
      scale: num(raw, 'scale', where),
      reverse: bool(raw, 'reverse', where),
    });
  } catch (error) {
    if (error instanceof LayerError) throw new InvalidProject(`${where} : ${error.message}`);
    throw error;
  }
}

const TILE_KEY = /^(\d{1,4}),(\d{1,4})$/;

function parseTiles(raw: unknown, where: string, pixelWidth: number, pixelHeight: number): Record<string, string> {
  if (!isObject(raw)) throw new InvalidProject(`${where} : tuiles manquantes.`);
  const cols = Math.ceil(pixelWidth / PIXEL_TILE_SIZE);
  const rows = Math.ceil(pixelHeight / PIXEL_TILE_SIZE);
  const tiles: Record<string, string> = {};
  for (const [key, uri] of Object.entries(raw)) {
    const m = TILE_KEY.exec(key);
    const limit = typeof uri === 'string' && uri.startsWith('data:') ? MAX_DATA_URI_LENGTH : 10_000;
    if (!m || Number(m[1]) >= cols || Number(m[2]) >= rows || typeof uri !== 'string' || uri.length === 0 || uri.length > limit) {
      throw new InvalidProject(`${where} : tuile « ${key} » invalide.`);
    }
    tiles[key] = uri;
  }
  return tiles;
}

function parseLayer(raw: unknown, index: number): Layer {
  const where = `Calque ${index + 1}`;
  if (!isObject(raw)) throw new InvalidProject(`${where} : format invalide.`);
  const locks = raw.locks;
  if (!isObject(locks)) throw new InvalidProject(`${where} : verrous invalides.`);
  const parentId = raw.parentId;
  if (parentId !== null && (typeof parentId !== 'string' || parentId.length > 200)) throw new InvalidProject(`${where} : groupe parent invalide.`);
  const base = {
    id: str(raw, 'id', where, 200),
    name: str(raw, 'name', where, 500),
    x: num(raw, 'x', where),
    y: num(raw, 'y', where),
    width: num(raw, 'width', where),
    height: num(raw, 'height', where),
    rotation: num(raw, 'rotation', where),
    opacity: num(raw, 'opacity', where),
    visible: bool(raw, 'visible', where),
    locked: bool(raw, 'locked', where),
    blendMode: oneOf(raw, 'blendMode', BLEND_MODE_IDS, where),
    fillOpacity: inRange(raw, 'fillOpacity', where, 0, 1),
    locks: {
      position: bool(locks, 'position', where),
      pixels: bool(locks, 'pixels', where),
      ...(locks.transparency === true ? { transparency: true } : {}),
    },
    parentId: parentId as string | null,
    ...(raw.flipX === true ? { flipX: true } : {}),
    ...parseWarpAndMask(raw, where),
    ...(raw.flipY === true ? { flipY: true } : {}),
  };
  if (base.width <= 0 || base.height <= 0) throw new InvalidProject(`${where} : dimensions invalides.`);
  if (base.opacity < 0 || base.opacity > 1) throw new InvalidProject(`${where} : opacité invalide.`);
  const type = oneOf(raw, 'type', ['shape', 'text', 'image', 'pixel', 'fill', 'gradient', 'adjustment', 'group'] as const, where);
  if (base.blendMode === 'pass-through' && type !== 'group') throw new InvalidProject(`${where} : mode Transfert réservé aux groupes.`);
  if (type === 'shape') {
    const shape: ShapeLayer = {
      ...base,
      type,
      shape: oneOf<ShapeKind>(raw, 'shape', ['path', 'rectangle', 'rounded-rectangle', 'ellipse', 'line', 'polygon', 'star', 'heart', 'arrow'], where),
      fill: color(raw, 'fill', where),
    };
    // Champs facultatifs (ajoutés au format 4 sans changer de version) : absents = valeurs par défaut.
    if (raw.filled !== undefined) shape.filled = bool(raw, 'filled', where);
    if (raw.stroke !== undefined && raw.stroke !== null) {
      if (!isObject(raw.stroke)) throw new InvalidProject(`${where} : contour invalide.`);
      shape.stroke = { color: color(raw.stroke, 'color', where), width: inRange(raw.stroke, 'width', where, 0, 1000) };
    }
    if (raw.cornerRadius !== undefined) shape.cornerRadius = inRange(raw, 'cornerRadius', where, 0, 100_000);
    if (raw.sides !== undefined) shape.sides = Math.round(inRange(raw, 'sides', where, 3, 64));
    if (shape.shape === 'path') Object.assign(shape, parsePathFields(raw, where));
    return shape;
  }
  if (type === 'text') {
    return {
      ...base,
      type,
      text: str(raw, 'text', where),
      fontSize: num(raw, 'fontSize', where),
      color: color(raw, 'color', where),
      align: oneOf<TextAlignment>(raw, 'align', ['left', 'center', 'right', 'justify'], where),
      bold: bool(raw, 'bold', where),
      fontFamily: oneOf(raw, 'fontFamily', TEXT_FONTS, where),
      ...optionalTextFields(raw, where),
    };
  }
  if (type === 'pixel') {
    const pixelWidth = num(raw, 'pixelWidth', where);
    const pixelHeight = num(raw, 'pixelHeight', where);
    const { minDimension: min, maxDimension: max } = DOCUMENT_LIMITS;
    if (!Number.isInteger(pixelWidth) || !Number.isInteger(pixelHeight) || pixelWidth < min || pixelHeight < min || pixelWidth > max || pixelHeight > max) {
      throw new InvalidProject(`${where} : taille de l’image invalide.`);
    }
    return { ...base, type, pixelWidth, pixelHeight, tiles: parseTiles(raw.tiles, where, pixelWidth, pixelHeight) };
  }
  if (type === 'fill') return { ...base, type, color: color(raw, 'color', where) };
  if (type === 'gradient') return { ...base, type, gradient: parseGradient(raw.gradient, where) };
  if (type === 'adjustment') return { ...base, type, adjustment: parseAdjustment(raw.adjustment, where) };
  if (type === 'group') return { ...base, type, collapsed: bool(raw, 'collapsed', where) };
  return { ...base, type, asset: parseAsset(raw.asset, where) };
}

const SVG_PATH = /^[MLHVCSQTAZmlhvcsqtaz0-9eE.,\s+-]*$/;

const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e7;

type ExtraFields = Pick<Layer, 'warp' | 'vectorMask' | 'clipped' | 'mask' | 'effects' | 'linkId' | 'colorLabel'>;

function parseEffects(raw: unknown, where: string): LayerEffects {
  if (!isObject(raw)) throw new InvalidProject(`${where} : styles invalides.`);
  const w = `${where}, styles`;
  const out: LayerEffects = {};
  const ds = raw.dropShadow;
  if (isObject(ds)) {
    out.dropShadow = {
      enabled: bool(ds, 'enabled', w),
      color: color(ds, 'color', w),
      opacity: inRange(ds, 'opacity', w, 0, 1),
      angle: inRange(ds, 'angle', w, -360, 360),
      distance: inRange(ds, 'distance', w, 0, 1000),
      size: inRange(ds, 'size', w, 0, 250),
    };
  }
  const bl = raw.blur;
  if (isObject(bl)) out.blur = { enabled: bool(bl, 'enabled', w), radius: inRange(bl, 'radius', w, 0, 250) };
  const og = raw.outerGlow;
  if (isObject(og)) out.outerGlow = { enabled: bool(og, 'enabled', w), color: color(og, 'color', w), opacity: inRange(og, 'opacity', w, 0, 1), size: inRange(og, 'size', w, 0, 250) };
  const st = raw.stroke;
  if (isObject(st)) out.stroke = { enabled: bool(st, 'enabled', w), color: color(st, 'color', w), size: inRange(st, 'size', w, 0, 250) };
  const co = raw.colorOverlay;
  if (isObject(co)) out.colorOverlay = { enabled: bool(co, 'enabled', w), color: color(co, 'color', w), opacity: inRange(co, 'opacity', w, 0, 1) };
  return out;
}

function parseWarpAndMask(raw: Record<string, unknown>, where: string): ExtraFields {
  const out: { -readonly [K in keyof ExtraFields]: ExtraFields[K] } = {};
  if (raw.clipped === true) out.clipped = true;
  if (raw.colorLabel !== undefined) out.colorLabel = oneOf(raw, 'colorLabel', COLOR_LABELS, where);
  if (raw.linkId !== undefined) {
    if (typeof raw.linkId !== 'string' || raw.linkId.length === 0 || raw.linkId.length > 100) throw new InvalidProject(`${where} : lien invalide.`);
    out.linkId = raw.linkId;
  }
  if (raw.mask !== undefined) {
    if (!isObject(raw.mask)) throw new InvalidProject(`${where} : masque de fusion invalide.`);
    const max = DOCUMENT_LIMITS.maxDimension;
    out.mask = { tiles: parseTiles(raw.mask.tiles, `${where}, masque`, max, max), enabled: raw.mask.enabled !== false };
  }
  if (raw.effects !== undefined) out.effects = parseEffects(raw.effects, where);
  if (raw.warp !== undefined) {
    if (!Array.isArray(raw.warp) || raw.warp.length !== 8 || !raw.warp.every(finite)) throw new InvalidProject(`${where} : déformation invalide.`);
    out.warp = raw.warp as number[];
  }
  if (raw.vectorMask !== undefined) {
    if (typeof raw.vectorMask !== 'string' || raw.vectorMask.length > 2_000_000 || !SVG_PATH.test(raw.vectorMask)) throw new InvalidProject(`${where} : masque vectoriel invalide.`);
    out.vectorMask = raw.vectorMask;
  }
  return out;
}

/** Tracé : nœuds (bornés) ou contour SVG, et boîte naturelle. */
function parsePathFields(raw: Record<string, unknown>, where: string) {
  const natural = raw.natural;
  if (!isObject(natural) || !finite(natural.width) || !finite(natural.height) || (natural.width as number) <= 0 || (natural.height as number) <= 0) {
    throw new InvalidProject(`${where} : boîte du tracé invalide.`);
  }
  const out: { nodes?: { x: number; y: number }[]; closed?: boolean; svg?: string; natural: { width: number; height: number } } = {
    natural: { width: natural.width as number, height: natural.height as number },
  };
  if (raw.nodes !== undefined) {
    if (!Array.isArray(raw.nodes) || raw.nodes.length < 2 || raw.nodes.length > 10_000) throw new InvalidProject(`${where} : nœuds invalides.`);
    out.nodes = raw.nodes.map((n) => {
      if (!isObject(n) || !finite(n.x) || !finite(n.y)) throw new InvalidProject(`${where} : nœud invalide.`);
      const node: Record<string, number> = { x: n.x as number, y: n.y as number };
      for (const k of ['inX', 'inY', 'outX', 'outY'] as const) {
        if (n[k] === undefined) continue;
        if (!finite(n[k])) throw new InvalidProject(`${where} : poignée invalide.`);
        node[k] = n[k] as number;
      }
      return node as { x: number; y: number };
    });
    out.closed = raw.closed === true;
  } else if (typeof raw.svg === 'string' && raw.svg.length <= 2_000_000 && SVG_PATH.test(raw.svg)) {
    out.svg = raw.svg;
  } else throw new InvalidProject(`${where} : tracé sans contenu.`);
  return out;
}

/** Sélection et dernière sélection (facultatives) : contours SVG. */
function optionalTextFields(raw: Record<string, unknown>, where: string) {
  const out: { italic?: boolean; underline?: boolean; strikethrough?: boolean; vertical?: boolean; lineHeight?: number; letterSpacing?: number; kerning?: boolean; wordSpacing?: number } = {};
  if (raw.kerning === false) out.kerning = false;
  if (raw.wordSpacing !== undefined) {
    if (typeof raw.wordSpacing !== 'number' || !(raw.wordSpacing >= -50 && raw.wordSpacing <= 500)) throw new InvalidProject(`${where} : espacement des mots invalide.`);
    out.wordSpacing = raw.wordSpacing;
  }
  for (const k of ['italic', 'underline', 'strikethrough', 'vertical'] as const) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== 'boolean') throw new InvalidProject(`${where} : « ${k} » invalide.`);
    if (raw[k]) out[k] = true;
  }
  if (raw.lineHeight !== undefined) {
    if (typeof raw.lineHeight !== 'number' || !(raw.lineHeight >= 0.5 && raw.lineHeight <= 5)) throw new InvalidProject(`${where} : interlignage invalide.`);
    out.lineHeight = raw.lineHeight;
  }
  if (raw.letterSpacing !== undefined) {
    if (typeof raw.letterSpacing !== 'number' || !(raw.letterSpacing >= -50 && raw.letterSpacing <= 500)) throw new InvalidProject(`${where} : approche invalide.`);
    out.letterSpacing = raw.letterSpacing;
  }
  return out;
}

type SelectionFields = Pick<GraphicDocument, 'selection' | 'lastSelection' | 'selectionFeather' | 'savedSelections' | 'slices'>;

function parseSelections(raw: Record<string, unknown>): SelectionFields {
  const out: { -readonly [K in keyof SelectionFields]: SelectionFields[K] } = {};
  const feather = raw.selectionFeather;
  if (feather !== undefined) {
    if (typeof feather !== 'number' || !(feather >= 0 && feather <= 250)) throw new InvalidProject('Document : contour progressif invalide.');
    if (feather > 0) out.selectionFeather = feather;
  }
  if (raw.slices !== undefined) {
    if (!Array.isArray(raw.slices) || raw.slices.length > 500) throw new InvalidProject('Document : tranches invalides.');
    out.slices = raw.slices.map((sl, i) => {
      const w = `Tranche ${i + 1}`;
      if (!isObject(sl) || typeof sl.id !== 'string') throw new InvalidProject(`${w} : invalide.`);
      return { id: sl.id, x: inRange(sl, 'x', w, 0, 100_000), y: inRange(sl, 'y', w, 0, 100_000), width: inRange(sl, 'width', w, 1, 100_000), height: inRange(sl, 'height', w, 1, 100_000) };
    });
  }
  const saved = raw.savedSelections;
  if (saved !== undefined) {
    if (!Array.isArray(saved) || saved.length > 100) throw new InvalidProject('Document : sélections mémorisées invalides.');
    out.savedSelections = saved.map((entry) => {
      if (!isObject(entry) || typeof entry.name !== 'string' || entry.name.length === 0 || entry.name.length > 100) throw new InvalidProject('Document : sélection mémorisée invalide.');
      if (typeof entry.path !== 'string' || entry.path.length > 2_000_000 || !SVG_PATH.test(entry.path)) throw new InvalidProject('Document : sélection mémorisée invalide.');
      return { name: entry.name, path: entry.path };
    });
  }
  for (const key of ['selection', 'lastSelection'] as const) {
    const v = raw[key];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string' || v.length > 2_000_000 || !SVG_PATH.test(v)) throw new InvalidProject(`Document : « ${key} » invalide.`);
    out[key] = v;
  }
  return out;
}

/** Chaque parent doit être un groupe du document, sans boucle. */
function checkHierarchy(layers: readonly Layer[]): void {
  const byId = new Map(layers.map((l) => [l.id, l]));
  for (const layer of layers) {
    const seen = new Set<string>([layer.id]);
    let parent = layer.parentId;
    while (parent !== null) {
      const p = byId.get(parent);
      if (!p || p.type !== 'group') throw new InvalidProject(`Calque « ${layer.name} » : groupe parent introuvable.`);
      if (seen.has(parent)) throw new InvalidProject('Document : groupes imbriqués en boucle.');
      seen.add(parent);
      parent = p.parentId;
    }
  }
}

function parseGuides(raw: unknown): Guide[] {
  if (!Array.isArray(raw) || raw.length > MAX_GUIDES) throw new InvalidProject('Document : liste des repères invalide.');
  const guides = raw.map((g, i): Guide => {
    const where = `Repère ${i + 1}`;
    if (!isObject(g)) throw new InvalidProject(`${where} : format invalide.`);
    const position = num(g, 'position', where);
    if (Math.abs(position) > GUIDE_POSITION_LIMIT) throw new InvalidProject(`${where} : position invalide.`);
    return { id: str(g, 'id', where, 200), orientation: oneOf(g, 'orientation', ['horizontal', 'vertical'] as const, where), position };
  });
  if (new Set(guides.map((g) => g.id)).size !== guides.length) throw new InvalidProject('Document : deux repères portent le même identifiant.');
  return guides;
}

function resolution(raw: Record<string, unknown>): number {
  const v = num(raw, 'resolution', 'Document');
  if (v < RESOLUTION_RANGE.min || v > RESOLUTION_RANGE.max) throw new InvalidProject('Document : résolution invalide.');
  return v;
}

function parseDocumentObject(raw: Record<string, unknown>): GraphicDocument {
  const where = 'Document';
  const width = num(raw, 'width', where);
  const height = num(raw, 'height', where);
  const { minDimension: min, maxDimension: max, maxPixels } = DOCUMENT_LIMITS;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < min || height < min || width > max || height > max || width * height > maxPixels) {
    throw new InvalidProject('Document : dimensions hors limites.');
  }
  if (!Array.isArray(raw.layers)) throw new InvalidProject('Document : liste des calques manquante.');
  const layers = raw.layers.map(parseLayer);
  if (new Set(layers.map((l) => l.id)).size !== layers.length) throw new InvalidProject('Document : deux calques portent le même identifiant.');
  checkHierarchy(layers);
  return {
    formatVersion: DOCUMENT_FORMAT_VERSION,
    id: str(raw, 'id', where, 200),
    name: str(raw, 'name', where, 500),
    width,
    height,
    background: oneOf<DocumentBackground>(raw, 'background', ['white', 'black', 'transparent', 'color'], where),
    backgroundColor: color(raw, 'backgroundColor', where),
    resolution: resolution(raw),
    layers,
    guides: parseGuides(raw.guides),
    ...parseSelections(raw),
    createdAt: num(raw, 'createdAt', where),
    updatedAt: num(raw, 'updatedAt', where),
  };
}

/** Lit un projet enregistré. Ne lève jamais : un projet illisible renvoie un message. */
export function parseProject(json: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, message: 'Fichier de projet illisible (JSON invalide).' };
  }
  if (!isObject(data) || data.kind !== PROJECT_KIND) return { ok: false, message: 'Ce fichier n’est pas un projet ZENORA DESIGN.' };
  const version = data.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, message: 'Version de format invalide.' };
  if (version > DOCUMENT_FORMAT_VERSION) {
    return { ok: false, message: `Projet créé par une version plus récente de l’application (format ${version}). Mettez l’application à jour pour l’ouvrir.` };
  }
  if (!isObject(data.document)) return { ok: false, message: 'Document manquant dans le projet.' };
  try {
    let raw = data.document;
    for (let v = version; v < DOCUMENT_FORMAT_VERSION; v += 1) {
      const migrate = MIGRATIONS[v];
      if (!migrate) throw new InvalidProject(`Aucune migration depuis le format ${v}.`);
      raw = migrate(raw);
    }
    return { ok: true, document: parseDocumentObject(raw), migratedFrom: version < DOCUMENT_FORMAT_VERSION ? version : null };
  } catch (error) {
    if (error instanceof InvalidProject) return { ok: false, message: `Projet endommagé — ${error.message}` };
    throw error;
  }
}

/** Fichiers d'images référencés par un document (copies de travail et originaux). */
export function referencedFiles(doc: GraphicDocument): string[] {
  return doc.layers.flatMap(layerFiles);
}
