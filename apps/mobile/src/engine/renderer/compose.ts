import { BlendMode as SkBlendMode, Skia, TileMode, type SkCanvas, type SkColorFilter, type SkPaint, type SkShader } from '@shopify/react-native-skia';

import type { Adjustment, BlendMode, GradientDef, GradientLayer, GradientStop, Layer } from '@/engine/layers';

/**
 * Briques de composition partagées par l'écran et l'export : modes de
 * fusion, peintures de calque, calques couvrant le document (couleur unie,
 * dégradé, réglage). Toutes les coordonnées sont celles du document.
 */

/** Correspondance avec Skia, construite au premier usage (l'énumération n'est lue qu'au rendu). */
let skiaBlend: Record<Exclude<BlendMode, 'pass-through'>, SkBlendMode> | null = null;

function blendTable(): Record<Exclude<BlendMode, 'pass-through'>, SkBlendMode> {
  skiaBlend ??= {
    normal: SkBlendMode.SrcOver,
    darken: SkBlendMode.Darken,
    multiply: SkBlendMode.Multiply,
    'color-burn': SkBlendMode.ColorBurn,
    lighten: SkBlendMode.Lighten,
    screen: SkBlendMode.Screen,
    'color-dodge': SkBlendMode.ColorDodge,
    plus: SkBlendMode.Plus,
    overlay: SkBlendMode.Overlay,
    'soft-light': SkBlendMode.SoftLight,
    'hard-light': SkBlendMode.HardLight,
    difference: SkBlendMode.Difference,
    exclusion: SkBlendMode.Exclusion,
    hue: SkBlendMode.Hue,
    saturation: SkBlendMode.Saturation,
    color: SkBlendMode.Color,
    luminosity: SkBlendMode.Luminosity,
  };
  return skiaBlend;
}

export function skiaBlendMode(mode: BlendMode): SkBlendMode {
  return blendTable()[mode === 'pass-through' ? 'normal' : mode];
}

/** Opacité effective du contenu : opacité × fond (pas encore de styles de calque). */
export function contentAlpha(layer: Pick<Layer, 'opacity' | 'fillOpacity'>): number {
  return Math.max(0, Math.min(1, layer.opacity * layer.fillOpacity));
}

/**
 * Peinture de composition d'un calque (opacité et mode de fusion), ou null
 * si le calque se compose normalement et opaque (aucune couche intermédiaire).
 */
export function layerPaint(layer: Pick<Layer, 'opacity' | 'fillOpacity' | 'blendMode'>): SkPaint | null {
  const alpha = contentAlpha(layer);
  const normal = layer.blendMode === 'normal' || layer.blendMode === 'pass-through';
  if (alpha >= 1 && normal) return null;
  const paint = Skia.Paint();
  paint.setAlphaf(alpha);
  if (!normal) paint.setBlendMode(skiaBlendMode(layer.blendMode));
  return paint;
}

// ---------------------------------------------------------------------------
// Réglages : matrices de couleur (5 × 4, composantes de 0 à 1)
// ---------------------------------------------------------------------------

type Matrix = number[];

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** Produit a ∘ b (b appliquée d'abord). */
function concat(a: Matrix, b: Matrix): Matrix {
  const out: Matrix = new Array(20).fill(0);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 5; col += 1) {
      let v = col === 4 ? (a[row * 5 + 4] as number) : 0;
      for (let k = 0; k < 4; k += 1) v += (a[row * 5 + k] as number) * (b[k * 5 + col] as number);
      out[row * 5 + col] = v;
    }
  }
  return out;
}

function scaleOffset(scale: number, offset: number): Matrix {
  return [scale, 0, 0, 0, offset, 0, scale, 0, 0, offset, 0, 0, scale, 0, offset, 0, 0, 0, 1, 0];
}

/** Luminance Rec. 709. */
const LR = 0.2126;
const LG = 0.7152;
const LB = 0.0722;

function saturationMatrix(s: number): Matrix {
  const r = (1 - s) * LR;
  const g = (1 - s) * LG;
  const b = (1 - s) * LB;
  return [r + s, g, b, 0, 0, r, g + s, b, 0, 0, r, g, b + s, 0, 0, 0, 0, 0, 1, 0];
}

