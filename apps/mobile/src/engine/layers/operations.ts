import type { GraphicDocument } from '@/engine/documents/types';

import { normalizeRotation, type HitCandidate } from './geometry';
import { TEXT_FONTS, isDocumentWide, type Adjustment, type BlendMode, type GradientDef, type GradientStop, type Layer, type LayerLocks, type ShapeLayer, type TextFont, type TextAlignment } from './types';

/**
 * Opérations sur la pile de calques. Toutes sont PURES : elles renvoient un
 * nouveau document (les calques non touchés sont partagés, jamais copiés) ou
 * lèvent une LayerError explicite. Aucune opération n'agit « au mieux » sur
 * un autre calque que celui demandé.
 *
 * Ces fonctions serviront de base aux commandes réversibles de l'historique
 * (phase 6).
 */

export class LayerError extends Error {
  constructor(
    message: string,
    readonly code: 'not-found' | 'locked' | 'invalid' | 'duplicate-id',
  ) {
    super(message);
    this.name = 'LayerError';
  }
}

export const LAYER_NAME_MAX = 60;
export const MIN_LAYER_SIZE = 1;

type Layers = GraphicDocument['layers'];

function indexOrThrow(layers: Layers, id: string): number {
  const index = layers.findIndex((l) => l.id === id);
  if (index < 0) throw new LayerError('Calque introuvable.', 'not-found');
  return index;
}

function withLayers(doc: GraphicDocument, layers: Layers): GraphicDocument {
  return { ...doc, layers };
}

function replaceAt(layers: Layers, index: number, layer: Layer): Layers {
  const next = layers.slice();
  next[index] = layer;
  return next;
}

export function findLayer(doc: Pick<GraphicDocument, 'layers'>, id: string): Layer | undefined {
  return doc.layers.find((l) => l.id === id);
}

/** Position d'affichage : 0 = tout en bas. */
export function layerOrder(doc: GraphicDocument, id: string): number {
  return indexOrThrow(doc.layers, id);
}

/** Ajoute un calque juste au-dessus de `aboveId`, ou tout en haut. */
export function addLayer(doc: GraphicDocument, layer: Layer, aboveId?: string | null): GraphicDocument {
  if (doc.layers.some((l) => l.id === layer.id)) {
    throw new LayerError('Un calque porte déjà cet identifiant.', 'duplicate-id');
  }
  const at = aboveId ? indexOrThrow(doc.layers, aboveId) + 1 : doc.layers.length;
  const next = doc.layers.slice();
  next.splice(at, 0, layer);
  return withLayers(doc, next);
}

/**
 * Supprime ce calque ; un groupe est supprimé avec tout son contenu.
 * Refusé si le calque, un de ses parents ou un calque du groupe est verrouillé.
 */
export function removeLayer(doc: GraphicDocument, id: string): GraphicDocument {
  indexOrThrow(doc.layers, id);
  if (isEffectivelyLocked(doc, id)) {
    throw new LayerError('Calque verrouillé : déverrouillez-le pour le supprimer.', 'locked');
  }
  const gone = new Set([id, ...descendantIds(doc, id)]);
  if (doc.layers.some((l) => gone.has(l.id) && l.locked)) {
    throw new LayerError('Le groupe contient un calque verrouillé : déverrouillez-le pour supprimer le groupe.', 'locked');
  }
  return withLayers(
    doc,
    doc.layers.filter((l) => !gone.has(l.id)),
  );
}

export function normalizeLayerName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function renameLayer(doc: GraphicDocument, id: string, rawName: string): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const name = normalizeLayerName(rawName);
  if (name === '') throw new LayerError('Le nom du calque ne peut pas être vide.', 'invalid');
  if (name.length > LAYER_NAME_MAX) {
    throw new LayerError(`Le nom du calque ne doit pas dépasser ${LAYER_NAME_MAX} caractères.`, 'invalid');
  }
  const layer = doc.layers[index] as Layer;
  return withLayers(doc, replaceAt(doc.layers, index, { ...layer, name }));
}

