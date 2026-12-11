import {
  BlendMode,
  ClipOp,
  FilterMode,
  FontSlant,
  TextDecoration,
  MipmapMode,
  PaintStyle,
  StrokeJoin,
  Skia,
  TextAlign,
  TileMode,
  type SkCanvas,
  type SkImage,
  type SkPaint,
  type SkPath,
  type SkPicture,
  type SkShader,
  type SkTypeface,
  type SkTypefaceFontProvider,
} from '@shopify/react-native-skia';

import type { DocumentBackground, GraphicDocument } from '@/engine/documents';
import { PIXEL_TILE_SIZE, isDocumentWide, layerMatrix, type ImageLayer, type Layer, type PixelLayer, type ShapeLayer, type TextLayer, type VectorNode } from '@/engine/layers';

import { drawDocumentWideLayer, layerPaint } from './compose';
import { drawLayerMask, effectsPaint } from './effects';
import { warpMatrix } from './warp';

/** Couleurs de fond exactes écrites dans le document (et donc dans l'export). */
export const BACKGROUND_FILL: Record<Exclude<DocumentBackground, 'transparent' | 'color'>, string> = {
  white: '#FFFFFF',
  black: '#000000',
};

export type DrawableDocument = Pick<GraphicDocument, 'width' | 'height' | 'background'> & { backgroundColor?: string } & {
  layers?: readonly Layer[];
};

/**
 * Ressources nécessaires au rendu, fournies explicitement (jamais globales)
 * pour que l'écran et l'export utilisent exactement les mêmes :
 * - la police embarquée des textes ;
 * - les images décodées, indexées par l'URI de leur copie de travail.
 * Une ressource absente (police ou image encore en chargement) n'est pas
 * dessinée : l'export (M4) vérifie qu'elles sont toutes prêtes (missingResources).
 */
export interface RenderResources {
  fonts: SkTypefaceFontProvider | null;
  images: ReadonlyMap<string, SkImage>;
  /**
   * Polices une à une (« famille/graisse/i|n »), pour les contours des
   * lettres (texte → forme, masque de texte) : la recherche par nom n'existe
   * pas dans la version web de Skia.
   */
  typefaces?: ReadonlyMap<string, SkTypeface>;
}

export const typefaceKey = (family: string, weight: number, italic: boolean) => `${family}/${weight}/${italic ? 'i' : 'n'}`;

/** Police la plus proche : style exact, sinon sans italique, sinon regular, sinon Inter. */
export function typefaceFor(typefaces: ReadonlyMap<string, SkTypeface> | undefined, family: string, bold: boolean, italic: boolean): SkTypeface | null {
  if (!typefaces) return null;
  const w = bold ? 700 : 400;
  return (
    typefaces.get(typefaceKey(family, w, italic)) ??
    typefaces.get(typefaceKey(family, w, false)) ??
    typefaces.get(typefaceKey(family, 400, false)) ??
    typefaces.get(typefaceKey(TEXT_FONT_FAMILY, w, false)) ??
    null
  );
}

export const NO_RESOURCES: RenderResources = { fonts: null, images: new Map() };

/** Familles de police déclarées dans le fournisseur de polices. */
export const TEXT_FONT_FAMILY = 'Inter';

const TEXT_ALIGN: Record<TextLayer['align'], TextAlign> = {
  left: TextAlign.Left,
  center: TextAlign.Center,
  right: TextAlign.Right,
  justify: TextAlign.Justify,
};

/** Champs du texte utiles à la mise en page. */
export type TextLayout = Pick<TextLayer, 'text' | 'fontSize' | 'color' | 'align' | 'bold' | 'width'> &
  Partial<Pick<TextLayer, 'fontFamily' | 'italic' | 'underline' | 'strikethrough' | 'lineHeight' | 'letterSpacing' | 'vertical' | 'kerning' | 'wordSpacing'>>;

