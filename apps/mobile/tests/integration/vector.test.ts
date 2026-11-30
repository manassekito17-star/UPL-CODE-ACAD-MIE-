/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Vectoriel et texte (phase 5) avec le vrai Skia (CanvasKit) : tracés à
// nœuds, plume de courbure, sélection directe, déformation en perspective,
// masque vectoriel, texte (polices, vertical, interlignage) et conversion du
// texte en forme, enregistrement.
import type * as SkiaModule from '@shopify/react-native-skia';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { Skia, AlphaType, ColorType } = require('@shopify/react-native-skia') as typeof SkiaModule;
const vec = require('@/engine/vector') as typeof import('@/engine/vector');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const renderer = require('@/engine/renderer') as typeof import('@/engine/renderer');
const project = require('@/engine/project') as typeof import('@/engine/project');
const sel = require('@/engine/selection') as typeof import('@/engine/selection');
const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
/* eslint-enable @typescript-eslint/no-require-imports */

const fonts = Skia.TypefaceFontProvider.Make();
const typefaces = new Map<string, SkiaModule.SkTypeface>();
const fontFiles: [string, string, number][] = [
  ['inter/400Regular/Inter_400Regular.ttf', 'Inter', 400],
  ['inter/700Bold/Inter_700Bold.ttf', 'Inter', 700],
  ['pacifico/400Regular/Pacifico_400Regular.ttf', 'Pacifico', 400],
  ['roboto-mono/400Regular/RobotoMono_400Regular.ttf', 'Roboto Mono', 400],
];
for (const [file, family, weight] of fontFiles) {
  const data = new Uint8Array(fs.readFileSync(path.join(__dirname, '../../node_modules/@expo-google-fonts', file)));
  const face = Skia.Typeface.MakeFreeTypeFaceFromData(Skia.Data.fromBytes(data));
  if (!face) throw new Error(`police illisible : ${file}`);
  fonts.registerFont(face, family);
  typefaces.set(renderer.typefaceKey(family, weight, false), face);
}
const resources = { fonts, images: new Map(), typefaces };

function pixelAt(image: SkiaModule.SkImage, x: number, y: number): number[] {
  return Array.from(image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array);
}
const newDoc = (w = 200, h = 100) => docs.createDocument({ width: w, height: h, background: 'white', name: 'V' }, { id: 'd', now: 1 });
const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

describe('tracés', () => {
  it('plume : triangle fermé rempli ; la boîte suit le tracé', () => {
    const doc = newDoc();
    const tri = vec.createPathLayer(doc, 't', [{ x: 20, y: 10 }, { x: 80, y: 10 }, { x: 50, y: 90 }], true, { fill: '#FF0000', filled: true });
    expect(tri).toMatchObject({ shape: 'path', x: 20, y: 10, width: 60, height: 80, closed: true });
    const image = renderer.renderDocumentToImage({ ...doc, layers: [tri] });
    expect(pixelAt(image, 50, 30)).toEqual(RED);
    expect(pixelAt(image, 25, 80)).toEqual(WHITE);
  });

  it('plume de courbure : la courbe passe par les points ; plume libre simplifiée', () => {
    const nodes = vec.smoothNodes([{ x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 50 }], false);
    const p = vec.nodesToPath(nodes, false);
    expect(p.getBounds().y).toBeLessThanOrEqual(0.5);
    const line = Array.from({ length: 50 }, (_, i) => ({ x: i * 2, y: 10 + (i % 2) * 0.2 }));
    expect(vec.simplifyPoints(line, 1)).toHaveLength(2);
  });

  it('sélection directe : déplacer un nœud, même sur un calque déplacé', () => {
    let doc = newDoc();
    const tri = vec.createPathLayer(doc, 't', [{ x: 20, y: 10 }, { x: 80, y: 10 }, { x: 50, y: 90 }], true, { fill: '#FF0000', filled: true });
    doc = layers.addLayer(doc, { ...tri, x: tri.x + 30 });
    expect(vec.nodesInDocument(doc.layers[0] as import('@/engine/layers').Layer)[0]).toEqual({ x: 50, y: 10 });
    expect(vec.nearestNode(doc.layers[0] as import('@/engine/layers').Layer, 52, 12, 5)).toBe(0);
    doc = vec.moveNode(doc, 't', 2, 10, -20);
    expect(vec.nodesInDocument(doc.layers[0] as import('@/engine/layers').Layer)[2]).toEqual({ x: 90, y: 70 });
    // La boîte suit le tracé modifié (poignées de transformation autour du tracé).
    expect(doc.layers[0]).toMatchObject({ x: 50, y: 10, width: 60, height: 60 });
  });

  it('enregistrement : tracé, déformation et masque vectoriel relus à l’identique', () => {
    let doc = newDoc();
    const tri = vec.createPathLayer(doc, 't', [{ x: 20, y: 10 }, { x: 80, y: 10, outX: 90, outY: 20, inX: 70, inY: 0 }, { x: 50, y: 90 }], true, { fill: '#FF0000', filled: true });
    doc = layers.addLayer(doc, { ...tri, warp: [1, 2, 3, 4, 5, 6, 7, 8], vectorMask: 'M0 0L10 0L10 10Z' });
    const back = project.parseProject(project.serializeDocument(doc));
    expect(back.ok && back.document.layers[0]).toEqual(doc.layers[0]);
  });
});

