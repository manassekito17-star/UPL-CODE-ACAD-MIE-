import { AlphaType, ColorType, Skia, type SkCanvas, type SkFont, type SkPath } from '@shopify/react-native-skia';

import type { GraphicDocument } from '@/engine/documents';
import { LayerError, findLayer, isEffectivelyLocked, layerMatrix, type Layer, type ShapeLayer, type TextLayer, type VectorNode } from '@/engine/layers';
import { createShapeLayer } from '@/engine/layers/factory';
import { invertAffine, maskToSelection, multiply } from '@/engine/pixels';
import { layoutText, nodesToPath, quadMatrix, shapePath, typefaceFor, verticalText, warpMatrix, type RenderResources } from '@/engine/renderer';

/**
 * Vectoriel (phase 5) : tracés à nœuds (plume, plume libre, plume de
 * courbure), édition des nœuds (sélection directe), conversion du texte en
 * forme, masques vectoriels, déformation en perspective.
 *
 * Un tracé est rangé dans le calque de forme `shape: 'path'` : nœuds (ou
 * contour SVG pour un texte converti) dans le repère « naturel » du calque,
 * c'est-à-dire sa boîte au moment de la création ; si la boîte est ensuite
 * redimensionnée, le tracé est étiré avec elle.
 */

type Point = { x: number; y: number };

export { nodesToPath };

/** Plume de courbure : courbe lisse passant par chaque point (Catmull-Rom). */
export function smoothNodes(points: readonly Point[], closed: boolean, tension = 1 / 6): VectorNode[] {
  const n = points.length;
  return points.map((p, i) => {
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)] as Point;
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)] as Point;
    const tx = (next.x - prev.x) * tension;
    const ty = (next.y - prev.y) * tension;
    return { x: p.x, y: p.y, inX: p.x - tx, inY: p.y - ty, outX: p.x + tx, outY: p.y + ty };
  });
}

/** Simplifie un tracé à main levée (Ramer-Douglas-Peucker). */
export function simplifyPoints(points: readonly Point[], tolerance: number): Point[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, c] = stack.pop() as [number, number];
    const pa = points[a] as Point;
    const pc = points[c] as Point;
    const len = Math.hypot(pc.x - pa.x, pc.y - pa.y) || 1;
    let worst = -1;
    let dist = 0;
    for (let i = a + 1; i < c; i += 1) {
      const p = points[i] as Point;
      const d = Math.abs((pc.x - pa.x) * (pa.y - p.y) - (pa.x - p.x) * (pc.y - pa.y)) / len;
      if (d > dist) {
        dist = d;
        worst = i;
      }
    }
    if (worst > 0 && dist > tolerance) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, c]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

export interface PathStyle {
  fill: string;
  filled: boolean;
  stroke?: { color: string; width: number };
}

/** Calque de tracé à partir de nœuds en coordonnées du document. */
export function createPathLayer(doc: Pick<GraphicDocument, 'width' | 'height' | 'layers' | 'background'>, id: string, nodes: readonly VectorNode[], closed: boolean, style: PathStyle, name?: string): ShapeLayer {
  if (nodes.length < 2) throw new LayerError('Un tracé a besoin d’au moins deux points.', 'invalid');
  const bounds = nodesToPath(nodes, closed).computeTightBounds();
  const x = Math.floor(bounds.x);
  const y = Math.floor(bounds.y);
  const width = Math.max(1, Math.ceil(bounds.x + bounds.width) - x);
  const height = Math.max(1, Math.ceil(bounds.y + bounds.height) - y);
  const shift = (v: number | undefined, d: number) => (v === undefined ? undefined : v - d);
  const local = nodes.map((n) => {
    const out: VectorNode = { x: n.x - x, y: n.y - y };
    if (n.inX !== undefined) Object.assign(out, { inX: shift(n.inX, x), inY: shift(n.inY, y) });
    if (n.outX !== undefined) Object.assign(out, { outX: shift(n.outX, x), outY: shift(n.outY, y) });
    return out;
  });
  const base = createShapeLayer(doc, 'path', id, style.fill);
  return {
    ...base,
    ...(name ? { name } : {}),
    x,
    y,
    width,
    height,
    nodes: local,
    closed,
    natural: { width, height },
    filled: style.filled,
    ...(style.stroke && style.stroke.width > 0 ? { stroke: style.stroke } : {}),
  };
}

/** Repère naturel → document pour un calque de tracé. */
function naturalToDoc(layer: ShapeLayer): number[] {
  const nat = layer.natural ?? { width: layer.width, height: layer.height };
  return multiply(layerMatrix(layer), [layer.width / nat.width, 0, 0, 0, layer.height / nat.height, 0, 0, 0, 1]);
}

