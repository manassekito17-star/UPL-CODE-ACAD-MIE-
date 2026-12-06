import { AlphaType, BlendMode, BlurStyle, TileMode, ClipOp, ColorType, PathOp, Skia, type SkCanvas, type SkImage, type SkPath } from '@shopify/react-native-skia';

import { DOCUMENT_LIMITS, type GraphicDocument } from '@/engine/documents';
import { PIXEL_TILE_SIZE, layerMatrix, type BlendMode as LayerBlendMode, type Layer, type PixelLayer } from '@/engine/layers';
import { NO_RESOURCES, drawDocument, skiaBlendMode, type RenderResources } from '@/engine/renderer';

/**
 * Moteur de pixels (phase 4). Un calque de pixels est découpé en tuiles de
 * 256 × 256 ; peindre ne réécrit que les tuiles touchées, chacune devient un
 * nouveau fichier PNG immuable (l'historique garde les anciennes). Toutes
 * les opérations travaillent en coordonnées du DOCUMENT : la matrice du
 * calque (position, rotation, symétries, étirement) est appliquée ici.
 *
 * Le moteur ne connaît pas le stockage : `TileSink` enregistre une tuile et
 * renvoie son URI (fichier sur l'appareil, URI `data:` sur le web).
 */

export interface TileSink {
  save(image: SkImage): string;
}

export interface ImageLookup {
  get(uri: string): SkImage | undefined;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type DocSize = Pick<GraphicDocument, 'width' | 'height'>;

// ---------------------------------------------------------------------------
// Matrices
// ---------------------------------------------------------------------------

/** Inverse d'une matrice affine 3 × 3 (ligne par ligne). */
export function invertAffine(m: readonly number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 0, e = 1, f = 0] = m;
  const det = a * e - b * d;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det, 0, 0, 1];
}

export function multiply(m: readonly number[], n: readonly number[]): number[] {
  const g = (k: readonly number[], i: number) => k[i] ?? 0;
  return [
    g(m, 0) * g(n, 0) + g(m, 1) * g(n, 3),
    g(m, 0) * g(n, 1) + g(m, 1) * g(n, 4),
    g(m, 0) * g(n, 2) + g(m, 1) * g(n, 5) + g(m, 2),
    g(m, 3) * g(n, 0) + g(m, 4) * g(n, 3),
    g(m, 3) * g(n, 1) + g(m, 4) * g(n, 4),
    g(m, 3) * g(n, 2) + g(m, 4) * g(n, 5) + g(m, 5),
    0,
    0,
    1,
  ];
}

function apply(m: readonly number[], x: number, y: number): { x: number; y: number } {
  return { x: (m[0] ?? 1) * x + (m[1] ?? 0) * y + (m[2] ?? 0), y: (m[3] ?? 0) * x + (m[4] ?? 1) * y + (m[5] ?? 0) };
}

/** Pixels du calque → document. */
export function pixelToDocMatrix(layer: PixelLayer): number[] {
  return multiply(layerMatrix(layer), [layer.width / layer.pixelWidth, 0, 0, 0, layer.height / layer.pixelHeight, 0, 0, 0, 1]);
}

/** Document → pixels du calque. */
export function docToPixelMatrix(layer: PixelLayer): number[] {
  return invertAffine(pixelToDocMatrix(layer));
}

// ---------------------------------------------------------------------------
// Tuiles
// ---------------------------------------------------------------------------

/** Vrai si l'image n'a aucun pixel visible. */
export function isTransparent(image: SkImage): boolean {
  const w = image.width();
  const h = image.height();
  const px = image.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px) return false;
  for (let i = 3; i < px.length; i += 4) if ((px[i] ?? 0) !== 0) return false;
  return true;
}

function tileRange(layer: PixelLayer, pixelBounds: { x0: number; y0: number; x1: number; y1: number }) {
  const T = PIXEL_TILE_SIZE;
  const x0 = Math.max(0, Math.floor(pixelBounds.x0));
  const y0 = Math.max(0, Math.floor(pixelBounds.y0));
  const x1 = Math.min(layer.pixelWidth, Math.ceil(pixelBounds.x1));
  const y1 = Math.min(layer.pixelHeight, Math.ceil(pixelBounds.y1));
  if (x1 <= x0 || y1 <= y0) return [];
  const out: { col: number; row: number }[] = [];
  for (let row = Math.floor(y0 / T); row <= Math.floor((y1 - 1) / T); row += 1) {
    for (let col = Math.floor(x0 / T); col <= Math.floor((x1 - 1) / T); col += 1) out.push({ col, row });
  }
  return out;
}

