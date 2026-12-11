import { AlphaType, ColorType, Skia, TileMode } from '@shopify/react-native-skia';

/**
 * Réglages et filtres « destructifs » (phase 6) : calculés pixel par pixel
 * en JavaScript sur des pixels RGBA non prémultipliés, donc identiques sur
 * Android, iOS et le web (la version web de Skia n'a pas de filtre
 * programmable). Appliqués au calque de pixels actif, dans la sélection
 * (voir pixels/operations : applyPixelFunction).
 */

export type Rgba = Uint8ClampedArray | Uint8Array;

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);
const luma = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

// ---------------------------------------------------------------------------
// Courbes de tonalité (tables de 256 valeurs)
// ---------------------------------------------------------------------------

export type Lut = Uint8Array;

/** Niveaux : entrée noir / blanc, gamma, sortie noir / blanc. */
export function levelsLut(inBlack: number, inWhite: number, gamma: number, outBlack = 0, outWhite = 255): Lut {
  const lut = new Uint8Array(256);
  const span = Math.max(1, inWhite - inBlack);
  for (let i = 0; i < 256; i += 1) {
    const t = Math.min(1, Math.max(0, (i - inBlack) / span));
    lut[i] = clamp(Math.round(outBlack + (outWhite - outBlack) * Math.pow(t, 1 / gamma)));
  }
  return lut;
}

/**
 * Courbes : points (entrée, sortie) de 0 à 255, interpolés par une courbe
 * monotone (Fritsch-Carlson) : pas de dépassement entre deux points.
 */
export function curveLut(points: readonly [number, number][]): Lut {
  const pts = [...points].sort((a, b) => a[0] - b[0]).filter((p, i, a) => i === 0 || p[0] !== (a[i - 1] as [number, number])[0]);
  if (pts.length === 0 || (pts[0] as [number, number])[0] > 0) pts.unshift([0, pts.length ? (pts[0] as [number, number])[1] : 0]);
  if ((pts[pts.length - 1] as [number, number])[0] < 255) pts.push([255, (pts[pts.length - 1] as [number, number])[1]]);
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const d = xs.slice(1).map((x, i) => (ys[i + 1]! - ys[i]!) / Math.max(1e-6, x - xs[i]!));
  const m = new Array<number>(n).fill(0);
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i += 1) m[i] = d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2;
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  const lut = new Uint8Array(256);
  let k = 0;
  for (let x = 0; x < 256; x += 1) {
    while (k < n - 2 && x > xs[k + 1]!) k += 1;
    const h = xs[k + 1]! - xs[k]!;
    const t = h <= 0 ? 0 : (x - xs[k]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[k]! + (t3 - 2 * t2 + t) * h * m[k]! + (-2 * t3 + 3 * t2) * ys[k + 1]! + (t3 - t2) * h * m[k + 1]!;
    lut[x] = clamp(Math.round(y));
  }
  return lut;
}

