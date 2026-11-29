import type { ToolId, ToolStroke } from '@/engine/canvas';
import type { GraphicDocument } from '@/engine/documents';
import { LayerError, addLayer, createPixelLayer, findLayer } from '@/engine/layers';
import { colorMask, maskToSelection, rasterize, sampleColor, snapToEdges, type ImageLookup, type TileSink } from '@/engine/pixels';
import {
  bucketFill,
  clearSelection,
  copySelection,
  fillSelection,
  flattenImage,
  gradientStroke,
  mergeDown,
  mergeVisible,
  paintStroke,
  pasteImage,
  rasterizeLayer,
  strokeSelection,
  type ClipboardImage,
} from '@/engine/pixels/operations';
import type { RenderResources } from '@/engine/renderer';
import { combineSelection, lassoPath, setSelection } from '@/engine/selection';
import { producedImages } from '@/features/rendering/tileCache';
import { saveTileFile } from '@/services/pixels/tileFiles';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { createLocalId } from '@/utils/id';

/**
 * Outils de pixels (phase 4) : pinceau, crayon, gomme, gomme magique, pot de
 * peinture, dégradé, pipette, baguette magique, sélection rapide, lasso
 * magnétique ; commandes Couper / Copier / Coller, Remplir, Contour,
 * Pixelliser, Fusionner, Aplatir. Chaque action est une étape d'historique.
 */

/** Tuiles : fichier (appareil) ou URI data: (web), gardées décodées pour l'affichage immédiat. */
export const tileSink: TileSink = {
  save(image) {
    const uri = saveTileFile(image);
    producedImages.set(uri, image);
    return uri;
  },
};

/** Images décodées + celles produites depuis le dernier rendu. */
function lookup(resources: RenderResources): ImageLookup {
  return { get: (uri) => resources.images.get(uri) ?? producedImages.get(uri) };
}

/** Presse-papiers des pixels (mémoire de l'application, pas celui du système). */
let clipboard: ClipboardImage | null = null;
export const hasPixelClipboard = () => clipboard !== null;

export interface PixelDeps {
  documentId: string;
  run: (operation: (d: GraphicDocument) => GraphicDocument, label: string) => boolean;
  /** Combine une forme de sélection selon le mode courant. */
  select: (shape: string | null, label: string) => boolean;
  resources: () => RenderResources;
  setNotice: (message: string | null) => void;
  doc: () => GraphicDocument | undefined;
}

const ws = () => useWorkspaceStore.getState();
const selectedId = () => useEditorUiStore.getState().selectedLayerId;

/**
 * Calque de pixels où peindre : le calque actif s'il est de pixels, sinon un
 * nouveau calque créé au-dessus (dans la même étape d'historique).
 */
function withPaintLayer(d: GraphicDocument, paint: (d: GraphicDocument, id: string) => GraphicDocument): GraphicDocument {
  const id = selectedId();
  const current = id ? findLayer(d, id) : undefined;
  if (current?.type === 'pixel') return paint(d, current.id);
  const fresh = createPixelLayer(d, createLocalId('layer'));
  const layer = { ...fresh, parentId: current?.type === 'group' ? current.id : (current?.parentId ?? null) };
  const next = paint(addLayer(d, layer, current?.id ?? null), layer.id);
  useEditorUiStore.getState().selectLayer(layer.id);
  return next;
}

const PIXEL_TOOLS: readonly ToolId[] = ['brush', 'pencil', 'eraser', 'magic-eraser', 'paint-bucket', 'gradient', 'eyedropper', 'magic-wand', 'quick-select', 'lasso-magnetic'];

export function isPixelTool(tool: ToolId): boolean {
  return PIXEL_TOOLS.includes(tool);
}