export interface PaintOptions {
  /** Sélection (SVG, repère du document) : seule cette zone est modifiée. */
  clip?: string | null;
  /** Contour progressif de la sélection, en pixels du document. */
  feather?: number;
  /** Effacer (gomme, supprimer) au lieu de peindre. */
  erase?: boolean;
  /** Verrou de transparence : on ne peint que sur les pixels déjà opaques. */
  lockTransparency?: boolean;
  /** Mode de fusion de la peinture (pinceau : Produit, Superposition…). */
  blendMode?: LayerBlendMode;
  /** Lissage des bords de la découpe (sélection, zone de couleur). Absent : oui. */
  antialias?: boolean;
}

/**
 * Peint sur un calque de pixels. `draw` dessine en coordonnées du document
 * (peinture normale, couleur opaque ou non) ; `bounds` (document) limite
 * les tuiles réécrites. Renvoie le calque avec ses nouvelles tuiles (le même
 * objet si rien n'a changé).
 */
export function paintPixels(
  layer: PixelLayer,
  images: ImageLookup,
  sink: TileSink,
  bounds: Rect | 'all',
  draw: (canvas: SkCanvas) => void,
  options: PaintOptions = {},
): PixelLayer {
  const toPixel = docToPixelMatrix(layer);
  let pixelBounds = { x0: 0, y0: 0, x1: layer.pixelWidth, y1: layer.pixelHeight };
  if (bounds !== 'all') {
    const corners = [
      apply(toPixel, bounds.x, bounds.y),
      apply(toPixel, bounds.x + bounds.width, bounds.y),
      apply(toPixel, bounds.x, bounds.y + bounds.height),
      apply(toPixel, bounds.x + bounds.width, bounds.y + bounds.height),
    ];
    pixelBounds = {
      x0: Math.min(...corners.map((p) => p.x)),
      y0: Math.min(...corners.map((p) => p.y)),
      x1: Math.max(...corners.map((p) => p.x)),
      y1: Math.max(...corners.map((p) => p.y)),
    };
  }
  const clip = options.clip ? Skia.Path.MakeFromSVGString(options.clip) : null;
  if (options.clip && !clip) return layer;

  const T = PIXEL_TILE_SIZE;
  const tiles: Record<string, string> = { ...layer.tiles };
  let changed = false;
  for (const { col, row } of tileRange(layer, pixelBounds)) {
    const key = `${col},${row}`;
    const tw = Math.min(T, layer.pixelWidth - col * T);
    const th = Math.min(T, layer.pixelHeight - row * T);
    const surface = Skia.Surface.Make(tw, th);
    if (!surface) throw new Error('Mémoire insuffisante pour peindre.');
    const canvas = surface.getCanvas();
    const old = layer.tiles[key] ? images.get(layer.tiles[key]) : undefined;
    if (layer.tiles[key] && !old) {
      surface.dispose();
      throw new Error('Calque pas encore chargé : réessayez dans un instant.');
    }
    if (old) canvas.drawImage(old, 0, 0);
    canvas.save();
    canvas.translate(-col * T, -row * T);
    canvas.concat(toPixel);
    if (clip && !options.feather) canvas.clipPath(clip, ClipOp.Intersect, options.antialias !== false);
    const composite = Skia.Paint();
    composite.setBlendMode(
      options.erase
        ? BlendMode.DstOut
        : options.lockTransparency
          ? BlendMode.SrcATop
          : options.blendMode && options.blendMode !== 'normal' && options.blendMode !== 'pass-through'
            ? skiaBlendMode(options.blendMode)
            : BlendMode.SrcOver,
    );
    canvas.saveLayer(composite);
    draw(canvas);
    if (clip && options.feather) {
      // Masque adouci dans son propre calque, composé en « DstIn » sur toute
      // la surface (un simple tracé DstIn laisserait intact l'extérieur).
      const keep = Skia.Paint();
      keep.setBlendMode(BlendMode.DstIn);
      canvas.saveLayer(keep);
      const mask = Skia.Paint();
      mask.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, options.feather / 2, true));
      canvas.drawPath(clip, mask);
      canvas.restore();
    }
    canvas.restore();
    canvas.restore();
    surface.flush();
    const image = surface.makeImageSnapshot();
    surface.dispose();
    // Une tuile ne peut devenir vide qu'en effaçant ou à travers un masque :
    // sinon, inutile de relire ses pixels (gain net sur les grands documents).
    const mayBeEmpty = !!options.erase || !!options.feather || !!clip || !old;
    if (mayBeEmpty && isTransparent(image)) {
      if (tiles[key]) {
        delete tiles[key];
        changed = true;
      }
    } else {
      tiles[key] = sink.save(image);
      changed = true;
    }
  }
  return changed ? { ...layer, tiles } : layer;
}