export function posterizeLut(levels: number): Lut {
  const lut = new Uint8Array(256);
  const n = Math.max(2, Math.min(255, Math.round(levels)));
  for (let i = 0; i < 256; i += 1) lut[i] = Math.round(Math.round((i / 255) * (n - 1)) * (255 / (n - 1)));
  return lut;
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

export type AdjustKind =
  | 'brightness-contrast'
  | 'levels'
  | 'curves'
  | 'exposure'
  | 'vibrance'
  | 'hue-saturation'
  | 'color-balance'
  | 'black-white'
  | 'photo-filter'
  | 'channel-mixer'
  | 'invert'
  | 'posterize'
  | 'threshold'
  | 'gradient-map'
  | 'desaturate'
  | 'equalize';

export interface AdjustParams {
  brightness?: number;
  contrast?: number;
  inBlack?: number;
  inWhite?: number;
  gamma?: number;
  outBlack?: number;
  outWhite?: number;
  /** Courbes : points « entrée:sortie ». */
  points?: [number, number][];
  exposure?: number;
  vibrance?: number;
  saturation?: number;
  hue?: number;
  lightness?: number;
  /** Balance des couleurs (tons moyens) : cyan-rouge, magenta-vert, jaune-bleu (−100 à 100). */
  cyanRed?: number;
  magentaGreen?: number;
  yellowBlue?: number;
  /** Filtre photo : couleur et densité (%). */
  color?: string;
  density?: number;
  /** Mixeur de couches : sortie = r·R + g·G + b·B (%) pour chaque couche. */
  mixer?: [number, number, number, number, number, number, number, number, number];
  levels?: number;
  threshold?: number;
  /** Courbe de transfert de dégradé : couleurs des ombres et des hautes lumières. */
  from?: string;
  to?: string;
}

function hexRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0) as [number, number, number];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** Applique un réglage (en place) aux pixels RGBA ; l'alpha ne change pas. */
export function applyAdjustment(data: Rgba, kind: AdjustKind, p: AdjustParams): void {
  const n = data.length;
  const perPixel = (f: (r: number, g: number, b: number) => [number, number, number]) => {
    for (let i = 0; i < n; i += 4) {
      if (data[i + 3] === 0) continue;
      const [r, g, b] = f(data[i]!, data[i + 1]!, data[i + 2]!);
      data[i] = clamp(Math.round(r));
      data[i + 1] = clamp(Math.round(g));
      data[i + 2] = clamp(Math.round(b));
    }
  };
  const withLut = (lut: Lut) => perPixel((r, g, b) => [lut[r]!, lut[g]!, lut[b]!]);
  switch (kind) {
    case 'brightness-contrast': {
      const br = (p.brightness ?? 0) * 1.5;
      const c = (p.contrast ?? 0) / 100;
      const k = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c;
      return perPixel((r, g, b) => [(r + br - 128) * k + 128, (g + br - 128) * k + 128, (b + br - 128) * k + 128]);
    }
    case 'levels':
      return withLut(levelsLut(p.inBlack ?? 0, p.inWhite ?? 255, p.gamma ?? 1, p.outBlack ?? 0, p.outWhite ?? 255));
    case 'curves':
      return withLut(curveLut(p.points ?? [[0, 0], [255, 255]]));
    case 'exposure': {
      const k = Math.pow(2, p.exposure ?? 0);
      // En lumière linéaire, comme un appareil photo.
      const toLin = (v: number) => Math.pow(v / 255, 2.2);
      const toSrgb = (v: number) => Math.pow(Math.min(1, v), 1 / 2.2) * 255;
      return perPixel((r, g, b) => [toSrgb(toLin(r) * k), toSrgb(toLin(g) * k), toSrgb(toLin(b) * k)]);
    }
    case 'vibrance': {
      const v = (p.vibrance ?? 0) / 100;
      const s = (p.saturation ?? 0) / 100;
      return perPixel((r, g, b) => {
        const [h, sat, l] = rgbToHsl(r, g, b);
        // Vibrance : renforce surtout les couleurs peu saturées.
        let ns = sat + v * (1 - sat) * sat * 2 + s * sat;
        ns = Math.min(1, Math.max(0, ns));
        return hslToRgb(h, ns, l);
      });
    }
    case 'hue-saturation': {
      const dh = (p.hue ?? 0) / 360;
      const ds = (p.saturation ?? 0) / 100;
      const dl = (p.lightness ?? 0) / 100;
      return perPixel((r, g, b) => {
        const [h, s, l] = rgbToHsl(r, g, b);
        const nl = dl >= 0 ? l + (1 - l) * dl : l * (1 + dl);
        return hslToRgb(h + dh, Math.min(1, Math.max(0, s * (1 + ds))), nl);
      });
    }
    case 'color-balance': {
      const cr = (p.cyanRed ?? 0) * 0.6;
      const mg = (p.magentaGreen ?? 0) * 0.6;
      const yb = (p.yellowBlue ?? 0) * 0.6;
      // Surtout les tons moyens (poids maximal à mi-luminosité).
      return perPixel((r, g, b) => {
        const w = 1 - Math.pow((luma(r, g, b) - 127.5) / 127.5, 2);
        return [r + cr * w, g + mg * w, b + yb * w];
      });
    }
    case 'black-white':
    case 'desaturate':
      return perPixel((r, g, b) => {
        const y = luma(r, g, b);
        return [y, y, y];
      });
    case 'photo-filter': {
      const [fr, fg, fb] = hexRgb(p.color ?? '#EC8A00');
      const dn = (p.density ?? 25) / 100;
      return perPixel((r, g, b) => {
        const y = luma(r, g, b);
        // Multiplie par la couleur, puis garde la luminosité d'origine.
        const mr = r + (((r * fr) / 255) - r) * dn;
        const mg = g + (((g * fg) / 255) - g) * dn;
        const mb = b + (((b * fb) / 255) - b) * dn;
        const ny = luma(mr, mg, mb) || 1;
        const k = y / ny;
        return [mr * k, mg * k, mb * k];
      });
    }
    case 'channel-mixer': {
      const m = (p.mixer ?? [100, 0, 0, 0, 100, 0, 0, 0, 100]).map((v) => v / 100);
      return perPixel((r, g, b) => [m[0]! * r + m[1]! * g + m[2]! * b, m[3]! * r + m[4]! * g + m[5]! * b, m[6]! * r + m[7]! * g + m[8]! * b]);
    }
    case 'invert':
      return perPixel((r, g, b) => [255 - r, 255 - g, 255 - b]);
    case 'posterize':
      return withLut(posterizeLut(p.levels ?? 4));
    case 'threshold': {
      const t = p.threshold ?? 128;
      return perPixel((r, g, b) => {
        const v = luma(r, g, b) >= t ? 255 : 0;
        return [v, v, v];
      });
    }
    case 'gradient-map': {
      const a = hexRgb(p.from ?? '#000000');
      const c = hexRgb(p.to ?? '#FFFFFF');
      return perPixel((r, g, b) => {
        const t = luma(r, g, b) / 255;
        return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t];
      });
    }
    case 'equalize': {
      // Égaliser : histogramme de la luminosité étalé sur toute la plage.
      const hist = new Array<number>(256).fill(0);
      let count = 0;
      for (let i = 0; i < n; i += 4) {
        if (data[i + 3] === 0) continue;
        hist[Math.round(luma(data[i]!, data[i + 1]!, data[i + 2]!))]! += 1;
        count += 1;
      }
      if (count === 0) return;
      const lut = new Uint8Array(256);
      let acc = 0;
      for (let i = 0; i < 256; i += 1) {
        acc += hist[i]!;
        lut[i] = clamp(Math.round((acc / count) * 255));
      }
      return perPixel((r, g, b) => {
        const y = luma(r, g, b);
        const k = y > 0 ? lut[Math.round(y)]! / y : 1;
        return y > 0 ? [r * k, g * k, b * k] : [lut[0]!, lut[0]!, lut[0]!];
      });
    }
    default:
  }
}

