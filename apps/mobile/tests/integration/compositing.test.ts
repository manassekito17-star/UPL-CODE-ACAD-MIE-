/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Compositeur (phase 2) exécuté avec le vrai Skia (CanvasKit, le même moteur
// C++ que sur Android et iOS) : modes de fusion, fond, groupes, couleur unie,
// dégradés, réglages non destructifs, tuiles de pixels. On vérifie les pixels.
import type * as SkiaModule from '@shopify/react-native-skia';

import type { Layer } from '@/engine/layers';
import type { DrawableDocument, RenderResources } from '@/engine/renderer';

jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const { Skia, AlphaType, ColorType } = require('@shopify/react-native-skia') as typeof SkiaModule;
const renderer = require('@/engine/renderer') as typeof import('@/engine/renderer');
const layers = require('@/engine/layers') as typeof import('@/engine/layers');
/* eslint-enable @typescript-eslint/no-require-imports */

type Image = ReturnType<typeof renderer.renderDocumentToImage>;

// Jest exécute les tests dans un contexte JavaScript distinct de celui de
// CanvasKit : son contrôle « instanceof Array » refuse alors les tableaux de
// couleurs des dégradés (dans l'application, un seul contexte : pas de
// problème). On recopie ce tableau dans le contexte de CanvasKit ; le calcul
// des dégradés reste celui de Skia.
const canvasKit = (globalThis as unknown as { CanvasKit: { Shader: { MakeLinearGradient: { constructor: FunctionConstructor } } } }).CanvasKit;
const RealmArray = new canvasKit.Shader.MakeLinearGradient.constructor('return Array')() as ArrayConstructor;
for (const name of ['MakeLinearGradient', 'MakeRadialGradient', 'MakeSweepGradient'] as const) {
  const factory = Skia.Shader as unknown as Record<string, (...args: unknown[]) => unknown>;
  const original = factory[name]!.bind(Skia.Shader);
  const colorsAt = 2; // couleurs : 3e argument des trois fabriques
  factory[name] = (...args: unknown[]) => {
    const copy = args.slice();
    copy[colorsAt] = RealmArray.from(args[colorsAt] as unknown[]);
    return original(...copy);
  };
}

function pixelAt(image: Image, x: number, y: number): number[] {
  const pixels = image.readPixels(x, y, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!pixels) throw new Error('lecture des pixels impossible');
  return Array.from(pixels);
}

const W = 40;
const H = 20;
const info = { width: W, height: H, layers: [] as Layer[], background: 'white' as const };

function render(stack: Layer[], background: DrawableDocument['background'] = 'white', resources?: RenderResources): Image {
  return renderer.renderDocumentToImage({ width: W, height: H, background, layers: stack }, { resources });
}

/** Tolérance d'arrondi des calculs en 8 bits. */
function expectNear(actual: number[], expected: number[], tolerance = 3): void {
  actual.forEach((v, i) => expect(Math.abs(v - (expected[i] as number))).toBeLessThanOrEqual(tolerance));
}

const rect = (id: string, fill: string, over: Partial<Layer> = {}): Layer =>
  ({ ...layers.createShapeLayer(info, 'rectangle', id, fill), x: 0, y: 0, width: W, height: H, ...over }) as Layer;

describe('modes de fusion', () => {
  // Fond gris moyen (128) puis un rectangle couleur au-dessus.
  // (Sur un gris moyen, Superposition et Lumière crue rendent la même couleur que Normal : test sur un fond coloré plus bas.)
  const base = rect('base', '#808080');
  const top = (mode: import('@/engine/layers').BlendMode, color = '#FF8040') => rect('top', color, { blendMode: mode } as Partial<Layer>);

  it.each([
    ['normal', [255, 128, 64]],
    ['multiply', [128, 64, 32]],
    ['screen', [255, 192, 160]],
    ['darken', [128, 128, 64]],
    ['lighten', [255, 128, 128]],
    ['difference', [127, 0, 64]],
    ['plus', [255, 255, 192]],
  ] as const)('%s : calcul attendu sur un gris moyen', (mode, rgb) => {
    expectNear(pixelAt(render([base, top(mode)]), 10, 10), [...rgb, 255]);
  });

  it('superposition, lumière tamisée, exclusion, luminosité : rendus et différents du mode normal', () => {
    const colored = rect('base', '#3080C0');
    const normal = pixelAt(render([colored, top('normal')]), 10, 10);
    for (const mode of ['overlay', 'soft-light', 'hard-light', 'exclusion', 'color-dodge', 'color-burn', 'hue', 'saturation', 'color', 'luminosity'] as const) {
      const px = pixelAt(render([colored, top(mode)]), 10, 10);
      expect(px[3]).toBe(255);
      expect(px.slice(0, 3)).not.toEqual(normal.slice(0, 3));
    }
  });

  it('le fond (opacité du contenu) se multiplie à l’opacité', () => {
    const half = rect('h', '#000000', { opacity: 0.5, fillOpacity: 0.5 } as Partial<Layer>);
    expectNear(pixelAt(render([half]), 5, 5), [191, 191, 191, 255]); // 25 % de noir sur blanc
  });
});

describe('groupes', () => {
  it('un groupe masqué cache son contenu ; l’opacité du groupe s’applique à l’ensemble', () => {
    const g = { ...layers.createGroupLayer(info, 'g'), blendMode: 'normal' } as Layer;
    const child = rect('c', '#000000', { parentId: 'g' } as Partial<Layer>);
    expectNear(pixelAt(render([g, child]), 5, 5), [0, 0, 0, 255]);
    expectNear(pixelAt(render([{ ...g, visible: false }, child]), 5, 5), [255, 255, 255, 255]);
    expectNear(pixelAt(render([{ ...g, opacity: 0.5 }, child]), 5, 5), [128, 128, 128, 255], 2);
  });

  it('isolé (Normal) : le mode d’un calque du groupe ne voit pas ce qui est sous le groupe ; Transfert : il le voit', () => {
    const below = rect('below', '#808080');
    const child = rect('c', '#808080', { parentId: 'g', blendMode: 'multiply' } as Partial<Layer>);
    const isolated = { ...layers.createGroupLayer(info, 'g'), blendMode: 'normal' } as Layer;
    const through = layers.createGroupLayer(info, 'g');
    // Isolé : le produit est calculé dans le groupe vide → gris 128 posé sur le gris.
    expectNear(pixelAt(render([below, isolated, child]), 5, 5), [128, 128, 128, 255]);
    // Transfert : produit avec le gris dessous → 64.
    expectNear(pixelAt(render([below, through, child]), 5, 5), [64, 64, 64, 255]);
  });
});

describe('couleur unie et dégradés', () => {
  it('couleur unie sur tout le document, avec son opacité', () => {
    const fill = layers.createFillLayer(info, 'f', '#3366CC');
    expectNear(pixelAt(render([fill]), 1, 1), [0x33, 0x66, 0xcc, 255]);
    expectNear(pixelAt(render([{ ...fill, opacity: 0.5 }], 'black'), 30, 15), [0x1a, 0x33, 0x66, 255], 2);
  });

  const gradient = (over: Partial<import('@/engine/layers').GradientDef>) =>
    layers.createGradientLayer(info, 'd', { ...layers.defaultGradient('#000000', '#FFFFFF'), ...over });

  it('linéaire de gauche à droite ; inversé ; à 90° de bas en haut', () => {
    const lin = render([gradient({})]);
    expect((pixelAt(lin, 1, 10)[0] as number) < 40).toBe(true);
    expect((pixelAt(lin, 38, 10)[0] as number) > 215).toBe(true);
    const rev = render([gradient({ reverse: true })]);
    expect((pixelAt(rev, 1, 10)[0] as number) > 215).toBe(true);
    const up = render([gradient({ angle: 90 })]);
    expect((pixelAt(up, 20, 19)[0] as number) < (pixelAt(up, 20, 0)[0] as number)).toBe(true);
  });

  it('radial, réfléchi, angulaire, losange : sombre au centre (ou au départ), clair au bord', () => {
    for (const kind of ['radial', 'reflected', 'diamond'] as const) {
      const img = render([gradient({ kind })]);
      expect((pixelAt(img, 20, 10)[0] as number) < (pixelAt(img, 0, 0)[0] as number)).toBe(true);
    }
    const angle = render([gradient({ kind: 'angle' })]);
    expect(pixelAt(angle, 30, 5)).not.toEqual(pixelAt(angle, 30, 15));
  });

  it('opacité des points de couleur', () => {
    const img = render([gradient({ stops: [{ offset: 0, color: '#000000', opacity: 0 }, { offset: 1, color: '#000000', opacity: 0 }] })]);
    expectNear(pixelAt(img, 20, 10), [255, 255, 255, 255]);
  });
});

describe('calques de réglage (non destructifs)', () => {
  const grey = rect('base', '#808080');
  const adj = (a: import('@/engine/layers').Adjustment) => ({ ...layers.createAdjustmentLayer(info, 'a', a.kind), adjustment: a }) as Layer;

  it('luminosité et contraste', () => {
    expectNear(pixelAt(render([grey, adj({ kind: 'brightness-contrast', brightness: 51, contrast: 0 })]), 5, 5), [179, 179, 179, 255]);
    const contrast = pixelAt(render([rect('b', '#C0C0C0'), adj({ kind: 'brightness-contrast', brightness: 0, contrast: 100 })]), 5, 5);
    expectNear(contrast, [255, 255, 255, 255], 2);
  });

  it('noir et blanc, négatif, teinte/saturation, exposition', () => {
    const red = rect('r', '#FF0000');
    const bw = pixelAt(render([red, adj({ kind: 'black-white' })]), 5, 5);
    expect(bw[0]).toBe(bw[1]);
    expect(bw[1]).toBe(bw[2]);
    expectNear(pixelAt(render([red, adj({ kind: 'invert' })]), 5, 5), [0, 255, 255, 255]);
    const desat = pixelAt(render([red, adj({ kind: 'hue-saturation', hue: 0, saturation: -100, lightness: 0 })]), 5, 5);
    expect(desat[0]).toBe(desat[2]);
    const hue = pixelAt(render([red, adj({ kind: 'hue-saturation', hue: 120, saturation: 0, lightness: 0 })]), 5, 5);
    expect((hue[1] as number) > (hue[0] as number)).toBe(true); // le rouge tourne vers le vert
    const brighter = pixelAt(render([grey, adj({ kind: 'exposure', exposure: 1, offset: 0 })]), 5, 5);
    expect((brighter[0] as number) > 160).toBe(true);
  });

  it('n’agit que sur ce qui est dessous, se désactive en le masquant, se dose par l’opacité', () => {
    const a = adj({ kind: 'invert' });
    const aboveAdj = rect('top', '#00FF00', { x: 20, width: 20 } as Partial<Layer>);
    const img = render([grey, a, aboveAdj]);
    expectNear(pixelAt(img, 5, 5), [127, 127, 127, 255], 2); // gris inversé
    expectNear(pixelAt(img, 30, 5), [0, 255, 0, 255]); // calque au-dessus intact
    expectNear(pixelAt(render([grey, { ...a, visible: false }]), 5, 5), [128, 128, 128, 255]);
    const red = rect('r', '#FF0000');
    expectNear(pixelAt(render([red, { ...adj({ kind: 'invert' }), opacity: 0.5 }]), 5, 5), [128, 128, 128, 255], 2);
  });

  it('dans un groupe isolé, n’agit que sur le contenu du groupe', () => {
    const group = { ...layers.createGroupLayer(info, 'g'), blendMode: 'normal' } as Layer;
    const outside = rect('o', '#FF0000');
    const inside = rect('i', '#0000FF', { parentId: 'g', x: 20, width: 20 } as Partial<Layer>);
    const a = { ...adj({ kind: 'invert' }), parentId: 'g' } as Layer;
    const img = render([outside, group, inside, a]);
    expectNear(pixelAt(img, 30, 5), [255, 255, 0, 255]); // bleu inversé
    // Dans le groupe, la zone vide (transparente) inversée reste transparente : le rouge dessous reste rouge.
    expectNear(pixelAt(img, 5, 5), [255, 0, 0, 255]);
  });

  it('les pixels d’origine ne changent pas : le document ne contient que les paramètres', () => {
    const a = adj({ kind: 'invert' });
    expect(a).toMatchObject({ type: 'adjustment', adjustment: { kind: 'invert' } });
    expectNear(pixelAt(render([grey]), 5, 5), [128, 128, 128, 255]);
  });
});

describe('calques de pixels', () => {
  it('chaque tuile est placée à sa position ; une tuile absente est transparente', () => {
    const surface = Skia.Surface.Make(256, 256);
    if (!surface) throw new Error('surface');
    surface.getCanvas().clear(Skia.Color('#FF0000'));
    const tile = surface.makeImageSnapshot();
    const big = { ...info, width: 600, height: 300 };
    const pixel = { ...layers.createPixelLayer(big, 'p'), tiles: { '1,0': 'tile-a' } } as Layer;
    const img = renderer.renderDocumentToImage({ width: 600, height: 300, background: 'white', layers: [pixel] }, { resources: { fonts: null, images: new Map([['tile-a', tile]]) } });
    expectNear(pixelAt(img, 10, 10), [255, 255, 255, 255]); // tuile 0,0 absente
    expectNear(pixelAt(img, 300, 10), [255, 0, 0, 255]); // tuile 1,0
    expectNear(pixelAt(img, 300, 280), [255, 255, 255, 255]); // tuile 1,1 absente
    expect(renderer.missingResources({ ...big, background: 'white', id: 'd', name: 'D', layers: [pixel] } as never, { fonts: null, images: new Map() })).toEqual(['Calque 1']);
  });
});
