/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Moteur d'interaction commun (audit outils) avec le vrai Skia (CanvasKit) :
// calque cible des outils de pixels (image importée, arrière-plan), gomme
// magique réelle (tolérance, contigu, lissage, opacité, fond transparent,
// annulation), pinceau par empreintes (flux, espacement, pression), types de
// dégradé, export PNG transparent.
import type * as SkiaModule from '@shopify/react-native-skia';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { AlphaType, ColorType, Skia } = require('@shopify/react-native-skia') as typeof SkiaModule;
const px = require('@/engine/pixels') as typeof import('@/engine/pixels');
const ops = require('@/engine/pixels/operations') as typeof import('@/engine/pixels/operations');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const renderer = require('@/engine/renderer') as typeof import('@/engine/renderer');
const history = require('@/engine/history') as typeof import('@/engine/history');
/* eslint-enable @typescript-eslint/no-require-imports */

type SkImage = SkiaModule.SkImage;
type Doc = import('@/engine/documents').GraphicDocument;

// Tableaux de couleurs des dégradés recopiés dans le contexte de CanvasKit (voir compositing.test.ts).
{
  const canvasKit = (globalThis as unknown as { CanvasKit: { Shader: { MakeLinearGradient: { constructor: FunctionConstructor } } } }).CanvasKit;
  const RealmArray = new canvasKit.Shader.MakeLinearGradient.constructor('return Array')() as ArrayConstructor;
  for (const name of ['MakeLinearGradient', 'MakeRadialGradient', 'MakeSweepGradient'] as const) {
    const factory = Skia.Shader as unknown as Record<string, (...args: unknown[]) => unknown>;
    const original = factory[name]!.bind(Skia.Shader);
    factory[name] = (...args: unknown[]) => {
      const copy = args.slice();
      const at = name === 'MakeSweepGradient' ? 2 : 2;
      copy[at] = RealmArray.from(args[at] as unknown[]);
      if (Array.isArray(args[at + 1])) copy[at + 1] = RealmArray.from(args[at + 1] as unknown[]);
      return original(...copy);
    };
  }
}

function memory() {
  const store = new Map<string, SkImage>();
  let n = 0;
  return {
    store,
    ctx: { images: store, sink: { save: (i: SkImage) => (store.set(`m://${++n}`, i), `m://${n}`) } },
    res: () => ({ fonts: null, images: store as ReadonlyMap<string, SkImage> }),
    /** Copie figée, comme dans l'application : ne voit pas les tuiles produites ensuite. */
    snapshot: () => ({ fonts: null, images: new Map(store) as ReadonlyMap<string, SkImage> }),
  };
}
const read = (image: SkImage, x: number, y: number) => Array.from(image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul }) as Uint8Array);
const render = (doc: Doc, m: ReturnType<typeof memory>) => renderer.renderDocumentToImage(doc, { resources: m.res() });

/** Image « importée » 100 × 60 : fond blanc, carré rouge (20..40), carré rouge foncé (60..80) séparé. */
function importedImage(m: ReturnType<typeof memory>, bg = '#FFFFFF') {
  const surface = Skia.Surface.Make(100, 60)!;
  const c = surface.getCanvas();
  c.clear(Skia.Color(bg));
  const red = Skia.Paint();
  red.setColor(Skia.Color('#FF0000'));
  c.drawRect(Skia.XYWHRect(20, 20, 20, 20), red);
  const dark = Skia.Paint();
  dark.setColor(Skia.Color('#E00000'));
  c.drawRect(Skia.XYWHRect(60, 20, 20, 20), dark);
  surface.flush();
  m.store.set('img://photo', surface.makeImageSnapshot());
  let doc = docs.createDocument({ width: 100, height: 60, background: 'transparent', name: 'Photo' }, { id: 'd', now: 1 });
  const asset = { uri: 'img://photo', width: 100, height: 60, originalUri: 'img://photo', originalWidth: 100, originalHeight: 60, fileName: 'photo.png' };
  doc = layers.addLayer(doc, { ...layers.createImageLayer(doc, asset, 'img'), x: 0, y: 0, width: 100, height: 60 });
  return doc;
}

const opts = { tolerance: 10, contiguous: true, sampleAll: false, antialias: true, opacity: 1 };

