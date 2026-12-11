import { PathOp, Skia, StrokeJoin, type SkPath } from '@shopify/react-native-skia';

import type { GraphicDocument } from '@/engine/documents/types';

/**
 * Sélections : un contour fermé (SVG) dans le repère du document, stocké
 * dans le document (`selection`) pour que chaque changement soit une étape
 * de l'historique. Les opérations passent par les opérations booléennes de
 * Skia sur les tracés (union, différence, intersection), le même moteur sur
 * Android, iOS et le web.
 */

export type SelectionMode = 'new' | 'add' | 'subtract' | 'intersect';

export type MarqueeKind = 'rect' | 'ellipse' | 'row' | 'column';

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type DocSize = Pick<GraphicDocument, 'width' | 'height'>;

/** Taille maximale d'un contour de sélection (texte SVG). */
export const MAX_SELECTION_LENGTH = 2_000_000;

function toSvg(path: SkPath | null): string | null {
  if (!path || path.isEmpty()) return null;
  const b = path.getBounds();
  if (b.width <= 0 || b.height <= 0) return null;
  const svg = path.toSVGString();
  return svg.length > 0 && svg.length <= MAX_SELECTION_LENGTH ? svg : null;
}

export function selectionPath(svg: string): SkPath | null {
  return Skia.Path.MakeFromSVGString(svg);
}

function documentRect(doc: DocSize): SkPath {
  return Skia.Path.Rect(Skia.XYWHRect(0, 0, doc.width, doc.height));
}

/** Contour d'une sélection de forme (rectangle, ellipse, ligne ou colonne d'un pixel). */
export function marqueePath(kind: MarqueeKind, box: Box, doc: DocSize): string | null {
  if (kind === 'row') {
    const y = Math.floor(Math.min(Math.max(box.y1, 0), doc.height - 1));
    return toSvg(Skia.Path.Rect(Skia.XYWHRect(0, y, doc.width, 1)));
  }
  if (kind === 'column') {
    const x = Math.floor(Math.min(Math.max(box.x1, 0), doc.width - 1));
    return toSvg(Skia.Path.Rect(Skia.XYWHRect(x, 0, 1, doc.height)));
  }
  const x = Math.round(Math.min(box.x0, box.x1));
  const y = Math.round(Math.min(box.y0, box.y1));
  const w = Math.round(Math.abs(box.x1 - box.x0));
  const h = Math.round(Math.abs(box.y1 - box.y0));
  if (w < 1 || h < 1) return null;
  const rect = Skia.XYWHRect(x, y, w, h);
  return toSvg(kind === 'rect' ? Skia.Path.Rect(rect) : Skia.Path.Oval(rect));
}

/** Contour d'un lasso (points dans l'ordre du tracé), fermé. Moins de 3 points : rien. */
export function lassoPath(points: readonly { x: number; y: number }[]): string | null {
  if (points.length < 3) return null;
  const polygon = Skia.Path.Polygon(
    points.map((p) => Skia.Point(p.x, p.y)),
    true,
  );
  // Un tracé qui se croise est ramené à son contour : union avec lui-même
  // (Path.Simplify n'existe pas dans la version web de Skia).
  return toSvg(Skia.Path.MakeFromOp(polygon, polygon, PathOp.Union) ?? polygon);
}

const OPS: Record<Exclude<SelectionMode, 'new'>, () => PathOp> = {
  add: () => PathOp.Union,
  subtract: () => PathOp.Difference,
  intersect: () => PathOp.Intersect,
};

/** Combine la sélection actuelle et une nouvelle forme selon le mode ; null = plus rien de sélectionné. */
export function combineSelection(current: string | null | undefined, next: string | null, mode: SelectionMode): string | null {
  if (mode === 'new') return next;
  // Rien de sélectionné : ajouter = la nouvelle forme ; soustraire ou intersecter = toujours rien.
  if (!current) return mode === 'add' ? next : null;
  // Forme vide : seule l'intersection vide la sélection.
  if (!next) return mode === 'intersect' ? null : current;
  const a = selectionPath(current);
  const b = selectionPath(next);
  if (!a || !b) return next;
  return toSvg(Skia.Path.MakeFromOp(a, b, OPS[mode]()));
}

