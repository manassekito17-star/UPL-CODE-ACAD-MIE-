import type { GraphicDocument } from '@/engine/documents/types';

import type {
  Adjustment,
  AdjustmentKind,
  AdjustmentLayer,
  FillLayer,
  GradientDef,
  GradientLayer,
  GroupLayer,
  ImageAsset,
  ImageLayer,
  LayerBase,
  PixelLayer,
  ShapeKind,
  ShapeLayer,
  TextLayer,
} from './types';

/** Propriétés communes par défaut (format 4) : rendu normal, sans verrou, au premier niveau. */
export const DEFAULT_LAYER_PROPS = {
  blendMode: 'normal',
  fillOpacity: 1,
  locks: { position: false, pixels: false },
  parentId: null,
} as const satisfies Pick<LayerBase, 'blendMode' | 'fillOpacity' | 'locks' | 'parentId'>;

/** Couleur des nouvelles formes (accent de l'application). */
export const DEFAULT_SHAPE_FILL = '#3685FF';

type DocInfo = Pick<GraphicDocument, 'width' | 'height' | 'layers' | 'background'>;

const SHAPE_NAMES: Record<ShapeKind, string> = {
  path: 'Tracé',
  rectangle: 'Rectangle',
  'rounded-rectangle': 'Rectangle arrondi',
  ellipse: 'Cercle',
  line: 'Ligne',
  polygon: 'Polygone',
  star: 'Étoile',
  heart: 'Cœur',
  arrow: 'Flèche',
};