describe('calque cible des outils de pixels', () => {
  it('image importée : convertie en calque de pixels (même nom, même place) avant d’être modifiée', () => {
    const m = memory();
    const doc = importedImage(m);
    const t = ops.resolvePixelTarget(doc, 'img', m.res(), m.ctx, 'new');
    expect(t.change).toBe('image-rasterized');
    expect(t.doc.layers[0]).toMatchObject({ id: 'img', type: 'pixel', name: 'Image 1' });
    expect(read(render(t.doc, m), 30, 30)).toEqual([255, 0, 0, 255]);
  });

  it('sans calque actif : l’arrière-plan devient un calque, rendu identique', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 50, height: 50, background: 'white', name: 'Fond' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, { ...layers.createShapeLayer(doc, 'rectangle', 's', '#0000FF'), x: 10, y: 10, width: 10, height: 10 });
    const t = ops.resolvePixelTarget(doc, null, m.res(), m.ctx, 'bg');
    expect(t.change).toBe('background-converted');
    expect(t.doc.background).toBe('transparent');
    expect(t.doc.layers.map((l) => l.id)).toEqual(['bg', 's']);
    expect(read(render(t.doc, m), 2, 2)).toEqual([255, 255, 255, 255]);
    expect(read(render(t.doc, m), 15, 15)).toEqual([0, 0, 255, 255]);
  });

  it('texte ou forme : refus expliqué', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 50, height: 50, background: 'white', name: 'T' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, layers.createShapeLayer(doc, 'rectangle', 's', '#000000'));
    expect(() => ops.resolvePixelTarget(doc, 's', m.res(), m.ctx, 'x')).toThrow(/est une forme.*Pixellisez/);
  });
});

describe('gomme magique', () => {
  function erase(doc: Doc, m: ReturnType<typeof memory>, at: { x: number; y: number }, o: Partial<typeof opts> = {}) {
    // Mêmes ressources pour la conversion et la lecture : celles de l'application avant le geste.
    const resources = m.snapshot();
    const t = ops.resolvePixelTarget(doc, 'img', resources, m.ctx, 'x');
    return ops.magicErase(t.doc, t.id, at, { ...opts, ...o }, resources, m.ctx);
  }

  it('fond blanc : les pixels deviennent transparents, l’objet reste intact', () => {
    const m = memory();
    const out = erase(importedImage(m), m, { x: 5, y: 5 });
    const img = render(out.doc, m);
    expect(read(img, 5, 5)[3]).toBe(0);
    expect(read(img, 95, 55)[3]).toBe(0);
    expect(read(img, 30, 30)).toEqual([255, 0, 0, 255]);
    expect(read(img, 70, 30)).toEqual([224, 0, 0, 255]);
    expect(out.erasedRatio).toBeGreaterThan(0.8);
  });

  it('fond de couleur et couleurs proches : la tolérance change le résultat', () => {
    const m = memory();
    const doc = importedImage(m);
    // Tolérance faible : seul le rouge pur part ; tolérance élevée : le rouge foncé (écart 31) aussi.
    const low = erase(doc, m, { x: 30, y: 30 }, { tolerance: 10, contiguous: false });
    expect(read(render(low.doc, m), 30, 30)[3]).toBe(0);
    expect(read(render(low.doc, m), 70, 30)[3]).toBe(255);
    const high = erase(doc, m, { x: 30, y: 30 }, { tolerance: 40, contiguous: false });
    expect(read(render(high.doc, m), 70, 30)[3]).toBe(0);
    expect(read(render(high.doc, m), 5, 5)[3]).toBe(255); // le blanc reste
  });

  it('contigu : seule la zone reliée ; non contigu : toutes les zones de cette couleur', () => {
    const m = memory();
    // Deux carrés bleus séparés sur fond vert.
    const surface = Skia.Surface.Make(100, 60)!;
    const c = surface.getCanvas();
    c.clear(Skia.Color('#00AA00'));
    const blue = Skia.Paint();
    blue.setColor(Skia.Color('#0000FF'));
    c.drawRect(Skia.XYWHRect(10, 10, 20, 20), blue);
    c.drawRect(Skia.XYWHRect(60, 10, 20, 20), blue);
    surface.flush();
    m.store.set('img://photo', surface.makeImageSnapshot());
    let doc = docs.createDocument({ width: 100, height: 60, background: 'transparent', name: 'P' }, { id: 'd', now: 1 });
    const asset = { uri: 'img://photo', width: 100, height: 60, originalUri: 'img://photo', originalWidth: 100, originalHeight: 60, fileName: null };
    doc = layers.addLayer(doc, { ...layers.createImageLayer(doc, asset, 'img'), x: 0, y: 0, width: 100, height: 60 });
    const contiguous = erase(doc, m, { x: 20, y: 20 }, { contiguous: true });
    expect(read(render(contiguous.doc, m), 20, 20)[3]).toBe(0);
    expect(read(render(contiguous.doc, m), 70, 20)[3]).toBe(255);
    const everywhere = erase(doc, m, { x: 20, y: 20 }, { contiguous: false });
    expect(read(render(everywhere.doc, m), 70, 20)[3]).toBe(0);
    expect(read(render(everywhere.doc, m), 50, 50)).toEqual([0, 170, 0, 255]);
  });

  it('opacité partielle ; fond déjà transparent : rien à effacer', () => {
    const m = memory();
    const half = erase(importedImage(m), m, { x: 5, y: 5 }, { opacity: 0.5 });
    const a = read(render(half.doc, m), 5, 5)[3] as number;
    expect(a).toBeGreaterThan(120);
    expect(a).toBeLessThan(135);
    const once = erase(importedImage(m), m, { x: 5, y: 5 });
    const again = ops.magicErase(once.doc, 'img', { x: 5, y: 5 }, opts, m.res(), m.ctx);
    expect(again.erasedRatio).toBe(0);
  });

  it('annuler restaure les pixels, rétablir refait l’effacement ; l’export PNG garde la transparence', () => {
    const m = memory();
    const doc = importedImage(m);
    let h = history.createHistory(doc, 'Ouvrir');
    const out = erase(doc, m, { x: 5, y: 5 });
    h = history.record(h, 'Gomme magique', out.doc);
    const undone = history.undo(h);
    expect(read(render(history.currentState(undone).doc, m), 5, 5)).toEqual([255, 255, 255, 255]);
    const redone = history.redo(undone);
    expect(read(render(history.currentState(redone).doc, m), 5, 5)[3]).toBe(0);
    const png = renderer.exportDocument(history.currentState(redone).doc, { ...renderer.DEFAULT_EXPORT, format: 'png' }, m.res());
    const decoded = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(png.bytes))!;
    expect(read(decoded, 5, 5)[3]).toBe(0);
    expect(read(decoded, 30, 30)).toEqual([255, 0, 0, 255]);
  });
});

