/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Moteur de pixels (phase 4) avec le vrai Skia (CanvasKit) : peinture par
// tuiles, gomme, sélection, contour progressif, verrou de transparence,
// remplissage, baguette magique, pipette, aplatissement.
import type * as SkiaModule from '@shopify/react-native-skia';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { AlphaType, ColorType } = require('@shopify/react-native-skia') as typeof SkiaModule;
const px = require('@/engine/pixels') as typeof import('@/engine/pixels');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const sel = require('@/engine/selection') as typeof import('@/engine/selection');
const ops = require('@/engine/pixels/operations') as typeof import('@/engine/pixels/operations');
/* eslint-enable @typescript-eslint/no-require-imports */

type SkImage = SkiaModule.SkImage;

// Contexte JavaScript distinct de CanvasKit sous Jest : les tableaux de
// couleurs des dégradés sont recopiés dans son contexte (voir compositing.test.ts).
{
  const { Skia } = require('@shopify/react-native-skia') as typeof SkiaModule; // eslint-disable-line @typescript-eslint/no-require-imports
  const canvasKit = (globalThis as unknown as { CanvasKit: { Shader: { MakeLinearGradient: { constructor: FunctionConstructor } } } }).CanvasKit;
  const RealmArray = new canvasKit.Shader.MakeLinearGradient.constructor('return Array')() as ArrayConstructor;
  for (const name of ['MakeLinearGradient', 'MakeRadialGradient'] as const) {
    const factory = Skia.Shader as unknown as Record<string, (...args: unknown[]) => unknown>;
    const original = factory[name]!.bind(Skia.Shader);
    factory[name] = (...args: unknown[]) => {
      const copy = args.slice();
      copy[2] = RealmArray.from(args[2] as unknown[]);
      return original(...copy);
    };
  }
}

/** Tuiles en mémoire : l'URI est un compteur, l'image est gardée. */
function memorySink() {
  const store = new Map<string, SkImage>();
  let n = 0;
  return {
    store,
    sink: { save: (image: SkImage) => (store.set(`mem://${++n}`, image), `mem://${n}`) },
    resources: () => ({ fonts: null, images: store as ReadonlyMap<string, SkImage> }),
  };
}

function setup(width = 600, height = 300) {
  let doc = docs.createDocument({ width, height, background: 'transparent', name: 'P' }, { id: 'd', now: 1 });
  doc = layers.addLayer(doc, layers.createPixelLayer(doc, 'p'));
  return doc;
}
const pixelLayer = (doc: { layers: readonly unknown[] }) => doc.layers.find((l) => (l as { id: string }).id === 'p') as import('@/engine/layers').PixelLayer;

