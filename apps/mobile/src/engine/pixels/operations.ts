import { AlphaType, BlendMode, BlurStyle, ClipOp, ColorType, PaintStyle, PathOp, Skia, StrokeJoin, TileMode, type SkCanvas, type SkImage, type SkPath } from '@shopify/react-native-skia';

import type { GraphicDocument } from '@/engine/documents';
import {
  LayerError,
  PIXEL_TILE_SIZE,
  containsPoint,
  createPixelLayer,
  descendantIds,
  findLayer,
  isEffectivelyLocked,
  isEffectivelyVisible,
  normalizeHexColor,
  type Layer,
  type LayerEffects,
  type PixelLayer,
} from '@/engine/layers';
import { applyAdjustment, applyFilter, boxBlur } from '@/engine/adjust';
import { BACKGROUND_FILL, NO_RESOURCES, pointGradientShader, type RenderResources } from '@/engine/renderer';
import { selectionBounds } from '@/engine/selection';

import {
  brushBounds,
  colorMask,
  docToPixelMatrix,
  drawBrush,
  imageToTiles,
  maskToSelection,
  paintPixels,
  rasterize,
  renderLayersImage,
  type BrushSettings,
  type ImageLookup,
  type Rect,
  type TileSink,
} from './index';

/**
 * Opérations de document sur les pixels (phase 4). Chacune est pure vis-à-vis
 * du document (elle renvoie un nouveau document) ; les tuiles produites sont
 * enregistrées par `sink`. Un refus lève une LayerError avec un message clair.
 */

type DocSize = Pick<GraphicDocument, 'width' | 'height'>;

function replaceLayer(doc: GraphicDocument, layer: Layer): GraphicDocument {
  return { ...doc, layers: doc.layers.map((l) => (l.id === layer.id ? layer : l)) };
}

/** Calque de pixels modifiable, ou erreur expliquant pourquoi on ne peut pas peindre. */
export function paintTarget(doc: GraphicDocument, id: string | null): PixelLayer {
  const layer = id ? findLayer(doc, id) : undefined;
  if (!layer) throw new LayerError('Choisissez d’abord un calque de pixels.', 'invalid');
  if (layer.type !== 'pixel') throw new LayerError(`« ${layer.name} » n’est pas un calque de pixels : pixellisez-le (Calque › Pixelliser) ou créez un calque.`, 'invalid');
  if (isEffectivelyLocked(doc, id as string) || layer.locks.pixels) throw new LayerError('Calque verrouillé : déverrouillez-le pour peindre.', 'locked');
  if (!isEffectivelyVisible(doc, id as string)) throw new LayerError('Calque masqué : affichez-le pour peindre.', 'invalid');
  return layer;
}

function clipOf(doc: GraphicDocument) {
  return { clip: doc.selection ?? null, feather: doc.selectionFeather ?? 0 };
}

/** Rectangle plein couvrant tout le document (dessin en coordonnées du document). */
export function drawFill(canvas: SkCanvas, color: string, doc: DocSize): void {
  const paint = Skia.Paint();
  paint.setColor(Skia.Color(color));
  canvas.drawRect(Skia.XYWHRect(0, 0, doc.width, doc.height), paint);
}

export interface PixelContext {
  images: ImageLookup;
  sink: TileSink;
}

/**
 * Ressources de rendu qui voient aussi les tuiles produites pendant la même
 * opération (calque converti juste avant : image importée, arrière-plan).
 * Sans cela, la lecture des pixels d'un calque tout juste converti le
 * croirait vide (cause de la gomme magique sans effet sur une photo).
 */
export function seeing(resources: RenderResources, ctx: PixelContext): RenderResources {
  if ((resources.images as unknown) === (ctx.images as unknown)) return resources;
  const base = resources.images;
  const images = {
    get: (uri: string) => base.get(uri) ?? ctx.images.get(uri),
    has: (uri: string) => base.has(uri) || ctx.images.get(uri) !== undefined,
  } as unknown as ReadonlyMap<string, SkImage>;
  return { ...resources, images };
}

/** Pinceau, crayon ou gomme : un coup = une étape d'historique. */
export function paintStroke(
  doc: GraphicDocument,
  id: string,
  points: readonly { x: number; y: number }[],
  brush: BrushSettings,
  erase: boolean,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (points.length === 0) return doc;
  if (!(brush.size >= 1 && brush.size <= 5000)) throw new LayerError('Taille du pinceau : entre 1 et 5000 px.', 'invalid');
  const next = paintPixels(layer, ctx.images, ctx.sink, brushBounds(points, brush.size), (c) => drawBrush(c, points, brush), {
    ...clipOf(doc),
    erase,
    lockTransparency: !erase && !!layer.locks.transparency,
    blendMode: erase ? undefined : brush.mode,
  });
  return next === layer ? doc : replaceLayer(doc, next);
}

/** Édition › Remplir : la sélection (ou tout le calque) d'une couleur. */
export function fillSelection(doc: GraphicDocument, id: string, color: string, ctx: PixelContext, opacity = 1): GraphicDocument {
  const layer = paintTarget(doc, id);
  const hex = normalizeHexColor(color);
  if (!hex) throw new LayerError('Couleur invalide.', 'invalid');
  const bounds = selectionBounds(doc.selection, doc) ?? 'all';
  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    bounds,
    (c) => {
      const p = Skia.Paint();
      p.setAlphaf(opacity);
      c.saveLayer(p);
      drawFill(c, hex, doc);
      c.restore();
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}

/** Édition › Contour : trace le bord de la sélection. */
export function strokeSelection(doc: GraphicDocument, id: string, color: string, width: number, ctx: PixelContext): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (!doc.selection) throw new LayerError('Contour : faites d’abord une sélection.', 'invalid');
  if (!(width >= 1 && width <= 250)) throw new LayerError('Épaisseur : entre 1 et 250 px.', 'invalid');
  const path = Skia.Path.MakeFromSVGString(doc.selection);
  if (!path) return doc;
  const b = path.getBounds();
  const next = paintPixels(layer, ctx.images, ctx.sink, { x: b.x - width, y: b.y - width, width: b.width + 2 * width, height: b.height + 2 * width }, (c) => {
    const p = Skia.Paint();
    p.setColor(Skia.Color(color));
    p.setStyle(PaintStyle.Stroke);
    p.setStrokeJoin(StrokeJoin.Miter);
    p.setStrokeWidth(width);
    p.setAntiAlias(true);
    c.drawPath(path, p);
  });
  return replaceLayer(doc, next);
}