describe('déformation et masques', () => {
  it('quadMatrix envoie les coins du rectangle sur le quadrilatère', () => {
    const quad = [{ x: 10, y: 0 }, { x: 90, y: 20 }, { x: 100, y: 100 }, { x: 0, y: 80 }];
    const m = vec.quadMatrix(100, 100, quad);
    const map = (x: number, y: number) => {
      const w = (m[6] as number) * x + (m[7] as number) * y + 1;
      return [((m[0] as number) * x + (m[1] as number) * y + (m[2] as number)) / w, ((m[3] as number) * x + (m[4] as number) * y + (m[5] as number)) / w];
    };
    [[0, 0], [100, 0], [100, 100], [0, 100]].forEach(([x, y], i) => {
      const [mx, my] = map(x as number, y as number);
      expect(mx).toBeCloseTo((quad[i] as { x: number }).x, 4);
      expect(my).toBeCloseTo((quad[i] as { y: number }).y, 4);
    });
  });

  it('perspective : le haut du rectangle rétrécit à l’écran et à l’export', () => {
    let doc = newDoc(100, 100);
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'r', '#FF0000'), x: 0, y: 0, width: 100, height: 100 });
    doc = vec.setWarp(doc, 'r', vec.perspectiveWarp(100, 100, 30, 0));
    const image = renderer.renderDocumentToImage(doc);
    expect(pixelAt(image, 5, 3)).toEqual(WHITE); // coin haut-gauche rentré
    expect(pixelAt(image, 50, 3)).toEqual(RED);
    expect(pixelAt(image, 2, 97)).toEqual(RED); // bas inchangé
    expect(() => vec.setWarp({ ...doc, layers: doc.layers.map((l) => ({ ...l, locked: true })) }, 'r', null)).toThrow(/verrouillé/);
  });

  it('masque vectoriel : seul l’intérieur du contour est visible ; sélection depuis un calque', () => {
    let doc = newDoc(100, 100);
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 'r', '#FF0000'), x: 0, y: 0, width: 100, height: 100 });
    doc = vec.setVectorMask(doc, 'r', sel.marqueePath('rect', { x0: 0, y0: 0, x1: 50, y1: 100 }, doc));
    const image = renderer.renderDocumentToImage(doc);
    expect(pixelAt(image, 25, 50)).toEqual(RED);
    expect(pixelAt(image, 75, 50)).toEqual(WHITE);
    const ellipse = { ...layers.createShapeLayer(doc, 'ellipse', 'e', '#000000'), x: 10, y: 10, width: 40, height: 40 };
    const outline = vec.layerOutline(ellipse, resources);
    expect(sel.selectionBounds(outline, doc)).toEqual({ x: 10, y: 10, width: 40, height: 40 });
  });
});

describe('texte', () => {
  const text = (patch: Partial<import('@/engine/layers').TextLayer> = {}) => ({ ...layers.createTextLayer(newDoc(400, 400), 'x'), text: 'AB', fontSize: 40, width: 300, ...patch });

  it('polices, interlignage, texte vertical : la mise en page change', () => {
    const h = (p: Partial<import('@/engine/layers').TextLayer>) => renderer.measureTextHeight(text(p), fonts) as number;
    expect(h({ vertical: true })).toBeGreaterThan(h({}) * 1.8); // deux lignes au lieu d'une
    expect(h({ text: 'A\nB', lineHeight: 2 })).toBeGreaterThan(h({ text: 'A\nB', lineHeight: 1 }) * 1.5);
    const width = (fontFamily: import('@/engine/layers').TextFont) => renderer.layoutText(text({ fontFamily, text: 'iiii' }), fonts)?.getLongestLine() as number;
    expect(width('Roboto Mono')).toBeGreaterThan(width('Inter') * 1.5); // chasse fixe
  });

  it('convertir en forme : un tracé de la couleur du texte, refusé sans lettres', () => {
    let doc = newDoc(400, 400);
    doc = layers.addLayer(doc, { ...text({ color: '#FF0000' }), x: 10, y: 10 });
    const converted = vec.textToShape(doc, 'x', resources, 'x');
    const shape = converted.layers[0] as import('@/engine/layers').ShapeLayer;
    expect(shape).toMatchObject({ type: 'shape', shape: 'path', fill: '#FF0000', x: 10, y: 10 });
    expect(shape.svg?.length).toBeGreaterThan(20);
    const image = renderer.renderDocumentToImage(converted);
    // Les lettres (Inter 40 px, centrées dans la boîte de 300 px) : des pixels rouges.
    let red = 0;
    for (let x = 10; x < 310; x += 2) for (let y = 12; y < 50; y += 2) if (pixelAt(image, x, y)[0] === 255 && pixelAt(image, x, y)[1] === 0) red += 1;
    expect(red).toBeGreaterThan(10);
    expect(() => vec.textToShape({ ...doc, layers: [{ ...doc.layers[0], text: '   ' } as import('@/engine/layers').Layer] }, 'x', resources, 'y')).toThrow(/aucune lettre/);
  });

  it('masque de texte : contour des lettres en sélection', () => {
    const svg = vec.textMaskSelection('Hi', 0, 0, 100, resources);
    const b = sel.selectionBounds(svg, { width: 400, height: 400 });
    expect(b?.width).toBeGreaterThan(50);
    expect(b?.height).toBeGreaterThan(50);
  });
});

describe('caractère : crénage et espacement des mots', () => {
  it('désactiver le crénage et espacer les mots changent la mise en page', () => {
    const t = { ...layers.createTextLayer(newDoc(800, 200), 'k'), text: 'AVA WAVE', fontSize: 60, width: 790 };
    const w = (p: Partial<import('@/engine/layers').TextLayer>) => renderer.layoutText({ ...t, ...p }, fonts)?.getLongestLine() as number;
    expect(w({ kerning: false })).toBeGreaterThan(w({}) + 1); // AV / VA se rapprochent avec le crénage
    expect(w({ wordSpacing: 40 })).toBeGreaterThan(w({}) + 30);
  });
});
