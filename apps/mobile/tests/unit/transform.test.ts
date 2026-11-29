import { createDocument } from '@/engine/documents';
import { addLayer, createAdjustmentLayer, createGradientLayer, createShapeLayer, createTextLayer, defaultGradient, setLayerLocks, updateLayerStyle, type Layer } from '@/engine/layers';
import { cropDocument, flipImage, flipLayer, resizeCanvas, resizeImage, rotateImage } from '@/engine/transform';

function sample() {
  let d = createDocument({ width: 400, height: 200, background: 'white', name: 'T' }, { id: 'd', now: 1 });
  d = addLayer(d, { ...createShapeLayer(d, 'rectangle', 'r', '#FF0000'), x: 10, y: 20, width: 40, height: 30, stroke: { color: '#000000', width: 4 } });
  d = addLayer(d, { ...createTextLayer(d, 't'), x: 100, y: 50, fontSize: 20 });
  d = addLayer(d, createGradientLayer(d, 'g', { ...defaultGradient('#000000', '#FFFFFF'), angle: 30 }));
  d = addLayer(d, createAdjustmentLayer(d, 'a', 'invert'));
  return { ...d, guides: [{ id: 'h', orientation: 'horizontal' as const, position: 40 }, { id: 'v', orientation: 'vertical' as const, position: 100 }] };
}
const layer = (d: { layers: Layer[] }, id: string) => d.layers.find((l) => l.id === id) as Layer;

describe('taille de l’image', () => {
  it('met à l’échelle positions, tailles, texte, contour, repères ; les calques du document suivent la taille', () => {
    const d = resizeImage(sample(), 800, 400);
    expect(d).toMatchObject({ width: 800, height: 400 });
    expect(layer(d, 'r')).toMatchObject({ x: 20, y: 40, width: 80, height: 60, stroke: { width: 8 } });
    expect(layer(d, 't')).toMatchObject({ x: 200, y: 100, fontSize: 40 });
    expect(layer(d, 'g')).toMatchObject({ x: 0, y: 0, width: 800, height: 400 });
    expect(d.guides.map((g) => g.position)).toEqual([80, 200]);
  });

  it('refuse une taille invalide ou hors limites', () => {
    expect(() => resizeImage(sample(), 0, 100)).toThrow(/au moins/);
    expect(() => resizeImage(sample(), 100.5, 100)).toThrow(/entiers/);
    expect(() => resizeImage(sample(), 100000, 100000)).toThrow(/hors limites/);
  });
});

describe('zone de travail et recadrage', () => {
  it('agrandit autour du point d’ancrage sans mettre à l’échelle', () => {
    const centered = resizeCanvas(sample(), 600, 300, 'center');
    expect(layer(centered, 'r')).toMatchObject({ x: 110, y: 70, width: 40, height: 30 });
    expect(layer(centered, 'a')).toMatchObject({ width: 600, height: 300 });
    const topLeft = resizeCanvas(sample(), 600, 300, 'top-left');
    expect(layer(topLeft, 'r')).toMatchObject({ x: 10, y: 20 });
    const bottomRight = resizeCanvas(sample(), 300, 100, 'bottom-right');
    expect(layer(bottomRight, 'r')).toMatchObject({ x: -90, y: -80 });
    expect(bottomRight.guides.map((g) => g.position)).toEqual([-60, 0]);
  });

  it('recadre sur un rectangle', () => {
    const d = cropDocument(sample(), { x: 5, y: 10, width: 100, height: 80 });
    expect(d).toMatchObject({ width: 100, height: 80 });
    expect(layer(d, 'r')).toMatchObject({ x: 5, y: 10 });
  });
});

describe('rotation et symétrie de l’image', () => {
  it('90° : dimensions échangées, centres déplacés, rotation des calques, repères et dégradés suivent', () => {
    const d = rotateImage(sample(), 90);
    expect(d).toMatchObject({ width: 200, height: 400 });
    // Centre (30, 35) → (200 − 35, 30) = (165, 30).
    const r = layer(d, 'r');
    expect(r.x + r.width / 2).toBeCloseTo(165);
    expect(r.y + r.height / 2).toBeCloseTo(30);
    expect(r.rotation).toBe(90);
    expect(d.guides).toEqual([
      { id: 'h', orientation: 'vertical', position: 160 },
      { id: 'v', orientation: 'horizontal', position: 100 },
    ]);
    expect(layer(d, 'g')).toMatchObject({ gradient: { angle: -60 } });
  });

  it('quatre rotations de 90° (ou 90 puis 270) reviennent au document de départ', () => {
    const start = sample();
    const back = rotateImage(rotateImage(start, 90), 270);
    const r0 = layer(start, 'r');
    const r1 = layer(back, 'r');
    expect(r1.x).toBeCloseTo(r0.x);
    expect(r1.y).toBeCloseTo(r0.y);
    expect(r1.rotation).toBe(0);
    expect(back.guides).toEqual(start.guides);
  });

  it('symétrie horizontale : position miroir, rotation opposée, contenu retourné', () => {
    const d = flipImage({ ...sample(), layers: sample().layers.map((l) => (l.id === 'r' ? { ...l, rotation: 20 } : l)) }, 'horizontal');
    expect(layer(d, 'r')).toMatchObject({ x: 350, y: 20, rotation: -20, flipX: true });
    expect(d.guides.find((g) => g.id === 'v')?.position).toBe(300);
    expect(layer(d, 'g')).toMatchObject({ gradient: { angle: 150 } });
  });
});

describe('symétrie d’un calque', () => {
  it('retourne le contenu ; refusée sur un calque verrouillé en position ou couvrant le document', () => {
    const d = flipLayer(sample(), 'r', 'vertical');
    expect(layer(d, 'r')).toMatchObject({ flipY: true, x: 10, y: 20 });
    expect(layer(flipLayer(d, 'r', 'vertical'), 'r')).toMatchObject({ flipY: false });
    expect(() => flipLayer(setLayerLocks(sample(), 'r', { position: true }), 'r', 'horizontal')).toThrow(/verrouillé/);
    expect(() => flipLayer(sample(), 'g', 'horizontal')).toThrow(/tout le document/);
  });
});

describe('style des formes (contour, remplissage, coins, côtés)', () => {
  it('modifie et valide chaque propriété ; un contour d’épaisseur 0 est retiré', () => {
    let d = sample();
    d = updateLayerStyle(d, 'r', { stroke: { color: '#00ff00', width: 3 }, filled: false });
    expect(layer(d, 'r')).toMatchObject({ stroke: { color: '#00FF00', width: 3 }, filled: false });
    // Sans remplissage ni contour, la forme serait invisible : refusé.
    expect(() => updateLayerStyle(d, 'r', { stroke: { color: '#00FF00', width: 0 } })).toThrow(/contour pour rester visible/);
    d = updateLayerStyle(d, 'r', { filled: true });
    d = updateLayerStyle(d, 'r', { stroke: { color: '#00FF00', width: 0 } });
    expect(layer(d, 'r')).not.toHaveProperty('stroke');
    d = updateLayerStyle(d, 'r', { cornerRadius: 12, sides: 7 });
    expect(layer(d, 'r')).toMatchObject({ cornerRadius: 12, sides: 7 });
    expect(() => updateLayerStyle(d, 'r', { sides: 2 })).toThrow(/entre 3 et 100/);
    expect(() => updateLayerStyle(d, 'r', { stroke: { color: 'vert', width: 2 } })).toThrow(/Couleur de contour invalide/);
    expect(() => updateLayerStyle(d, 't', { filled: false })).toThrow(/que les formes/);
  });
});