/** Supprimer / Couper : efface la sélection du calque de pixels. */
export function clearSelection(doc: GraphicDocument, id: string, ctx: PixelContext): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (!doc.selection) throw new LayerError('Rien n’est sélectionné.', 'invalid');
  const bounds = selectionBounds(doc.selection, doc);
  if (!bounds) return doc;
  const next = paintPixels(layer, ctx.images, ctx.sink, bounds, (c) => drawFill(c, '#000000', doc), { ...clipOf(doc), erase: true });
  return replaceLayer(doc, next);
}

export interface BucketOptions {
  tolerance: number;
  contiguous: boolean;
  /** Analyser l'image visible (tous les calques) plutôt que le seul calque. */
  sampleAll: boolean;
  /** Bords lissés (absent : oui). */
  antialias?: boolean;
  /** Opacité du remplissage, 0 à 1 (absent : 1). */
  opacity?: number;
}

/** Pot de peinture : remplit la zone de couleur proche autour du point. */
export function bucketFill(
  doc: GraphicDocument,
  id: string,
  point: { x: number; y: number },
  color: string,
  options: BucketOptions,
  resources: RenderResources,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (point.x < 0 || point.y < 0 || point.x >= doc.width || point.y >= doc.height) return doc;
  const raster = rasterize(doc, options.sampleAll ? 'all' : [{ ...layer, parentId: null }], seeing(resources, ctx));
  const region = maskToSelection(colorMask(raster, point, options.tolerance, options.contiguous), raster.width, raster.height, raster.scale, doc);
  if (!region) return doc;
  const path = Skia.Path.MakeFromSVGString(region);
  if (!path) return doc;
  const b = path.getBounds();
  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    { x: b.x, y: b.y, width: b.width, height: b.height },
    (c) => {
      const p = Skia.Paint();
      p.setColor(Skia.Color(color));
      p.setAlphaf(Math.min(1, Math.max(0.01, options.opacity ?? 1)));
      p.setAntiAlias(options.antialias !== false);
      c.drawPath(path, p);
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}

export type GradientToolKind = 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';

export interface GradientToolOptions {
  /** 0 à 1 (absent : 1). */
  opacity?: number;
  reverse?: boolean;
  /** Seconde couleur transparente (premier plan → transparent). */
  toTransparent?: boolean;
}

/** Outil Dégradé : premier plan → arrière-plan (ou transparent) entre deux points, dans la sélection. */
export function gradientStroke(
  doc: GraphicDocument,
  id: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  colors: readonly [string, string],
  kind: GradientToolKind,
  ctx: PixelContext,
  options: GradientToolOptions = {},
): GraphicDocument {
  const layer = paintTarget(doc, id);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1) return doc;
  const stops = [
    { offset: 0, color: colors[0], opacity: 1 },
    { offset: 1, color: colors[1], opacity: options.toTransparent ? 0 : 1 },
  ];
  const shader = pointGradientShader(kind, from, to, options.reverse ? stops.map((st) => ({ ...st, offset: 1 - st.offset })).reverse() : stops);
  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    selectionBounds(doc.selection, doc) ?? 'all',
    (c) => {
      const p = Skia.Paint();
      p.setShader(shader);
      p.setDither(true);
      p.setAlphaf(Math.min(1, Math.max(0.01, options.opacity ?? 1)));
      c.drawRect(Skia.XYWHRect(0, 0, doc.width, doc.height), p);
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}

// ---------------------------------------------------------------------------
// Pixelliser, fusionner, aplatir
// ---------------------------------------------------------------------------

/** Calques d'un sous-arbre, la racine ramenée au premier niveau (pour un rendu isolé). */
function subtree(doc: GraphicDocument, id: string, override: Partial<Layer> = {}): Layer[] {
  const ids = new Set([id, ...descendantIds(doc, id)]);
  return doc.layers.filter((l) => ids.has(l.id)).map((l) => (l.id === id ? ({ ...l, parentId: null, ...override } as Layer) : l));
}

function pixelLayerFrom(doc: GraphicDocument, image: SkImage, base: Partial<Layer>, newId: string, sink: TileSink): PixelLayer {
  const fresh = createPixelLayer(doc, newId);
  return { ...fresh, ...base, id: newId, type: 'pixel', x: 0, y: 0, width: doc.width, height: doc.height, rotation: 0, pixelWidth: doc.width, pixelHeight: doc.height, tiles: imageToTiles(image, sink) } as PixelLayer;
}

/** Calque › Pixelliser : texte, forme, image, remplissage → pixels (même nom, opacité, mode). */
export function rasterizeLayer(doc: GraphicDocument, id: string, resources: RenderResources, sink: TileSink): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (layer.type === 'pixel') return doc;
  if (layer.type === 'group' || layer.type === 'adjustment') throw new LayerError('Un groupe ou un réglage ne se pixellise pas : utilisez Fusionner.', 'invalid');
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé : déverrouillez-le pour le pixelliser.', 'locked');
  const image = renderLayersImage(doc, subtree(doc, id, { opacity: 1, blendMode: 'normal', visible: true } as Partial<Layer>), resources);
  const { name, opacity, blendMode, visible, parentId, locks } = layer;
  const pixel = pixelLayerFrom(doc, image, { name, opacity, blendMode, visible, parentId, locks, locked: false, fillOpacity: 1 } as Partial<Layer>, layer.id, sink);
  return replaceLayer(doc, pixel);
}