describe('pinceau par empreintes', () => {
  const blank = () => {
    const m = memory();
    let doc = docs.createDocument({ width: 200, height: 60, background: 'transparent', name: 'B' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, layers.createPixelLayer(doc, 'p'));
    return { m, doc };
  };
  const alphaAt = (doc: Doc, m: ReturnType<typeof memory>, x: number, y: number) => read(render(doc, m), x, y)[3] as number;
  const stroke = [{ x: 20, y: 30 }, { x: 180, y: 30 }];

  it('flux : peu de peinture par empreinte, cumulée jusqu’à l’opacité', () => {
    const { m, doc } = blank();
    const full = ops.paintStroke(doc, 'p', stroke, { color: '#000000', size: 20, hardness: 1, opacity: 1, flow: 1 }, false, m.ctx);
    const light = ops.paintStroke(doc, 'p', stroke, { color: '#000000', size: 20, hardness: 1, opacity: 1, flow: 0.05, spacing: 50 }, false, m.ctx);
    expect(alphaAt(full, m, 100, 30)).toBe(255);
    expect(alphaAt(light, m, 100, 30)).toBeLessThan(40);
    const capped = ops.paintStroke(doc, 'p', stroke, { color: '#000000', size: 20, hardness: 1, opacity: 0.5, flow: 1 }, false, m.ctx);
    expect(Math.abs(alphaAt(capped, m, 100, 30) - 128)).toBeLessThanOrEqual(3);
  });

  it('espacement large : empreintes séparées ; pression : diamètre réduit ; dureté : bord adouci', () => {
    const { m, doc } = blank();
    const spaced = ops.paintStroke(doc, 'p', stroke, { color: '#000000', size: 10, hardness: 1, opacity: 1, spacing: 200 }, false, m.ctx);
    expect(alphaAt(spaced, m, 20, 30)).toBe(255);
    expect(alphaAt(spaced, m, 30, 30)).toBe(0); // entre deux empreintes (pas de 20 px)
    const light = ops.paintStroke(doc, 'p', stroke.map((pt) => ({ ...pt, p: 0.2 })), { color: '#000000', size: 40, hardness: 1, opacity: 1 }, false, m.ctx);
    expect(alphaAt(light, m, 100, 30)).toBe(255);
    expect(alphaAt(light, m, 100, 42)).toBe(0); // rayon 4 px au lieu de 20
    const soft = ops.paintStroke(doc, 'p', [{ x: 100, y: 30 }], { color: '#000000', size: 40, hardness: 0, opacity: 1 }, false, m.ctx);
    const mid = alphaAt(soft, m, 110, 30);
    expect(mid).toBeGreaterThan(80);
    expect(mid).toBeLessThan(200);
  });

  it('gomme avec flux : efface partiellement', () => {
    const { m, doc } = blank();
    const painted = ops.paintStroke(doc, 'p', stroke, { color: '#000000', size: 30, hardness: 1, opacity: 1 }, false, m.ctx);
    const erased = ops.paintStroke(painted, 'p', [{ x: 100, y: 30 }], { color: '#000000', size: 20, hardness: 1, opacity: 1, flow: 0.5 }, true, m.ctx);
    const a = alphaAt(erased, m, 100, 30);
    expect(a).toBeGreaterThan(110);
    expect(a).toBeLessThan(140);
  });
});

describe('dégradés de l’outil', () => {
  it('linéaire, radial, angulaire, réfléchi, losange ; inversion et transparence', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 100, height: 100, background: 'transparent', name: 'G' }, { id: 'd', now: 1 });
    doc = layers.addLayer(doc, layers.createPixelLayer(doc, 'p'));
    const g = (kind: Parameters<typeof ops.gradientStroke>[5], o = {}) =>
      render(ops.gradientStroke(doc, 'p', { x: 50, y: 50 }, { x: 90, y: 50 }, ['#000000', '#FFFFFF'], kind, m.ctx, o), m);
    expect(read(g('linear'), 50, 50)[0]).toBeLessThan(10);
    expect(read(g('linear'), 95, 50)[0]).toBeGreaterThan(245);
    expect(read(g('radial'), 50, 10)[0]).toBeGreaterThan(245); // à 40 px du centre
    const reflected = g('reflected');
    expect(read(reflected, 10, 50)[0]).toBeGreaterThan(245); // symétrique à gauche
    expect(read(reflected, 50, 50)[0]).toBeLessThan(10);
    expect(read(g('linear', { reverse: true }), 50, 50)[0]).toBeGreaterThan(245);
    expect(read(g('linear', { toTransparent: true }), 95, 50)[3]).toBeLessThan(10);
    const angle = g('angle');
    expect(read(angle, 70, 50)[0]).not.toBe(read(angle, 50, 70)[0]);
    const diamond = g('diamond');
    expect(Math.abs((read(diamond, 70, 50)[0] as number) - (read(diamond, 50, 70)[0] as number))).toBeLessThanOrEqual(3);
  });
});