/** « Rectangle » → « Rectangle copie », « Rectangle copie » → « Rectangle copie 2 »… */
export function copyName(name: string, existing: readonly string[]): string {
  const base = name.replace(/ copie( \d+)?$/, '');
  const taken = new Set(existing);
  let candidate = `${base} copie`;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base} copie ${n}`;
  return candidate.slice(0, LAYER_NAME_MAX);
}

/** Décalage d'une copie, pour qu'elle ne masque pas exactement l'original. */
export const DUPLICATE_OFFSET = 24;

/**
 * Duplique le calque juste au-dessus de l'original (déverrouillé, légèrement
 * décalé). Un groupe est dupliqué avec tout son contenu (identifiants
 * `newId`, `newId-1`, `newId-2`…), sans décalage des calques du document entier.
 */
export function duplicateLayer(doc: GraphicDocument, id: string, newId: string): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const source = doc.layers[index] as Layer;
  const offset = (l: Layer) => (isDocumentWide(l) ? {} : { x: l.x + DUPLICATE_OFFSET, y: l.y + DUPLICATE_OFFSET });
  const copy: Layer = {
    ...source,
    ...offset(source),
    id: newId,
    name: copyName(
      source.name,
      doc.layers.map((l) => l.name),
    ),
    locked: false,
  };
  if (source.type !== 'group') return addLayer(doc, copy, id);
  // Contenu du groupe : copié dans le même ordre, rattaché aux nouveaux groupes.
  const inside = descendantIds(doc, id);
  const ids = new Map<string, string>([[id, newId]]);
  inside.forEach((oldId, i) => ids.set(oldId, `${newId}-${i + 1}`));
  if (doc.layers.some((l) => [...ids.values()].includes(l.id))) throw new LayerError('Un calque porte déjà cet identifiant.', 'duplicate-id');
  const copies = doc.layers
    .filter((l) => inside.includes(l.id))
    .map((l): Layer => ({ ...l, ...offset(l), id: ids.get(l.id) as string, parentId: ids.get(l.parentId ?? '') ?? l.parentId, locked: false }));
  const next = doc.layers.slice();
  next.splice(index + 1, 0, ...copies, copy);
  return withLayers(doc, next);
}

export function setLayerVisibility(doc: GraphicDocument, id: string, visible: boolean): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const layer = doc.layers[index] as Layer;
  return layer.visible === visible ? doc : withLayers(doc, replaceAt(doc.layers, index, { ...layer, visible }));
}

export function setLayerLocked(doc: GraphicDocument, id: string, locked: boolean): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const layer = doc.layers[index] as Layer;
  return layer.locked === locked ? doc : withLayers(doc, replaceAt(doc.layers, index, { ...layer, locked }));
}

/** Opacité bornée à [0, 1] ; refusée sur un calque verrouillé (elle modifie le rendu). */
export function setLayerOpacity(doc: GraphicDocument, id: string, opacity: number): GraphicDocument {
  return updateLayerGeometry(doc, id, { opacity });
}

export interface LayerPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  opacity?: number;
}

/**
 * Modifie position, taille, rotation ou opacité. Refusé sur un calque
 * verrouillé ; les valeurs sont validées (nombres finis) et normalisées.
 */
export function updateLayerGeometry(doc: GraphicDocument, id: string, patch: LayerPatch): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const layer = doc.layers[index] as Layer;
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé : déverrouillez-le pour le modifier.', 'locked');
  const moves = (['x', 'y', 'width', 'height', 'rotation'] as const).some((k) => patch[k] !== undefined && patch[k] !== layer[k]);
  if (moves && isDocumentWide(layer)) {
    throw new LayerError('Ce calque couvre tout le document : il n’a pas de position ni de taille propres.', 'invalid');
  }
  if (moves && layer.locks.position) throw new LayerError('Position verrouillée : déverrouillez-la pour déplacer ou transformer ce calque.', 'locked');
  for (const [key, value] of Object.entries(patch)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new LayerError(`Valeur invalide pour « ${key} ».`, 'invalid');
    }
  }
  if ((patch.width !== undefined && patch.width < MIN_LAYER_SIZE) || (patch.height !== undefined && patch.height < MIN_LAYER_SIZE)) {
    throw new LayerError(`La largeur et la hauteur doivent être d'au moins ${MIN_LAYER_SIZE} px.`, 'invalid');
  }
  const next: Layer = {
    ...layer,
    ...patch,
    rotation: normalizeRotation(patch.rotation ?? layer.rotation),
    opacity: Math.min(1, Math.max(0, patch.opacity ?? layer.opacity)),
  };
  let layers = replaceAt(doc.layers, index, next);
  // Calques liés : un déplacement (sans changement de taille ni d'angle) les emmène aussi.
  const dx = next.x - layer.x;
  const dy = next.y - layer.y;
  const sizeSame = next.width === layer.width && next.height === layer.height && next.rotation === layer.rotation;
  if (layer.linkId && (dx !== 0 || dy !== 0) && sizeSame) {
    layers = layers.map((l) =>
      l.id !== id && l.linkId === layer.linkId && !isDocumentWide(l) && !l.locked && !l.locks.position ? { ...l, x: l.x + dx, y: l.y + dy } : l,
    );
  }
  return withLayers(doc, layers);
}