/** Calque › Fusionner vers le bas : le calque et celui du dessous (même niveau) deviennent un calque de pixels. */
export function mergeDown(doc: GraphicDocument, id: string, resources: RenderResources, sink: TileSink): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  const siblings = doc.layers.filter((l) => l.parentId === layer.parentId);
  const below = siblings[siblings.indexOf(layer) - 1];
  if (!below) throw new LayerError('Aucun calque en dessous à ce niveau.', 'invalid');
  if (below.type === 'adjustment') throw new LayerError('Impossible de fusionner vers un calque de réglage.', 'invalid');
  if (isEffectivelyLocked(doc, id) || isEffectivelyLocked(doc, below.id) || below.locks.pixels) throw new LayerError('Calque verrouillé : déverrouillez-le pour fusionner.', 'locked');
  const parts = [...subtree(doc, below.id), ...subtree(doc, id)];
  const image = renderLayersImage(doc, parts, resources);
  const merged = pixelLayerFrom(doc, image, { name: below.name, parentId: below.parentId, opacity: 1, blendMode: 'normal', visible: true } as Partial<Layer>, below.id, sink);
  const gone = new Set(parts.map((l) => l.id));
  const layers: Layer[] = [];
  for (const l of doc.layers) {
    if (l.id === below.id) layers.push(merged);
    else if (!gone.has(l.id)) layers.push(l);
  }
  return { ...doc, layers };
}

/** Calque › Fusionner les calques visibles : un calque de pixels en haut ; les calques masqués restent. */
export function mergeVisible(doc: GraphicDocument, resources: RenderResources, sink: TileSink, newId: string): GraphicDocument {
  const visible = doc.layers.filter((l) => isEffectivelyVisible(doc, l.id));
  if (visible.length === 0) throw new LayerError('Aucun calque visible.', 'invalid');
  if (visible.some((l) => l.locked)) throw new LayerError('Un calque visible est verrouillé : déverrouillez-le pour fusionner.', 'locked');
  const image = renderLayersImage(doc, visible, resources);
  const merged = pixelLayerFrom(doc, image, { name: 'Fusion' } as Partial<Layer>, newId, sink);
  const gone = new Set(visible.map((l) => l.id));
  // Les groupes dont tout le contenu part sont supprimés.
  return { ...doc, layers: [...doc.layers.filter((l) => !gone.has(l.id)), merged] };
}

/** Calque › Aplatir l'image : tous les calques visibles en un seul ; les calques masqués sont supprimés. */
export function flattenImage(doc: GraphicDocument, resources: RenderResources, sink: TileSink, newId = 'flat'): GraphicDocument {
  if (doc.layers.length === 0) throw new LayerError('Le document n’a aucun calque.', 'invalid');
  const visible = doc.layers.filter((l) => isEffectivelyVisible(doc, l.id));
  const image = renderLayersImage(doc, visible, resources);
  const flat = pixelLayerFrom({ ...doc, layers: [] }, image, { name: 'Arrière-plan' } as Partial<Layer>, newId, sink);
  return { ...doc, layers: [flat] };
}

// ---------------------------------------------------------------------------
// Copier, coller
// ---------------------------------------------------------------------------

export interface ClipboardImage {
  image: SkImage;
  /** Position d'origine dans le document. */
  x: number;
  y: number;
}

/** Copier : contenu du calque (ou de l'image visible) dans la sélection, à sa position. */
export function copySelection(doc: GraphicDocument, id: string | null, merged: boolean, resources: RenderResources = NO_RESOURCES): ClipboardImage {
  const bounds: Rect = selectionBounds(doc.selection, doc) ?? { x: 0, y: 0, width: doc.width, height: doc.height };
  let parts: readonly Layer[] | 'all' = 'all';
  if (!merged) {
    const layer = id ? findLayer(doc, id) : undefined;
    if (!layer) throw new LayerError('Choisissez le calque à copier.', 'invalid');
    parts = subtree(doc, layer.id, { visible: true } as Partial<Layer>);
  }
  const full = renderLayersImage(doc, parts, resources);
  const surface = Skia.Surface.Make(bounds.width, bounds.height);
  if (!surface) throw new Error('Mémoire insuffisante.');
  const canvas = surface.getCanvas();
  canvas.translate(-bounds.x, -bounds.y);
  const path = doc.selection ? Skia.Path.MakeFromSVGString(doc.selection) : null;
  if (path) canvas.clipPath(path, ClipOp.Intersect, true);
  canvas.drawImage(full, 0, 0);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  return { image, x: bounds.x, y: bounds.y };
}

/** Coller : nouveau calque de pixels avec l'image, à sa position d'origine (centrée si elle sort du document, sauf « sur place »). */
export function pasteImage(doc: GraphicDocument, clip: ClipboardImage, newId: string, sink: TileSink, aboveId?: string | null, inPlace = false): GraphicDocument {
  const w = clip.image.width();
  const h = clip.image.height();
  const inside = clip.x >= 0 && clip.y >= 0 && clip.x + w <= doc.width && clip.y + h <= doc.height;
  // Coller sur place : toujours à la position d'origine, quitte à rogner ce qui dépasse.
  if (inPlace && (clip.x >= doc.width || clip.y >= doc.height || clip.x + w <= 0 || clip.y + h <= 0)) {
    throw new LayerError('Coller sur place : la zone copiée est hors de ce document. Utilisez Coller.', 'invalid');
  }
  const x = inside || inPlace ? clip.x : Math.round((doc.width - w) / 2);
  const y = inside || inPlace ? clip.y : Math.round((doc.height - h) / 2);
  const surface = Skia.Surface.Make(doc.width, doc.height);
  if (!surface) throw new Error('Mémoire insuffisante.');
  surface.getCanvas().drawImage(clip.image, x, y);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const above = aboveId ? findLayer(doc, aboveId) : undefined;
  const layer = pixelLayerFrom(doc, image, { parentId: above?.type === 'group' ? above.id : (above?.parentId ?? null) } as Partial<Layer>, newId, sink);
  const at = aboveId ? doc.layers.findIndex((l) => l.id === aboveId) + 1 : doc.layers.length;
  const layers = doc.layers.slice();
  layers.splice(at <= 0 ? layers.length : at, 0, layer);
  return { ...doc, layers };
}