/** Texte vertical : une lettre par ligne (les retours à la ligne séparent les colonnes par une ligne vide). */
export function verticalText(text: string): string {
  return text
    .split('\n')
    .map((line) => [...line].join('\n'))
    .join('\n\n');
}

/** Paragraphe Skia mis en page dans la largeur du calque (null sans police). */
export function layoutText(layer: TextLayout, fonts: SkTypefaceFontProvider | null) {
  if (!fonts) return null;
  const paragraph = Skia.ParagraphBuilder.Make({ textAlign: TEXT_ALIGN[layer.vertical ? 'center' : layer.align] }, fonts)
    .pushStyle({
      color: Skia.Color(layer.color),
      fontFamilies: [layer.fontFamily ?? TEXT_FONT_FAMILY, TEXT_FONT_FAMILY],
      fontSize: layer.fontSize,
      fontStyle: { weight: layer.bold ? 700 : 400, slant: layer.italic ? FontSlant.Italic : FontSlant.Upright },
      ...(layer.underline || layer.strikethrough
        ? { decoration: (layer.underline ? TextDecoration.Underline : 0) | (layer.strikethrough ? TextDecoration.LineThrough : 0), decorationColor: Skia.Color(layer.color), decorationThickness: 1 }
        : {}),
      ...(layer.lineHeight ? { heightMultiplier: layer.lineHeight } : {}),
      ...(layer.letterSpacing ? { letterSpacing: layer.letterSpacing } : {}),
      ...(layer.wordSpacing ? { wordSpacing: layer.wordSpacing } : {}),
      ...(layer.kerning === false ? { fontFeatures: [{ name: 'kern', value: 0 }] } : {}),
    })
    .addText(layer.vertical ? verticalText(layer.text) : layer.text)
    .pop()
    .build();
  paragraph.layout(layer.width);
  return paragraph;
}

/** Hauteur occupée par le texte dans la largeur du calque (null sans police). */
export function measureTextHeight(
  layer: TextLayout,
  fonts: SkTypefaceFontProvider | null,
): number | null {
  const paragraph = layoutText(layer, fonts);
  return paragraph ? paragraph.getHeight() : null;
}

/** Chemin Skia des nœuds d'un tracé (segments droits, ou courbes de Bézier si des poignées existent). */
export function nodesToPath(nodes: readonly VectorNode[], closed: boolean): SkPath {
  const b = Skia.PathBuilder.Make();
  if (nodes.length === 0) return b.build();
  const first = nodes[0] as VectorNode;
  b.moveTo(first.x, first.y);
  const segment = (a: VectorNode, c: VectorNode) => {
    if (a.outX !== undefined || c.inX !== undefined) b.cubicTo(a.outX ?? a.x, a.outY ?? a.y, c.inX ?? c.x, c.inY ?? c.y, c.x, c.y);
    else b.lineTo(c.x, c.y);
  };
  for (let i = 1; i < nodes.length; i += 1) segment(nodes[i - 1] as VectorNode, nodes[i] as VectorNode);
  if (closed && nodes.length > 2) {
    segment(nodes[nodes.length - 1] as VectorNode, first);
    b.close();
  }
  return b.build();
}

/**
 * Contour d'une forme dans sa boîte (0, 0) → (width, height). Polygone et
 * étoile sont inscrits dans l'ellipse de la boîte, pointe en haut ; le cœur
 * et la flèche occupent la boîte.
 */