/** Découpe une image de la taille du document en tuiles (les tuiles vides sont omises). */
export function imageToTiles(image: SkImage, sink: TileSink): Record<string, string> {
  const T = PIXEL_TILE_SIZE;
  const tiles: Record<string, string> = {};
  for (let row = 0; row * T < image.height(); row += 1) {
    for (let col = 0; col * T < image.width(); col += 1) {
      const tw = Math.min(T, image.width() - col * T);
      const th = Math.min(T, image.height() - row * T);
      const surface = Skia.Surface.Make(tw, th);
      if (!surface) throw new Error('Mémoire insuffisante.');
      surface.getCanvas().drawImage(image, -col * T, -row * T);
      surface.flush();
      const tile = surface.makeImageSnapshot();
      surface.dispose();
      if (!isTransparent(tile)) tiles[`${col},${row}`] = sink.save(tile);
    }
  }
  return tiles;
}

// ---------------------------------------------------------------------------
// Lecture : couleur, analyse de l'image
// ---------------------------------------------------------------------------

/** Rend des calques (sans fond) ou le document entier sur une surface ; scale ≤ 1 pour l'analyse. */
export function renderLayersImage(
  doc: GraphicDocument,
  layers: readonly Layer[] | 'all',
  resources: RenderResources = NO_RESOURCES,
  scale = 1,
): SkImage {
  const w = Math.max(1, Math.round(doc.width * scale));
  const h = Math.max(1, Math.round(doc.height * scale));
  if (w * h > DOCUMENT_LIMITS.maxPixels) throw new Error('Image trop grande pour cette opération.');
  const surface = Skia.Surface.Make(w, h);
  if (!surface) throw new Error('Mémoire insuffisante.');
  const canvas = surface.getCanvas();
  canvas.scale(w / doc.width, h / doc.height);
  const drawn = layers === 'all' ? doc : { ...doc, background: 'transparent' as const, layers: [...layers] };
  drawDocument(canvas, drawn, resources);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  return image;
}

/** Couleur visible (document entier) au point (x, y) du document, « #RRGGBB », ou null si transparent. */
export function sampleColor(doc: GraphicDocument, resources: RenderResources, x: number, y: number): string | null {
  if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return null;
  const surface = Skia.Surface.Make(1, 1);
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.translate(-Math.floor(x), -Math.floor(y));
  drawDocument(canvas, doc, resources);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const px = image.readPixels(0, 0, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!px || (px[3] ?? 0) === 0) return null;
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return `#${hex(px[0] ?? 0)}${hex(px[1] ?? 0)}${hex(px[2] ?? 0)}`.toUpperCase();
}

/** Nombre maximal de pixels analysés (au-delà, l'analyse se fait à une échelle réduite). */
export const ANALYSIS_PIXELS = 4_000_000;

export interface Raster {
  data: Uint8Array;
  width: number;
  height: number;
  /** Pixels de l'analyse par pixel du document. */
  scale: number;
}

/** Pixels RGBA (non prémultipliés) d'un rendu, à l'échelle d'analyse. */
export function rasterize(doc: GraphicDocument, layers: readonly Layer[] | 'all', resources: RenderResources): Raster {
  const scale = Math.min(1, Math.sqrt(ANALYSIS_PIXELS / (doc.width * doc.height)));
  const image = renderLayersImage(doc, layers, resources, scale);
  const width = image.width();
  const height = image.height();
  const data = image.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!data || !(data instanceof Uint8Array || ArrayBuffer.isView(data))) throw new Error('Lecture des pixels impossible.');
  return { data: new Uint8Array((data as Uint8Array).buffer, (data as Uint8Array).byteOffset, width * height * 4), width, height, scale };
}