/** Nœuds du tracé en coordonnées du document (affichage, sélection directe). */
export function nodesInDocument(layer: Layer): Point[] {
  if (layer.type !== 'shape' || !layer.nodes) return [];
  const m = naturalToDoc(layer);
  return layer.nodes.map((n) => ({ x: (m[0] ?? 1) * n.x + (m[1] ?? 0) * n.y + (m[2] ?? 0), y: (m[3] ?? 0) * n.x + (m[4] ?? 1) * n.y + (m[5] ?? 0) }));
}

/** Sélection directe : déplace un nœud (et ses poignées) d'un écart exprimé dans le document. */
export function moveNode(doc: GraphicDocument, id: string, index: number, dx: number, dy: number): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer || layer.type !== 'shape' || !layer.nodes) throw new LayerError('Choisissez un tracé (outil Plume).', 'invalid');
  if (isEffectivelyLocked(doc, id) || layer.locks.pixels) throw new LayerError('Calque verrouillé : déverrouillez-le pour modifier le tracé.', 'locked');
  const node = layer.nodes[index];
  if (!node) return doc;
  const inv = invertAffine(naturalToDoc(layer));
  const lx = (inv[0] ?? 1) * dx + (inv[1] ?? 0) * dy;
  const ly = (inv[3] ?? 0) * dx + (inv[4] ?? 1) * dy;
  const moved: VectorNode = { x: node.x + lx, y: node.y + ly };
  if (node.inX !== undefined) Object.assign(moved, { inX: node.inX + lx, inY: (node.inY ?? node.y) + ly });
  if (node.outX !== undefined) Object.assign(moved, { outX: node.outX + lx, outY: (node.outY ?? node.y) + ly });
  const nodes = layer.nodes.map((n, i) => (i === index ? moved : n));
  return { ...doc, layers: doc.layers.map((l) => (l.id === id ? refitPath({ ...layer, nodes }) : l)) };
}

/**
 * Recale la boîte d'un tracé sur ses nœuds (après une modification), sans
 * rotation ni symétrie ni déformation : le tracé reste au même endroit et
 * ses poignées de transformation l'entourent de nouveau.
 */
function refitPath(layer: ShapeLayer): ShapeLayer {
  if (!layer.nodes || layer.rotation !== 0 || layer.flipX || layer.flipY || layer.warp) return layer;
  const nat = layer.natural ?? { width: layer.width, height: layer.height };
  const sx = layer.width / nat.width;
  const sy = layer.height / nat.height;
  const toDoc = (x: number | undefined, y: number | undefined) => (x === undefined || y === undefined ? undefined : { x: layer.x + x * sx, y: layer.y + y * sy });
  const docNodes = layer.nodes.map((n): VectorNode => {
    const p = toDoc(n.x, n.y) as Point;
    const out: VectorNode = { ...p };
    const i = toDoc(n.inX, n.inY);
    const o = toDoc(n.outX, n.outY);
    if (i) Object.assign(out, { inX: i.x, inY: i.y });
    if (o) Object.assign(out, { outX: o.x, outY: o.y });
    return out;
  });
  const fresh = createPathLayer({ width: 1, height: 1, layers: [], background: 'transparent' }, layer.id, docNodes, !!layer.closed, {
    fill: layer.fill,
    filled: layer.filled !== false,
    stroke: layer.stroke ?? undefined,
  });
  return { ...layer, x: fresh.x, y: fresh.y, width: fresh.width, height: fresh.height, nodes: fresh.nodes, natural: fresh.natural };
}