// ---------------------------------------------------------------------------
// Réglages et filtres appliqués aux pixels (phase 6)
// ---------------------------------------------------------------------------

/** Pixels RGBA (non prémultipliés) d'un calque de pixels, dans son repère de pixels. */
export function layerPixels(layer: PixelLayer, images: ImageLookup): Uint8ClampedArray {
  const surface = Skia.Surface.Make(layer.pixelWidth, layer.pixelHeight);
  if (!surface) throw new Error('Mémoire insuffisante.');
  const canvas = surface.getCanvas();
  for (const [key, uri] of Object.entries(layer.tiles)) {
    const image = images.get(uri);
    if (!image) {
      surface.dispose();
      throw new LayerError('Calque pas encore chargé : réessayez dans un instant.', 'invalid');
    }
    const [col, row] = key.split(',').map(Number) as [number, number];
    canvas.drawImage(image, col * PIXEL_TILE_SIZE, row * PIXEL_TILE_SIZE);
  }
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const px = image.readPixels(0, 0, { width: layer.pixelWidth, height: layer.pixelHeight, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) throw new Error('Lecture des pixels impossible.');
  return new Uint8ClampedArray((px as Uint8Array).buffer, (px as Uint8Array).byteOffset, layer.pixelWidth * layer.pixelHeight * 4).slice();
}

/** Alpha (0 à 255) de la sélection dans le repère de pixels du calque, contour progressif compris. */
function selectionCoverage(doc: GraphicDocument, layer: PixelLayer): Uint8Array | null {
  if (!doc.selection) return null;
  const path = Skia.Path.MakeFromSVGString(doc.selection);
  if (!path) return null;
  const surface = Skia.Surface.Make(layer.pixelWidth, layer.pixelHeight);
  if (!surface) throw new Error('Mémoire insuffisante.');
  const canvas = surface.getCanvas();
  canvas.concat(docToPixelMatrix(layer));
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  if (doc.selectionFeather) paint.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, doc.selectionFeather / 2, true));
  canvas.drawPath(path, paint);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const px = image.readPixels(0, 0, { width: layer.pixelWidth, height: layer.pixelHeight, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) return null;
  const alpha = new Uint8Array(layer.pixelWidth * layer.pixelHeight);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = px[i * 4 + 3] ?? 0;
  return alpha;
}