// ---------------------------------------------------------------------------
// Filtres (voisinage)
// ---------------------------------------------------------------------------

export type FilterKind =
  | 'gaussian-blur'
  | 'motion-blur'
  | 'radial-blur'
  | 'unsharp-mask'
  | 'reduce-noise'
  | 'add-noise'
  | 'mosaic'
  | 'emboss'
  | 'find-edges'
  | 'twirl'
  | 'wave'
  | 'spherize'
  | 'sepia';

export interface FilterParams {
  radius?: number;
  angle?: number;
  distance?: number;
  amount?: number;
  /** Taille des cellules (mosaïque). */
  cell?: number;
  /** Graine du bruit (reproductible). */
  seed?: number;
  /** Ondulation : longueur d'onde en pixels. */
  wavelength?: number;
}

/** Flou gaussien séparable (approximé par trois flous en boîte), sur RGBA prémultiplié par l'alpha. */
export function boxBlur(data: Rgba, w: number, h: number, radius: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const r = Math.max(0, Math.round(radius));
  if (r === 0) {
    out.set(data);
    return out;
  }
  // Prémultiplier pour ne pas faire « baver » la couleur des pixels transparents.
  const src = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    src[i] = data[i]! * a;
    src[i + 1] = data[i + 1]! * a;
    src[i + 2] = data[i + 2]! * a;
    src[i + 3] = data[i + 3]!;
  }
  const tmp = new Float32Array(data.length);
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean, rr: number) => {
    const len = horizontal ? w : h;
    const lines = horizontal ? h : w;
    for (let line = 0; line < lines; line += 1) {
      for (let c = 0; c < 4; c += 1) {
        let acc = 0;
        const at = (k: number) => {
          const kk = Math.min(len - 1, Math.max(0, k));
          return ((horizontal ? line * w + kk : kk * w + line) * 4) + c;
        };
        for (let k = -rr; k <= rr; k += 1) acc += from[at(k)]!;
        for (let k = 0; k < len; k += 1) {
          to[at(k)] = acc / (2 * rr + 1);
          acc += from[at(k + rr + 1)]! - from[at(k - rr)]!;
        }
      }
    }
  };
  // Trois flous en boîte successifs ≈ flou gaussien de rayon r.
  const box = Math.max(1, Math.round(r * 0.58));
  const a = src;
  for (let k = 0; k < 3; k += 1) {
    pass(a, tmp, true, box);
    pass(tmp, a, false, box);
  }
  for (let i = 0; i < data.length; i += 4) {
    const alpha = a[i + 3]!;
    const k = alpha > 0 ? 255 / alpha : 0;
    out[i] = a[i]! * k;
    out[i + 1] = a[i + 1]! * k;
    out[i + 2] = a[i + 2]! * k;
    out[i + 3] = alpha;
  }
  return out;
}