/** Pixel (r, g, b, a) du calque au point du document. */
function pixelAt(layer: import('@/engine/layers').PixelLayer, images: Map<string, SkImage>, x: number, y: number): number[] {
  const key = `${Math.floor(x / 256)},${Math.floor(y / 256)}`;
  const uri = layer.tiles[key];
  if (!uri) return [0, 0, 0, 0];
  const img = images.get(uri) as SkImage;
  const p = img.readPixels(x % 256, y % 256, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array;
  return Array.from(p);
}

describe('peinture par tuiles', () => {
  it('un coup de pinceau ne crée que les tuiles touchées ; la gomme les retire', () => {
    const m = memorySink();
    const doc = setup();
    const brush = { color: '#FF0000', size: 20, hardness: 1, opacity: 1 };
    const points = [{ x: 20, y: 20 }, { x: 300, y: 20 }];
    const painted = px.paintPixels(pixelLayer(doc), m.store, m.sink, px.brushBounds(points, 20), (c) => px.drawBrush(c, points, brush));
    expect(Object.keys(painted.tiles).sort()).toEqual(['0,0', '1,0']);
    expect(pixelAt(painted, m.store, 100, 20)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(painted, m.store, 100, 60)).toEqual([0, 0, 0, 0]);
    // Opacité 50 % : alpha ≈ 128, sans cumul là où le trait repasse.
    const half = px.paintPixels(pixelLayer(doc), m.store, m.sink, px.brushBounds(points, 20), (c) => px.drawBrush(c, [...points, { x: 20, y: 20 }], { ...brush, opacity: 0.5 }));
    expect(pixelAt(half, m.store, 100, 20)[3]).toBeGreaterThan(120);
    expect(pixelAt(half, m.store, 100, 20)[3]).toBeLessThan(135);

    const erased = px.paintPixels(painted, m.store, m.sink, 'all', (c) => px.drawBrush(c, [{ x: 0, y: 20 }, { x: 600, y: 20 }], { ...brush, size: 40 }), { erase: true });
    expect(erased.tiles).toEqual({});
  });

  it('la sélection limite la peinture ; le contour progressif adoucit le bord', () => {
    const m = memorySink();
    const doc = setup();
    const clip = sel.marqueePath('rect', { x0: 0, y0: 0, x1: 100, y1: 100 }, doc);
    const fill = (c: SkiaModule.SkCanvas) => ops.drawFill(c, '#00FF00', doc);
    const hard = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', fill, { clip });
    expect(pixelAt(hard, m.store, 50, 50)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(hard, m.store, 150, 50)[3]).toBe(0);
    const soft = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', fill, { clip, feather: 20 });
    expect(pixelAt(soft, m.store, 50, 50)[3]).toBe(255);
    const edge = pixelAt(soft, m.store, 100, 50)[3] as number;
    expect(edge).toBeGreaterThan(60);
    expect(edge).toBeLessThan(200);
  });

  it('verrou de transparence : seuls les pixels déjà peints changent', () => {
    const m = memorySink();
    const doc = setup();
    const dot = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', (c) => px.drawBrush(c, [{ x: 50, y: 50 }], { color: '#FF0000', size: 20, hardness: 1, opacity: 1 }));
    const recolored = px.paintPixels(dot, m.store, m.sink, 'all', (c) => ops.drawFill(c, '#0000FF', doc), { lockTransparency: true });
    expect(pixelAt(recolored, m.store, 50, 50)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(recolored, m.store, 200, 200)[3]).toBe(0);
  });

  it('calque déplacé : les coordonnées du document sont converties', () => {
    const m = memorySink();
    const doc = setup();
    const moved = { ...pixelLayer(doc), x: 100, y: 50 };
    const painted = px.paintPixels(moved, m.store, m.sink, 'all', (c) => px.drawBrush(c, [{ x: 110, y: 60 }], { color: '#FF0000', size: 6, hardness: 1, opacity: 1 }));
    expect(pixelAt(painted, m.store, 10, 10)).toEqual([255, 0, 0, 255]);
  });
});

describe('analyse : baguette magique, pot de peinture, pipette', () => {
  function twoSquares() {
    const m = memorySink();
    let doc = setup(200, 100);
    const p = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', (c) => {
      ops.drawFill(c, '#FF0000', { width: 50, height: 50 });
    });
    doc = { ...doc, layers: doc.layers.map((l) => (l.id === 'p' ? p : l)) };
    return { doc, m };
  }

  it('baguette contiguë : le carré rouge seulement ; non contiguë (plage de couleurs) : tout le transparent', () => {
    const { doc, m } = twoSquares();
    const raster = px.rasterize(doc, 'all', m.resources());
    const wand = px.maskToSelection(px.colorMask(raster, { x: 10, y: 10 }, 16, true), raster.width, raster.height, raster.scale, doc);
    expect(sel.selectionBounds(wand, doc)).toEqual({ x: 0, y: 0, width: 50, height: 50 });
    const outside = px.maskToSelection(px.colorMask(raster, { x: 150, y: 80 }, 16, false), raster.width, raster.height, raster.scale, doc);
    expect(sel.selectionBounds(outside, doc)).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(sel.selectionPath(outside as string)?.contains(10, 10)).toBe(false);
    expect(sel.selectionPath(outside as string)?.contains(100, 10)).toBe(true);
  });

  it('pipette : couleur visible au point, null hors du document', () => {
    const { doc, m } = twoSquares();
    expect(px.sampleColor(doc, m.resources(), 10, 10)).toBe('#FF0000');
    expect(px.sampleColor(doc, m.resources(), 150, 10)).toBeNull();
    expect(px.sampleColor(doc, m.resources(), 500, 10)).toBeNull();
  });

  it('lasso magnétique : les points sont attirés vers le bord le plus proche', () => {
    const { doc, m } = twoSquares();
    const raster = px.rasterize(doc, 'all', m.resources());
    const [p] = px.snapToEdges([{ x: 56, y: 20 }], raster, 8);
    expect(Math.abs((p?.x ?? 0) - 50)).toBeLessThanOrEqual(1);
  });

  it('aplatir : un seul calque de pixels avec le rendu de tous les calques', () => {
    const { doc, m } = twoSquares();
    let d = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's', '#0000FF'), x: 100, y: 0, width: 50, height: 50 });
    d = ops.flattenImage(d, m.resources(), m.sink);
    expect(d.layers).toHaveLength(1);
    const flat = d.layers[0] as import('@/engine/layers').PixelLayer;
    expect(flat.type).toBe('pixel');
    expect(pixelAt(flat, m.store, 10, 10)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(flat, m.store, 120, 10)).toEqual([0, 0, 255, 255]);
  });
});

