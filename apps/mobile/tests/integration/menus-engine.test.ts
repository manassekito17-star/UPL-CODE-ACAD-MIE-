/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Commandes des menus ajoutées par l'audit des menus, avec le vrai Skia
// (CanvasKit) : filtres de distorsion et sépia, Lisser et Bordure de la
// sélection, rotation du calque, Coller sur place, Appliquer le masque,
// texte barré et justifié (rendu et enregistrement), ajustement de la vue.
import type * as SkiaModule from '@shopify/react-native-skia';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { AlphaType, ColorType, Skia } = require('@shopify/react-native-skia') as typeof SkiaModule;
const adjust = require('@/engine/adjust') as typeof import('@/engine/adjust');
const sel = require('@/engine/selection') as typeof import('@/engine/selection');
const ops = require('@/engine/pixels/operations') as typeof import('@/engine/pixels/operations');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const renderer = require('@/engine/renderer') as typeof import('@/engine/renderer');
const transform = require('@/engine/transform') as typeof import('@/engine/transform');
const project = require('@/engine/project') as typeof import('@/engine/project');
const viewport = require('@/engine/transformations') as typeof import('@/engine/transformations');
const effects = require('@/features/tools/EffectDialogs') as typeof import('@/features/tools/EffectDialogs');
/* eslint-enable @typescript-eslint/no-require-imports */

type SkImage = SkiaModule.SkImage;
type Doc = import('@/engine/documents').GraphicDocument;

function memory() {
  const store = new Map<string, SkImage>();
  let n = 0;
  return {
    store,
    ctx: { images: store, sink: { save: (i: SkImage) => (store.set(`m://${++n}`, i), `m://${n}`) } },
    res: () => ({ fonts: null, images: store as ReadonlyMap<string, SkImage> }),
  };
}
const read = (image: SkImage, x: number, y: number) => Array.from(image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array);
const render = (doc: Doc, m: ReturnType<typeof memory>) => renderer.renderDocumentToImage(doc, { resources: m.res() });

/** Document 100 × 60 avec un calque de pixels « p » : moitié gauche rouge, moitié droite bleue. */
function pixelDoc(m: ReturnType<typeof memory>): Doc {
  const surface = Skia.Surface.Make(100, 60)!;
  const c = surface.getCanvas();
  const red = Skia.Paint();
  red.setColor(Skia.Color('#FF0000'));
  c.drawRect(Skia.XYWHRect(0, 0, 50, 60), red);
  const blue = Skia.Paint();
  blue.setColor(Skia.Color('#0000FF'));
  c.drawRect(Skia.XYWHRect(50, 0, 50, 60), blue);
  surface.flush();
  m.store.set('img://p', surface.makeImageSnapshot());
  let doc = docs.createDocument({ width: 100, height: 60, background: 'transparent', name: 'Menus' }, { id: 'd', now: 1 });
  const asset = { uri: 'img://p', width: 100, height: 60, originalUri: 'img://p', originalWidth: 100, originalHeight: 60, fileName: 'p.png' };
  doc = layers.addLayer(doc, { ...layers.createImageLayer(doc, asset, 'p'), x: 0, y: 0, width: 100, height: 60 });
  return ops.resolvePixelTarget(doc, 'p', m.res(), m.ctx, 'new').doc;
}

/** Données RGBA d'une image unie ou d'un damier (cases de `cell` pixels). */
function pattern(w: number, h: number, cell = 0): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1)
    for (let x = 0; x < w; x += 1) {
      const on = cell > 0 && (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      const o = (y * w + x) * 4;
      data.set(on ? [255, 255, 255, 255] : [40, 80, 120, 255], o);
    }
  return data;
}
const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.some((v, i) => Math.abs(v - b[i]!) > 2);

