import type { Layer } from '@/engine/layers';

type Point = { x: number; y: number };

/**
 * Matrice 3 × 3 (perspective) qui envoie le rectangle (0, 0, w, h) sur le
 * quadrilatère donné (coins haut-gauche, haut-droit, bas-droit, bas-gauche).
 */
export function quadMatrix(w: number, h: number, quad: readonly Point[]): number[] {
  const [p0, p1, p2, p3] = quad as [Point, Point, Point, Point];
  // Carré unité → quadrilatère (méthode de Heckbert).
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  let g = 0;
  let hh = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    hh = (dx1 * sy - sx * dy1) / den;
  }
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + hh * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + hh * p3.y;
  // (carré unité → quadrilatère) · (rectangle → carré unité)
  return [a / w, b / h, p0.x, d / w, e / h, p0.y, g / w, hh / h, 1];
}

/** Matrice de déformation d'un calque dans son repère local, ou null sans déformation. */
export function warpMatrix(layer: Pick<Layer, 'width' | 'height' | 'warp'>): number[] | null {
  const w = layer.warp;
  if (!w || w.every((v) => v === 0)) return null;
  const W = layer.width;
  const H = layer.height;
  const m = quadMatrix(W, H, [
    { x: w[0] ?? 0, y: w[1] ?? 0 },
    { x: W + (w[2] ?? 0), y: w[3] ?? 0 },
    { x: W + (w[4] ?? 0), y: H + (w[5] ?? 0) },
    { x: w[6] ?? 0, y: H + (w[7] ?? 0) },
  ]);
  return m.every(Number.isFinite) ? m : null;
}