function convolve3(data: Rgba, w: number, h: number, k: readonly number[], bias = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        let acc = 0;
        for (let j = -1; j <= 1; j += 1) {
          for (let i = -1; i <= 1; i += 1) {
            const xx = Math.min(w - 1, Math.max(0, x + i));
            const yy = Math.min(h - 1, Math.max(0, y + j));
            acc += data[(yy * w + xx) * 4 + c]! * k[(j + 1) * 3 + (i + 1)]!;
          }
        }
        out[o + c] = acc + bias;
      }
      out[o + 3] = data[o + 3]!;
    }
  }
  return out;
}

/** Applique un filtre et renvoie les nouveaux pixels (même taille). */
/**
 * Flou gaussien natif de Skia (bien plus rapide que le calcul JavaScript sur
 * les grandes images) ; repli JavaScript si Skia n'est pas disponible.
 */
export function gaussianBlur(data: Rgba, w: number, h: number, radius: number): Uint8ClampedArray {
  try {
    const src = Skia.Image.MakeImage(
      { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul },
      Skia.Data.fromBytes(new Uint8Array(data.buffer, data.byteOffset, data.length)),
      w * 4,
    );
    const surface = Skia.Surface.Make(w, h);
    if (!src || !surface) return boxBlur(data, w, h, radius);
    const paint = Skia.Paint();
    paint.setImageFilter(Skia.ImageFilter.MakeBlur(radius / 2, radius / 2, TileMode.Clamp, null));
    surface.getCanvas().drawImage(src, 0, 0, paint);
    surface.flush();
    const px = surface.makeImageSnapshot().readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
    surface.dispose();
    if (!px) return boxBlur(data, w, h, radius);
    return new Uint8ClampedArray((px as Uint8Array).buffer, (px as Uint8Array).byteOffset, w * h * 4).slice();
  } catch {
    return boxBlur(data, w, h, radius);
  }
}