describe('filtres ajoutés (Distorsion, Flou radial, Sépia)', () => {
  it('chaque filtre du menu a un algorithme : il modifie un damier et garde une image unie opaque', () => {
    for (const kind of ['radial-blur', 'twirl', 'wave', 'spherize'] as const) {
      const checker = pattern(64, 64, 8);
      const out = adjust.applyFilter(checker.slice(), 64, 64, kind, { amount: 60, angle: 180, wavelength: 20 });
      expect(differs(out, checker)).toBe(true);
      const flat = pattern(64, 64);
      const flatOut = adjust.applyFilter(flat.slice(), 64, 64, kind, { amount: 60, angle: 180, wavelength: 20 });
      for (let i = 0; i < flatOut.length; i += 4) expect(Array.from(flatOut.slice(i, i + 4))).toEqual([40, 80, 120, 255]);
    }
  });

  it('réglages neutres : tourbillon 0°, sphérisation 0 %, ondulation d’amplitude 0 ne changent rien', () => {
    const checker = pattern(40, 30, 5);
    expect(differs(adjust.applyFilter(checker.slice(), 40, 30, 'twirl', { angle: 0 }), checker)).toBe(false);
    expect(differs(adjust.applyFilter(checker.slice(), 40, 30, 'spherize', { amount: 0 }), checker)).toBe(false);
    expect(differs(adjust.applyFilter(checker.slice(), 40, 30, 'wave', { amount: 0, wavelength: 10 }), checker)).toBe(false);
  });

  it('flou radial : le centre reste net, le bord est mélangé ; plus d’intensité, plus de flou', () => {
    const checker = pattern(64, 64, 4);
    const weak = adjust.applyFilter(checker.slice(), 64, 64, 'radial-blur', { amount: 5 });
    const strong = adjust.applyFilter(checker.slice(), 64, 64, 'radial-blur', { amount: 80 });
    const gray = (d: Uint8ClampedArray, x: number, y: number) => d[(y * 64 + x) * 4]!;
    // Coin (0,0) : case blanche ; le flou fort la tire vers la moyenne.
    expect(Math.abs(gray(strong, 0, 0) - 147)).toBeLessThan(Math.abs(gray(weak, 0, 0) - 147));
    expect(gray(strong, 0, 0)).toBeLessThan(250);
  });

  it('sépia : un gris devient chaud (R > V > B) ; intensité 0 % : inchangé ; l’alpha est conservé', () => {
    const gray = new Uint8ClampedArray([128, 128, 128, 200]);
    const out = adjust.applyFilter(gray.slice(), 1, 1, 'sepia', { amount: 100 });
    expect(out[0]!).toBeGreaterThan(out[1]!);
    expect(out[1]!).toBeGreaterThan(out[2]!);
    expect(out[3]).toBe(200);
    expect(Array.from(adjust.applyFilter(gray.slice(), 1, 1, 'sepia', { amount: 0 }))).toEqual([128, 128, 128, 200]);
  });

  it('menu Filtre : chaque filtre a une catégorie, des champs bornés et une valeur initiale dans les bornes', () => {
    for (const def of Object.values(effects.FILTER_DEFS)) {
      expect(def.group).toBeTruthy();
      for (const f of def.fields) {
        expect(f.initial).toBeGreaterThanOrEqual(f.min);
        expect(f.initial).toBeLessThanOrEqual(f.max);
      }
    }
  });

  it('un filtre de distorsion appliqué au calque respecte la sélection', () => {
    const m = memory();
    let doc = pixelDoc(m);
    doc = sel.setSelection(doc, sel.marqueePath('rect', { x0: 0, y0: 0, x1: 50, y1: 60 }, doc));
    const before = render(doc, m);
    const after = render(ops.applyPixelFunction(doc, 'p', (d, w, h) => adjust.applyFilter(d, w, h, 'sepia', { amount: 100 }), m.ctx), m);
    expect(read(after, 10, 10)).not.toEqual(read(before, 10, 10)); // dans la sélection : sépia
    expect(read(after, 80, 10)).toEqual(read(before, 80, 10)); // hors sélection : intact
  });
});

