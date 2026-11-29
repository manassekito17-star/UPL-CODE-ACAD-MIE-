/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Phase 6 avec le vrai Skia (CanvasKit) : réglages et filtres sur les
// pixels, calques de réglage ajoutés, styles de calque, masque d'écrêtage,
// masque de fusion, pinceaux de retouche.
import type * as SkiaModule from '@shopify/react-native-skia';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { AlphaType, ColorType, Skia } = require('@shopify/react-native-skia') as typeof SkiaModule;
const adjust = require('@/engine/adjust') as typeof import('@/engine/adjust');
const ops = require('@/engine/pixels/operations') as typeof import('@/engine/pixels/operations');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const renderer = require('@/engine/renderer') as typeof import('@/engine/renderer');
const sel = require('@/engine/selection') as typeof import('@/engine/selection');
const project = require('@/engine/project') as typeof import('@/engine/project');
/* eslint-enable @typescript-eslint/no-require-imports */

type SkImage = SkiaModule.SkImage;
type Layer = import('@/engine/layers').Layer;

function memory() {
  const store = new Map<string, SkImage>();
  let n = 0;
  return { store, ctx: { images: store, sink: { save: (i: SkImage) => (store.set(`m://${++n}`, i), `m://${n}`) } }, res: () => ({ fonts: null, images: store as ReadonlyMap<string, SkImage> }) };
}
const px = (image: SkImage, x: number, y: number) => Array.from(image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array);
const near = (a: number[], b: number[], t = 3) => a.every((v, i) => Math.abs(v - (b[i] as number)) <= t);

/** Document 100 × 50 : calque de pixels « p » gris 128 à gauche, rouge à droite. */
function base() {
  const m = memory();
  let doc = docs.createDocument({ width: 100, height: 50, background: 'white', name: 'P' }, { id: 'd', now: 1 });
  doc = layers.addLayer(doc, layers.createPixelLayer(doc, 'p'));
  doc = ops.fillSelection({ ...doc, selection: sel.marqueePath('rect', { x0: 0, y0: 0, x1: 50, y1: 50 }, doc) }, 'p', '#808080', m.ctx);
  doc = ops.fillSelection({ ...doc, selection: sel.marqueePath('rect', { x0: 50, y0: 0, x1: 100, y1: 50 }, doc) }, 'p', '#FF0000', m.ctx);
  return { doc: { ...doc, selection: null }, m };
}
const render = (doc: import('@/engine/documents').GraphicDocument, m: ReturnType<typeof memory>) => renderer.renderDocumentToImage(doc, { resources: m.res() });

describe('réglages sur les pixels', () => {
  it('niveaux, courbes, seuil, postérisation, négatif : tables correctes', () => {
    expect(adjust.levelsLut(64, 192, 1)[128]).toBe(128);
    expect(adjust.levelsLut(64, 192, 1)[64]).toBe(0);
    expect(adjust.levelsLut(0, 255, 2)[64]! > 64).toBe(true); // gamma > 1 éclaircit
    const curve = adjust.curveLut([[0, 0], [128, 200], [255, 255]]);
    expect(curve[128]).toBe(200);
    for (let i = 1; i < 256; i += 1) expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]!); // monotone
    const data = new Uint8ClampedArray([100, 100, 100, 255, 200, 200, 200, 255]);
    adjust.applyAdjustment(data, 'threshold', { threshold: 150 });
    expect(Array.from(data)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
    const inv = new Uint8ClampedArray([10, 20, 30, 0, 10, 20, 30, 255]);
    adjust.applyAdjustment(inv, 'invert', {});
    expect(Array.from(inv)).toEqual([10, 20, 30, 0, 245, 235, 225, 255]); // transparent : inchangé
  });

  it('appliqué au calque, seulement dans la sélection', () => {
    const { doc, m } = base();
    const d = ops.applyPixelFunction({ ...doc, selection: sel.marqueePath('rect', { x0: 0, y0: 0, x1: 25, y1: 50 }, doc) }, 'p', (data) => adjust.applyAdjustment(data, 'invert', {}), m.ctx);
    const image = render(d, m);
    expect(near(px(image, 10, 10), [127, 127, 127, 255])).toBe(true);
    expect(near(px(image, 40, 10), [128, 128, 128, 255])).toBe(true);
    expect(px(image, 80, 10)).toEqual([255, 0, 0, 255]);
  });

  it('filtres : flou gaussien adoucit le bord, mosaïque, accentuation', () => {
    const { doc, m } = base();
    const blurred = ops.applyPixelFunction(doc, 'p', (data, w, h) => adjust.applyFilter(data, w, h, 'gaussian-blur', { radius: 6 }), m.ctx);
    const edge = px(render(blurred, m), 50, 25);
    expect(edge[0]!).toBeGreaterThan(150);
    expect(edge[1]!).toBeGreaterThan(20); // mélange de gris et de rouge
    const mosaic = adjust.applyFilter(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]), 2, 1, 'mosaic', { cell: 2 });
    expect(Array.from(mosaic.slice(0, 3))).toEqual([128, 128, 128]);
  });
});