/** Image Skia à partir de pixels RGBA non prémultipliés. */
export function imageFromPixels(data: Uint8ClampedArray, width: number, height: number): SkImage {
  const image = Skia.Image.MakeImage(
    { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
    Skia.Data.fromBytes(new Uint8Array(data.buffer, data.byteOffset, data.length)),
    width * 4,
  );
  if (!image) throw new Error('Image impossible à créer.');
  return image;
}

/**
 * Applique un calcul sur les pixels du calque actif, limité à la sélection
 * (fondu selon le contour progressif). `compute` reçoit une copie et renvoie
 * les nouveaux pixels (ou modifie la copie et ne renvoie rien).
 */
export function applyPixelFunction(
  doc: GraphicDocument,
  id: string,
  compute: (data: Uint8ClampedArray, width: number, height: number) => Uint8ClampedArray | void,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (Object.keys(layer.tiles).length === 0) throw new LayerError('Le calque est vide : rien à modifier.', 'invalid');
  const original = layerPixels(layer, ctx.images);
  const work = original.slice();
  const result = compute(work, layer.pixelWidth, layer.pixelHeight) ?? work;
  const coverage = selectionCoverage(doc, layer);
  if (coverage) {
    for (let i = 0; i < coverage.length; i += 1) {
      const k = coverage[i]! / 255;
      if (k >= 1) continue;
      for (let c = 0; c < 4; c += 1) result[i * 4 + c] = original[i * 4 + c]! + (result[i * 4 + c]! - original[i * 4 + c]!) * k;
    }
  }
  const tiles = imageToTiles(imageFromPixels(result, layer.pixelWidth, layer.pixelHeight), ctx.sink);
  return replaceLayer(doc, { ...layer, tiles });
}

// ---------------------------------------------------------------------------
// Masques de fusion, écrêtage, styles (phase 6)
// ---------------------------------------------------------------------------

function editableLayer(doc: GraphicDocument, id: string): Layer {
  const layer = findLayer(doc, id);
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé : déverrouillez-le d’abord.', 'locked');
  return layer;
}

/** Calque › Créer / libérer le masque d'écrêtage. */
export function setClipped(doc: GraphicDocument, id: string, clipped: boolean): GraphicDocument {
  const layer = editableLayer(doc, id);
  if (clipped) {
    const siblings = doc.layers.filter((l) => l.parentId === layer.parentId);
    if (siblings.indexOf(layer) === 0) throw new LayerError('Écrêtage : il faut un calque juste en dessous, au même niveau.', 'invalid');
  }
  const next = { ...layer } as Layer;
  if (clipped) next.clipped = true;
  else delete next.clipped;
  return replaceLayer(doc, next);
}

/** Calque de pixels « fictif » couvrant le document, pour peindre dans un masque. */
function maskCanvas(doc: GraphicDocument, tiles: Readonly<Record<string, string>>): PixelLayer {
  const base = createPixelLayer({ ...doc, layers: [] }, '__mask__');
  return { ...base, x: 0, y: 0, width: doc.width, height: doc.height, rotation: 0, pixelWidth: doc.width, pixelHeight: doc.height, tiles };
}

/** Calque › Masque de fusion : tout faire apparaître, tout masquer, ou révéler la sélection. */
export function addLayerMask(doc: GraphicDocument, id: string, mode: 'reveal' | 'hide' | 'selection', ctx: PixelContext): GraphicDocument {
  const layer = editableLayer(doc, id);
  if (layer.mask) throw new LayerError('Ce calque a déjà un masque de fusion.', 'invalid');
  let tiles: Record<string, string> = {};
  if (mode !== 'hide') {
    if (mode === 'selection' && !doc.selection) throw new LayerError('Révéler la sélection : faites d’abord une sélection.', 'invalid');
    const painted = paintPixels(maskCanvas(doc, {}), ctx.images, ctx.sink, 'all', (c) => drawFill(c, '#FFFFFF', doc), mode === 'selection' ? clipOf(doc) : {});
    tiles = { ...painted.tiles };
  }
  return replaceLayer(doc, { ...layer, mask: { tiles, enabled: true } });
}

export function deleteLayerMask(doc: GraphicDocument, id: string): GraphicDocument {
  const layer = editableLayer(doc, id);
  const next = { ...layer } as Layer;
  delete next.mask;
  return replaceLayer(doc, next);
}

export function setLayerMaskEnabled(doc: GraphicDocument, id: string, enabled: boolean): GraphicDocument {
  const layer = editableLayer(doc, id);
  if (!layer.mask) return doc;
  return replaceLayer(doc, { ...layer, mask: { ...layer.mask, enabled } });
}

/**
 * Calque › Masque de fusion › Appliquer : les pixels masqués deviennent
 * réellement transparents, puis le masque est retiré (une seule étape
 * d'historique). Réservé aux calques de pixels.
 */
export function applyLayerMask(doc: GraphicDocument, id: string, ctx: PixelContext): GraphicDocument {
  const found = findLayer(doc, id);
  if (!found?.mask) throw new LayerError('Ce calque n’a pas de masque de fusion à appliquer.', 'invalid');
  if (found.type !== 'pixel') throw new LayerError(`« ${found.name} » n’est pas un calque de pixels : pixellisez-le d’abord (Calque › Pixelliser), le masque sera conservé.`, 'invalid');
  if (!found.mask.enabled) throw new LayerError('Le masque est désactivé : activez-le avant de l’appliquer.', 'invalid');
  const layer = editableLayer(doc, id) as PixelLayer;
  if (layer.locks.pixels) throw new LayerError('Pixels verrouillés : déverrouillez le calque pour appliquer le masque.', 'locked');
  const surface = Skia.Surface.Make(layer.pixelWidth, layer.pixelHeight);
  if (!surface) throw new Error('Mémoire insuffisante.');
  const canvas = surface.getCanvas();
  canvas.drawImage(imageFromPixels(layerPixels(layer, ctx.images), layer.pixelWidth, layer.pixelHeight), 0, 0);
  const dstIn = Skia.Paint();
  dstIn.setBlendMode(BlendMode.DstIn);
  canvas.saveLayer(dstIn);
  canvas.concat(docToPixelMatrix(layer));
  for (const [key, uri] of Object.entries(found.mask.tiles)) {
    const image = ctx.images.get(uri);
    if (!image) {
      surface.dispose();
      throw new LayerError('Masque pas encore chargé : réessayez dans un instant.', 'invalid');
    }
    const [col, row] = key.split(',').map(Number) as [number, number];
    canvas.drawImage(image, col * PIXEL_TILE_SIZE, row * PIXEL_TILE_SIZE);
  }
  canvas.restore();
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const next = { ...layer, tiles: imageToTiles(image, ctx.sink) } as PixelLayer;
  delete (next as Partial<PixelLayer>).mask;
  return replaceLayer(doc, next);
}

/** Peindre dans le masque : couleur claire = révéler, foncée = masquer. */
export function paintMaskStroke(doc: GraphicDocument, id: string, points: readonly { x: number; y: number }[], brush: BrushSettings, ctx: PixelContext): GraphicDocument {
  const layer = editableLayer(doc, id);
  if (!layer.mask) throw new LayerError('Ce calque n’a pas de masque de fusion.', 'invalid');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(brush.color.slice(i, i + 2), 16) || 0) as [number, number, number];
  const reveal = 0.299 * r + 0.587 * g + 0.114 * b >= 128;
  const painted = paintPixels(maskCanvas(doc, layer.mask.tiles), ctx.images, ctx.sink, brushBounds(points, brush.size), (c) => drawBrush(c, points, { ...brush, color: '#FFFFFF' }), {
    ...clipOf(doc),
    erase: !reveal,
  });
  return replaceLayer(doc, { ...layer, mask: { ...layer.mask, tiles: painted.tiles } });
}

/** Calque › Style de calque : remplace les styles (null : les retire). */
export function setLayerEffects(doc: GraphicDocument, id: string, effects: LayerEffects | null): GraphicDocument {
  const layer = editableLayer(doc, id);
  if (layer.type === 'group' || layer.type === 'adjustment') throw new LayerError('Les styles s’appliquent aux calques de contenu.', 'invalid');
  const next = { ...layer } as Layer;
  if (effects) next.effects = effects;
  else delete next.effects;
  return replaceLayer(doc, next);
}

// ---------------------------------------------------------------------------
// Pinceaux de retouche (phase 6)
// ---------------------------------------------------------------------------

export type RetouchKind =
  | 'blur'
  | 'sharpen'
  | 'smudge'
  | 'dodge'
  | 'burn'
  | 'sponge'
  | 'clone-stamp'
  | 'pattern-stamp'
  | 'spot-healing'
  | 'healing'
  | 'color-replace'
  | 'mixer-brush';

export interface RetouchOptions {
  /** Intensité 1 à 100 %. */
  strength: number;
  /** Tampon, correcteur : décalage source − destination (document). */
  sourceOffset?: { dx: number; dy: number } | null;
  foreground: string;
  background: string;
}

/**
 * Pinceau de retouche : une version modifiée de la zone du calque est
 * peinte à travers la forme du coup de pinceau (dureté, opacité), dans la
 * sélection. Chaque outil fournit sa version modifiée.
 */