/** Lier le calque à celui du dessous (même niveau), ou le délier. */
export function toggleLinkBelow(doc: GraphicDocument, id: string, newLinkId: string): GraphicDocument {
  const layer = doc.layers[indexOrThrow(doc.layers, id)] as Layer;
  if (layer.linkId) {
    const peers = doc.layers.filter((l) => l.linkId === layer.linkId);
    // Délier : retire ce calque du lien (un calque resté seul n'est plus lié).
    return withLayers(
      doc,
      doc.layers.map((l) => {
        if (l.id !== id && !(peers.length <= 2 && l.linkId === layer.linkId)) return l;
        const { linkId: _gone, ...rest } = l;
        return rest as Layer;
      }),
    );
  }
  const siblings = doc.layers.filter((l) => l.parentId === layer.parentId);
  const below = siblings[siblings.indexOf(layer) - 1];
  if (!below) throw new LayerError('Aucun calque en dessous à ce niveau pour le lier.', 'invalid');
  const link = below.linkId ?? newLinkId;
  return withLayers(
    doc,
    doc.layers.map((l) => (l.id === id || l.id === below.id ? ({ ...l, linkId: link } as Layer) : l)),
  );
}

/** Déplace un calque ; un groupe déplace tous ses calques qui ont une position. */
export function translateLayer(doc: GraphicDocument, id: string, dx: number, dy: number): GraphicDocument {
  const layer = doc.layers[indexOrThrow(doc.layers, id)] as Layer;
  if (layer.type !== 'group') return updateLayerGeometry(doc, id, { x: layer.x + dx, y: layer.y + dy });
  if (isEffectivelyLocked(doc, id) || layer.locks.position) throw new LayerError('Groupe verrouillé : déverrouillez-le pour le déplacer.', 'locked');
  let next = doc;
  for (const childId of descendantIds(doc, id)) {
    const child = findLayer(next, childId) as Layer;
    if (isDocumentWide(child) || child.locked || child.locks.position) continue;
    next = updateLayerGeometry(next, childId, { x: child.x + dx, y: child.y + dy });
  }
  return next;
}

/** Déplace le calque à la position d'affichage `toIndex` (bornée). */
export function moveLayerTo(doc: GraphicDocument, id: string, toIndex: number): GraphicDocument {
  const from = indexOrThrow(doc.layers, id);
  const to = Math.min(doc.layers.length - 1, Math.max(0, Math.trunc(toIndex)));
  if (from === to) return doc;
  const next = doc.layers.slice();
  const [layer] = next.splice(from, 1);
  next.splice(to, 0, layer as Layer);
  return withLayers(doc, next);
}

/**
 * Ordre parmi les calques de même niveau (même groupe parent) : avancer,
 * reculer, premier plan, arrière-plan. Le contenu d'un groupe suit le groupe
 * (l'ordre d'affichage se lit niveau par niveau).
 */
function placeAmongSiblings(doc: GraphicDocument, id: string, target: 'up' | 'down' | 'top' | 'bottom'): GraphicDocument {
  const layer = doc.layers[indexOrThrow(doc.layers, id)] as Layer;
  const siblings = doc.layers.filter((l) => l.parentId === layer.parentId);
  const at = siblings.findIndex((l) => l.id === id);
  const toSibling = target === 'up' ? at + 1 : target === 'down' ? at - 1 : target === 'top' ? siblings.length - 1 : 0;
  if (toSibling === at || toSibling < 0 || toSibling >= siblings.length) return doc;
  const anchor = siblings[toSibling] as Layer;
  const rest = doc.layers.filter((l) => l.id !== id);
  const anchorIndex = rest.findIndex((l) => l.id === anchor.id);
  const next = rest.slice();
  next.splice(toSibling > at ? anchorIndex + 1 : anchorIndex, 0, layer);
  return withLayers(doc, next);
}