function similar(data: Uint8Array, i: number, ref: readonly number[], tolerance: number): boolean {
  return (
    Math.abs((data[i] ?? 0) - (ref[0] ?? 0)) <= tolerance &&
    Math.abs((data[i + 1] ?? 0) - (ref[1] ?? 0)) <= tolerance &&
    Math.abs((data[i + 2] ?? 0) - (ref[2] ?? 0)) <= tolerance &&
    Math.abs((data[i + 3] ?? 0) - (ref[3] ?? 0)) <= tolerance
  );
}

/**
 * Masque des pixels proches de la couleur de référence (écart ≤ tolérance
 * sur chaque canal, 0 à 255). `contiguous` : seulement la zone reliée au
 * point de départ (baguette magique, pot de peinture) ; sinon toute l'image
 * (plage de couleurs).
 */
export function colorMask(raster: Raster, start: { x: number; y: number } | null, tolerance: number, contiguous: boolean, refColor?: readonly number[]): Uint8Array {
  const { data, width, height } = raster;
  const mask = new Uint8Array(width * height);
  let ref = refColor;
  let sx = -1;
  let sy = -1;
  if (start) {
    sx = Math.min(width - 1, Math.max(0, Math.floor(start.x * raster.scale)));
    sy = Math.min(height - 1, Math.max(0, Math.floor(start.y * raster.scale)));
    const i = (sy * width + sx) * 4;
    ref ??= [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
  }
  if (!ref) return mask;
  if (!contiguous || !start) {
    for (let p = 0; p < width * height; p += 1) if (similar(data, p * 4, ref, tolerance)) mask[p] = 1;
    return mask;
  }
  const stack = new Int32Array(width * height);
  let top = 0;
  stack[top++] = sy * width + sx;
  mask[sy * width + sx] = 1;
  while (top > 0) {
    const p = stack[--top] as number;
    const x = p % width;
    const y = (p - x) / width;
    const visit = (q: number) => {
      if (mask[q] === 0 && similar(data, q * 4, ref as readonly number[], tolerance)) {
        mask[q] = 1;
        stack[top++] = q;
      }
    };
    if (x > 0) visit(p - 1);
    if (x < width - 1) visit(p + 1);
    if (y > 0) visit(p - width);
    if (y < height - 1) visit(p + width);
  }
  return mask;
}

/**
 * Contour (SVG, repère du document) d'un masque : rectangles des segments
 * de chaque ligne, fusionnés verticalement quand ils sont identiques, puis
 * union par Skia. null si le masque est vide.
 */
export function maskToSelection(mask: Uint8Array, width: number, height: number, scale: number, doc: DocSize): string | null {
  const builder = Skia.PathBuilder.Make();
  // Segments ouverts : "x0,x1" → ligne de départ.
  let open = new Map<string, number>();
  let count = 0;
  const close = (key: string, y0: number, y1: number) => {
    const [a, b] = key.split(',').map(Number) as [number, number];
    builder.addRect(Skia.XYWHRect(a / scale, y0 / scale, (b - a) / scale, (y1 - y0) / scale));
    count += 1;
  };
  for (let y = 0; y <= height; y += 1) {
    const next = new Map<string, number>();
    if (y < height) {
      let x = 0;
      while (x < width) {
        if (mask[y * width + x]) {
          const x0 = x;
          while (x < width && mask[y * width + x]) x += 1;
          const key = `${x0},${x}`;
          next.set(key, open.get(key) ?? y);
        } else x += 1;
      }
    }
    for (const [key, y0] of open) if (!next.has(key)) close(key, y0, y);
    open = next;
  }
  if (count === 0) return null;
  const raw = builder.build();
  const merged = Skia.Path.MakeFromOp(raw, raw, PathOp.Union) ?? raw;
  const clipped = Skia.Path.MakeFromOp(merged, Skia.Path.Rect(Skia.XYWHRect(0, 0, doc.width, doc.height)), PathOp.Intersect) ?? merged;
  if (clipped.isEmpty()) return null;
  return clipped.toSVGString();
}

/**
 * Lasso magnétique : chaque point du tracé est attiré vers le bord le plus
 * marqué (plus fort gradient de luminance) dans un rayon donné.
 */
export function snapToEdges(points: readonly { x: number; y: number }[], raster: Raster, radius: number): { x: number; y: number }[] {
  const { data, width, height, scale } = raster;
  const lum = (x: number, y: number) => {
    const i = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4;
    return 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
  };
  const grad = (x: number, y: number) => Math.abs(lum(x + 1, y) - lum(x - 1, y)) + Math.abs(lum(x, y + 1) - lum(x, y - 1));
  const r = Math.max(1, Math.round(radius * scale));
  return points.map((p) => {
    const cx = Math.round(p.x * scale);
    const cy = Math.round(p.y * scale);
    let best = { x: cx, y: cy, g: grad(cx, cy) };
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        if (dx * dx + dy * dy > r * r) continue;
        const g = grad(cx + dx, cy + dy);
        // À force égale, le point le plus proche du tracé.
        if (g > best.g + 4) best = { x: cx + dx, y: cy + dy, g };
      }
    }
    return { x: best.x / scale, y: best.y / scale };
  });
}

