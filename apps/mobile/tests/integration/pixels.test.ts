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
