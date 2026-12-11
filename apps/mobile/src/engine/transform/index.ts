import { DOCUMENT_LIMITS } from '@/engine/documents/limits';
import type { GraphicDocument } from '@/engine/documents/types';
import type { Guide } from '@/engine/guides';
import { LayerError, isEffectivelyLocked, normalizeGradient } from '@/engine/layers/operations';
import { normalizeRotation } from '@/engine/layers/geometry';
import { isDocumentWide, type Layer } from '@/engine/layers/types';
import { transformSelection } from '@/engine/selection';

/**
 * Transformations du document entier (menu Image, outil Recadrage) et
 * symétries de calque (Édition › Transformation). Opérations pures : un
 * nouveau document, calques, repères, dégradés et sélection compris.
 */

function checkSize(width: number, height: number): void {
  const { minDimension: min, maxDimension: max, maxPixels } = DOCUMENT_LIMITS;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < min || height < min) {
    throw new LayerError(`Largeur et hauteur : des nombres entiers d’au moins ${min} px.`, 'invalid');
  }
  if (width > max || height > max || width * height > maxPixels) {
    throw new LayerError(`Taille hors limites (au plus ${max} px de côté et ${Math.round(maxPixels / 1e6)} Mpx).`, 'invalid');
  }
}

/** Calques couvrant le document : leur boîte suit la nouvelle taille. */
function fitDocumentWide(layers: readonly Layer[], width: number, height: number): Layer[] {
  return layers.map((l) => (isDocumentWide(l) ? { ...l, x: 0, y: 0, width, height } : l));
}

/**
 * Taille de l'image : le document et tout son contenu sont mis à l'échelle
 * (positions, tailles, tailles de texte, contours, coins, repères,
 * sélection). Les calques de pixels sont étirés (ré-échantillonnage des
 * tuiles : phase 4).
 */
export function resizeImage(doc: GraphicDocument, width: number, height: number): GraphicDocument {
  checkSize(width, height);
  if (width === doc.width && height === doc.height) return doc;
  const sx = width / doc.width;
  const sy = height / doc.height;
  const s = Math.sqrt(sx * sy);
  const layers = doc.layers.map((l): Layer => {
    if (isDocumentWide(l)) return l;
    const scaled = { ...l, x: l.x * sx, y: l.y * sy, width: Math.max(1, l.width * sx), height: Math.max(1, l.height * sy) };
    if (l.type === 'text') return { ...scaled, type: 'text', fontSize: Math.max(1, Math.round(l.fontSize * sy * 10) / 10) } as Layer;
    if (l.type === 'shape') {
      return {
        ...scaled,
        ...(l.stroke ? { stroke: { ...l.stroke, width: l.stroke.width * s } } : {}),
        ...(l.cornerRadius !== undefined ? { cornerRadius: l.cornerRadius * s } : {}),
      } as Layer;
    }
    return scaled as Layer;
  });
  const guides = doc.guides.map((g): Guide => ({ ...g, position: Math.round(g.orientation === 'horizontal' ? g.position * sy : g.position * sx) }));
  const m = [sx, 0, 0, 0, sy, 0, 0, 0, 1];
  return {
    ...doc,
    width,
    height,
    layers: fitDocumentWide(layers, width, height),
    guides,
    selection: transformSelection(doc.selection, m),
    lastSelection: transformSelection(doc.lastSelection, m),
  };
}

export type Anchor = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';

const ANCHOR: Record<Anchor, [number, number]> = {
  'top-left': [0, 0],
  top: [0.5, 0],
  'top-right': [1, 0],
  left: [0, 0.5],
  center: [0.5, 0.5],
  right: [1, 0.5],
  'bottom-left': [0, 1],
  bottom: [0.5, 1],
  'bottom-right': [1, 1],
};

/** Décale tout le contenu de (dx, dy) et donne au document la taille (width, height). */
function reframe(doc: GraphicDocument, width: number, height: number, dx: number, dy: number): GraphicDocument {
  checkSize(width, height);
  const layers = doc.layers.map((l): Layer => (isDocumentWide(l) ? l : ({ ...l, x: l.x + dx, y: l.y + dy } as Layer)));
  const guides = doc.guides.map((g): Guide => ({ ...g, position: g.position + (g.orientation === 'horizontal' ? dy : dx) }));
  const m = [1, 0, dx, 0, 1, dy, 0, 0, 1];
  return {
    ...doc,
    width,
    height,
    layers: fitDocumentWide(layers, width, height),
    guides,
    selection: transformSelection(doc.selection, m),
    lastSelection: transformSelection(doc.lastSelection, m),
  };
}

/** Taille de la zone de travail : agrandir ou rogner autour du point d'ancrage, sans mettre à l'échelle. */
export function resizeCanvas(doc: GraphicDocument, width: number, height: number, anchor: Anchor): GraphicDocument {
  if (width === doc.width && height === doc.height) return doc;
  const [ax, ay] = ANCHOR[anchor];
  return reframe(doc, width, height, Math.round((width - doc.width) * ax), Math.round((height - doc.height) * ay));
}

/** Recadrer sur le rectangle donné (pixels du document ; il peut déborder du document). */
export function cropDocument(doc: GraphicDocument, rect: { x: number; y: number; width: number; height: number }): GraphicDocument {
  const x = Math.round(rect.x);
  const y = Math.round(rect.y);
  const width = Math.round(rect.width);
  const height = Math.round(rect.height);
  if (x === 0 && y === 0 && width === doc.width && height === doc.height) return doc;
  return { ...reframe(doc, width, height, -x, -y), selection: null, lastSelection: null };
}

