/**
 * @jest-environment @shopify/react-native-skia/jestEnv.js
 */
// Sélections (phase 3) avec le vrai Skia (CanvasKit) : contours, combinaisons, inversion, dilatation.
jest.mock('@shopify/react-native-skia', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Mock } = require('@shopify/react-native-skia/lib/module/mock');
  return Mock((globalThis as unknown as { CanvasKit: unknown }).CanvasKit);
});

/* eslint-disable @typescript-eslint/no-require-imports */
const sel = require('@/engine/selection') as typeof import('@/engine/selection');
const transform = require('@/engine/transform') as typeof import('@/engine/transform');
const docs = require('@/engine/documents') as typeof import('@/engine/documents');
const project = require('@/engine/project') as typeof import('@/engine/project');
/* eslint-enable @typescript-eslint/no-require-imports */

const doc = { width: 400, height: 200 };
const inside = (svg: string | null, x: number, y: number) => !!svg && !!sel.selectionPath(svg)?.contains(x, y);

describe('formes de sélection', () => {
  it('rectangle et ellipse (coins dans n’importe quel ordre), ligne et colonne d’un pixel', () => {
    const rect = sel.marqueePath('rect', { x0: 100, y0: 80, x1: 10, y1: 20 }, doc);
    expect(sel.selectionBounds(rect, doc)).toEqual({ x: 10, y: 20, width: 90, height: 60 });
    const ellipse = sel.marqueePath('ellipse', { x0: 0, y0: 0, x1: 100, y1: 100 }, doc);
    expect(inside(ellipse, 50, 50)).toBe(true);
    expect(inside(ellipse, 3, 3)).toBe(false); // coin hors de l'ellipse
    expect(sel.selectionBounds(sel.marqueePath('row', { x0: 0, y0: 0, x1: 30, y1: 57.6 }, doc), doc)).toEqual({ x: 0, y: 57, width: 400, height: 1 });
    expect(sel.selectionBounds(sel.marqueePath('column', { x0: 0, y0: 0, x1: 399.9, y1: 5 }, doc), doc)).toEqual({ x: 399, y: 0, width: 1, height: 200 });
    expect(sel.marqueePath('rect', { x0: 5, y0: 5, x1: 5.2, y1: 40 }, doc)).toBeNull(); // trop fine : rien
  });

  it('lasso : polygone fermé ; moins de trois points : rien', () => {
    const lasso = sel.lassoPath([{ x: 10, y: 10 }, { x: 110, y: 10 }, { x: 60, y: 90 }]);
    expect(inside(lasso, 60, 30)).toBe(true);
    expect(inside(lasso, 15, 80)).toBe(false);
    expect(sel.lassoPath([{ x: 0, y: 0 }, { x: 5, y: 5 }])).toBeNull();
  });
});

describe('combinaisons', () => {
  const a = sel.marqueePath('rect', { x0: 0, y0: 0, x1: 100, y1: 100 }, doc);
  const b = sel.marqueePath('rect', { x0: 50, y0: 0, x1: 150, y1: 100 }, doc);

  it('nouvelle, ajouter, soustraire, intersection', () => {
    expect(sel.combineSelection(a, b, 'new')).toBe(b);
    expect(sel.selectionBounds(sel.combineSelection(a, b, 'add'), doc)).toEqual({ x: 0, y: 0, width: 150, height: 100 });
    const sub = sel.combineSelection(a, b, 'subtract');
    expect(sel.selectionBounds(sub, doc)).toEqual({ x: 0, y: 0, width: 50, height: 100 });
    expect(sel.selectionBounds(sel.combineSelection(a, b, 'intersect'), doc)).toEqual({ x: 50, y: 0, width: 50, height: 100 });
    // Disjointes : intersection vide = plus rien de sélectionné.
    expect(sel.combineSelection(a, sel.marqueePath('rect', { x0: 200, y0: 0, x1: 250, y1: 50 }, doc), 'intersect')).toBeNull();
    // Sans sélection : ajouter = la forme ; soustraire = rien.
    expect(sel.combineSelection(null, b, 'add')).toBe(b);
    expect(sel.combineSelection(null, b, 'subtract')).toBeNull();
  });

  it('intervertir, tout sélectionner, dilater et contracter', () => {
    const inv = sel.invertSelection(a, doc);
    expect(inside(inv, 50, 50)).toBe(false);
    expect(inside(inv, 300, 50)).toBe(true);
    expect(sel.selectionBounds(sel.selectAllPath(doc), doc)).toEqual({ x: 0, y: 0, width: 400, height: 200 });
    const mid = sel.marqueePath('rect', { x0: 100, y0: 50, x1: 200, y1: 150 }, doc) as string;
    expect(sel.selectionBounds(sel.growSelection(mid, 10, doc), doc)).toEqual({ x: 90, y: 40, width: 120, height: 120 });
    expect(sel.selectionBounds(sel.growSelection(mid, -10, doc), doc)).toEqual({ x: 110, y: 60, width: 80, height: 80 });
    // Contracter plus que la moitié : plus rien.
    expect(sel.growSelection(mid, -60, doc)).toBeNull();
  });
});

describe('document : sélection, historique, enregistrement, transformations', () => {
  const base = () => docs.createDocument({ width: 400, height: 200, background: 'white', name: 'S' }, { id: 'd', now: 1 });

  it('désélectionner garde la sélection pour Resélectionner', () => {
    const rect = sel.marqueePath('rect', { x0: 10, y0: 10, x1: 50, y1: 50 }, doc);
    const selected = sel.setSelection(base(), rect);
    const cleared = sel.setSelection(selected, null);
    expect(cleared).toMatchObject({ selection: null, lastSelection: rect });
    expect(sel.reselect(cleared).selection).toBe(rect);
  });

  it('la sélection est enregistrée dans le projet et relue', () => {
    const d = sel.setSelection(base(), sel.marqueePath('ellipse', { x0: 10, y0: 10, x1: 90, y1: 60 }, doc));
    const parsed = project.parseProject(project.serializeDocument(d));
    expect(parsed.ok && parsed.document.selection).toBe(d.selection);
    expect(project.parseProject(project.serializeDocument({ ...d, selection: '<script>' })).ok).toBe(false);
  });

  it('suit les transformations du document ; le recadrage la retire', () => {
    const d = sel.setSelection(base(), sel.marqueePath('rect', { x0: 0, y0: 0, x1: 100, y1: 50 }, doc));
    expect(sel.selectionBounds(transform.resizeImage(d, 800, 400).selection, { width: 800, height: 400 })).toEqual({ x: 0, y: 0, width: 200, height: 100 });
    expect(sel.selectionBounds(transform.resizeCanvas(d, 600, 400, 'center').selection, { width: 600, height: 400 })).toEqual({ x: 100, y: 100, width: 100, height: 50 });
    expect(sel.selectionBounds(transform.rotateImage(d, 90).selection, { width: 200, height: 400 })).toEqual({ x: 150, y: 0, width: 50, height: 100 });
    expect(sel.selectionBounds(transform.flipImage(d, 'horizontal').selection, doc)).toEqual({ x: 300, y: 0, width: 100, height: 50 });
    expect(transform.cropDocument(d, { x: 10, y: 10, width: 100, height: 100 }).selection).toBeNull();
  });
});