// ---------------------------------------------------------------------------
// Tracés de pinceau
// ---------------------------------------------------------------------------

export interface BrushSettings {
  color: string;
  /** Diamètre en pixels du document. */
  size: number;
  /** 0 (flou) à 1 (net). */
  hardness: number;
  /** Opacité maximale du coup (0 à 1) : les empreintes ne la dépassent pas. */
  opacity: number;
  /** Flux (0 à 1) : quantité de peinture par empreinte ; les passages se cumulent jusqu'à l'opacité. Absent : 1. */
  flow?: number;
  /** Espacement des empreintes, en % du diamètre (1 à 200). Absent : 10 %. */
  spacing?: number;
  /** Lissage du tracé (0 à 100 %). */
  smoothing?: number;
  /** Forme de la pointe. */
  tip?: 'round' | 'square';
  /** Crayon : bord net sans lissage. */
  aliased?: boolean;
  /** Mode de fusion du coup avec les pixels du calque (Normal par défaut). */
  mode?: LayerBlendMode;
}

/** Point d'un tracé : coordonnées du document et pression du stylet (0 à 1) quand elle est connue. */
export interface StrokePoint {
  x: number;
  y: number;
  p?: number;
}

/** Tracé du pinceau (un point seul donne un disque). */
export function brushPath(points: readonly { x: number; y: number }[]): SkPath {
  const b = Skia.PathBuilder.Make();
  points.forEach((p, i) => (i === 0 ? b.moveTo(p.x, p.y) : b.lineTo(p.x, p.y)));
  if (points.length === 1) {
    const p = points[0] as { x: number; y: number };
    b.lineTo(p.x + 0.01, p.y);
  }
  return b.build();
}

/** Lissage : moyenne glissante des points (fenêtre selon le pourcentage), extrémités gardées. */
export function smoothStroke(points: readonly StrokePoint[], smoothing: number): StrokePoint[] {
  const w = Math.round((Math.min(100, Math.max(0, smoothing)) / 100) * 8);
  if (w === 0 || points.length < 3) return [...points];
  return points.map((pt, i) => {
    if (i === 0 || i === points.length - 1) return pt;
    let x = 0;
    let y = 0;
    let n = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(points.length - 1, i + w); j += 1) {
      x += points[j]!.x;
      y += points[j]!.y;
      n += 1;
    }
    return { x: x / n, y: y / n, p: pt.p };
  });
}

/** Empreintes régulièrement espacées le long du tracé (pression interpolée). */
export function brushDabs(points: readonly StrokePoint[], step: number): StrokePoint[] {
  if (points.length === 0) return [];
  const out: StrokePoint[] = [{ ...points[0]! }];
  let carry = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let t = step - carry;
    while (t <= len) {
      const k = t / len;
      const pa = a.p ?? 1;
      const pb = b.p ?? 1;
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, p: a.p === undefined && b.p === undefined ? undefined : pa + (pb - pa) * k });
      t += step;
    }
    carry = len - (t - step);
  }
  return out;
}

/**
 * Dessine un coup de pinceau (coordonnées du document) par empreintes :
 * chaque empreinte (disque ou carré, bord adouci selon la dureté) dépose
 * `flow` de peinture ; elles se cumulent dans une couche plafonnée par
 * l'opacité, comme sur ordinateur. La pression du stylet module le diamètre.
 */