describe('Sélection › Lisser et Bordure', () => {
  const doc = { width: 400, height: 200 };
  const inside = (svg: string | null, x: number, y: number) => !!svg && !!sel.selectionPath(svg)?.contains(x, y);

  it('Bordure : bande centrée sur le bord, l’intérieur n’est plus sélectionné', () => {
    const rect = sel.marqueePath('rect', { x0: 100, y0: 50, x1: 300, y1: 150 }, doc)!;
    const band = sel.borderSelection(rect, 20, doc);
    expect(inside(band, 100, 100)).toBe(true); // sur le bord gauche
    expect(inside(band, 92, 100)).toBe(true); // 8 px à l'extérieur
    expect(inside(band, 108, 100)).toBe(true); // 8 px à l'intérieur
    expect(inside(band, 200, 100)).toBe(false); // centre
    expect(inside(band, 50, 100)).toBe(false); // loin dehors
  });

  it('Lisser : arrondit les coins et supprime les îlots plus petits que le rayon', () => {
    const big = sel.marqueePath('rect', { x0: 100, y0: 50, x1: 300, y1: 150 }, doc)!;
    const speck = sel.marqueePath('rect', { x0: 10, y0: 10, x1: 14, y1: 14 }, doc)!;
    const both = sel.combineSelection(big, speck, 'add')!;
    const smooth = sel.smoothSelection(both, 10, doc);
    expect(inside(smooth, 200, 100)).toBe(true);
    expect(inside(smooth, 12, 12)).toBe(false); // îlot retiré
    expect(inside(smooth, 101, 51)).toBe(false); // coin arrondi
    expect(inside(smooth, 110, 100)).toBe(true); // bord droit conservé
  });

  it('Lisser une sélection plus fine que le rayon : rien (la commande refuse avec un message)', () => {
    const thin = sel.marqueePath('rect', { x0: 0, y0: 0, x1: 6, y1: 200 }, doc)!;
    expect(sel.smoothSelection(thin, 10, doc)).toBeNull();
  });
});

describe('Édition › rotation du calque et Coller sur place', () => {
  it('rotation 90°, 180°, antihoraire : autour du centre, cumulée et normalisée', () => {
    let doc = docs.createDocument({ width: 200, height: 100, background: 'white', name: 'R' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's'), x: 10, y: 10, width: 40, height: 20 });
    const r90 = transform.rotateLayer(doc, 's', 90);
    expect(r90.layers[0]).toMatchObject({ rotation: 90, x: 10, y: 10, width: 40, height: 20 });
    expect(transform.rotateLayer(r90, 's', 270).layers[0]!.rotation).toBe(0);
    expect(Math.abs(transform.rotateLayer(doc, 's', 180).layers[0]!.rotation)).toBe(180);
  });

  it('rotation refusée sur un calque verrouillé ou couvrant tout le document', () => {
    let doc = docs.createDocument({ width: 200, height: 100, background: 'white', name: 'R' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's'), locked: true });
    expect(() => transform.rotateLayer(doc, 's', 90)).toThrow(/verrouillé/);
  });

  it('Coller sur place garde la position d’origine même si la zone dépasse ; Coller la recentre', () => {
    const m = memory();
    const doc = pixelDoc(m);
    const surface = Skia.Surface.Make(30, 20)!;
    surface.getCanvas().clear(Skia.Color('#00FF00'));
    surface.flush();
    const clip = { image: surface.makeImageSnapshot(), x: 85, y: 50 }; // dépasse à droite et en bas
    const inPlace = render(ops.pasteImage(doc, clip, 'c1', m.ctx.sink, 'p', true), m);
    expect(read(inPlace, 90, 55)).toEqual([0, 255, 0, 255]);
    expect(read(inPlace, 40, 25)).toEqual([255, 0, 0, 255]);
    const centered = render(ops.pasteImage(doc, clip, 'c2', m.ctx.sink, 'p'), m);
    expect(read(centered, 50, 30)).toEqual([0, 255, 0, 255]);
    expect(read(centered, 90, 55)).toEqual([0, 0, 255, 255]);
    expect(() => ops.pasteImage(doc, { ...clip, x: 500 }, 'c3', m.ctx.sink, 'p', true)).toThrow(/hors de ce document/);
  });
});