/** Geste d'un outil de pixels sur la toile. */
export function pixelToolStroke(deps: PixelDeps, tool: ToolId, stroke: ToolStroke): void {
  const d = deps.doc();
  if (!d) return;
  const p = ws().paint;
  const resources = deps.resources();
  const ctx = { images: lookup(resources), sink: tileSink };
  const points = stroke.type === 'path' ? stroke.points : stroke.type === 'tap' ? [{ x: stroke.x, y: stroke.y }] : [];

  switch (tool) {
    case 'brush':
    case 'pencil': {
      if (points.length === 0) return;
      const brush =
        tool === 'pencil'
          ? { color: ws().foreground, size: p.pencilSize, hardness: 1, opacity: 1, aliased: true }
          : { color: ws().foreground, size: p.brushSize, hardness: p.brushHardness / 100, opacity: p.brushOpacity / 100 };
      deps.run((x) => withPaintLayer(x, (y, id) => paintStroke(y, id, points, brush, false, ctx)), tool === 'pencil' ? 'Crayon' : 'Pinceau');
      return;
    }
    case 'eraser': {
      if (points.length === 0) return;
      const id = selectedId();
      deps.run(
        (x) => paintStroke(x, id ?? '', points, { color: '#000000', size: p.eraserSize, hardness: p.eraserHardness / 100, opacity: p.eraserOpacity / 100 }, true, ctx),
        'Gomme',
      );
      return;
    }
    case 'magic-eraser':
    case 'paint-bucket': {
      if (stroke.type !== 'tap') return;
      const opts = { tolerance: p.tolerance, contiguous: p.contiguous, sampleAll: p.sampleAll };
      if (tool === 'paint-bucket') {
        deps.run((x) => withPaintLayer(x, (y, id) => bucketFill(y, id, stroke, ws().foreground, opts, resources, ctx)), 'Pot de peinture');
        return;
      }
      // Gomme magique : la zone de couleur proche, effacée du calque actif.
      deps.run((x) => {
        const id = selectedId() ?? '';
        const raster = rasterize(x, opts.sampleAll ? 'all' : x.layers.filter((l) => l.id === id).map((l) => ({ ...l, parentId: null })), resources);
        const region = maskToSelection(colorMask(raster, stroke, opts.tolerance, opts.contiguous), raster.width, raster.height, raster.scale, x);
        if (!region) return x;
        const inside = x.selection ? combineSelection(x.selection, region, 'intersect') : region;
        if (!inside) return x;
        const cleared = clearSelection({ ...x, selection: inside, selectionFeather: 0 }, id, ctx);
        return { ...cleared, selection: x.selection, selectionFeather: x.selectionFeather };
      }, 'Gomme magique');
      return;
    }
    case 'gradient': {
      if (stroke.type !== 'box') return;
      deps.run(
        (x) => withPaintLayer(x, (y, id) => gradientStroke(y, id, { x: stroke.x0, y: stroke.y0 }, { x: stroke.x1, y: stroke.y1 }, [ws().foreground, ws().background], p.gradientKind, ctx)),
        'Dégradé',
      );
      return;
    }
    case 'eyedropper': {
      if (stroke.type !== 'tap') return;
      const color = sampleColor(d, resources, stroke.x, stroke.y);
      if (color) ws().setForeground(color);
      else deps.setNotice('Pipette : pixel transparent ou hors du document.');
      return;
    }
    case 'magic-wand':
    case 'quick-select': {
      if (points.length === 0) return;
      const raster = rasterize(d, p.sampleAll ? 'all' : d.layers.filter((l) => l.id === selectedId()).map((l) => ({ ...l, parentId: null })), resources);
      // Sélection rapide : les zones de couleur proche sous le tracé, réunies.
      const mask = new Uint8Array(raster.width * raster.height);
      const samples = tool === 'magic-wand' ? points.slice(0, 1) : points.filter((_, i) => i % 3 === 0);
      for (const pt of samples) {
        const ix = Math.floor(pt.x * raster.scale);
        const iy = Math.floor(pt.y * raster.scale);
        if (ix < 0 || iy < 0 || ix >= raster.width || iy >= raster.height || mask[iy * raster.width + ix]) continue;
        const m = colorMask(raster, pt, p.tolerance, tool === 'quick-select' ? true : p.contiguous);
        for (let i = 0; i < m.length; i += 1) if (m[i]) mask[i] = 1;
      }
      const shape = maskToSelection(mask, raster.width, raster.height, raster.scale, d);
      if (tool === 'quick-select' && ws().selectionMode === 'new' && d.selection) {
        // Comme sur ordinateur : la sélection rapide ajoute à la sélection existante.
        deps.run((x) => setSelection(x, combineSelection(x.selection, shape, 'add')), 'Sélection rapide');
      } else deps.select(shape, tool === 'magic-wand' ? 'Baguette magique' : 'Sélection rapide');
      return;
    }
    case 'lasso-magnetic': {
      if (stroke.type !== 'path') return;
      const raster = rasterize(d, 'all', resources);
      deps.select(lassoPath(snapToEdges(stroke.points, raster, p.edgeRadius)), 'Lasso magnétique');
      return;
    }
    default:
  }
}