export function drawBrush(canvas: SkCanvas, points: readonly StrokePoint[], brush: BrushSettings): void {
  const pts = smoothStroke(points, brush.smoothing ?? 0);
  const step = Math.max(0.5, (brush.size * Math.min(200, Math.max(1, brush.spacing ?? 10))) / 100);
  const dabs = brushDabs(pts, step);
  const flow = Math.min(1, Math.max(0.01, brush.flow ?? 1));
  const hard = Math.min(1, Math.max(0, brush.hardness));
  const color = Skia.Color(brush.color);
  const layer = Skia.Paint();
  layer.setAlphaf(Math.min(1, Math.max(0, brush.opacity)));
  canvas.saveLayer(layer);
  const paint = Skia.Paint();
  paint.setAntiAlias(!brush.aliased);
  paint.setColor(color);
  paint.setAlphaf(flow);
  // Opacité plafonnée : chaque empreinte se compose « au plus » jusqu'à flux cumulé = 1 dans la couche.
  for (const d of dabs) {
    const r = Math.max(0.5, (brush.size / 2) * Math.min(1, Math.max(0.05, d.p ?? 1)));
    if (!brush.aliased && hard < 0.99) {
      const transparent = Skia.Color(brush.color);
      transparent[3] = 0;
      paint.setShader(Skia.Shader.MakeRadialGradient(Skia.Point(d.x, d.y), r, [color, color, transparent], [0, hard, 1], TileMode.Clamp));
    }
    if (brush.tip === 'square') canvas.drawRect(Skia.XYWHRect(d.x - r, d.y - r, 2 * r, 2 * r), paint);
    else canvas.drawCircle(d.x, d.y, r, paint);
  }
  canvas.restore();
}

/** Boîte (document) touchée par un coup de pinceau. */
export function brushBounds(points: readonly { x: number; y: number }[], size: number): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const m = size;
  const x = Math.min(...xs) - m;
  const y = Math.min(...ys) - m;
  return { x, y, width: Math.max(...xs) + m - x, height: Math.max(...ys) + m - y };
}

/**
 * Couleurs dominantes d'une image (palette depuis l'image) : regroupement
 * k-moyennes sur un échantillon des pixels visibles, initialisé de façon
 * déterministe (couleurs les plus éloignées). Triées de la plus présente à la
 * moins présente. Les pixels transparents sont ignorés.
 */
export function dominantColors(raster: Raster, k = 8, samples = 6000): string[] {
  const { data, width, height } = raster;
  const total = width * height;
  const step = Math.max(1, Math.floor(total / samples));
  const pts: number[][] = [];
  for (let p = 0; p < total; p += step) {
    const i = p * 4;
    if ((data[i + 3] ?? 0) < 128) continue;
    pts.push([data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0]);
  }
  if (pts.length === 0) return [];
  const d2 = (a: number[], b: number[]) => (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2;
  // Initialisation : le premier point, puis à chaque fois le plus éloigné des centres choisis.
  const centers: number[][] = [pts[0] as number[]];
  while (centers.length < k) {
    let best = -1;
    let far = 0;
    pts.forEach((p, i) => {
      const d = Math.min(...centers.map((c) => d2(p, c)));
      if (d > far) {
        far = d;
        best = i;
      }
    });
    if (best < 0 || far < 1) break;
    centers.push([...(pts[best] as number[])]);
  }
  const assign = new Int32Array(pts.length);
  for (let iter = 0; iter < 12; iter += 1) {
    pts.forEach((p, i) => {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const d = d2(p, c);
        if (d < bd) {
          bd = d;
          bi = j;
        }
      });
      assign[i] = bi;
    });
    const sums = centers.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      const s = sums[assign[i]!] as number[];
      s[0]! += p[0]!;
      s[1]! += p[1]!;
      s[2]! += p[2]!;
      s[3]! += 1;
    });
    sums.forEach((s, j) => {
      if (s[3]! > 0) centers[j] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!];
    });
  }
  const counts = centers.map(() => 0);
  for (const a of assign) counts[a]! += 1;
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return centers
    .map((c, j) => ({ c, n: counts[j] ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map(({ c }) => `#${hex(c[0]!)}${hex(c[1]!)}${hex(c[2]!)}`.toUpperCase())
    .filter((c, i, all) => all.indexOf(c) === i);
}