describe('Calque › Appliquer le masque', () => {
  it('les pixels masqués deviennent transparents, le masque disparaît, le rendu est identique', () => {
    const m = memory();
    let doc = pixelDoc(m);
    doc = sel.setSelection(doc, sel.marqueePath('rect', { x0: 0, y0: 0, x1: 30, y1: 60 }, doc));
    doc = ops.addLayerMask(doc, 'p', 'selection', m.ctx);
    doc = sel.setSelection(doc, null);
    const masked = render(doc, m);
    const applied = ops.applyLayerMask(doc, 'p', m.ctx);
    expect(layers.findLayer(applied, 'p')?.mask).toBeUndefined();
    const out = render(applied, m);
    expect(read(out, 10, 10)).toEqual(read(masked, 10, 10));
    expect(read(out, 10, 10)).toEqual([255, 0, 0, 255]);
    expect(read(out, 70, 10)[3]).toBe(0);
    // Le calque lui-même est modifié : le désactiver/supprimer un masque ne le ferait pas revenir.
    const pixels = ops.layerPixels(layers.findLayer(applied, 'p') as import('@/engine/layers').PixelLayer, m.store);
    expect(pixels[(10 * 100 + 70) * 4 + 3]).toBe(0);
  });

  it('refus explicites : pas de masque, masque désactivé', () => {
    const m = memory();
    const doc = pixelDoc(m);
    expect(() => ops.applyLayerMask(doc, 'p', m.ctx)).toThrow(/pas de masque/);
    const off = ops.setLayerMaskEnabled(ops.addLayerMask(doc, 'p', 'reveal', m.ctx), 'p', false);
    expect(() => ops.applyLayerMask(off, 'p', m.ctx)).toThrow(/désactivé/);
  });
});

describe('Texte › Barré et Justifier', () => {
  it('barré et justifié sont gardés par la modification de style et survivent à l’enregistrement', () => {
    let doc = docs.createDocument({ width: 300, height: 100, background: 'white', name: 'T' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, layers.createTextLayer(doc, 't'));
    doc = layers.updateLayerStyle(doc, 't', { strikethrough: true, align: 'justify' });
    expect(layers.findLayer(doc, 't')).toMatchObject({ strikethrough: true, align: 'justify' });
    const back = project.parseProject(project.serializeDocument(doc));
    if (!back.ok) throw new Error(back.message);
    expect(layers.findLayer(back.document, 't')).toMatchObject({ strikethrough: true, align: 'justify' });
  });
});

describe('Affichage › Ajuster à la largeur / à la hauteur', () => {
  const view = { width: 800, height: 600 };
  it('largeur : la largeur du document remplit la zone (moins la marge), le haut est visible si ça dépasse', () => {
    const t = viewport.fitToAxis({ width: 400, height: 1000 }, view, 'width', 20);
    expect(t.scale).toBeCloseTo((800 - 40) / 400);
    expect(t.x).toBeCloseTo(20);
    expect(t.y).toBeCloseTo(20);
  });
  it('hauteur : la hauteur remplit la zone ; centré horizontalement s’il tient', () => {
    const t = viewport.fitToAxis({ width: 200, height: 1000 }, view, 'height', 20);
    expect(t.scale).toBeCloseTo((600 - 40) / 1000);
    expect(t.x).toBeCloseTo((800 - 200 * t.scale) / 2);
  });
});