export const bringForward = (doc: GraphicDocument, id: string) => placeAmongSiblings(doc, id, 'up');
export const sendBackward = (doc: GraphicDocument, id: string) => placeAmongSiblings(doc, id, 'down');
export const bringToFront = (doc: GraphicDocument, id: string) => placeAmongSiblings(doc, id, 'top');
export const sendToBack = (doc: GraphicDocument, id: string) => placeAmongSiblings(doc, id, 'bottom');

export const TEXT_MAX_LENGTH = 2000;
export const MIN_FONT_SIZE = 4;
export const MAX_FONT_SIZE = 1000;
const HEX_COLOR = /^#[0-9A-F]{6}$/i;

/** Normalise une couleur saisie (« 3685ff », « #3685FF ») ou renvoie null si invalide. */
export function normalizeHexColor(raw: string): string | null {
  const value = raw.trim().replace(/^#?/, '#').toUpperCase();
  return HEX_COLOR.test(value) ? value : null;
}

export interface LayerStylePatch {
  /** Remplissage d'une forme ou couleur d'un texte. */
  color?: string;
  text?: string;
  fontSize?: number;
  align?: TextAlignment;
  bold?: boolean;
  fontFamily?: TextFont;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  lineHeight?: number;
  letterSpacing?: number;
  vertical?: boolean;
  kerning?: boolean;
  wordSpacing?: number;
  /** Formes : remplissage visible ou non. */
  filled?: boolean;
  /** Formes : contour (épaisseur 0 = aucun contour). */
  stroke?: { color: string; width: number };
  /** Rectangle arrondi : rayon des coins (px). */
  cornerRadius?: number;
  /** Polygone, étoile : nombre de côtés ou de branches. */
  sides?: number;
}

const SHAPE_ONLY: readonly (keyof LayerStylePatch)[] = ['filled', 'stroke', 'cornerRadius', 'sides'];
const TEXT_ONLY: readonly (keyof LayerStylePatch)[] = ['text', 'fontSize', 'align', 'bold', 'fontFamily', 'italic', 'underline', 'strikethrough', 'lineHeight', 'letterSpacing', 'vertical', 'kerning', 'wordSpacing'];

/**
 * Modifie le style d'un calque (couleur, texte, taille, alignement, gras).
 * Refusé sur un calque verrouillé ; chaque champ est validé et ne s'applique
 * qu'aux types de calque qui le possèdent.
 */
export function updateLayerStyle(doc: GraphicDocument, id: string, patch: LayerStylePatch): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const layer = doc.layers[index] as Layer;
  assertContentEditable(doc, layer);

  let color: string | undefined;
  if (patch.color !== undefined) {
    const normalized = normalizeHexColor(patch.color);
    if (!normalized) throw new LayerError('Couleur invalide : format attendu #RRVVBB.', 'invalid');
    color = normalized;
  }

  if (layer.type === 'shape') {
    if (TEXT_ONLY.some((k) => patch[k] !== undefined)) throw new LayerError('Cette propriété ne concerne que les textes.', 'invalid');
    let stroke = layer.stroke;
    if (patch.stroke !== undefined) {
      const strokeColor = normalizeHexColor(patch.stroke.color);
      if (!strokeColor) throw new LayerError('Couleur de contour invalide : format attendu #RRVVBB.', 'invalid');
      const width = patch.stroke.width;
      if (!Number.isFinite(width) || width < 0 || width > 1000) throw new LayerError('Épaisseur du contour : entre 0 et 1000 px.', 'invalid');
      stroke = width === 0 ? undefined : { color: strokeColor, width };
    }
    if (patch.cornerRadius !== undefined && (!Number.isFinite(patch.cornerRadius) || patch.cornerRadius < 0 || patch.cornerRadius > 10_000)) {
      throw new LayerError('Rayon des coins : entre 0 et 10 000 px.', 'invalid');
    }
    if (patch.sides !== undefined && (!Number.isInteger(patch.sides) || patch.sides < 3 || patch.sides > 100)) {
      throw new LayerError('Nombre de côtés : un entier entre 3 et 100.', 'invalid');
    }
    const next: ShapeLayer = { ...layer, ...(color !== undefined ? { fill: color } : {}) };
    if (patch.stroke !== undefined) {
      if (stroke) next.stroke = stroke;
      else delete next.stroke;
    }
    if (patch.filled !== undefined) next.filled = patch.filled;
    if (patch.cornerRadius !== undefined) next.cornerRadius = patch.cornerRadius;
    if (patch.sides !== undefined) next.sides = patch.sides;
    if (next.filled === false && !next.stroke) throw new LayerError('Une forme sans remplissage a besoin d’un contour pour rester visible.', 'invalid');
    return withLayers(doc, replaceAt(doc.layers, index, next));
  }

  if (SHAPE_ONLY.some((k) => patch[k] !== undefined)) throw new LayerError('Cette propriété ne concerne que les formes.', 'invalid');

  if (layer.type === 'text') {
    if (patch.text !== undefined) {
      if (patch.text.trim() === '') throw new LayerError('Le texte ne peut pas être vide.', 'invalid');
      if (patch.text.length > TEXT_MAX_LENGTH) {
        throw new LayerError(`Le texte ne doit pas dépasser ${TEXT_MAX_LENGTH} caractères.`, 'invalid');
      }
    }
    if (patch.fontFamily !== undefined && !TEXT_FONTS.includes(patch.fontFamily)) throw new LayerError('Police inconnue.', 'invalid');
    if (patch.lineHeight !== undefined && !(patch.lineHeight >= 0.5 && patch.lineHeight <= 5)) throw new LayerError('Interlignage : entre 0,5 et 5 fois la taille.', 'invalid');
    if (patch.letterSpacing !== undefined && !(patch.letterSpacing >= -50 && patch.letterSpacing <= 500)) throw new LayerError('Approche : entre −50 et 500 px.', 'invalid');
    if (patch.wordSpacing !== undefined && !(patch.wordSpacing >= -50 && patch.wordSpacing <= 500)) throw new LayerError('Espacement des mots : entre −50 et 500 px.', 'invalid');
    if (
      patch.fontSize !== undefined &&
      (!Number.isFinite(patch.fontSize) || patch.fontSize < MIN_FONT_SIZE || patch.fontSize > MAX_FONT_SIZE)
    ) {
      throw new LayerError(`La taille du texte doit être comprise entre ${MIN_FONT_SIZE} et ${MAX_FONT_SIZE} px.`, 'invalid');
    }
    return withLayers(
      doc,
      replaceAt(doc.layers, index, {
        ...layer,
        ...(color !== undefined ? { color } : {}),
        ...(patch.text !== undefined ? { text: patch.text } : {}),
        ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
        ...(patch.align !== undefined ? { align: patch.align } : {}),
        ...(patch.bold !== undefined ? { bold: patch.bold } : {}),
        ...(patch.fontFamily !== undefined ? { fontFamily: patch.fontFamily } : {}),
        ...(patch.italic !== undefined ? { italic: patch.italic } : {}),
        ...(patch.underline !== undefined ? { underline: patch.underline } : {}),
        ...(patch.strikethrough !== undefined ? { strikethrough: patch.strikethrough } : {}),
        ...(patch.lineHeight !== undefined ? { lineHeight: patch.lineHeight } : {}),
        ...(patch.letterSpacing !== undefined ? { letterSpacing: patch.letterSpacing } : {}),
        ...(patch.vertical !== undefined ? { vertical: patch.vertical } : {}),
        ...(patch.kerning !== undefined ? { kerning: patch.kerning } : {}),
        ...(patch.wordSpacing !== undefined ? { wordSpacing: patch.wordSpacing } : {}),
      }),
    );
  }

  if (layer.type === 'fill') {
    if (TEXT_ONLY.some((k) => patch[k] !== undefined)) {
      throw new LayerError('Cette propriété ne concerne que les textes.', 'invalid');
    }
    return color === undefined ? doc : withLayers(doc, replaceAt(doc.layers, index, { ...layer, color }));
  }

  throw new LayerError("Ce calque n'a pas de couleur ni de texte à modifier.", 'invalid');
}