export function shapePath(
  layer: Pick<ShapeLayer, 'shape' | 'width' | 'height' | 'cornerRadius' | 'sides'> & Partial<Pick<ShapeLayer, 'nodes' | 'closed' | 'svg' | 'natural'>>,
): SkPath {
  const w = layer.width;
  const h = layer.height;
  const path = Skia.PathBuilder.Make();
  switch (layer.shape) {
    case 'path': {
      // Tracé (plume) ou texte converti : repère naturel étiré à la boîte.
      const raw = layer.nodes ? nodesToPath(layer.nodes, !!layer.closed) : layer.svg ? Skia.Path.MakeFromSVGString(layer.svg) : null;
      if (raw) {
        const nat = layer.natural ?? { width: w, height: h };
        path.addPath(raw);
        path.transform([w / Math.max(1e-6, nat.width), 0, 0, 0, h / Math.max(1e-6, nat.height), 0, 0, 0, 1]);
      }
      break;
    }
    case 'rectangle':
      path.addRect(Skia.XYWHRect(0, 0, w, h));
      break;
    case 'rounded-rectangle': {
      const r = Math.max(0, Math.min(layer.cornerRadius ?? 0, w / 2, h / 2));
      path.addRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, w, h), r, r));
      break;
    }
    case 'ellipse':
      path.addOval(Skia.XYWHRect(0, 0, w, h));
      break;
    case 'line':
      path.addRRect(Skia.RRectXY(Skia.XYWHRect(0, 0, w, h), h / 2, h / 2));
      break;
    case 'polygon':
    case 'star': {
      const n = Math.max(3, Math.min(64, Math.round(layer.sides ?? (layer.shape === 'star' ? 5 : 6))));
      const points = layer.shape === 'star' ? n * 2 : n;
      for (let i = 0; i < points; i += 1) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / points;
        const k = layer.shape === 'star' && i % 2 === 1 ? 0.45 : 1;
        const x = w / 2 + (w / 2) * k * Math.cos(a);
        const y = h / 2 + (h / 2) * k * Math.sin(a);
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.close();
      break;
    }
    case 'heart':
      path.moveTo(w / 2, h);
      path.cubicTo(w * 0.1, h * 0.7, 0, h * 0.4, 0, h * 0.28);
      path.cubicTo(0, h * 0.05, w * 0.3, 0, w / 2, h * 0.22);
      path.cubicTo(w * 0.7, 0, w, h * 0.05, w, h * 0.28);
      path.cubicTo(w, h * 0.4, w * 0.9, h * 0.7, w / 2, h);
      path.close();
      break;
    case 'arrow':
      path.moveTo(0, h * 0.3);
      path.lineTo(w * 0.6, h * 0.3);
      path.lineTo(w * 0.6, 0);
      path.lineTo(w, h / 2);
      path.lineTo(w * 0.6, h);
      path.lineTo(w * 0.6, h * 0.7);
      path.lineTo(0, h * 0.7);
      path.close();
      break;
  }
  return path.build();
}

function drawShape(canvas: SkCanvas, layer: ShapeLayer): void {
  const path = shapePath(layer);
  if (layer.filled !== false) {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(layer.fill));
    canvas.drawPath(path, paint);
  }
  if (layer.stroke && layer.stroke.width > 0) {
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(layer.stroke.width);
    paint.setStrokeJoin(StrokeJoin.Round);
    paint.setColor(Skia.Color(layer.stroke.color));
    canvas.drawPath(path, paint);
  }
}

function drawText(canvas: SkCanvas, layer: TextLayer, resources: RenderResources): void {
  layoutText(layer, resources.fonts)?.paint(canvas, 0, 0);
}

function drawImage(canvas: SkCanvas, layer: ImageLayer, resources: RenderResources): void {
  const image = resources.images.get(layer.asset.uri);
  if (!image) return;
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  canvas.drawImageRectOptions(
    image,
    Skia.XYWHRect(0, 0, image.width(), image.height()),
    Skia.XYWHRect(0, 0, layer.width, layer.height),
    FilterMode.Linear,
    // Réduction de qualité quand une photo est affichée en petit.
    MipmapMode.Linear,
    paint,
  );
}