/** Nœud le plus proche (document) dans un rayon, ou -1. */
export function nearestNode(layer: Layer, x: number, y: number, radius: number): number {
  let best = -1;
  let dist = radius;
  nodesInDocument(layer).forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

// ---------------------------------------------------------------------------
// Texte → forme, masque de texte
// ---------------------------------------------------------------------------

/**
 * Contour des lettres d'une ligne. La version web de React Native Skia
 * n'expose pas Path.MakeFromText : on passe alors par CanvasKit (le même
 * moteur), qui le fournit.
 */
/** Contours de lettres vectoriels disponibles (Android, iOS) ; pas sur le web. */
let glyphSupport: boolean | null = null;
function nativeGlyphs(): boolean {
  if (glyphSupport === null) {
    try {
      const probe = Skia.Path.MakeFromText('A', 0, 0, Skia.Font(undefined, 10));
      glyphSupport = !!probe && typeof (probe as { toSVGString?: unknown }).toSVGString === 'function';
    } catch {
      glyphSupport = false;
    }
  }
  return glyphSupport;
}

function glyphPath(text: string, x: number, y: number, font: SkFont): SkPath | null {
  let raw: unknown = null;
  try {
    raw = Skia.Path.MakeFromText(text, x, y, font);
  } catch {
    const ck = (globalThis as { CanvasKit?: { Path?: { MakeFromText?: (...a: unknown[]) => unknown } } }).CanvasKit;
    const ref = (font as unknown as { ref?: unknown }).ref;
    raw = ck?.Path?.MakeFromText && ref ? ck.Path.MakeFromText(text, x, y, ref) : null;
  }
  const svg = raw && typeof (raw as { toSVGString?: unknown }).toSVGString === 'function' ? (raw as { toSVGString: () => string }).toSVGString() : null;
  (raw as { delete?: () => void } | null)?.delete?.();
  return svg ? Skia.Path.MakeFromSVGString(svg) : null;
}

/** Échelle du tracé par les pixels (web) : 4 pixels d'analyse par pixel du document. */
const TRACE_SCALE = 4;

/**
 * Repli quand le contour vectoriel des lettres n'est pas disponible (web) :
 * le texte est rendu à 4 × puis ses pixels sont tracés en contour.
 */
function traceDrawing(width: number, height: number, draw: (canvas: SkCanvas) => void): SkPath | null {
  const w = Math.ceil(width * TRACE_SCALE);
  const h = Math.ceil(height * TRACE_SCALE);
  if (w < 1 || h < 1 || w * h > 40_000_000) return null;
  const surface = Skia.Surface.Make(w, h);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.scale(TRACE_SCALE, TRACE_SCALE);
  draw(canvas);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const px = image.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) return null;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) mask[i] = (px[i * 4 + 3] ?? 0) >= 128 ? 1 : 0;
  const svg = maskToSelection(mask, w, h, TRACE_SCALE, { width, height });
  return svg ? Skia.Path.MakeFromSVGString(svg) : null;
}

/** Contour des lettres d'un texte mis en page (repère local du calque). */
export function textOutline(layer: TextLayer, resources: RenderResources): SkPath | null {
  const paragraph = layoutText(layer, resources.fonts);
  const typeface = typefaceFor(resources.typefaces, layer.fontFamily, layer.bold, !!layer.italic);
  if (!paragraph) return null;
  if (!typeface || !nativeGlyphs()) {
    const opaque = layoutText({ ...layer, color: '#000000' }, resources.fonts);
    return opaque ? traceDrawing(layer.width, Math.max(layer.height, opaque.getHeight()), (c) => opaque.paint(c, 0, 0)) : null;
  }
  const font = Skia.Font(typeface, layer.fontSize);
  const text = layer.vertical ? verticalText(layer.text) : layer.text;
  const builder = Skia.PathBuilder.Make();
  for (const line of paragraph.getLineMetrics()) {
    const content = text.slice(line.startIndex, line.endExcludingWhitespaces);
    if (!content.trim()) continue;
    const glyphs = glyphPath(content, line.left, line.baseline, font);
    if (glyphs) builder.addPath(glyphs);
  }
  const path = builder.build();
  return path.isEmpty() ? null : path;
}

/** Texte › Convertir en forme : un tracé de la couleur du texte, à la même place. */
export function textToShape(doc: GraphicDocument, id: string, resources: RenderResources, newId: string): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer || layer.type !== 'text') throw new LayerError('Choisissez un calque de texte.', 'invalid');
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé.', 'locked');
  if (!resources.fonts || !resources.typefaces) throw new LayerError('Polices pas encore chargées : réessayez dans un instant.', 'invalid');
  const outline = textOutline(layer, resources);
  if (!outline) throw new LayerError('Ce texte n’a aucune lettre visible.', 'invalid');
  const base = createShapeLayer(doc, 'path', newId, layer.color);
  const shape: ShapeLayer = {
    ...base,
    name: layer.name,
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
    rotation: layer.rotation,
    opacity: layer.opacity,
    blendMode: layer.blendMode,
    parentId: layer.parentId,
    visible: layer.visible,
    svg: outline.toSVGString(),
    natural: { width: layer.width, height: layer.height },
    ...(layer.flipX ? { flipX: true } : {}),
    ...(layer.flipY ? { flipY: true } : {}),
  };
  return { ...doc, layers: doc.layers.map((l) => (l.id === id ? shape : l)) };
}