export type AlignEdge = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/**
 * Aligne un calque sur le document, d'après sa boîte englobante visible
 * (rotation comprise), comme le font les logiciels de retouche.
 */
export function alignLayer(doc: GraphicDocument, id: string, edge: AlignEdge): GraphicDocument {
  const layer = doc.layers[indexOrThrow(doc.layers, id)] as Layer;
  const rad = (layer.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  // Demi-dimensions de la boîte englobante du calque tourné.
  const ex = (layer.width / 2) * cos + (layer.height / 2) * sin;
  const ey = (layer.width / 2) * sin + (layer.height / 2) * cos;
  let cx = layer.x + layer.width / 2;
  let cy = layer.y + layer.height / 2;
  if (edge === 'left') cx = ex;
  if (edge === 'center') cx = doc.width / 2;
  if (edge === 'right') cx = doc.width - ex;
  if (edge === 'top') cy = ey;
  if (edge === 'middle') cy = doc.height / 2;
  if (edge === 'bottom') cy = doc.height - ey;
  return updateLayerGeometry(doc, id, { x: Math.round(cx - layer.width / 2), y: Math.round(cy - layer.height / 2) });
}

// ---------------------------------------------------------------------------
// Structure (groupes), verrous hérités
// ---------------------------------------------------------------------------

/** Groupes parents, du plus proche au plus lointain. */
export function ancestors(doc: Pick<GraphicDocument, 'layers'>, id: string): Layer[] {
  const out: Layer[] = [];
  let parent = findLayer(doc, id)?.parentId ?? null;
  while (parent !== null && out.length <= doc.layers.length) {
    const p = findLayer(doc, parent);
    if (!p) break;
    out.push(p);
    parent = p.parentId;
  }
  return out;
}

/** Identifiants de tout le contenu d'un groupe (tous niveaux), dans l'ordre de la pile. */
export function descendantIds(doc: Pick<GraphicDocument, 'layers'>, id: string): string[] {
  const inside = new Set<string>([id]);
  // Un parent peut être placé au-dessus ou au-dessous de ses calques : on itère jusqu'à stabilité.
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of doc.layers) {
      if (l.parentId !== null && inside.has(l.parentId) && !inside.has(l.id)) {
        inside.add(l.id);
        changed = true;
      }
    }
  }
  inside.delete(id);
  return doc.layers.filter((l) => inside.has(l.id)).map((l) => l.id);
}