/** Tuiles d'un calque de pixels, étirées à la boîte du calque. Une tuile non décodée n'est pas dessinée. */
function drawPixels(canvas: SkCanvas, layer: PixelLayer, resources: RenderResources): void {
  const sx = layer.width / layer.pixelWidth;
  const sy = layer.height / layer.pixelHeight;
  const paint = Skia.Paint();
  const entries = Object.entries(layer.tiles);
  if (entries.length > 1) {
    // Plusieurs tuiles : assemblées d'abord à la taille réelle (positions
    // entières, aucun raccord), puis dessinées d'un bloc. Dessinées une à une
    // à un zoom fractionnaire, leurs bords laissaient de fines lignes.
    const surface = Skia.Surface.Make(layer.pixelWidth, layer.pixelHeight);
    if (surface) {
      const c = surface.getCanvas();
      for (const [key, uri] of entries) {
        const image = resources.images.get(uri);
        if (!image) continue;
        const [col, row] = key.split(',').map(Number) as [number, number];
        c.drawImage(image, col * PIXEL_TILE_SIZE, row * PIXEL_TILE_SIZE);
      }
      surface.flush();
      const whole = surface.makeImageSnapshot();
      surface.dispose();
      canvas.drawImageRectOptions(
        whole,
        Skia.XYWHRect(0, 0, layer.pixelWidth, layer.pixelHeight),
        Skia.XYWHRect(0, 0, layer.width, layer.height),
        sx === 1 && sy === 1 ? FilterMode.Nearest : FilterMode.Linear,
        MipmapMode.None,
        paint,
      );
      return;
    }
  }
  for (const [key, uri] of Object.entries(layer.tiles)) {
    const image = resources.images.get(uri);
    if (!image) continue;
    const [col, row] = key.split(',').map(Number) as [number, number];
    const x = col * PIXEL_TILE_SIZE;
    const y = row * PIXEL_TILE_SIZE;
    canvas.drawImageRectOptions(
      image,
      Skia.XYWHRect(0, 0, image.width(), image.height()),
      Skia.XYWHRect(x * sx, y * sy, image.width() * sx, image.height() * sy),
      sx === 1 && sy === 1 ? FilterMode.Nearest : FilterMode.Linear,
      MipmapMode.None,
      paint,
    );
  }
}

/** Fond seul (sans calques). Un fond transparent n'écrit aucun pixel. */
export function drawBackground(canvas: SkCanvas, doc: Pick<GraphicDocument, 'width' | 'height' | 'background'> & { backgroundColor?: string }): void {
  if (doc.background === 'transparent') return;
  const paint = Skia.Paint();
  paint.setColor(Skia.Color(doc.background === 'color' ? (doc.backgroundColor ?? '#FFFFFF') : BACKGROUND_FILL[doc.background]));
  canvas.drawRect(Skia.XYWHRect(0, 0, doc.width, doc.height), paint);
}

/** Contenu d'un calque dans son repère local (0, 0) → (width, height), opacité non comprise. */
export function drawLayerContent(canvas: SkCanvas, layer: Layer, resources: RenderResources = NO_RESOURCES): void {
  switch (layer.type) {
    case 'shape':
      drawShape(canvas, layer);
      return;
    case 'text':
      drawText(canvas, layer, resources);
      return;
    case 'image':
      drawImage(canvas, layer, resources);
      return;
    case 'pixel':
      drawPixels(canvas, layer, resources);
      return;
    default:
      // Couleur unie, dégradé, réglage, groupe : dessinés dans le repère du document (drawLayerNode).
      return;
  }
}

/** Peinture de composition appliquant l'opacité d'un calque (null si opaque). */
export function opacityPaint(opacity: number): SkPaint | null {
  if (opacity >= 1) return null;
  const paint = Skia.Paint();
  paint.setAlphaf(Math.max(0, opacity));
  return paint;
}

/**
 * Calque complet dans le repère du document : matrice du calque, opacité
 * appliquée au calque entier (composition isolée, comme les logiciels de
 * retouche), puis contenu. Les calques masqués ne sont pas dessinés.
 */