/** Rotation de teinte conservant la luminance. */
function hueMatrix(degrees: number): Matrix {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    LR + c * (1 - LR) + s * -LR, LG + c * -LG + s * -LG, LB + c * -LB + s * (1 - LB), 0, 0,
    LR + c * -LR + s * 0.143, LG + c * (1 - LG) + s * 0.14, LB + c * -LB + s * -0.283, 0, 0,
    LR + c * -LR + s * -(1 - LR), LG + c * -LG + s * LG, LB + c * (1 - LB) + s * LB, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

/** Matrice de couleur d'un réglage (en sRGB), ou null pour l'exposition (calculée en lumière linéaire). */
export function adjustmentMatrix(adjustment: Adjustment): Matrix {
  switch (adjustment.kind) {
    case 'brightness-contrast': {
      const c = (100 + adjustment.contrast) / 100;
      return scaleOffset(c, 0.5 * (1 - c) + adjustment.brightness / 255);
    }
    case 'hue-saturation': {
      let m = concat(saturationMatrix((100 + adjustment.saturation) / 100), hueMatrix(adjustment.hue));
      const l = adjustment.lightness / 100;
      m = concat(l >= 0 ? scaleOffset(1 - l, l) : scaleOffset(1 + l, 0), m);
      return m;
    }
    case 'exposure':
      return scaleOffset(Math.pow(2, adjustment.exposure), adjustment.offset);
    case 'black-white':
      return saturationMatrix(0);
    case 'invert':
      return [-1, 0, 0, 0, 1, 0, -1, 0, 0, 1, 0, 0, -1, 0, 1, 0, 0, 0, 1, 0];
    case 'levels': {
      // Niveaux (linéaires) : [inBlack, inWhite] → [outBlack, outWhite].
      const k = (adjustment.outWhite - adjustment.outBlack) / Math.max(1, adjustment.inWhite - adjustment.inBlack);
      return scaleOffset(k, (adjustment.outBlack - adjustment.inBlack * k) / 255);
    }
    case 'channel-mixer': {
      const a = adjustment;
      return [a.rr / 100, a.rg / 100, a.rb / 100, 0, 0, a.gr / 100, a.gg / 100, a.gb / 100, 0, 0, a.br / 100, a.bg / 100, a.bb / 100, 0, 0, 0, 0, 0, 1, 0];
    }
    case 'photo-filter': {
      // Multiplie par la couleur du filtre, dosée par la densité.
      const d = adjustment.density / 100;
      const f = (c: number) => 1 - d + (d * c) / 255;
      return [f(adjustment.filterR), 0, 0, 0, 0, 0, f(adjustment.filterG), 0, 0, 0, 0, 0, f(adjustment.filterB), 0, 0, 0, 0, 0, 1, 0];
    }
    case 'color-balance': {
      const o = (v: number) => (v / 100) * 0.25;
      return [1, 0, 0, 0, o(adjustment.cyanRed), 0, 1, 0, 0, o(adjustment.magentaGreen), 0, 0, 1, 0, o(adjustment.yellowBlue), 0, 0, 0, 1, 0];
    }
  }
}

/** Filtre de couleur d'un réglage. L'exposition agit en lumière linéaire, comme en photographie. */
export function adjustmentColorFilter(adjustment: Adjustment): SkColorFilter {
  const matrix = Skia.ColorFilter.MakeMatrix(adjustmentMatrix(adjustment));
  if (adjustment.kind !== 'exposure') return matrix;
  return Skia.ColorFilter.MakeCompose(Skia.ColorFilter.MakeLinearToSRGBGamma(), Skia.ColorFilter.MakeCompose(matrix, Skia.ColorFilter.MakeSRGBToLinearGamma()));
}

export { IDENTITY as IDENTITY_COLOR_MATRIX };

// ---------------------------------------------------------------------------
// Dégradés
// ---------------------------------------------------------------------------

function stopColor(color: string, opacity: number) {
  const n = parseInt(color.slice(1), 16);
  return Skia.Color(`rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`);
}

/** Losange : distance « de Manhattan » au centre, puis lecture d'un dégradé 1D. */
const DIAMOND_SKSL = `
uniform shader ramp;
uniform float2 center;
uniform float2 dir;
uniform float len;
half4 main(float2 p) {
  float2 d = p - center;
  float u = abs(d.x * dir.x + d.y * dir.y);
  float v = abs(-d.x * dir.y + d.y * dir.x);
  float t = clamp((u + v) / len, 0.0, 1.0);
  return ramp.eval(float2(t, 0.5));
}`;

let diamondEffect: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;

/** Shader d'un dégradé couvrant un document de `width` × `height`. */
export function gradientShader(g: GradientDef, width: number, height: number): SkShader {
  const stops = g.reverse ? [...g.stops].reverse().map((s) => ({ ...s, offset: 1 - s.offset })) : g.stops;
  const colors = stops.map((s) => stopColor(s.color, s.opacity));
  const positions = stops.map((s) => s.offset);
  const cx = width / 2;
  const cy = height / 2;
  const len = Math.max(1, (g.scale / 100) * 0.5 * Math.hypot(width, height));
  const rad = (g.angle * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = -Math.sin(rad);
  switch (g.kind) {
    case 'linear':
      return Skia.Shader.MakeLinearGradient(Skia.Point(cx - dx * len, cy - dy * len), Skia.Point(cx + dx * len, cy + dy * len), colors, positions, TileMode.Clamp);
    case 'reflected':
      return Skia.Shader.MakeLinearGradient(Skia.Point(cx, cy), Skia.Point(cx + dx * len, cy + dy * len), colors, positions, TileMode.Mirror);
    case 'radial':
      return Skia.Shader.MakeRadialGradient(Skia.Point(cx, cy), len, colors, positions, TileMode.Clamp);
    case 'angle': {
      const m = Skia.Matrix();
      m.translate(cx, cy);
      m.rotate(-rad);
      m.translate(-cx, -cy);
      return Skia.Shader.MakeSweepGradient(cx, cy, colors, positions, TileMode.Clamp, m);
    }
    case 'diamond': {
      diamondEffect ??= Skia.RuntimeEffect.Make(DIAMOND_SKSL);
      const ramp = Skia.Shader.MakeLinearGradient(Skia.Point(0, 0), Skia.Point(1, 0), colors, positions, TileMode.Clamp);
      if (!diamondEffect) return ramp;
      return diamondEffect.makeShaderWithChildren([cx, cy, dx, dy, len], [ramp]);
    }
  }
}

// ---------------------------------------------------------------------------
// Calques couvrant le document
// ---------------------------------------------------------------------------

/**
 * Couleur unie, dégradé ou réglage, dessiné dans le repère du document.
 * - Couleur, dégradé : un rectangle couvrant le document, composé avec son
 *   opacité et son mode de fusion.
 * - Réglage : une couche dont le contenu initial est ce qui est dessous,
 *   filtré (« backdrop ») ; elle se compose avec l'opacité et le mode du
 *   calque. Les pixels d'origine ne sont jamais modifiés.
 */
export function drawDocumentWideLayer(canvas: SkCanvas, layer: Layer, width: number, height: number): void {
  const bounds = Skia.XYWHRect(0, 0, width, height);
  if (layer.type === 'adjustment') {
    const paint = Skia.Paint();
    paint.setAlphaf(contentAlpha(layer));
    paint.setBlendMode(skiaBlendMode(layer.blendMode));
    canvas.saveLayer(paint, bounds, Skia.ImageFilter.MakeColorFilter(adjustmentColorFilter(layer.adjustment), null));
    canvas.restore();
    return;
  }
  if (layer.type !== 'fill' && layer.type !== 'gradient') return;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setAlphaf(contentAlpha(layer));
  paint.setBlendMode(skiaBlendMode(layer.blendMode));
  if (layer.type === 'fill') paint.setColor(stopColor(layer.color, contentAlpha(layer)));
  else paint.setShader(gradientShader((layer as GradientLayer).gradient, width, height));
  canvas.drawRect(bounds, paint);
}

/**
 * Dégradé entre deux points (outil Dégradé) : linéaire de A vers B, radial
 * de centre A et de rayon AB, angulaire autour de A (départ dans la
 * direction AB), réfléchi (symétrique autour de A), losange (centré en A).
 */
export function pointGradientShader(
  kind: GradientDef['kind'],
  from: { x: number; y: number },
  to: { x: number; y: number },
  stops: readonly GradientStop[],
): SkShader {
  const colors = stops.map((s) => stopColor(s.color, s.opacity));
  const positions = stops.map((s) => s.offset);
  const len = Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
  const dx = (to.x - from.x) / len;
  const dy = (to.y - from.y) / len;
  switch (kind) {
    case 'linear':
      return Skia.Shader.MakeLinearGradient(Skia.Point(from.x, from.y), Skia.Point(to.x, to.y), colors, positions, TileMode.Clamp);
    case 'reflected': {
      // De B' (symétrique de B par rapport à A) à B : la rampe va du bout vers A puis repart.
      const mirrored = [...stops].reverse().map((s) => ({ ...s, offset: (1 - s.offset) / 2 }));
      const forward = stops.map((s) => ({ ...s, offset: 0.5 + s.offset / 2 }));
      const all = [...mirrored, ...forward];
      return Skia.Shader.MakeLinearGradient(
        Skia.Point(from.x - (to.x - from.x), from.y - (to.y - from.y)),
        Skia.Point(to.x, to.y),
        all.map((s) => stopColor(s.color, s.opacity)),
        all.map((s) => s.offset),
        TileMode.Clamp,
      );
    }
    case 'radial':
      return Skia.Shader.MakeRadialGradient(Skia.Point(from.x, from.y), len, colors, positions, TileMode.Clamp);
    case 'angle': {
      const m = Skia.Matrix();
      m.translate(from.x, from.y);
      m.rotate(Math.atan2(dy, dx));
      m.translate(-from.x, -from.y);
      return Skia.Shader.MakeSweepGradient(from.x, from.y, colors, positions, TileMode.Clamp, m);
    }
    case 'diamond': {
      diamondEffect ??= Skia.RuntimeEffect.Make(DIAMOND_SKSL);
      const ramp = Skia.Shader.MakeLinearGradient(Skia.Point(0, 0), Skia.Point(1, 0), colors, positions, TileMode.Clamp);
      if (!diamondEffect) return ramp;
      return diamondEffect.makeShaderWithChildren([from.x, from.y, dx, dy, len], [ramp]);
    }
  }
}