describe('calques de réglage, styles, masques', () => {
  it('niveaux et mélangeur de couches en calques de réglage non destructifs', () => {
    const { doc, m } = base();
    const mixer = { ...layers.createAdjustmentLayer(doc, 'a', 'channel-mixer') } as Layer;
    const swapped = { ...mixer, adjustment: { kind: 'channel-mixer', rr: 0, rg: 0, rb: 100, gr: 0, gg: 100, gb: 0, br: 100, bg: 0, bb: 0 } } as Layer;
    const image = render(layers.addLayer(doc, swapped), m);
    expect(px(image, 80, 10)).toEqual([0, 0, 255, 255]); // rouge → bleu
    const back = project.parseProject(project.serializeDocument(layers.addLayer(doc, swapped)));
    expect(back.ok && back.document.layers[1]).toEqual(swapped);
  });

  it('ombre portée et contour autour d’une forme', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 100, height: 100, background: 'white', name: 'S' }, { id: 'd', now: 1 });
    const shape = { ...layers.createShapeLayer(doc, 'rectangle', 's', '#0000FF'), x: 30, y: 30, width: 40, height: 40 };
    doc = layers.addLayer(doc, shape);
    doc = ops.setLayerEffects(doc, 's', { stroke: { enabled: true, color: '#00FF00', size: 4 }, dropShadow: { enabled: true, color: '#000000', opacity: 1, angle: 90, distance: 15, size: 0 } });
    const image = render(doc, m);
    expect(px(image, 50, 50)).toEqual([0, 0, 255, 255]); // contenu
    expect(near(px(image, 50, 28), [0, 255, 0, 255])).toBe(true); // contour vert
    expect(near(px(image, 50, 80), [0, 0, 0, 255], 10)).toBe(true); // ombre décalée vers le bas
    expect(px(image, 5, 5)).toEqual([255, 255, 255, 255]);
  });

  it('masque d’écrêtage : la forme du dessus n’apparaît que sur le calque de base', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 100, height: 100, background: 'white', name: 'C' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'base', '#000000'), x: 0, y: 0, width: 50, height: 100 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'top', '#FF0000'), x: 0, y: 0, width: 100, height: 100 });
    doc = ops.setClipped(doc, 'top', true);
    const image = render(doc, m);
    expect(px(image, 25, 50)).toEqual([255, 0, 0, 255]);
    expect(px(image, 75, 50)).toEqual([255, 255, 255, 255]);
    expect(() => ops.setClipped(doc, 'base', true)).toThrow(/juste en dessous/);
  });

  it('masque de fusion : révéler la sélection, puis peindre en noir pour masquer', () => {
    const { doc, m } = base();
    const withSel = { ...doc, selection: sel.marqueePath('rect', { x0: 0, y0: 0, x1: 60, y1: 50 }, doc) };
    let d = ops.addLayerMask(withSel, 'p', 'selection', m.ctx);
    d = { ...d, selection: null };
    let image = render(d, m);
    expect(px(image, 55, 10)).toEqual([255, 0, 0, 255]);
    expect(px(image, 80, 10)).toEqual([255, 255, 255, 255]); // masqué : fond blanc
    d = ops.paintMaskStroke(d, 'p', [{ x: 10, y: 10 }], { color: '#000000', size: 8, hardness: 1, opacity: 1 }, m.ctx);
    image = render(d, m);
    expect(px(image, 10, 10)).toEqual([255, 255, 255, 255]);
    expect(near(px(image, 30, 30), [128, 128, 128, 255])).toBe(true);
    image = render(ops.setLayerMaskEnabled(d, 'p', false), m);
    expect(px(image, 80, 10)).toEqual([255, 0, 0, 255]); // masque désactivé
  });
});

