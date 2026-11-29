import { ClipOp, ImageFormat, Skia, type SkImage } from '@shopify/react-native-skia';
import { zipSync } from 'fflate';

import type { GraphicDocument } from '@/engine/documents';
import { isEffectivelyVisible, type Layer } from '@/engine/layers';

import { drawDocument, type RenderResources } from './drawDocument';
import { exportFileName, missingResources } from './export';

/**
 * Exports de la phase 8 : tranches, calques en fichiers, sélection, PDF.
 * Plusieurs fichiers sont réunis dans une archive ZIP (un seul fichier à
 * partager ou à télécharger, sur toutes les plateformes).
 */

export interface FileResult {
  bytes: Uint8Array;
  fileName: string;
  mimeType: 'image/png' | 'application/zip' | 'application/pdf';
}

type Rect = { x: number; y: number; width: number; height: number };

function check(doc: GraphicDocument, resources: RenderResources): void {
  const missing = missingResources(doc, resources);
  if (missing.length > 0) throw new Error(`Calques pas encore prêts : ${missing.join(', ')}. Réessayez dans un instant.`);
}

/** Rend une zone du document (option : découpée par un contour SVG). */
export function renderRegion(doc: GraphicDocument, rect: Rect, resources: RenderResources, clip?: string | null): SkImage {
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  const surface = Skia.Surface.Make(w, h);
  if (!surface) throw new Error(`Impossible de créer une image de ${w} × ${h} px.`);
  const canvas = surface.getCanvas();
  canvas.translate(-Math.round(rect.x), -Math.round(rect.y));
  const path = clip ? Skia.Path.MakeFromSVGString(clip) : null;
  if (path) canvas.clipPath(path, ClipOp.Intersect, true);
  drawDocument(canvas, doc, resources);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  return image;
}

function png(image: SkImage): Uint8Array {
  const bytes = image.encodeToBytes(ImageFormat.PNG, 100);
  if (!bytes || bytes.length === 0) throw new Error('L’encodage de l’image a échoué.');
  return bytes;
}

const base = (doc: GraphicDocument) => exportFileName(doc.name, 'png').replace(/\.png$/, '');
const two = (n: number) => String(n).padStart(2, '0');

/** Fichier › Exporter les tranches : une image PNG par tranche, réunies dans un ZIP. */
export function exportSlices(doc: GraphicDocument, resources: RenderResources): FileResult {
  const slices = doc.slices ?? [];
  if (slices.length === 0) throw new Error('Aucune tranche : tracez-en avec l’outil Tranche (C).');
  check(doc, resources);
  const files: Record<string, Uint8Array> = {};
  slices.forEach((s, i) => {
    files[`${base(doc)}_${two(i + 1)}.png`] = png(renderRegion(doc, s, resources));
  });
  return { bytes: zipSync(files, { level: 0 }), fileName: `${base(doc)} - tranches.zip`, mimeType: 'application/zip' };
}

/** Fichier › Exporter les calques en fichiers : chaque calque visible de premier niveau seul, sur fond transparent. */
export function exportLayers(doc: GraphicDocument, resources: RenderResources): FileResult {
  check(doc, resources);
  const top = doc.layers.filter((l) => l.parentId === null && isEffectivelyVisible(doc, l.id) && l.type !== 'adjustment');
  if (top.length === 0) throw new Error('Aucun calque visible à exporter.');
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  top.forEach((layer, i) => {
    const ids = new Set([layer.id, ...descendants(doc.layers, layer.id)]);
    const solo: GraphicDocument = { ...doc, background: 'transparent', layers: doc.layers.filter((l) => ids.has(l.id)) };
    let name = `${two(i + 1)} ${exportFileName(layer.name, 'png')}`;
    while (used.has(name)) name = `_${name}`;
    used.add(name);
    files[name] = png(renderRegion(solo, { x: 0, y: 0, width: doc.width, height: doc.height }, resources));
  });
  return { bytes: zipSync(files, { level: 0 }), fileName: `${base(doc)} - calques.zip`, mimeType: 'application/zip' };
}

function descendants(layers: readonly Layer[], id: string): string[] {
  const out: string[] = [];
  for (const l of layers) if (l.parentId === id) out.push(l.id, ...descendants(layers, l.id));
  return out;
}

/** Fichier › Exporter la sélection : la zone sélectionnée (image visible), transparente hors du contour. */
export function exportSelection(doc: GraphicDocument, bounds: Rect | null, resources: RenderResources): FileResult {
  if (!doc.selection || !bounds) throw new Error('Rien n’est sélectionné.');
  check(doc, resources);
  const image = renderRegion({ ...doc }, bounds, resources, doc.selection);
  return { bytes: png(image), fileName: `${base(doc)} - sélection.png`, mimeType: 'image/png' };
}

// ---------------------------------------------------------------------------
// PDF (une page, image JPEG ; taille d'après la résolution du document)
// ---------------------------------------------------------------------------

const enc = (t: string) => {
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i += 1) out[i] = t.charCodeAt(i) & 0xff;
  return out;
};

/** Construit un PDF d'une page contenant l'image JPEG (largeur et hauteur en points). */
export function buildPdf(jpeg: Uint8Array, pixelWidth: number, pixelHeight: number, pageWidth: number, pageHeight: number, title: string): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    length += b.length;
  };
  const obj = (n: number, body: string | Uint8Array[]) => {
    offsets[n] = length;
    if (typeof body === 'string') push(enc(`${n} 0 obj\n${body}\nendobj\n`));
    else {
      push(enc(`${n} 0 obj\n`));
      body.forEach(push);
      push(enc('\nendobj\n'));
    }
  };
  const w = pageWidth.toFixed(2);
  const h = pageHeight.toFixed(2);
  const safeTitle = title.replace(/[()\\]/g, ' ').replace(/[^\x20-\x7E]/g, '?');
  push(enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [enc(`<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, enc('\nendstream')]);
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  obj(6, `<< /Title (${safeTitle}) /Producer (ZENORA DESIGN) >>`);
  const xref = length;
  let table = `xref\n0 7\n0000000000 65535 f \n`;
  for (let n = 1; n <= 6; n += 1) table += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  push(enc(`${table}trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Fichier › Exporter en PDF : l'image visible (fond blanc sous la transparence), à la taille d'impression. */
export function exportPdf(doc: GraphicDocument, resources: RenderResources, quality = 92): FileResult {
  check(doc, resources);
  const surface = Skia.Surface.Make(doc.width, doc.height);
  if (!surface) throw new Error('Image trop grande pour cet appareil.');
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color('#FFFFFF'));
  drawDocument(canvas, doc, resources);
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.dispose();
  const jpeg = image.encodeToBytes(ImageFormat.JPEG, quality);
  if (!jpeg || jpeg.length === 0) throw new Error('L’encodage JPEG a échoué.');
  const dpi = doc.resolution ?? 72;
  const pdf = buildPdf(jpeg, doc.width, doc.height, (doc.width / dpi) * 72, (doc.height / dpi) * 72, doc.name);
  return { bytes: pdf, fileName: `${base(doc)}.pdf`, mimeType: 'application/pdf' };
}