/** Outil Masque de texte : contour des lettres (document) en tant que sélection. */
export function textMaskSelection(text: string, x: number, y: number, size: number, resources: RenderResources): string | null {
  const typeface = typefaceFor(resources.typefaces, 'Inter', true, false);
  if (!typeface || !nativeGlyphs()) {
    const layer = { text, fontSize: size, color: '#000000', align: 'left' as const, bold: true, width: size * Math.max(1, ...text.split('\n').map((l) => l.length)), fontFamily: 'Inter' as const };
    const p = layoutText(layer, resources.fonts);
    if (!p) return null;
    const local = traceDrawing(layer.width, p.getHeight(), (c) => p.paint(c, 0, 0));
    if (!local) return null;
    const b = Skia.PathBuilder.Make();
    b.addPath(local);
    b.transform([1, 0, x, 0, 1, y, 0, 0, 1]);
    const out = b.build();
    return out.isEmpty() ? null : out.toSVGString();
  }
  const font = Skia.Font(typeface, size);
  const builder = Skia.PathBuilder.Make();
  text.split('\n').forEach((line, i) => {
    const glyphs = line.trim() ? glyphPath(line, x, y + size * (i + 0.8) * 1.2, font) : null;
    if (glyphs) builder.addPath(glyphs);
  });
  const path = builder.build();
  return path.isEmpty() ? null : path.toSVGString();
}

// ---------------------------------------------------------------------------
// Déformation (inclinaison, perspective, torsion)
// ---------------------------------------------------------------------------

export { quadMatrix, warpMatrix };

/** Inclinaison (degrés) : coins haut et bas décalés en sens opposés. */
export function skewWarp(width: number, height: number, degreesX: number, degreesY: number): number[] {
  const ox = (Math.tan((degreesX * Math.PI) / 180) * height) / 2;
  const oy = (Math.tan((degreesY * Math.PI) / 180) * width) / 2;
  return [-ox, -oy, -ox, oy, ox, oy, ox, -oy];
}

/** Perspective : le bord du haut (ou de droite) rétréci de `amount` % de chaque côté. */
export function perspectiveWarp(width: number, height: number, horizontal: number, vertical: number): number[] {
  const h = (horizontal / 100) * width;
  const v = (vertical / 100) * height;
  // Haut-gauche, haut-droit, bas-droit, bas-gauche (x, y).
  return [h, 0, -h, v, 0, -v, 0, 0];
}

/** Applique une déformation (8 décalages des coins, repère local) ; refus sur un calque verrouillé. */
export function setWarp(doc: GraphicDocument, id: string, warp: readonly number[] | null): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (isEffectivelyLocked(doc, id) || layer.locks.position) throw new LayerError('Calque verrouillé : déverrouillez-le pour le déformer.', 'locked');
  if (layer.type === 'group' || layer.type === 'adjustment' || layer.type === 'fill' || layer.type === 'gradient') throw new LayerError('Ce type de calque ne se déforme pas.', 'invalid');
  if (warp && (warp.length !== 8 || warp.some((v) => !Number.isFinite(v) || Math.abs(v) > 100_000))) throw new LayerError('Déformation invalide.', 'invalid');
  const next = { ...layer } as Layer;
  if (warp && warp.some((v) => v !== 0)) next.warp = [...warp];
  else delete next.warp;
  if (warp && warp.some((v) => v !== 0) && !warpMatrix(next)) throw new LayerError('Déformation invalide.', 'invalid');
  return { ...doc, layers: doc.layers.map((l) => (l.id === id ? next : l)) };
}

// ---------------------------------------------------------------------------
// Masque vectoriel, sélection depuis un calque
// ---------------------------------------------------------------------------

/** Contour (document) du contenu d'un calque de forme ou de la boîte d'un autre calque. */
export function layerOutline(layer: Layer, resources: RenderResources): string | null {
  let local: SkPath | null = null;
  if (layer.type === 'shape') local = shapeLocalPath(layer);
  else if (layer.type === 'text') local = textOutline(layer, resources);
  else local = Skia.Path.Rect(Skia.XYWHRect(0, 0, layer.width, layer.height));
  if (!local) return null;
  const b = Skia.PathBuilder.Make();
  b.addPath(local);
  const warp = warpMatrix(layer);
  if (warp) b.transform(warp);
  b.transform(layerMatrix(layer));
  const out = b.build();
  return out.isEmpty() ? null : out.toSVGString();
}

/** Contour d'une forme dans sa boîte (formes simples, tracés et textes convertis). */
export function shapeLocalPath(layer: ShapeLayer): SkPath | null {
  const p = shapePath(layer);
  return p.isEmpty() ? null : p;
}

/** Calque › Masque vectoriel : sélection actuelle (ou null pour le retirer). */
export function setVectorMask(doc: GraphicDocument, id: string, mask: string | null): GraphicDocument {
  const layer = findLayer(doc, id);
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (isEffectivelyLocked(doc, id)) throw new LayerError('Calque verrouillé.', 'locked');
  const next = { ...layer } as Layer;
  if (mask) next.vectorMask = mask;
  else delete next.vectorMask;
  return { ...doc, layers: doc.layers.map((l) => (l.id === id ? next : l)) };
}