/** Verrouillé lui-même ou par un groupe parent. */
export function isEffectivelyLocked(doc: Pick<GraphicDocument, 'layers'>, id: string): boolean {
  const layer = findLayer(doc, id);
  return !!layer && (layer.locked || ancestors(doc, id).some((a) => a.locked));
}

/** Visible lui-même et dans tous ses groupes parents. */
export function isEffectivelyVisible(doc: Pick<GraphicDocument, 'layers'>, id: string): boolean {
  const layer = findLayer(doc, id);
  return !!layer && layer.visible && ancestors(doc, id).every((a) => a.visible);
}

function assertContentEditable(doc: GraphicDocument, layer: Layer): void {
  if (isEffectivelyLocked(doc, layer.id)) throw new LayerError('Calque verrouillé : déverrouillez-le pour le modifier.', 'locked');
  if (layer.locks.pixels) throw new LayerError('Contenu verrouillé : déverrouillez les pixels pour modifier ce calque.', 'locked');
}

function patchLayer(doc: GraphicDocument, id: string, change: (layer: Layer) => Layer): GraphicDocument {
  const index = indexOrThrow(doc.layers, id);
  const layer = doc.layers[index] as Layer;
  const next = change(layer);
  return next === layer ? doc : withLayers(doc, replaceAt(doc.layers, index, next));
}