describe('commandes de pixels', () => {
  function base() {
    const m = memorySink();
    let doc = setup(200, 100);
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's', '#0000FF'), x: 0, y: 0, width: 100, height: 100 });
    return { doc, m };
  }

  it('pixelliser une forme garde nom, opacité et mode ; fusionner vers le bas compose les deux', () => {
    const { doc, m } = base();
    const r = ops.rasterizeLayer({ ...doc, layers: doc.layers.map((l) => (l.id === 's' ? { ...l, opacity: 0.5 } : l)) }, 's', m.resources(), m.sink);
    const s = r.layers.find((l) => l.id === 's') as import('@/engine/layers').PixelLayer;
    expect(s).toMatchObject({ type: 'pixel', name: 'Rectangle 1', opacity: 0.5 });
    expect(pixelAt(s, m.store, 50, 50)).toEqual([0, 0, 255, 255]);
    const merged = ops.mergeDown(doc, 's', m.resources(), m.sink);
    expect(merged.layers.map((l) => l.id)).toEqual(['p']);
    expect(pixelAt(merged.layers[0] as import('@/engine/layers').PixelLayer, m.store, 50, 50)).toEqual([0, 0, 255, 255]);
  });

  it('pot de peinture : remplit la zone transparente reliée, pas le rectangle (tous les calques)', () => {
    const { doc, m } = base();
    const d = ops.bucketFill(doc, 'p', { x: 150, y: 50 }, '#00FF00', { tolerance: 10, contiguous: true, sampleAll: true }, m.resources(), { images: m.store, sink: m.sink });
    const p = pixelLayer(d);
    expect(pixelAt(p, m.store, 150, 50)).toEqual([0, 255, 0, 255]);
    expect(pixelAt(p, m.store, 50, 50)[3]).toBe(0);
  });

  it('dégradé, contour de sélection, copier / coller à la même place, effacer', () => {
    const { doc, m } = base();
    const ctx = { images: m.store, sink: m.sink };
    const g = ops.gradientStroke(doc, 'p', { x: 0, y: 0 }, { x: 200, y: 0 }, ['#000000', '#FFFFFF'], 'linear', ctx);
    const left = pixelAt(pixelLayer(g), m.store, 5, 50)[0] as number;
    const right = pixelAt(pixelLayer(g), m.store, 195, 50)[0] as number;
    expect(left).toBeLessThan(20);
    expect(right).toBeGreaterThan(235);

    const withSel = { ...g, selection: sel.marqueePath('rect', { x0: 20, y0: 20, x1: 60, y1: 60 }, g) };
    const stroked = ops.strokeSelection(withSel, 'p', '#FF0000', 4, ctx);
    expect(pixelAt(pixelLayer(stroked), m.store, 20, 40)).toEqual([255, 0, 0, 255]);

    const clip = ops.copySelection(withSel, 's', false, m.resources());
    expect([clip.x, clip.y, clip.image.width(), clip.image.height()]).toEqual([20, 20, 40, 40]);
    const pasted = ops.pasteImage(withSel, clip, 'n', m.sink, 's');
    const n = pasted.layers.find((l) => l.id === 'n') as import('@/engine/layers').PixelLayer;
    expect(pasted.layers.map((l) => l.id)).toEqual(['p', 's', 'n']);
    expect(pixelAt(n, m.store, 30, 30)).toEqual([0, 0, 255, 255]);
    expect(pixelAt(n, m.store, 70, 30)[3]).toBe(0);

    const cleared = ops.clearSelection(withSel, 'p', ctx);
    expect(pixelAt(pixelLayer(cleared), m.store, 40, 40)[3]).toBe(0);
    expect(pixelAt(pixelLayer(cleared), m.store, 100, 40)[3]).toBe(255);
  });

  it('refus clairs : calque non de pixels, calque verrouillé', () => {
    const { doc, m } = base();
    expect(() => ops.paintStroke(doc, 's', [{ x: 1, y: 1 }], { color: '#000000', size: 5, hardness: 1, opacity: 1 }, false, { images: m.store, sink: m.sink })).toThrow(/pas un calque de pixels/);
    const locked = { ...doc, layers: doc.layers.map((l) => (l.id === 'p' ? { ...l, locked: true } : l)) };
    expect(() => ops.paintStroke(locked, 'p', [{ x: 1, y: 1 }], { color: '#000000', size: 5, hardness: 1, opacity: 1 }, false, { images: m.store, sink: m.sink })).toThrow(/verrouillé/);
  });
});

