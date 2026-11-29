import { ClipOp, PaintStyle, Skia, StrokeJoin, TileMode, type SkCanvas, type SkImage } from '@shopify/react-native-skia';

import type { GraphicDocument } from '@/engine/documents';
import {
  LayerError,
  createPixelLayer,
  descendantIds,
  findLayer,
  isEffectivelyLocked,
  isEffectivelyVisible,
  normalizeHexColor,
  type Layer,
  type PixelLayer,
} from '@/engine/layers';
import { NO_RESOURCES, type RenderResources } from '@/engine/renderer';
import { selectionBounds } from '@/engine/selection';

import {
  brushBounds,
  colorMask,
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
  const raster = rasterize(doc, options.sampleAll ? 'all' : [{ ...layer, parentId: null }], resources);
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
      c.drawPath(path, p);
    },
    { ...clipOf(doc), lockTransparency: !!layer.locks.transparency },
  );
  return replaceLayer(doc, next);
}

export type GradientToolKind = 'linear' | 'radial';

/** Outil Dégradé : premier plan → arrière-plan entre deux points, dans la sélection. */
export function gradientStroke(
  doc: GraphicDocument,
  id: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  colors: readonly [string, string],
  kind: GradientToolKind,
  ctx: PixelContext,
): GraphicDocument {
  const layer = paintTarget(doc, id);
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1) return doc;
  const cs = [Skia.Color(colors[0]), Skia.Color(colors[1])];
  const shader =
    kind === 'radial'
      ? Skia.Shader.MakeRadialGradient(Skia.Point(from.x, from.y), length, cs, null, TileMode.Clamp)
      : Skia.Shader.MakeLinearGradient(Skia.Point(from.x, from.y), Skia.Point(to.x, to.y), cs, null, TileMode.Clamp);
  const next = paintPixels(
    layer,
    ctx.images,
    ctx.sink,
    selectionBounds(doc.selection, doc) ?? 'all',
    (c) => {
      const p = Skia.Paint();
      p.setShader(shader);
      p.setDither(true);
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

/** Coller : nouveau calque de pixels avec l'image, à sa position d'origine (centrée si elle sort du document). */
export function pasteImage(doc: GraphicDocument, clip: ClipboardImage, newId: string, sink: TileSink, aboveId?: string | null): GraphicDocument {
  const w = clip.image.width();
  const h = clip.image.height();
  const inside = clip.x >= 0 && clip.y >= 0 && clip.x + w <= doc.width && clip.y + h <= doc.height;
  const x = inside ? clip.x : Math.round((doc.width - w) / 2);
  const y = inside ? clip.y : Math.round((doc.height - h) / 2);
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