/** Tout le document. */
export function selectAllPath(doc: DocSize): string {
  return toSvg(documentRect(doc)) as string;
}

/** Intervertir : le document moins la sélection. */
export function invertSelection(current: string | null | undefined, doc: DocSize): string | null {
  if (!current) return selectAllPath(doc);
  const path = selectionPath(current);
  if (!path) return null;
  return toSvg(Skia.Path.MakeFromOp(documentRect(doc), path, PathOp.Difference));
}

/**
 * Dilater (r > 0) ou contracter (r < 0) de |r| pixels : union ou différence
 * avec le contour épaissi de 2|r| (coins arrondis), limité au document.
 */
export function growSelection(current: string, radius: number, doc: DocSize): string | null {
  const path = selectionPath(current);
  if (!path || radius === 0) return current;
  const band = Skia.Path.Stroke(path, { width: Math.abs(radius) * 2, join: StrokeJoin.Round });
  if (!band) return current;
  const grown = Skia.Path.MakeFromOp(path, band, radius > 0 ? PathOp.Union : PathOp.Difference);
  if (!grown) return null;
  return toSvg(Skia.Path.MakeFromOp(grown, documentRect(doc), PathOp.Intersect));
}

/**
 * Bordure : une bande de `width` pixels centrée sur le contour de la
 * sélection (Sélection › Modifier › Bordure), limitée au document.
 */
export function borderSelection(current: string, width: number, doc: DocSize): string | null {
  const path = selectionPath(current);
  if (!path || width <= 0) return current;
  const band = Skia.Path.Stroke(path, { width, join: StrokeJoin.Round });
  if (!band) return null;
  return toSvg(Skia.Path.MakeFromOp(band, documentRect(doc), PathOp.Intersect));
}

/**
 * Lisser : ouverture puis fermeture de rayon `radius` (contracter-dilater,
 * puis dilater-contracter). Retire les pointes et les îlots plus petits que
 * le rayon, bouche les petits trous et arrondit les angles.
 */
export function smoothSelection(current: string, radius: number, doc: DocSize): string | null {
  if (radius <= 0) return current;
  const shrunk = growSelection(current, -radius, doc);
  const opened = shrunk ? growSelection(shrunk, radius, doc) : null;
  if (!opened) return null;
  const grown = growSelection(opened, radius, doc);
  return grown ? growSelection(grown, -radius, doc) : null;
}

/** Boîte englobante (en pixels entiers, limitée au document), ou null. */
export function selectionBounds(current: string | null | undefined, doc: DocSize): { x: number; y: number; width: number; height: number } | null {
  if (!current) return null;
  const path = selectionPath(current);
  if (!path) return null;
  const b = path.getBounds();
  const x0 = Math.max(0, Math.floor(b.x));
  const y0 = Math.max(0, Math.floor(b.y));
  const x1 = Math.min(doc.width, Math.ceil(b.x + b.width));
  const y1 = Math.min(doc.height, Math.ceil(b.y + b.height));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

// ---------------------------------------------------------------------------
// Opérations sur le document (une étape d'historique chacune)
// ---------------------------------------------------------------------------

/** Remplace la sélection ; en la retirant, la garde pour « Resélectionner ». */
export function setSelection<D extends Pick<GraphicDocument, 'selection' | 'lastSelection'>>(doc: D, selection: string | null): D {
  const current = doc.selection ?? null;
  if (current === selection) return doc;
  // Nouvelle sélection : plus de contour progressif.
  const { selectionFeather: _feather, ...rest } = doc as D & { selectionFeather?: number };
  return { ...(rest as D), selection, lastSelection: current ?? doc.lastSelection ?? null };
}

export function reselect<D extends Pick<GraphicDocument, 'selection' | 'lastSelection'>>(doc: D): D {
  if (!doc.lastSelection || doc.selection) return doc;
  return { ...doc, selection: doc.lastSelection };
}

/** Applique une matrice 3 × 3 (ligne par ligne) à la sélection. */
export function transformSelection(current: string | null | undefined, matrix: number[]): string | null {
  if (!current) return null;
  const path = selectionPath(current);
  if (!path) return null;
  const builder = Skia.PathBuilder.Make();
  builder.addPath(path);
  builder.transform(matrix);
  return toSvg(builder.build());
}