/** « Rectangle 1 », « Rectangle 2 »… : premier numéro libre. */
export function nextLayerName(doc: Pick<GraphicDocument, 'layers'>, base: string): string {
  const taken = new Set(doc.layers.map((l) => l.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

function base(doc: DocInfo, id: string, name: string, width: number, height: number): LayerBase {
  return {
    id,
    type: 'shape',
    name,
    x: Math.round((doc.width - width) / 2),
    y: Math.round((doc.height - height) / 2),
    width,
    height,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    ...DEFAULT_LAYER_PROPS,
    locks: { ...DEFAULT_LAYER_PROPS.locks },
  };
}

/** Boîte couvrant tout le document. */
function documentBox(doc: DocInfo, id: string, name: string): LayerBase {
  return { ...base(doc, id, name, doc.width, doc.height), x: 0, y: 0 };
}

/**
 * Nouvelle forme centrée : rectangle et cercle de 40 % du plus petit côté,
 * ligne de 60 % de la largeur et d'épaisseur 2 % du plus petit côté.
 */
export function createShapeLayer(doc: DocInfo, kind: ShapeKind, id: string, fill: string = DEFAULT_SHAPE_FILL): ShapeLayer {
  const minSide = Math.min(doc.width, doc.height);
  const [w, h] =
    kind === 'line'
      ? [Math.max(2, Math.round(doc.width * 0.6)), Math.max(2, Math.round(minSide * 0.02))]
      : [Math.max(1, Math.round(minSide * 0.4)), Math.max(1, Math.round(minSide * 0.4))];
  const layer: ShapeLayer = { ...base(doc, id, nextLayerName(doc, SHAPE_NAMES[kind]), w, h), type: 'shape', shape: kind, fill };
  if (kind === 'rounded-rectangle') layer.cornerRadius = Math.max(1, Math.round(w * 0.12));
  if (kind === 'polygon') layer.sides = 6;
  if (kind === 'star') layer.sides = 5;
  return layer;
}

/** Forme tracée au doigt dans la boîte donnée (coins dans n'importe quel ordre), au moins 1 × 1 px. */
export function createShapeInBox(doc: DocInfo, kind: ShapeKind, id: string, fill: string, box: { x0: number; y0: number; x1: number; y1: number }): ShapeLayer {
  const layer = createShapeLayer(doc, kind, id, fill);
  const x = Math.round(Math.min(box.x0, box.x1));
  const y = Math.round(Math.min(box.y0, box.y1));
  const width = Math.max(1, Math.round(Math.abs(box.x1 - box.x0)));
  if (kind === 'line') {
    // Ligne : du point de départ au point d'arrivée, épaisseur conservée.
    const dx = box.x1 - box.x0;
    const dy = box.y1 - box.y0;
    const length = Math.max(1, Math.round(Math.hypot(dx, dy)));
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    return { ...layer, x: Math.round(cx - length / 2), y: Math.round(cy - layer.height / 2), width: length, rotation: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10 };
  }
  const height = Math.max(1, Math.round(Math.abs(box.y1 - box.y0)));
  const cornerRadius = kind === 'rounded-rectangle' ? Math.max(1, Math.round(Math.min(width, height) * 0.12)) : undefined;
  return { ...layer, x, y, width, height, ...(cornerRadius !== undefined ? { cornerRadius } : {}) };
}

/** Compatibilité : rectangle par défaut. */
export function createRectangleLayer(doc: DocInfo, id: string, fill: string = DEFAULT_SHAPE_FILL): ShapeLayer {
  return createShapeLayer(doc, 'rectangle', id, fill);
}

export const DEFAULT_TEXT = 'Votre texte';

/**
 * Nouveau texte centré : 8 % du plus petit côté (au moins 12 px), boîte de
 * 60 % de la largeur ; couleur contrastée avec le fond.
 */
export function createTextLayer(doc: DocInfo, id: string): TextLayer {
  const fontSize = Math.max(12, Math.round(Math.min(doc.width, doc.height) * 0.08));
  const width = Math.max(fontSize * 2, Math.round(doc.width * 0.6));
  const height = Math.round(fontSize * 1.25);
  return {
    ...base(doc, id, nextLayerName(doc, 'Texte'), width, height),
    type: 'text',
    text: DEFAULT_TEXT,
    fontSize,
    color: doc.background === 'black' ? '#FFFFFF' : '#101114',
    align: 'center',
    bold: true,
    fontFamily: 'Inter',
  };
}

/**
 * Calque image centré, à sa taille réelle si elle tient dans 80 % du
 * document, sinon réduit en gardant ses proportions.
 */
export function createImageLayer(doc: DocInfo, asset: ImageAsset, id: string): ImageLayer {
  const scale = Math.min(1, (doc.width * 0.8) / asset.width, (doc.height * 0.8) / asset.height);
  const width = Math.max(1, Math.round(asset.width * scale));
  const height = Math.max(1, Math.round(asset.height * scale));
  return { ...base(doc, id, nextLayerName(doc, 'Image'), width, height), type: 'image', asset };
}

/** Calque de pixels vide (transparent) de la taille du document. */
export function createPixelLayer(doc: DocInfo, id: string): PixelLayer {
  return { ...documentBox(doc, id, nextLayerName(doc, 'Calque')), type: 'pixel', pixelWidth: doc.width, pixelHeight: doc.height, tiles: {} };
}

/** Calque de couleur unie. */
export function createFillLayer(doc: DocInfo, id: string, color: string): FillLayer {
  return { ...documentBox(doc, id, nextLayerName(doc, 'Couleur unie')), type: 'fill', color: color.toUpperCase() };
}

/** Dégradé linéaire par défaut : premier plan → arrière-plan, de gauche à droite. */
export function defaultGradient(from: string, to: string): GradientDef {
  return {
    kind: 'linear',
    stops: [
      { offset: 0, color: from.toUpperCase(), opacity: 1 },
      { offset: 1, color: to.toUpperCase(), opacity: 1 },
    ],
    angle: 0,
    scale: 100,
    reverse: false,
  };
}

export function createGradientLayer(doc: DocInfo, id: string, gradient: GradientDef): GradientLayer {
  return { ...documentBox(doc, id, nextLayerName(doc, 'Dégradé')), type: 'gradient', gradient };
}

export const ADJUSTMENT_NAMES: Record<AdjustmentKind, string> = {
  'brightness-contrast': 'Luminosité/Contraste',
  'hue-saturation': 'Teinte/Saturation',
  exposure: 'Exposition',
  'black-white': 'Noir et blanc',
  invert: 'Négatif',
  levels: 'Niveaux',
  'channel-mixer': 'Mélangeur de couches',
  'photo-filter': 'Filtre photo',
  'color-balance': 'Balance des couleurs',
};

/** Réglage neutre (sans effet tant qu'on ne le modifie pas), sauf Noir et blanc et Négatif. */
export function defaultAdjustment(kind: AdjustmentKind): Adjustment {
  switch (kind) {
    case 'brightness-contrast':
      return { kind, brightness: 0, contrast: 0 };
    case 'hue-saturation':
      return { kind, hue: 0, saturation: 0, lightness: 0 };
    case 'exposure':
      return { kind, exposure: 0, offset: 0 };
    case 'black-white':
      return { kind };
    case 'invert':
      return { kind };
    case 'levels':
      return { kind, inBlack: 0, inWhite: 255, outBlack: 0, outWhite: 255 };
    case 'channel-mixer':
      return { kind, rr: 100, rg: 0, rb: 0, gr: 0, gg: 100, gb: 0, br: 0, bg: 0, bb: 100 };
    case 'photo-filter':
      return { kind, filterR: 236, filterG: 138, filterB: 0, density: 25 };
    case 'color-balance':
      return { kind, cyanRed: 0, magentaGreen: 0, yellowBlue: 0 };
  }
}

export function createAdjustmentLayer(doc: DocInfo, id: string, kind: AdjustmentKind): AdjustmentLayer {
  return { ...documentBox(doc, id, nextLayerName(doc, ADJUSTMENT_NAMES[kind])), type: 'adjustment', adjustment: defaultAdjustment(kind) };
}

/** Groupe vide ; « Transfert » : ses calques se composent avec ce qui est dessous. */
export function createGroupLayer(doc: DocInfo, id: string): GroupLayer {
  return { ...documentBox(doc, id, nextLayerName(doc, 'Groupe')), type: 'group', blendMode: 'pass-through', collapsed: false };
}