describe('calque visible sous le doigt', () => {
  it('photo au-dessus de l’arrière-plan : la photo dans son cadre, l’arrière-plan ailleurs, un trait au-dessus', () => {
    const m = memory();
    let doc = docs.createDocument({ width: 200, height: 200, background: 'white', name: 'Pile' }, { id: 'd', now: 1 });
    doc = ops.backgroundToLayer(doc, 'bg', m.ctx).doc;
    m.store.set('img://p', Skia.Surface.Make(100, 100)!.makeImageSnapshot());
    const asset = { uri: 'img://p', width: 100, height: 100, originalUri: 'img://p', originalWidth: 100, originalHeight: 100, fileName: null };
    doc = layers.addLayer(doc, { ...layers.createImageLayer(doc, asset, 'img'), x: 50, y: 50, width: 100, height: 100 });
    doc = layers.addLayer(doc, layers.createPixelLayer(doc, 'trait'));
    doc = ops.paintStroke(doc, 'trait', [{ x: 60, y: 100 }, { x: 140, y: 100 }], { color: '#000000', size: 10, hardness: 1, opacity: 1 }, false, m.ctx);
    expect(ops.editableLayerAt(doc, { x: 100, y: 100 }, m.store)).toBe('trait');
    expect(ops.editableLayerAt(doc, { x: 100, y: 70 }, m.store)).toBe('img');
    expect(ops.editableLayerAt(doc, { x: 10, y: 10 }, m.store)).toBe('bg');
    // Calque masqué : ignoré.
    expect(ops.editableLayerAt({ ...doc, layers: doc.layers.map((l) => (l.id === 'img' ? { ...l, visible: false } : l)) }, { x: 100, y: 70 }, m.store)).toBe('bg');
    // Fond transparent, rien sous le doigt.
    const empty = docs.createDocument({ width: 50, height: 50, background: 'transparent', name: 'Vide' }, { id: 'e', now: 1 });
    expect(ops.editableLayerAt(empty, { x: 5, y: 5 }, m.store)).toBeNull();
  });
});
