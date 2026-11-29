import { BlendMode, BlurStyle, Skia, TileMode, type SkCanvas, type SkImageFilter, type SkPaint } from '@shopify/react-native-skia';

import { PIXEL_TILE_SIZE, type Layer, type LayerEffects } from '@/engine/layers';

import type { RenderResources } from './drawDocument';

/**
 * Styles de calque (phase 6) : ombre portée, lueur externe, contour,
 * incrustation de couleur — filtres d'image Skia composés sous le contenu
 * (la fusion de filtres « Merge » n'existant pas sur le web, on enchaîne des
 * « Blend » en mode normal).
 */

function colorWithAlpha(hex: string, alpha: number) {
  const c = Skia.Color(hex);
  const out = new Float32Array(c as ArrayLike<number> as Float32Array);
  out[3] = Math.min(1, Math.max(0, alpha));
  return out;
}

/** Filtre d'image des styles d'un calque, ou null s'il n'en a aucun d'actif. */
export function effectsFilter(effects: LayerEffects | undefined): SkImageFilter | null {
  if (!effects) return null;
  // Filtre dynamique : flou du contenu, avant les styles (qui suivent alors la forme floutée).
  const blurred = effects.blur?.enabled && effects.blur.radius > 0 ? Skia.ImageFilter.MakeBlur(effects.blur.radius / 2, effects.blur.radius / 2, TileMode.Decal, null) : null;
  const filter = buildEffects(effects, blurred);
  return filter ?? blurred;
}

function buildEffects(effects: LayerEffects, input: SkImageFilter | null): SkImageFilter | null {
  const under: SkImageFilter[] = [];
  const shadow = effects.dropShadow;
  if (shadow?.enabled) {
    const a = (shadow.angle * Math.PI) / 180;
    under.push(
      Skia.ImageFilter.MakeDropShadowOnly(-Math.cos(a) * shadow.distance, Math.sin(a) * shadow.distance, shadow.size / 2, shadow.size / 2, colorWithAlpha(shadow.color, shadow.opacity), input),
    );
  }
  const glow = effects.outerGlow;
  if (glow?.enabled) under.push(Skia.ImageFilter.MakeDropShadowOnly(0, 0, glow.size / 2, glow.size / 2, colorWithAlpha(glow.color, glow.opacity), input));
  const stroke = effects.stroke;
  if (stroke?.enabled && stroke.size > 0) {
    under.push(Skia.ImageFilter.MakeColorFilter(Skia.ColorFilter.MakeBlend(Skia.Color(stroke.color), BlendMode.SrcIn), Skia.ImageFilter.MakeDilate(stroke.size, stroke.size, input)));
  }
  const overlay = effects.colorOverlay;
  const source = overlay?.enabled ? Skia.ImageFilter.MakeColorFilter(Skia.ColorFilter.MakeBlend(colorWithAlpha(overlay.color, overlay.opacity), BlendMode.SrcATop), input) : input;
  if (under.length === 0 && !source) return null;
  let acc: SkImageFilter | null = null;
  for (const f of under) acc = acc ? Skia.ImageFilter.MakeBlend(BlendMode.SrcOver, acc, f) : f;
  if (!acc) return source;
  // null en avant-plan : le contenu lui-même.
  return Skia.ImageFilter.MakeBlend(BlendMode.SrcOver, acc, source);
}

/** Peinture d'une couche portant les styles du calque, ou null. */
export function effectsPaint(layer: Pick<Layer, 'effects'>): SkPaint | null {
  const filter = effectsFilter(layer.effects);
  if (!filter) return null;
  const paint = Skia.Paint();
  paint.setImageFilter(filter);
  return paint;
}

/**
 * Masque de fusion : ses tuiles (repère du document, alpha = visible) sont
 * dessinées en « DstIn » sur le calque déjà dessiné. Une tuile absente est
 * transparente : le calque y est masqué.
 */
export function drawLayerMask(canvas: SkCanvas, layer: Layer, resources: RenderResources, docWidth: number, docHeight: number): void {
  const mask = layer.mask;
  if (!mask) return;
  const paint = Skia.Paint();
  paint.setBlendMode(BlendMode.DstIn);
  canvas.saveLayer(paint);
  for (const [key, uri] of Object.entries(mask.tiles)) {
    const image = resources.images.get(uri);
    if (!image) continue;
    const [col, row] = key.split(',').map(Number) as [number, number];
    canvas.drawImage(image, col * PIXEL_TILE_SIZE, row * PIXEL_TILE_SIZE);
  }
  canvas.restore();
  void docWidth;
  void docHeight;
}

export { BlurStyle, TileMode };