export function drawLayer(canvas: SkCanvas, layer: Layer, resources: RenderResources = NO_RESOURCES): void {
  if (!layer.visible || layer.opacity <= 0) return;
  canvas.save();
  canvas.concat(layerMatrix(layer));
  const warp = warpMatrix(layer);
  if (warp) canvas.concat(warp);
  const paint = layerPaint(layer);
  if (paint) canvas.saveLayer(paint);
  drawLayerContent(canvas, layer, resources);
  if (paint) canvas.restore();
  canvas.restore();
}

type DocSize = Pick<GraphicDocument, 'width' | 'height'>;

/**
 * Un nœud de l'arbre des calques, dans le repère du document :
 * - groupe : ses calques, dans une couche isolée composée avec l'opacité et
 *   le mode du groupe ; en « Transfert » opaque, directement dans le parent ;
 * - couleur unie, dégradé, réglage : sur tout le document ;
 * - autres : contenu transformé (drawLayer).
 */
export function drawLayerNode(canvas: SkCanvas, layers: readonly Layer[], layer: Layer, doc: DocSize, resources: RenderResources): void {
  if (!layer.visible || layer.opacity <= 0) return;
  // Masque vectoriel : seul l'intérieur du contour (repère du document) est dessiné.
  const mask = layer.vectorMask ? Skia.Path.MakeFromSVGString(layer.vectorMask) : null;
  if (mask) {
    canvas.save();
    canvas.clipPath(mask, ClipOp.Intersect, true);
    drawLayerNode(canvas, layers, { ...layer, vectorMask: undefined } as Layer, doc, resources);
    canvas.restore();
    return;
  }
  // Masque de fusion : le calque (styles compris) dans une couche, puis le masque en « DstIn ».
  if (layer.mask?.enabled) {
    canvas.saveLayer();
    drawLayerNode(canvas, layers, { ...layer, mask: undefined } as Layer, doc, resources);
    drawLayerMask(canvas, layer, resources, doc.width, doc.height);
    canvas.restore();
    return;
  }
  // Styles de calque : couche dont le filtre ajoute ombre, lueur, contour, incrustation.
  const fx = layer.type !== 'group' && !isDocumentWide(layer) ? effectsPaint(layer) : null;
  if (fx) {
    canvas.saveLayer(fx);
    drawLayer(canvas, { ...layer, effects: undefined } as Layer, resources);
    canvas.restore();
    return;
  }
  if (layer.type === 'group') {
    const isolated = !(layer.blendMode === 'pass-through' && layer.opacity >= 1);
    const paint = isolated ? (layerPaint({ ...layer, fillOpacity: 1 }) ?? Skia.Paint()) : null;
    if (paint) canvas.saveLayer(paint);
    drawLayerChildren(canvas, layers, layer.id, doc, resources);
    if (paint) canvas.restore();
    return;
  }
  if (isDocumentWide(layer)) {
    drawDocumentWideLayer(canvas, layer, doc.width, doc.height);
    return;
  }
  drawLayer(canvas, layer, resources);
}

/** Calques d'un niveau (groupe `parentId`, ou premier niveau), du bas vers le haut. */
export function drawLayerChildren(canvas: SkCanvas, layers: readonly Layer[], parentId: string | null, doc: DocSize, resources: RenderResources): void {
  for (const run of clippingRuns(layers, parentId)) {
    const [base, ...clipped] = run;
    if (!base) continue;
    if (clipped.length === 0) {
      drawLayerNode(canvas, layers, base, doc, resources);
      continue;
    }
    // Masque d'écrêtage : les calques écrêtés ne paraissent que sur la matière du calque de base.
    canvas.saveLayer();
    drawLayerNode(canvas, layers, base, doc, resources);
    const atop = Skia.Paint();
    atop.setBlendMode(BlendMode.SrcATop);
    for (const layer of clipped) {
      canvas.saveLayer(atop);
      drawLayerNode(canvas, layers, layer, doc, resources);
      canvas.restore();
    }
    canvas.restore();
  }
}