/** Rotation de l'image entière : 90 (horaire), 180 ou 270 (antihoraire) degrés. */
export function rotateImage(doc: GraphicDocument, degrees: 90 | 180 | 270): GraphicDocument {
  const W = doc.width;
  const H = doc.height;
  const swap = degrees !== 180;
  const width = swap ? H : W;
  const height = swap ? W : H;
  // Centre (cx, cy) → nouvelle position du centre.
  const move = (cx: number, cy: number): [number, number] => (degrees === 90 ? [H - cy, cx] : degrees === 180 ? [W - cx, H - cy] : [cy, W - cx]);
  const layers = doc.layers.map((l): Layer => {
    if (l.type === 'gradient') return { ...l, gradient: normalizeGradient({ ...l.gradient, angle: l.gradient.angle - degrees }) };
    if (isDocumentWide(l)) return l;
    const [cx, cy] = move(l.x + l.width / 2, l.y + l.height / 2);
    return { ...l, x: cx - l.width / 2, y: cy - l.height / 2, rotation: normalizeRotation(l.rotation + degrees) } as Layer;
  });
  const guides = doc.guides.map((g): Guide => {
    if (degrees === 180) return { ...g, position: g.orientation === 'horizontal' ? H - g.position : W - g.position };
    if (degrees === 90) return g.orientation === 'horizontal' ? { ...g, orientation: 'vertical', position: H - g.position } : { ...g, orientation: 'horizontal', position: g.position };
    return g.orientation === 'horizontal' ? { ...g, orientation: 'vertical', position: g.position } : { ...g, orientation: 'horizontal', position: W - g.position };
  });
  // Matrice du point (x, y) vers sa nouvelle position.
  const m = degrees === 90 ? [0, -1, H, 1, 0, 0, 0, 0, 1] : degrees === 180 ? [-1, 0, W, 0, -1, H, 0, 0, 1] : [0, 1, 0, -1, 0, W, 0, 0, 1];
  return {
    ...doc,
    width,
    height,
    layers: fitDocumentWide(layers, width, height),
    guides,
    selection: transformSelection(doc.selection, m),
    lastSelection: transformSelection(doc.lastSelection, m),
  };
}

/** Symétrie de l'image entière. */
export function flipImage(doc: GraphicDocument, axis: 'horizontal' | 'vertical'): GraphicDocument {
  const W = doc.width;
  const H = doc.height;
  const horizontal = axis === 'horizontal';
  const layers = doc.layers.map((l): Layer => {
    if (l.type === 'gradient') return { ...l, gradient: normalizeGradient({ ...l.gradient, angle: horizontal ? 180 - l.gradient.angle : -l.gradient.angle }) };
    if (isDocumentWide(l)) return l;
    const x = horizontal ? W - l.x - l.width : l.x;
    const y = horizontal ? l.y : H - l.y - l.height;
    return { ...l, x, y, rotation: normalizeRotation(-l.rotation), ...(horizontal ? { flipX: !l.flipX } : { flipY: !l.flipY }) } as Layer;
  });
  const guides = doc.guides.map((g): Guide =>
    horizontal ? (g.orientation === 'vertical' ? { ...g, position: W - g.position } : g) : g.orientation === 'horizontal' ? { ...g, position: H - g.position } : g,
  );
  const m = horizontal ? [-1, 0, W, 0, 1, 0, 0, 0, 1] : [1, 0, 0, 0, -1, H, 0, 0, 1];
  return { ...doc, layers, guides, selection: transformSelection(doc.selection, m), lastSelection: transformSelection(doc.lastSelection, m) };
}

/** Rotation d'un calque autour de son centre (90° horaire, 180°, 90° antihoraire…). */
export function rotateLayer(doc: GraphicDocument, id: string, degrees: number): GraphicDocument {
  const index = doc.layers.findIndex((l) => l.id === id);
  const layer = doc.layers[index];
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (layer.type === 'group') throw new LayerError('Un groupe n’a pas de géométrie propre : faites pivoter ses calques, ou l’image entière.', 'invalid');
  if (isDocumentWide(layer)) throw new LayerError('Ce calque couvre tout le document : utilisez Image › Rotation de l’image.', 'invalid');
  if (isEffectivelyLocked(doc, id) || layer.locks.position) throw new LayerError('Calque verrouillé : déverrouillez-le pour le transformer.', 'locked');
  const layers = doc.layers.slice();
  layers[index] = { ...layer, rotation: normalizeRotation(layer.rotation + degrees) } as Layer;
  return { ...doc, layers };
}

/** Symétrie d'un calque (autour de son centre). */
export function flipLayer(doc: GraphicDocument, id: string, axis: 'horizontal' | 'vertical'): GraphicDocument {
  const index = doc.layers.findIndex((l) => l.id === id);
  const layer = doc.layers[index];
  if (!layer) throw new LayerError('Calque introuvable.', 'not-found');
  if (isDocumentWide(layer)) throw new LayerError('Ce calque couvre tout le document : utilisez Image › Rotation de l’image.', 'invalid');
  if (isEffectivelyLocked(doc, id) || layer.locks.position) throw new LayerError('Calque verrouillé : déverrouillez-le pour le transformer.', 'locked');
  const next = { ...layer, ...(axis === 'horizontal' ? { flipX: !layer.flipX } : { flipY: !layer.flipY }) } as Layer;
  const layers = doc.layers.slice();
  layers[index] = next;
  return { ...doc, layers };
}