export function applyFilter(data: Rgba, w: number, h: number, kind: FilterKind, p: FilterParams): Uint8ClampedArray {
  switch (kind) {
    case 'gaussian-blur':
      return gaussianBlur(data, w, h, p.radius ?? 4);
    case 'motion-blur': {
      const dist = Math.max(1, Math.round(p.distance ?? 10));
      const a = ((p.angle ?? 0) * Math.PI) / 180;
      const dx = Math.cos(a);
      const dy = -Math.sin(a);
      const out = new Uint8ClampedArray(data.length);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const acc = [0, 0, 0, 0];
          for (let s = -dist; s <= dist; s += 1) {
            const xx = Math.min(w - 1, Math.max(0, Math.round(x + dx * s)));
            const yy = Math.min(h - 1, Math.max(0, Math.round(y + dy * s)));
            const q = (yy * w + xx) * 4;
            const al = data[q + 3]! / 255;
            acc[0]! += data[q]! * al;
            acc[1]! += data[q + 1]! * al;
            acc[2]! += data[q + 2]! * al;
            acc[3]! += data[q + 3]!;
          }
          const o = (y * w + x) * 4;
          const total = 2 * dist + 1;
          const alpha = acc[3]! / total;
          const k = alpha > 0 ? 255 / alpha / total : 0;
          out[o] = acc[0]! * k;
          out[o + 1] = acc[1]! * k;
          out[o + 2] = acc[2]! * k;
          out[o + 3] = alpha;
        }
      }
      return out;
    }
    case 'unsharp-mask': {
      const blurred = gaussianBlur(data, w, h, p.radius ?? 2);
      const amount = (p.amount ?? 100) / 100;
      const out = new Uint8ClampedArray(data.length);
      for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c += 1) out[i + c] = data[i + c]! + (data[i + c]! - blurred[i + c]!) * amount;
        out[i + 3] = data[i + 3]!;
      }
      return out;
    }
    case 'reduce-noise': {
      // Médiane 3 × 3 par couche : retire les points isolés, garde les bords.
      const out = new Uint8ClampedArray(data.length);
      const v = new Array<number>(9);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const o = (y * w + x) * 4;
          for (let c = 0; c < 3; c += 1) {
            let k = 0;
            for (let j = -1; j <= 1; j += 1) {
              for (let i = -1; i <= 1; i += 1) {
                const xx = Math.min(w - 1, Math.max(0, x + i));
                const yy = Math.min(h - 1, Math.max(0, y + j));
                v[k++] = data[(yy * w + xx) * 4 + c]!;
              }
            }
            v.sort((m, n) => m - n);
            out[o + c] = v[4]!;
          }
          out[o + 3] = data[o + 3]!;
        }
      }
      return out;
    }
    case 'add-noise': {
      const amount = (p.amount ?? 10) * 2.55;
      let seed = (p.seed ?? 1) >>> 0 || 1;
      const rand = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return ((seed >>> 0) / 4294967296) * 2 - 1;
      };
      const out = new Uint8ClampedArray(data);
      for (let i = 0; i < out.length; i += 4) {
        if (out[i + 3] === 0) continue;
        const nz = rand() * amount;
        out[i] = out[i]! + nz;
        out[i + 1] = out[i + 1]! + nz;
        out[i + 2] = out[i + 2]! + nz;
      }
      return out;
    }
    case 'mosaic': {
      const cell = Math.max(2, Math.round(p.cell ?? 10));
      const out = new Uint8ClampedArray(data.length);
      for (let cy = 0; cy < h; cy += cell) {
        for (let cx = 0; cx < w; cx += cell) {
          const acc = [0, 0, 0, 0];
          let count = 0;
          for (let y = cy; y < Math.min(h, cy + cell); y += 1) {
            for (let x = cx; x < Math.min(w, cx + cell); x += 1) {
              const q = (y * w + x) * 4;
              for (let c = 0; c < 4; c += 1) acc[c]! += data[q + c]!;
              count += 1;
            }
          }
          for (let y = cy; y < Math.min(h, cy + cell); y += 1) {
            for (let x = cx; x < Math.min(w, cx + cell); x += 1) {
              const q = (y * w + x) * 4;
              for (let c = 0; c < 4; c += 1) out[q + c] = acc[c]! / count;
            }
          }
        }
      }
      return out;
    }
    case 'radial-blur': {
      // Flou radial (zoom) : moyenne le long du rayon vers le centre du calque.
      const k = Math.min(1, Math.max(0.01, (p.amount ?? 20) / 100)) * 0.5;
      const cx = (w - 1) / 2;
      const cy = (h - 1) / 2;
      const n = 16;
      return remap(data, w, h, n, (x, y, t, outPt) => {
        const f = 1 - k * t;
        outPt[0] = cx + (x - cx) * f;
        outPt[1] = cy + (y - cy) * f;
      });
    }
    case 'twirl': {
      // Tourbillon : rotation d'autant plus forte qu'on est près du centre.
      const turn = ((p.angle ?? 90) * Math.PI) / 180;
      const cx = (w - 1) / 2;
      const cy = (h - 1) / 2;
      const R = Math.min(w, h) / 2;
      return remap(data, w, h, 1, (x, y, _t, outPt) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= R) {
          outPt[0] = x;
          outPt[1] = y;
          return;
        }
        const a = -turn * (1 - d / R);
        outPt[0] = cx + dx * Math.cos(a) - dy * Math.sin(a);
        outPt[1] = cy + dx * Math.sin(a) + dy * Math.cos(a);
      });
    }
    case 'wave': {
      // Ondulation : décalage sinusoïdal (amplitude, longueur d'onde).
      const A = Math.max(0, p.amount ?? 10);
      const L = Math.max(2, p.wavelength ?? 60);
      return remap(data, w, h, 1, (x, y, _t, outPt) => {
        outPt[0] = x + A * Math.sin((2 * Math.PI * y) / L);
        outPt[1] = y + A * Math.sin((2 * Math.PI * x) / L);
      });
    }
    case 'spherize': {
      // Sphérisation : > 0 bombe le centre, < 0 le pince (disque inscrit).
      const k = Math.min(1, Math.max(-1, (p.amount ?? 50) / 100));
      const exp = k >= 0 ? 1 + k : 1 / (1 - k);
      const cx = (w - 1) / 2;
      const cy = (h - 1) / 2;
      const R = Math.min(w, h) / 2;
      return remap(data, w, h, 1, (x, y, _t, outPt) => {
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy) / R;
        if (d >= 1 || d === 0) {
          outPt[0] = x;
          outPt[1] = y;
          return;
        }
        const f = Math.pow(d, exp) / d;
        outPt[0] = cx + dx * f;
        outPt[1] = cy + dy * f;
      });
    }
    case 'sepia': {
      const amt = Math.min(1, Math.max(0, (p.amount ?? 100) / 100));
      const out = new Uint8ClampedArray(data.length);
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i]!;
        const g = data[i + 1]!;
        const b = data[i + 2]!;
        out[i] = r + (Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b) - r) * amt;
        out[i + 1] = g + (Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b) - g) * amt;
        out[i + 2] = b + (Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b) - b) * amt;
        out[i + 3] = data[i + 3]!;
      }
      return out;
    }
    case 'emboss':
      return convolve3(data, w, h, [-2, -1, 0, -1, 1, 1, 0, 1, 2], 0);
    case 'find-edges':
      return convolve3(data, w, h, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 0);
    default:
      return new Uint8ClampedArray(data);
  }
}