/** Commandes des menus Édition et Calque qui touchent aux pixels. */
export function pixelCommands(deps: PixelDeps) {
  const ctx = () => ({ images: lookup(deps.resources()), sink: tileSink });
  const guard = (f: () => void) => {
    try {
      f();
    } catch (e) {
      deps.setNotice(e instanceof Error ? e.message : String(e));
    }
  };
  return {
    copy: (merged = false) =>
      guard(() => {
        const d = deps.doc();
        if (!d) return;
        clipboard = copySelection(d, selectedId(), merged, deps.resources());
        deps.setNotice(merged ? 'Image visible copiée.' : 'Copié.');
      }),
    cut: () =>
      guard(() => {
        const d = deps.doc();
        if (!d) return;
        if (!d.selection) throw new LayerError('Couper : faites d’abord une sélection.', 'invalid');
        const copied = copySelection(d, selectedId(), false, deps.resources());
        if (deps.run((x) => clearSelection(x, selectedId() ?? '', ctx()), 'Couper')) clipboard = copied;
      }),
    paste: () => {
      if (!clipboard) {
        deps.setNotice('Le presse-papiers est vide : copiez d’abord une zone.');
        return;
      }
      const clip = clipboard;
      const id = createLocalId('layer');
      if (deps.run((x) => pasteImage(x, clip, id, tileSink, selectedId()), 'Coller')) useEditorUiStore.getState().selectLayer(id);
    },
    clear: () => deps.run((x) => clearSelection(x, selectedId() ?? '', ctx()), 'Effacer'),
    fill: (color: string, opacity = 1) => deps.run((x) => withPaintLayer(x, (y, id) => fillSelection(y, id, color, ctx(), opacity)), 'Remplir'),
    stroke: (color: string, width: number) => deps.run((x) => strokeSelection(x, selectedId() ?? '', color, width, ctx()), 'Contour'),
    rasterize: (id: string) => deps.run((x) => rasterizeLayer(x, id, deps.resources(), tileSink), 'Pixelliser le calque'),
    mergeDown: (id: string) => deps.run((x) => mergeDown(x, id, deps.resources(), tileSink), 'Fusionner vers le bas'),
    mergeVisible: () => {
      const id = createLocalId('layer');
      if (deps.run((x) => mergeVisible(x, deps.resources(), tileSink, id), 'Fusionner les calques visibles')) useEditorUiStore.getState().selectLayer(id);
    },
    flatten: () => {
      const id = createLocalId('layer');
      if (deps.run((x) => flattenImage(x, deps.resources(), tileSink, id), 'Aplatir l’image')) useEditorUiStore.getState().selectLayer(id);
    },
    colorRange: (tolerance: number) => {
      const d = deps.doc();
      if (!d) return 'Aucun document.';
      const color = ws().foreground;
      const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      const raster = rasterize(d, 'all', deps.resources());
      const shape = maskToSelection(colorMask(raster, null, tolerance, false, [...rgb, 255]), raster.width, raster.height, raster.scale, d);
      if (!shape) return 'Aucun pixel de cette couleur (essayez une tolérance plus grande).';
      deps.run((x) => setSelection(x, shape), 'Plage de couleurs');
      return null;
    },
  };
}