/** Modes de fusion proposés pour un calque (Transfert : groupes seulement). */
export const BLEND_MODES: readonly BlendMode[] = [
  'normal',
  'darken',
  'multiply',
  'color-burn',
  'lighten',
  'screen',
  'color-dodge',
  'plus',
  'overlay',
  'soft-light',
  'hard-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];

export function setBlendMode(doc: GraphicDocument, id: string, mode: BlendMode): GraphicDocument {
  return patchLayer(doc, id, (layer) => {
    if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé : déverrouillez-le pour le modifier.', 'locked');
    if (mode === 'pass-through' && layer.type !== 'group') throw new LayerError('Le mode Transfert est réservé aux groupes.', 'invalid');
    if (mode !== 'pass-through' && !BLEND_MODES.includes(mode)) throw new LayerError('Mode de fusion inconnu.', 'invalid');
    return layer.blendMode === mode ? layer : { ...layer, blendMode: mode };
  });
}

/** « Fond » : opacité du contenu, bornée à [0, 1]. */
export function setFillOpacity(doc: GraphicDocument, id: string, fillOpacity: number): GraphicDocument {
  if (!Number.isFinite(fillOpacity)) throw new LayerError('Valeur invalide pour « Fond ».', 'invalid');
  return patchLayer(doc, id, (layer) => {
    if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé : déverrouillez-le pour le modifier.', 'locked');
    const value = Math.min(1, Math.max(0, fillOpacity));
    return layer.fillOpacity === value ? layer : { ...layer, fillOpacity: value };
  });
}

export function setLayerLocks(doc: GraphicDocument, id: string, patch: Partial<LayerLocks>): GraphicDocument {
  return patchLayer(doc, id, (layer) => {
    const locks = { ...layer.locks, ...patch };
    return locks.position === layer.locks.position && locks.pixels === layer.locks.pixels ? layer : { ...layer, locks };
  });
}

export function setGroupCollapsed(doc: GraphicDocument, id: string, collapsed: boolean): GraphicDocument {
  return patchLayer(doc, id, (layer) => (layer.type !== 'group' || layer.collapsed === collapsed ? layer : { ...layer, collapsed }));
}

/**
 * Grouper : place les calques donnés (de même niveau) dans un nouveau groupe,
 * inséré à la place du plus haut d'entre eux.
 */
export function groupLayers(doc: GraphicDocument, ids: readonly string[], group: Layer): GraphicDocument {
  if (group.type !== 'group') throw new LayerError('Un groupe est attendu.', 'invalid');
  if (doc.layers.some((l) => l.id === group.id)) throw new LayerError('Un calque porte déjà cet identifiant.', 'duplicate-id');
  if (ids.length === 0) throw new LayerError('Sélectionnez au moins un calque à grouper.', 'invalid');
  const members = ids.map((id) => doc.layers[indexOrThrow(doc.layers, id)] as Layer);
  const parentId = members[0]?.parentId ?? null;
  if (members.some((m) => m.parentId !== parentId)) throw new LayerError('Les calques à grouper doivent être au même niveau.', 'invalid');
  if (members.some((m) => isEffectivelyLocked(doc, m.id))) throw new LayerError('Calque verrouillé : déverrouillez-le pour le grouper.', 'locked');
  const set = new Set(ids);
  const top = Math.max(...ids.map((id) => indexOrThrow(doc.layers, id)));
  const layers = doc.layers.map((l) => (set.has(l.id) ? { ...l, parentId: group.id } : l));
  layers.splice(top + 1, 0, { ...group, parentId });
  return withLayers(doc, layers);
}

/** Dissocier : le contenu du groupe remonte d'un niveau, le groupe disparaît. */
export function ungroupLayer(doc: GraphicDocument, id: string): GraphicDocument {
  const group = doc.layers[indexOrThrow(doc.layers, id)] as Layer;
  if (group.type !== 'group') throw new LayerError('Ce calque n’est pas un groupe.', 'invalid');
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Groupe verrouillé : déverrouillez-le pour le dissocier.', 'locked');
  return withLayers(
    doc,
    doc.layers.filter((l) => l.id !== id).map((l) => (l.parentId === id ? { ...l, parentId: group.parentId } : l)),
  );
}

// ---------------------------------------------------------------------------
// Dégradés et réglages
// ---------------------------------------------------------------------------

export const GRADIENT_SCALE_RANGE = { min: 10, max: 1000 } as const;

/** Valide un dégradé (points triés, couleurs, bornes) ; renvoie sa forme normalisée. */
export function normalizeGradient(g: GradientDef): GradientDef {
  if (!['linear', 'radial', 'angle', 'reflected', 'diamond'].includes(g.kind)) throw new LayerError('Type de dégradé inconnu.', 'invalid');
  if (g.stops.length < 2 || g.stops.length > 16) throw new LayerError('Un dégradé a de 2 à 16 points de couleur.', 'invalid');
  const stops: GradientStop[] = g.stops.map((stop) => {
    const color = normalizeHexColor(stop.color);
    if (!color) throw new LayerError('Couleur invalide : format attendu #RRVVBB.', 'invalid');
    if (!Number.isFinite(stop.offset) || !Number.isFinite(stop.opacity)) throw new LayerError('Point de couleur invalide.', 'invalid');
    return { color, offset: Math.min(1, Math.max(0, stop.offset)), opacity: Math.min(1, Math.max(0, stop.opacity)) };
  });
  stops.sort((a, b) => a.offset - b.offset);
  if (!Number.isFinite(g.angle) || !Number.isFinite(g.scale)) throw new LayerError('Angle ou échelle invalide.', 'invalid');
  const scale = Math.min(GRADIENT_SCALE_RANGE.max, Math.max(GRADIENT_SCALE_RANGE.min, g.scale));
  return { kind: g.kind, stops, angle: normalizeRotation(g.angle), scale, reverse: !!g.reverse };
}

export function updateGradient(doc: GraphicDocument, id: string, patch: Partial<GradientDef>): GraphicDocument {
  return patchLayer(doc, id, (layer) => {
    if (layer.type !== 'gradient') throw new LayerError('Ce calque n’est pas un dégradé.', 'invalid');
    assertContentEditable(doc, layer);
    return { ...layer, gradient: normalizeGradient({ ...layer.gradient, ...patch }) };
  });
}

/** Bornes des réglages, par paramètre. */
export const ADJUSTMENT_RANGES = {
  brightness: [-150, 150],
  contrast: [-50, 100],
  hue: [-180, 180],
  saturation: [-100, 100],
  lightness: [-100, 100],
  exposure: [-5, 5],
  offset: [-0.5, 0.5],
  inBlack: [0, 254],
  inWhite: [1, 255],
  outBlack: [0, 255],
  outWhite: [0, 255],
  rr: [-200, 200],
  rg: [-200, 200],
  rb: [-200, 200],
  gr: [-200, 200],
  gg: [-200, 200],
  gb: [-200, 200],
  br: [-200, 200],
  bg: [-200, 200],
  bb: [-200, 200],
  filterR: [0, 255],
  filterG: [0, 255],
  filterB: [0, 255],
  density: [0, 100],
  cyanRed: [-100, 100],
  magentaGreen: [-100, 100],
  yellowBlue: [-100, 100],
} as const;

type AdjustmentParam = keyof typeof ADJUSTMENT_RANGES;

export function updateAdjustment(doc: GraphicDocument, id: string, patch: Partial<Record<AdjustmentParam, number>>): GraphicDocument {
  return patchLayer(doc, id, (layer) => {
    if (layer.type !== 'adjustment') throw new LayerError('Ce calque n’est pas un calque de réglage.', 'invalid');
    assertContentEditable(doc, layer);
    const next: Record<string, unknown> = { ...layer.adjustment };
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in next)) throw new LayerError(`« ${key} » ne concerne pas ce réglage.`, 'invalid');
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new LayerError(`Valeur invalide pour « ${key} ».`, 'invalid');
      const [min, max] = ADJUSTMENT_RANGES[key as AdjustmentParam];
      next[key] = Math.min(max, Math.max(min, value));
    }
    return { ...layer, adjustment: next as Adjustment };
  });
}

/**
 * Calques désignables au doigt : formes, textes, images, visibles dans tous
 * leurs groupes ; verrouillés aussi par un groupe ou par leur position. Les
 * calques qui couvrent tout le document, les groupes et les calques de
 * pixels se choisissent dans le panneau Calques.
 */
export function hitCandidates(layers: readonly Layer[]): HitCandidate[] {
  const doc = { layers: layers as Layer[] };
  return layers
    .filter((l) => l.type === 'shape' || l.type === 'text' || l.type === 'image')
    .map((l) => ({
      id: l.id,
      x: l.x,
      y: l.y,
      width: l.width,
      height: l.height,
      rotation: l.rotation,
      visible: isEffectivelyVisible(doc, l.id),
      locked: isEffectivelyLocked(doc, l.id) || l.locks.position,
    }));
}