/**
 * Déformation par lecture inverse : pour chaque pixel de sortie, `source`
 * donne le point lu dans l'image (échantillonnage bilinéaire, couleurs
 * prémultipliées par l'alpha). Avec `samples` > 1, moyenne de plusieurs
 * lectures (t de 0 à 1), pour les flous de mouvement.
 */
function remap(
  data: Rgba,
  w: number,
  h: number,
  samples: number,
  source: (x: number, y: number, t: number, out: [number, number]) => void,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const pt: [number, number] = [0, 0];
  const acc = [0, 0, 0, 0];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      acc[0] = acc[1] = acc[2] = acc[3] = 0;
      for (let s = 0; s < samples; s += 1) {
        source(x, y, samples === 1 ? 0 : s / (samples - 1), pt);
        bilinear(data, w, h, pt[0], pt[1], acc);
      }
      const o = (y * w + x) * 4;
      const alpha = acc[3]! / samples;
      if (alpha <= 0) continue;
      out[o] = acc[0]! / samples / (alpha / 255);
      out[o + 1] = acc[1]! / samples / (alpha / 255);
      out[o + 2] = acc[2]! / samples / (alpha / 255);
      out[o + 3] = alpha;
    }
  }
  return out;
}

/** Ajoute à `acc` la couleur prémultipliée lue en (fx, fy) ; hors de l'image : bord répété (pas de transparence ajoutée). */
function bilinear(data: Rgba, w: number, h: number, sx: number, sy: number, acc: number[]): void {
  const fx = Math.min(w - 1, Math.max(0, sx));
  const fy = Math.min(h - 1, Math.max(0, sy));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  for (let j = 0; j < 2; j += 1) {
    const yy = y0 + j;
    if (yy < 0 || yy >= h) continue;
    const wy = j === 0 ? 1 - ty : ty;
    for (let i = 0; i < 2; i += 1) {
      const xx = x0 + i;
      if (xx < 0 || xx >= w) continue;
      const wgt = (i === 0 ? 1 - tx : tx) * wy;
      if (wgt === 0) continue;
      const q = (yy * w + xx) * 4;
      const a = data[q + 3]!;
      const k = (a / 255) * wgt;
      acc[0]! += data[q]! * k;
      acc[1]! += data[q + 1]! * k;
      acc[2]! += data[q + 2]! * k;
      acc[3]! += a * wgt;
    }
  }
}