describe('pinceaux de retouche', () => {
  const brush = { color: '#000000', size: 20, hardness: 1, opacity: 1 };
  const opts = { strength: 100, foreground: '#00FF00', background: '#FFFFFF' };

  it('tampon de duplication : recopie la source décalée', () => {
    const { doc, m } = base();
    expect(() => ops.retouchStroke(doc, 'p', 'clone-stamp', [{ x: 20, y: 25 }], brush, opts, m.res(), m.ctx)).toThrow(/source/);
    const d = ops.retouchStroke(doc, 'p', 'clone-stamp', [{ x: 20, y: 25 }], brush, { ...opts, sourceOffset: { dx: 60, dy: 0 } }, m.res(), m.ctx);
    expect(px(render(d, m), 20, 25)).toEqual([255, 0, 0, 255]);
    expect(near(px(render(d, m), 2, 2), [128, 128, 128, 255])).toBe(true);
  });

  it('flou et densité moins : la zone change, le reste non', () => {
    const { doc, m } = base();
    const dodge = ops.retouchStroke(doc, 'p', 'dodge', [{ x: 20, y: 25 }], brush, opts, m.res(), m.ctx);
    expect(px(render(dodge, m), 20, 25)[0]!).toBeGreaterThan(150);
    expect(near(px(render(dodge, m), 2, 2), [128, 128, 128, 255])).toBe(true);
    const blur = ops.retouchStroke(doc, 'p', 'blur', [{ x: 50, y: 25 }], brush, opts, m.res(), m.ctx);
    const e = px(render(blur, m), 50, 25);
    expect(e[1]!).toBeGreaterThan(10);
  });

  it('remplacement de couleur et gomme d’arrière-plan', () => {
    const { doc, m } = base();
    const replaced = ops.retouchStroke(doc, 'p', 'color-replace', [{ x: 80, y: 25 }], brush, opts, m.res(), m.ctx);
    const c = px(render(replaced, m), 80, 25);
    expect(c[1]!).toBeGreaterThan(c[0]!); // vert, à la luminosité du rouge
    const erased = ops.backgroundEraseStroke(doc, 'p', [{ x: 45, y: 25 }, { x: 55, y: 25 }], brush, 10, m.res(), m.ctx);
    const img = render(erased, m);
    expect(px(img, 45, 25)).toEqual([255, 255, 255, 255]); // gris effacé
    expect(px(img, 55, 25)).toEqual([255, 0, 0, 255]); // rouge gardé
  });
});

describe('phase 7 : liens, pinceau historique, mode Masque, tranches', () => {
  it('calques liés : déplacer l’un déplace l’autre ; délier les sépare', () => {
    let doc = docs.createDocument({ width: 200, height: 100, background: 'white', name: 'L' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'a', '#000000'), x: 0, y: 0 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'b', '#000000'), x: 50, y: 0 });
    doc = layers.toggleLinkBelow(doc, 'b', 'lien');
    doc = layers.updateLayerGeometry(doc, 'b', { x: 60, y: 10 });
    expect(doc.layers.map((l) => [l.x, l.y])).toEqual([[10, 10], [60, 10]]);
    doc = layers.toggleLinkBelow(doc, 'b', 'x');
    expect(doc.layers.every((l) => !l.linkId)).toBe(true);
    const back = project.parseProject(project.serializeDocument(layers.toggleLinkBelow(doc, 'b', 'k')));
    expect(back.ok && back.document.layers[1]?.linkId).toBe('k');
  });

  it('pinceau historique : remplace les pixels par ceux de l’état d’origine', () => {
    const { doc, m } = base();
    const origin = renderer.renderDocumentToImage({ ...doc, background: 'transparent' }, { resources: m.res() });
    const painted = ops.fillSelection(doc, 'p', '#00FF00', m.ctx);
    const restored = ops.historyStroke(painted, 'p', [{ x: 80, y: 25 }], { color: '#000000', size: 20, hardness: 1, opacity: 1 }, origin, m.ctx);
    const image = render(restored, m);
    expect(px(image, 80, 25)).toEqual([255, 0, 0, 255]);
    expect(px(image, 20, 25)).toEqual([0, 255, 0, 255]);
  });

  it('mode Masque : sélection → masque peint → sélection', () => {
    const { doc, m } = base();
    const withSel = { ...doc, selection: sel.marqueePath('rect', { x0: 0, y0: 0, x1: 40, y1: 50 }, doc) };
    let tiles = ops.selectionToMaskTiles(withSel, m.ctx);
    tiles = ops.paintMaskTiles(withSel, tiles, [{ x: 80, y: 25 }], { color: '#FFFFFF', size: 10, hardness: 1, opacity: 1 }, true, m.ctx);
    tiles = ops.paintMaskTiles(withSel, tiles, [{ x: 10, y: 10 }], { color: '#FFFFFF', size: 8, hardness: 1, opacity: 1 }, false, m.ctx);
    const back = ops.maskTilesToSelection(withSel, tiles, m.store);
    const path = sel.selectionPath(back as string);
    expect(path?.contains(30, 40)).toBe(true);
    expect(path?.contains(80, 25)).toBe(true);
    expect(path?.contains(10, 10)).toBe(false);
    expect(path?.contains(60, 40)).toBe(false);
  });

  it('tranches : enregistrées avec le projet', () => {
    const { doc } = base();
    const withSlices = { ...doc, slices: [{ id: 's1', x: 0, y: 0, width: 50, height: 50 }] };
    const back = project.parseProject(project.serializeDocument(withSlices));
    expect(back.ok && back.document.slices).toEqual(withSlices.slices);
  });
});