/**
 * Calques d'un niveau regroupés par masque d'écrêtage : chaque groupe commence
 * par un calque de base, suivi des calques écrêtés posés juste au-dessus.
 * Un calque écrêté sans base (le plus bas du niveau) est dessiné normalement.
 */
export function clippingRuns(layers: readonly Layer[], parentId: string | null): Layer[][] {
  const runs: Layer[][] = [];
  for (const layer of layers) {
    if (layer.parentId !== parentId) continue;
    const last = runs[runs.length - 1];
    if (layer.clipped && last && !isDocumentWide(last[0] as Layer)) last.push(layer);
    else runs.push([layer]);
  }
  return runs;
}

/**
 * Dessine le document complet dans son repère (0, 0) → (width, height) : le
 * fond puis les calques du bas vers le haut.
 *
 * C'est la RÉFÉRENCE du rendu : l'export (M4) l'utilise telle quelle et
 * l'écran en reprend les mêmes briques (drawBackground, drawLayerContent,
 * layerMatrix, opacité par composition) pour pouvoir déplacer un calque sans
 * tout réenregistrer. Le damier de transparence n'en fait pas partie.
 */
export function drawDocument(canvas: SkCanvas, doc: DrawableDocument, resources: RenderResources = NO_RESOURCES): void {
  drawBackground(canvas, doc);
  drawLayerChildren(canvas, doc.layers ?? [], null, doc, resources);
}

function record(width: number, height: number, draw: (canvas: SkCanvas) => void): SkPicture {
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, Math.max(1, width), Math.max(1, height)));
  draw(canvas);
  return recorder.finishRecordingAsPicture();
}

/**
 * Enregistre le document entier dans une Picture : une liste de commandes
 * rejouée par le GPU sans repasser par JavaScript.
 */
export function recordDocumentPicture(doc: DrawableDocument, resources: RenderResources = NO_RESOURCES): SkPicture {
  return record(doc.width, doc.height, (canvas) => drawDocument(canvas, doc, resources));
}

/** Fond seul, en Picture (cache de l'écran). */
export function recordBackgroundPicture(doc: Pick<GraphicDocument, 'width' | 'height' | 'background'> & { backgroundColor?: string }): SkPicture {
  return record(doc.width, doc.height, (canvas) => drawBackground(canvas, doc));
}

/**
 * Contenu d'un calque en Picture, dans son repère local. Recalculée seulement
 * quand le contenu change (pas quand le calque est déplacé ou tourné).
 */
export function recordLayerContentPicture(layer: Layer, resources: RenderResources = NO_RESOURCES): SkPicture {
  return record(layer.width, layer.height, (canvas) => drawLayerContent(canvas, layer, resources));
}

/**
 * Motif de damier (deux tons) répété à l'infini, pour signaler les zones
 * transparentes. `cell` : côté d'une case, dans le repère où le motif est peint.
 */
export function createCheckerShader(cell: number, light: string, dark: string): SkShader {
  const size = cell * 2;
  const tile = record(size, size, (canvas) => {
    const paint = Skia.Paint();
    paint.setColor(Skia.Color(dark));
    canvas.drawRect(Skia.XYWHRect(0, 0, size, size), paint);
    paint.setColor(Skia.Color(light));
    canvas.drawRect(Skia.XYWHRect(0, 0, cell, cell), paint);
    canvas.drawRect(Skia.XYWHRect(cell, cell, cell, cell), paint);
  });
  return tile.makeShader(TileMode.Repeat, TileMode.Repeat, FilterMode.Nearest, undefined, Skia.XYWHRect(0, 0, size, size));
}

/**
 * Taille d'une case du damier dans le repère du document : environ 80 cases
 * sur le grand côté, au moins 8 px, pour éviter le moiré quand on dézoome.
 */
export function checkerCellFor(doc: Pick<GraphicDocument, 'width' | 'height'>): number {
  return Math.max(8, Math.round(Math.max(doc.width, doc.height) / 80));
}