describe('mode de fusion du pinceau', () => {
  it('Produit : rouge sur gris donne un rouge assombri', () => {
    const m = memorySink();
    const doc = setup(100, 100);
    const gray = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', (c) => ops.drawFill(c, '#808080', doc));
    const d = { ...doc, layers: doc.layers.map((l) => (l.id === 'p' ? gray : l)) };
    const out = ops.paintStroke(d, 'p', [{ x: 50, y: 50 }], { color: '#FF0000', size: 20, hardness: 1, opacity: 1, mode: 'multiply' }, false, { images: m.store, sink: m.sink });
    const c = pixelAt(pixelLayer(out), m.store, 50, 50);
    expect(c[0]).toBeGreaterThan(120);
    expect(c[0]).toBeLessThan(136);
    expect(c[1]).toBe(0);
  });
});

describe('palette depuis l’image', () => {
  it('relève les couleurs dominantes, de la plus présente à la moins présente', () => {
    const m = memorySink();
    let doc = setup(100, 100);
    // 70 % rouge, 30 % bleu ; le reste transparent est ignoré.
    const painted = px.paintPixels(pixelLayer(doc), m.store, m.sink, 'all', (c) => {
      ops.drawFill(c, '#FF0000', { width: 70, height: 100 });
      c.save();
      c.translate(70, 0);
      ops.drawFill(c, '#0000FF', { width: 30, height: 100 });
      c.restore();
    });
    doc = { ...doc, layers: doc.layers.map((l) => (l.id === 'p' ? painted : l)) };
    const colors = px.dominantColors(px.rasterize(doc, 'all', m.resources()), 4);
    expect(colors[0]).toBe('#FF0000');
    expect(colors).toContain('#0000FF');
  });
});