describe('phase 8 : exports', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { unzipSync } = require('fflate') as typeof import('fflate');
  const decode = (bytes: Uint8Array) => Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes)) as SkImage;

  it('tranches : un PNG par tranche, à la bonne taille, dans un ZIP', () => {
    const { doc, m } = base();
    const withSlices = { ...doc, slices: [{ id: 'a', x: 0, y: 0, width: 50, height: 50 }, { id: 'b', x: 60, y: 10, width: 30, height: 20 }] };
    const out = renderer.exportSlices(withSlices, m.res());
    expect(out.mimeType).toBe('application/zip');
    const files = unzipSync(out.bytes);
    expect(Object.keys(files)).toEqual(['P_01.png', 'P_02.png']);
    const second = decode(files['P_02.png']!);
    expect([second.width(), second.height()]).toEqual([30, 20]);
    expect(px(second, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(() => renderer.exportSlices(doc, m.res())).toThrow(/Aucune tranche/);
  });

  it('calques en fichiers : chaque calque seul sur fond transparent', () => {
    const { doc, m } = base();
    const two = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's', '#0000FF'), x: 0, y: 0, width: 10, height: 10 });
    const files = unzipSync(renderer.exportLayers(two, m.res()).bytes);
    const names = Object.keys(files);
    expect(names).toHaveLength(2);
    const shape = decode(files[names[1]!]!);
    expect(px(shape, 5, 5)).toEqual([0, 0, 255, 255]);
    expect(px(shape, 50, 30)[3]).toBe(0);
  });

  it('sélection : la zone, transparente hors du contour', () => {
    const { doc, m } = base();
    const withSel = { ...doc, selection: sel.marqueePath('ellipse', { x0: 40, y0: 0, x1: 80, y1: 40 }, doc) };
    const img = decode(renderer.exportSelection(withSel, sel.selectionBounds(withSel.selection, withSel), m.res()).bytes);
    expect([img.width(), img.height()]).toEqual([40, 40]);
    expect(px(img, 20, 20)).toEqual([255, 0, 0, 255]);
    expect(px(img, 1, 1)[3]).toBe(0);
  });

  it('PDF : en-tête, image JPEG à la taille d’impression, table des renvois cohérente', () => {
    const { doc, m } = base();
    const pdf = renderer.exportPdf({ ...doc, resolution: 144 }, m.res());
    const text = Buffer.from(pdf.bytes).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 50.00 25.00]'); // 100 × 50 px à 144 ppp
    expect(text).toContain('/Filter /DCTDecode');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const objOffset = Number(/0000000000 65535 f \n(\d{10})/.exec(text)?.[1]);
    expect(text.slice(objOffset, objOffset + 7)).toBe('1 0 obj');
  });
});

describe('phase 9 : flou dynamique, étiquettes de couleur', () => {
  it('flou dynamique : le bord s’adoucit au rendu sans toucher au contenu ; étiquette enregistrée', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 100, height: 100, background: 'white', name: 'B' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's', '#000000'), x: 0, y: 0, width: 50, height: 100, colorLabel: 'green' });
    const sharp = render(doc, m);
    expect(px(sharp, 49, 50)).toEqual([0, 0, 0, 255]);
    const blurred = ops.setLayerEffects(doc, 's', { blur: { enabled: true, radius: 20 } });
    const soft = px(render(blurred, m), 49, 50);
    expect(soft[0]!).toBeGreaterThan(60); // gris : bord adouci
    expect(soft[0]!).toBeLessThan(200);
    expect(blurred.layers[0]).toMatchObject({ width: 50, fill: '#000000' }); // contenu intact
    const back = project.parseProject(project.serializeDocument(blurred));
    expect(back.ok && back.document.layers[0]).toEqual(blurred.layers[0]);
  });
});