export function retouchStroke(
  doc: GraphicDocument,
  id: string,
  kind: RetouchKind,
  points: readonly { x: number; y: number }[],
  brush: BrushSettings,
  options: RetouchOptions,
  resources: RenderResources,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (points.length === 0) return doc;
  const k = Math.min(1, Math.max(0.01, options.strength / 100));
  const bounds = brushBounds(points, brush.size);
  const R = {
    x: Math.max(0, Math.floor(bounds.x)),
    y: Math.max(0, Math.floor(bounds.y)),
    w: Math.min(doc.width, Math.ceil(bounds.x + bounds.width)) - Math.max(0, Math.floor(bounds.x)),
    h: Math.min(doc.height, Math.ceil(bounds.y + bounds.height)) - Math.max(0, Math.floor(bounds.y)),
  };
  if (R.w <= 0 || R.h <= 0) return doc;
  const solo = [{ ...layer, parentId: null, opacity: 1, blendMode: 'normal', visible: true, fillOpacity: 1 } as Layer];
  const full = renderLayersImage(doc, solo, seeing(resources, ctx));
  const offset = options.sourceOffset;
  if ((kind === 'clone-stamp' || kind === 'healing') && !offset) throw new LayerError('Définissez d’abord la source (bouton « Source » de la barre d’options, puis touchez l’image).', 'invalid');

  /** Pixels de la zone R (ou d'une zone décalée) en RGBA non prémultiplié. */
  const region = (dx = 0, dy = 0): Uint8ClampedArray => {
    const s = Skia.Surface.Make(R.w, R.h);
    if (!s) throw new Error('Mémoire insuffisante.');
    s.getCanvas().drawImage(full, -(R.x + dx), -(R.y + dy));
    s.flush();
    const img = s.makeImageSnapshot();
    s.dispose();
    const px = img.readPixels(0, 0, { width: R.w, height: R.h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array;
    return new Uint8ClampedArray(px.buffer, px.byteOffset, R.w * R.h * 4).slice();
  };
  const fromPixels = (data: Uint8ClampedArray) => imageFromPixels(data, R.w, R.h);

  let effect: SkImage | null = null;
  let blend: BlendMode | null = null;
  switch (kind) {
    case 'blur':
      effect = fromPixels(boxBlur(region(), R.w, R.h, Math.max(1, (brush.size / 8) * k)));
      break;
    case 'sharpen':
      effect = fromPixels(applyFilter(region(), R.w, R.h, 'unsharp-mask', { radius: 2, amount: 150 * k }));
      break;
    case 'dodge':
    case 'burn':
    case 'sponge': {
      const data = region();
      applyAdjustment(data, kind === 'sponge' ? 'hue-saturation' : 'levels', kind === 'dodge' ? { gamma: 1 + k } : kind === 'burn' ? { gamma: 1 / (1 + k) } : { saturation: -100 * k });
      effect = fromPixels(data);
      break;
    }
    case 'smudge': {
      // Doigt : les pixels sont entraînés dans le sens du geste.
      const a = points[0] as { x: number; y: number };
      const b = points[points.length - 1] as { x: number; y: number };
      effect = fromPixels(region(-(b.x - a.x) * 0.5 * k, -(b.y - a.y) * 0.5 * k));
      break;
    }
    case 'clone-stamp':
      effect = fromPixels(region(offset?.dx ?? 0, offset?.dy ?? 0));
      break;
    case 'healing':
      // Correcteur : le détail de la source, la couleur de la destination.
      effect = fromPixels(region(offset?.dx ?? 0, offset?.dy ?? 0));
      blend = BlendMode.Luminosity;
      break;
    case 'spot-healing':
      // Correcteur localisé : la zone est remplie par diffusion des pixels voisins (approximation).
      effect = fromPixels(boxBlur(region(), R.w, R.h, Math.max(2, brush.size * 0.6)));
      break;
    case 'color-replace': {
      const data = region();
      const [fr, fg, fb] = [1, 3, 5].map((i) => parseInt(options.foreground.slice(i, i + 2), 16) || 0) as [number, number, number];
      const fy = 0.299 * fr + 0.587 * fg + 0.114 * fb || 1;
      for (let i = 0; i < data.length; i += 4) {
        const y = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
        data[i] = (fr * y) / fy;
        data[i + 1] = (fg * y) / fy;
        data[i + 2] = (fb * y) / fy;
      }
      effect = fromPixels(data);
      break;
    }
    case 'mixer-brush': {
      const data = boxBlur(region(), R.w, R.h, Math.max(1, brush.size / 10));
      const [fr, fg, fb] = [1, 3, 5].map((i) => parseInt(options.foreground.slice(i, i + 2), 16) || 0) as [number, number, number];
      for (let i = 0; i < data.length; i += 4) {
        data[i] = data[i]! + (fr - data[i]!) * k * 0.5;
        data[i + 1] = data[i + 1]! + (fg - data[i + 1]!) * k * 0.5;
        data[i + 2] = data[i + 2]! + (fb - data[i + 2]!) * k * 0.5;
        if (data[i + 3] === 0) data[i + 3] = 255 * k * 0.5;
      }
      effect = fromPixels(data);
      break;
    }
    case 'pattern-stamp':
      break;
    default:
  }

  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    bounds,
    (c) => {
      c.saveLayer();
      if (kind === 'pattern-stamp') {
        // Motif : rayures diagonales premier plan / arrière-plan.
        const stripes = Skia.Shader.MakeLinearGradient(
          Skia.Point(0, 0),
          Skia.Point(12, 12),
          [Skia.Color(options.foreground), Skia.Color(options.foreground), Skia.Color(options.background), Skia.Color(options.background)],
          [0, 0.5, 0.5, 1],
          TileMode.Repeat,
        );
        const p = Skia.Paint();
        p.setShader(stripes);
        c.drawRect(Skia.XYWHRect(R.x, R.y, R.w, R.h), p);
      } else if (effect) {
        const p = Skia.Paint();
        if (blend !== null) {
          // Le détail de la source se compose sur la destination.
          c.drawImage(full, 0, 0);
          p.setBlendMode(blend);
        }
        c.drawImage(effect, R.x, R.y, p);
      }
      const keep = Skia.Paint();
      keep.setBlendMode(BlendMode.DstIn);
      c.saveLayer(keep);
      drawBrush(c, points, { ...brush, color: '#000000', opacity: kind === 'pattern-stamp' || kind === 'clone-stamp' ? brush.opacity : brush.opacity * k });
      c.restore();
      c.restore();
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}

/** Gomme d'arrière-plan : efface, sous le pinceau, les couleurs proches de celle touchée au départ. */
export function backgroundEraseStroke(
  doc: GraphicDocument,
  id: string,
  points: readonly { x: number; y: number }[],
  brush: BrushSettings,
  tolerance: number,
  resources: RenderResources,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  if (points.length === 0) return doc;
  const raster = rasterize(doc, [{ ...layer, parentId: null, opacity: 1, visible: true } as Layer], seeing(resources, ctx));
  const region = maskToSelection(colorMask(raster, points[0] as { x: number; y: number }, tolerance, false), raster.width, raster.height, raster.scale, doc);
  if (!region) return doc;
  const clip = doc.selection ? Skia.Path.MakeFromOp(Skia.Path.MakeFromSVGString(region) as SkPath, Skia.Path.MakeFromSVGString(doc.selection) as SkPath, PathOp.Intersect)?.toSVGString() ?? null : region;
  if (!clip) return doc;
  const next = paintPixels(layer, ctx.images, ctx.sink, brushBounds(points, brush.size), (c) => drawBrush(c, points, brush), { clip, erase: true });
  return replaceLayer(doc, next);
}

// ---------------------------------------------------------------------------
// Mode Masque (phase 7) : la sélection devient un masque que l'on peint
// ---------------------------------------------------------------------------

/** Masque (tuiles, repère du document) d'après la sélection : blanc = sélectionné. */
export function selectionToMaskTiles(doc: GraphicDocument, ctx: PixelContext): Record<string, string> {
  if (!doc.selection) return {};
  return { ...paintPixels(maskCanvas(doc, {}), ctx.images, ctx.sink, 'all', (c) => drawFill(c, '#FFFFFF', doc), clipOf(doc)).tiles };
}

/** Peint dans un masque (blanc : ajoute, noir : retire). */
export function paintMaskTiles(
  doc: GraphicDocument,
  tiles: Readonly<Record<string, string>>,
  points: readonly { x: number; y: number }[],
  brush: BrushSettings,
  reveal: boolean,
  ctx: PixelContext,
): Record<string, string> {
  return { ...paintPixels(maskCanvas(doc, tiles), ctx.images, ctx.sink, brushBounds(points, brush.size), (c) => drawBrush(c, points, { ...brush, color: '#FFFFFF' }), { erase: !reveal }).tiles };
}

/** Masque → sélection (pixels du masque à 50 % ou plus). */
export function maskTilesToSelection(doc: GraphicDocument, tiles: Readonly<Record<string, string>>, images: ImageLookup): string | null {
  const data = layerPixels(maskCanvas(doc, tiles), images);
  const mask = new Uint8Array(doc.width * doc.height);
  for (let i = 0; i < mask.length; i += 1) mask[i] = (data[i * 4 + 3] ?? 0) >= 128 ? 1 : 0;
  return maskToSelection(mask, doc.width, doc.height, 1, doc);
}

/** Pinceau historique : repeint, sous le pinceau, le calque tel qu'il était dans `source` (image rendue du calque d'origine). */
export function historyStroke(
  doc: GraphicDocument,
  id: string,
  points: readonly { x: number; y: number }[],
  brush: BrushSettings,
  source: SkImage,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  // Remplace (et non recouvre) : on efface d'abord sous le pinceau, puis on repeint l'état d'origine.
  const cleared = paintPixels(layer, ctx.images, ctx.sink, brushBounds(points, brush.size), (c) => drawBrush(c, points, { ...brush, color: '#000000' }), { ...clipOf(doc), erase: true });
  // Les tuiles de la première passe sont connues du « sink » (et donc de ctx.images).
  const next = paintPixels(
    cleared,
    ctx.images,
    ctx.sink,
    brushBounds(points, brush.size),
    (c) => {
      c.saveLayer();
      c.drawImage(source, 0, 0);
      const keep = Skia.Paint();
      keep.setBlendMode(BlendMode.DstIn);
      c.saveLayer(keep);
      drawBrush(c, points, { ...brush, color: '#000000' });
      c.restore();
      c.restore();
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}


// ---------------------------------------------------------------------------
// Calque cible des outils de pixels (moteur d'interaction commun)
// ---------------------------------------------------------------------------

/**
 * Arrière-plan → calque : la couleur de fond du document devient un calque
 * de pixels « Arrière-plan » tout en bas, et le fond du document devient
 * transparent. Rendu identique ; on peut alors effacer le fond.
 */
export function backgroundToLayer(doc: GraphicDocument, newId: string, ctx: PixelContext): { doc: GraphicDocument; id: string } {
  if (doc.background === 'transparent') throw new LayerError('Le document n’a pas d’arrière-plan : choisissez un calque.', 'invalid');
  const color = doc.background === 'color' ? (doc.backgroundColor ?? '#FFFFFF') : BACKGROUND_FILL[doc.background];
  const base = { ...createPixelLayer({ ...doc, layers: [] }, newId), name: 'Arrière-plan', x: 0, y: 0, width: doc.width, height: doc.height, pixelWidth: doc.width, pixelHeight: doc.height };
  const filled = paintPixels(base, ctx.images, ctx.sink, 'all', (c) => drawFill(c, color, doc));
  return { doc: { ...doc, background: 'transparent', layers: [filled, ...doc.layers] }, id: newId };
}

export type PixelTargetChange = 'none' | 'image-rasterized' | 'background-converted';

/**
 * Calque où un outil de pixels agit, en le rendant modifiable si besoin :
 * - calque de pixels : tel quel ;
 * - calque image : converti en calque de pixels (même nom, même place) ;
 * - aucun calque actif et document à fond coloré : l'arrière-plan devient un calque ;
 * - texte, forme, remplissage, réglage, groupe : refus expliqué (Calque › Pixelliser).
 */
export function resolvePixelTarget(
  doc: GraphicDocument,
  id: string | null,
  resources: RenderResources,
  ctx: PixelContext,
  newId: string,
): { doc: GraphicDocument; id: string; change: PixelTargetChange } {
  const layer = id ? findLayer(doc, id) : undefined;
  if (layer?.type === 'pixel') return { doc, id: layer.id, change: 'none' };
  if (layer?.type === 'image') {
    if (isEffectivelyLocked(doc, layer.id) || layer.locks.pixels) throw new LayerError('Calque verrouillé : déverrouillez-le pour le modifier.', 'locked');
    return { doc: rasterizeLayer(doc, layer.id, resources, ctx.sink), id: layer.id, change: 'image-rasterized' };
  }
  if (!layer) {
    const converted = backgroundToLayer(doc, newId, ctx);
    return { ...converted, change: 'background-converted' };
  }
  const what = layer.type === 'text' ? 'un texte' : layer.type === 'shape' ? 'une forme' : layer.type === 'group' ? 'un groupe' : 'un calque de remplissage ou de réglage';
  throw new LayerError(`« ${layer.name} » est ${what} : cet outil agit sur des pixels. Pixellisez-le (Calque › Pixelliser) ou choisissez un calque de pixels.`, 'invalid');
}

export interface MagicEraseOptions {
  tolerance: number;
  contiguous: boolean;
  /** Analyser l'image visible plutôt que le seul calque. */
  sampleAll: boolean;
  /** Bords lissés. */
  antialias: boolean;
  /** 0 à 1 : part de l'opacité retirée. */
  opacity: number;
}

/**
 * Gomme magique : lit la couleur sous le doigt, cherche les pixels proches
 * (tolérance ; reliés au point si « contigu »), et les rend transparents
 * sur le calque. Renvoie aussi la part du calque effacée (protection contre
 * les effacements accidentels : l'interface prévient au-delà d'un seuil).
 */
export function magicErase(
  doc: GraphicDocument,
  id: string,
  point: { x: number; y: number },
  options: MagicEraseOptions,
  resources: RenderResources,
  ctx: PixelContext,
): { doc: GraphicDocument; erasedRatio: number } {
  const layer = paintTarget(doc, id);
  if (point.x < 0 || point.y < 0 || point.x >= doc.width || point.y >= doc.height) return { doc, erasedRatio: 0 };
  const solo = [{ ...layer, parentId: null, opacity: 1, blendMode: 'normal', visible: true } as Layer];
  const visible = seeing(resources, ctx);
  const raster = rasterize(doc, options.sampleAll ? 'all' : solo, visible);
  const mask = colorMask(raster, point, Math.min(255, Math.max(0, options.tolerance)), options.contiguous);
  // Seuls les pixels qui ont de la matière sur ce calque comptent.
  const own = options.sampleAll ? rasterize(doc, solo, visible) : raster;
  let erased = 0;
  let opaque = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if ((own.data[i * 4 + 3] ?? 0) > 0) {
      opaque += 1;
      if (mask[i]) erased += 1;
    }
  }
  const region = maskToSelection(mask, raster.width, raster.height, raster.scale, doc);
  if (!region || erased === 0) return { doc, erasedRatio: 0 };
  const inside = doc.selection
    ? (Skia.Path.MakeFromOp(Skia.Path.MakeFromSVGString(region) as SkPath, Skia.Path.MakeFromSVGString(doc.selection) as SkPath, PathOp.Intersect)?.toSVGString() ?? null)
    : region;
  if (!inside) return { doc, erasedRatio: 0 };
  const bounds = selectionBounds(inside, doc);
  if (!bounds) return { doc, erasedRatio: 0 };
  const opacity = Math.min(1, Math.max(0.01, options.opacity));
  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    bounds,
    (c) => {
      const p = Skia.Paint();
      p.setColor(Skia.Color('#000000'));
      p.setAlphaf(opacity);
      c.drawRect(Skia.XYWHRect(0, 0, doc.width, doc.height), p);
    },
    { clip: inside, erase: true, antialias: options.antialias },
  );
  return { doc: replaceLayer(doc, next), erasedRatio: opaque > 0 ? erased / opaque : 0 };
}

/**
 * Calque modifiable (pixels ou image) réellement visible sous le point du
 * document : le plus haut des calques affichés qui a de la matière à cet
 * endroit (pixel non transparent ; image : dans son cadre). Les calques
 * texte, forme, réglage… sont ignorés (ils ne se gomment pas). Null si aucun.
 */
export function editableLayerAt(doc: GraphicDocument, point: { x: number; y: number }, images: ImageLookup): string | null {
  for (let i = doc.layers.length - 1; i >= 0; i -= 1) {
    const layer = doc.layers[i];
    if (!layer || !isEffectivelyVisible(doc, layer.id) || layer.opacity <= 0) continue;
    if (layer.type === 'image') {
      if (containsPoint(layer, point.x, point.y)) return layer.id;
    } else if (layer.type === 'pixel') {
      if (pixelAlphaAt(layer, point, images) > 8) return layer.id;
    }
  }
  return null;
}

/** Opacité (0 à 255) d'un calque de pixels au point du document. */
export function pixelAlphaAt(layer: PixelLayer, point: { x: number; y: number }, images: ImageLookup): number {
  const m = docToPixelMatrix(layer);
  const lx = Math.floor((m[0] ?? 1) * point.x + (m[1] ?? 0) * point.y + (m[2] ?? 0));
  const ly = Math.floor((m[3] ?? 0) * point.x + (m[4] ?? 1) * point.y + (m[5] ?? 0));
  if (lx < 0 || ly < 0 || lx >= layer.pixelWidth || ly >= layer.pixelHeight) return 0;
  const T = PIXEL_TILE_SIZE;
  const uri = layer.tiles[`${Math.floor(lx / T)},${Math.floor(ly / T)}`];
  const tile = uri ? images.get(uri) : undefined;
  if (!tile) return 0;
  const px = tile.readPixels(lx % T, ly % T, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  return px ? (px[3] ?? 0) : 0;
}
