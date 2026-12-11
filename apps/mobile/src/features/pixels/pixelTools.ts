import type { ToolId, ToolStroke } from '@/engine/canvas';
import type { GraphicDocument } from '@/engine/documents';
import { LayerError, addLayer, createPixelLayer, findLayer, type LayerEffects } from '@/engine/layers';
import { applyAdjustment, applyFilter, type AdjustKind, type AdjustParams, type FilterKind, type FilterParams } from '@/engine/adjust';
import { Skia, type SkImage } from '@shopify/react-native-skia';

import { colorMask, maskToSelection, rasterize, renderLayersImage, sampleColor, snapToEdges, type BrushSettings, type ImageLookup, type TileSink } from '@/engine/pixels';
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
  backgroundEraseStroke,
  historyStroke,
  magicErase,
  resolvePixelTarget,
  maskTilesToSelection,
  paintMaskTiles,
  selectionToMaskTiles,
  addLayerMask,
  applyLayerMask,
  applyPixelFunction,
  deleteLayerMask,
  paintMaskStroke,
  setClipped,
  setLayerEffects,
  setLayerMaskEnabled,
  retouchStroke,
  type ClipboardImage,
  type RetouchKind,
  editableLayerAt,
  seeing,
} from '@/engine/pixels/operations';
import type { RenderResources } from '@/engine/renderer';
import { combineSelection, lassoPath, setSelection } from '@/engine/selection';
import { currentResources, pinnedImages, producedImages } from '@/features/rendering/tileCache';
import { useDocumentStore } from '@/stores/documentStore';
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
  // Calque image : on peint dedans (converti en pixels), comme sur ordinateur.
  if (current?.type === 'image') return withEditableLayer(d, currentResources(), { images: lookup(currentResources()), sink: tileSink }, paint);
  const fresh = createPixelLayer(d, createLocalId('layer'));
  const layer = { ...fresh, parentId: current?.type === 'group' ? current.id : (current?.parentId ?? null) };
  const next = paint(addLayer(d, layer, current?.id ?? null), layer.id);
  // Sélectionné une fois le document mis à jour (voir selectCreatedLayer).
  createdLayer = layer.id;
  return next;
}

let createdLayer: string | null = null;
/** Explication à afficher après une action qui a dû convertir le calque (image, arrière-plan). */
let conversionNotice: string | null = null;

/**
 * Calque modifié par un outil de pixels (gomme, gomme magique, retouche,
 * réglages…) : le calque actif, rendu modifiable si besoin (image → pixels ;
 * sans calque actif, l'arrière-plan devient un calque). Un calque qui ne
 * peut pas l'être (texte, forme…) est refusé avec une explication.
 */
function withEditableLayer(
  d: GraphicDocument,
  resources: RenderResources,
  ctx: { images: ImageLookup; sink: TileSink },
  edit: (d: GraphicDocument, id: string) => GraphicDocument,
  path?: readonly { x: number; y: number }[],
): GraphicDocument {
  // Gommes et retouche : on agit sur ce qui est visible sous le doigt. Sans
  // cela, sans calque actif (ou avec un calque caché ou vide à cet endroit),
  // l'outil modifiait un calque invisible et rien ne changeait à l'écran.
  const selected = selectedId();
  const hit = path ? topLayerAlong(d, path, seeing(resources, ctx).images) : null;
  const switched = hit && hit !== selected ? hit : null;
  const target = resolvePixelTarget(d, switched ?? selected, resources, ctx, createLocalId('layer'));
  const notes: string[] = [];
  if (switched) {
    const name = findLayer(d, switched)?.name ?? 'ce calque';
    const before = selected ? findLayer(d, selected) : undefined;
    notes.push(before ? `Action sur « ${name} », le calque visible sous le doigt (« ${before.name} » n’y a rien de visible).` : `Action sur « ${name} », le calque visible sous le doigt.`);
    createdLayer = target.id;
  }
  if (target.change === 'background-converted') {
    createdLayer = target.id;
    notes.push('L’arrière-plan est devenu un calque de pixels (« Arrière-plan ») pour pouvoir être modifié.');
  } else if (target.change === 'image-rasterized') {
    notes.push('Le calque image a été converti en calque de pixels pour pouvoir être modifié.');
  }
  conversionNotice = notes.length ? notes.join(' ') : null;
  return edit(target.doc, target.id);
}

/**
 * Calque le plus haut que le trajet du doigt traverse (32 points au plus) :
 * un geste commencé sur le fond et qui passe sur la photo agit sur la photo.
 */
function topLayerAlong(d: GraphicDocument, path: readonly { x: number; y: number }[], images: ImageLookup): string | null {
  const step = Math.max(1, Math.ceil(path.length / 32));
  let best: string | null = null;
  let bestIndex = -1;
  for (let i = 0; i < path.length; i += step) {
    const id = editableLayerAt(d, path[i] as { x: number; y: number }, images);
    const index = id ? d.layers.findIndex((l) => l.id === id) : -1;
    if (index > bestIndex) {
      best = id;
      bestIndex = index;
    }
  }
  return best;
}

/** Après une action réussie : sélectionne le calque de pixels qu'elle a créé, s'il y en a un. */
function selectCreatedLayer(): void {
  if (createdLayer) useEditorUiStore.getState().selectLayer(createdLayer);
  createdLayer = null;
}

const RETOUCH: readonly RetouchKind[] = ['blur', 'sharpen', 'smudge', 'dodge', 'burn', 'sponge', 'clone-stamp', 'pattern-stamp', 'spot-healing', 'healing', 'color-replace', 'mixer-brush'];
const RETOUCH_LABELS: Record<RetouchKind, string> = {
  blur: 'Flou',
  sharpen: 'Netteté',
  smudge: 'Doigt',
  dodge: 'Densité moins',
  burn: 'Densité plus',
  sponge: 'Éponge',
  'clone-stamp': 'Tampon de duplication',
  'pattern-stamp': 'Tampon de motif',
  'spot-healing': 'Correcteur localisé',
  healing: 'Correcteur',
  'color-replace': 'Remplacement de couleur',
  'mixer-brush': 'Pinceau mélangeur',
};

const PIXEL_TOOLS: readonly ToolId[] = [
  'brush',
  'pencil',
  'eraser',
  'magic-eraser',
  'paint-bucket',
  'gradient',
  'eyedropper',
  'magic-wand',
  'quick-select',
  'lasso-magnetic',
  'background-eraser',
  'history-brush',
  ...RETOUCH,
];

export function isPixelTool(tool: ToolId): boolean {
  return PIXEL_TOOLS.includes(tool);
}

/** Geste d'un outil de pixels sur la toile. */
export function pixelToolStroke(input: PixelDeps, tool: ToolId, stroke: ToolStroke): void {
  const deps = withSelection(input);
  const d = deps.doc();
  if (!d) return;
  const p = ws().paint;
  const resources = deps.resources();
  const ctx = { images: lookup(resources), sink: tileSink };
  const points = stroke.type === 'path' ? stroke.points : stroke.type === 'tap' ? [{ x: stroke.x, y: stroke.y }] : [];

  // Mode Masque : pinceau, crayon et gomme peignent la sélection (blanc ajoute, noir retire).
  const quick = ws().quickMask;
  if (quick && (tool === 'brush' || tool === 'pencil' || tool === 'eraser') && points.length > 0) {
    const size = tool === 'pencil' ? p.pencilSize : tool === 'eraser' ? p.eraserSize : p.brushSize;
    const hardness = tool === 'pencil' ? 1 : (tool === 'eraser' ? p.eraserHardness : p.brushHardness) / 100;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(ws().foreground.slice(i, i + 2), 16) || 0) as [number, number, number];
    const reveal = tool !== 'eraser' && 0.299 * r + 0.587 * g + 0.114 * b >= 128;
    const tiles = paintMaskTiles(d, quick, points, { color: '#FFFFFF', size, hardness, opacity: 1 }, reveal, ctx);
    for (const uri of Object.values(tiles)) pinnedImages.add(uri);
    ws().setQuickMask(tiles);
    return;
  }
  // Masque de fusion en cours d'édition : pinceau, crayon et gomme peignent dans le masque.
  const maskId = selectedId();
  if (ws().maskEditing && maskId && (tool === 'brush' || tool === 'pencil' || tool === 'eraser') && points.length > 0) {
    const size = tool === 'pencil' ? p.pencilSize : tool === 'eraser' ? p.eraserSize : p.brushSize;
    const hardness = tool === 'pencil' ? 1 : (tool === 'eraser' ? p.eraserHardness : p.brushHardness) / 100;
    const opacity = tool === 'pencil' ? 1 : (tool === 'eraser' ? p.eraserOpacity : p.brushOpacity) / 100;
    const color = tool === 'eraser' ? '#000000' : ws().foreground;
    deps.run((x) => paintMaskStroke(x, maskId, points, { color, size, hardness, opacity }, ctx), 'Peindre le masque');
    return;
  }
  if ((RETOUCH as readonly string[]).includes(tool)) {
    const kind = tool as RetouchKind;
    const st = ws();
    if ((kind === 'clone-stamp' || kind === 'healing') && st.pickingSource) {
      if (stroke.type !== 'tap') return;
      st.setCloneState({ cloneSource: { x: stroke.x, y: stroke.y }, pickingSource: false, cloneOffset: null });
      deps.setNotice('Source définie : peignez à l’endroit à corriger.');
      return;
    }
    if (points.length === 0) return;
    let offset = st.cloneOffset;
    if ((kind === 'clone-stamp' || kind === 'healing') && st.cloneSource && !offset) {
      const first = points[0] as { x: number; y: number };
      offset = { dx: st.cloneSource.x - first.x, dy: st.cloneSource.y - first.y };
      st.setCloneState({ cloneOffset: offset });
    }
    const brush = { color: '#000000', size: p.brushSize, hardness: p.brushHardness / 100, opacity: p.brushOpacity / 100, spacing: p.brushSpacing, smoothing: p.brushSmoothing, tip: p.brushTip };
    deps.run(
      (x) =>
        withEditableLayer(
          x,
          resources,
          ctx,
          (y, id) => retouchStroke(y, id, kind, points, brush, { strength: p.strength, sourceOffset: offset, foreground: st.foreground, background: st.background }, resources, ctx),
          points,
        ),
      RETOUCH_LABELS[kind],
    );
    return;
  }
  switch (tool) {
    case 'history-brush': {
      if (points.length === 0) return;
      void historyBrush(deps, points, { color: '#000000', size: p.brushSize, hardness: p.brushHardness / 100, opacity: p.brushOpacity / 100 }, resources);
      return;
    }
    case 'background-eraser': {
      if (points.length === 0) return;
      deps.run(
        (x) =>
          withEditableLayer(
            x,
            resources,
            ctx,
            (y, id) => backgroundEraseStroke(y, id, points, { color: '#000000', size: p.eraserSize, hardness: p.eraserHardness / 100, opacity: p.eraserOpacity / 100 }, p.tolerance, resources, ctx),
            points,
          ),
        'Gomme d’arrière-plan',
      );
      return;
    }
    case 'brush':
    case 'pencil': {
      if (points.length === 0) return;
      const brush =
        tool === 'pencil'
          ? { color: ws().foreground, size: p.pencilSize, hardness: 1, opacity: p.brushOpacity / 100, aliased: true, mode: p.brushMode, spacing: 5, tip: p.brushTip }
          : {
              color: ws().foreground,
              size: p.brushSize,
              hardness: p.brushHardness / 100,
              opacity: p.brushOpacity / 100,
              flow: p.brushFlow / 100,
              spacing: p.brushSpacing,
              smoothing: p.brushSmoothing,
              tip: p.brushTip,
              mode: p.brushMode,
            };
      deps.run((x) => withPaintLayer(x, (y, id) => paintStroke(y, id, points, brush, false, ctx)), tool === 'pencil' ? 'Crayon' : 'Pinceau');
      return;
    }
    case 'eraser': {
      if (points.length === 0) return;
      deps.run(
        (x) =>
          withEditableLayer(x, resources, ctx, (y, id) =>
            paintStroke(
              y,
              id,
              points,
              { color: '#000000', size: p.eraserSize, hardness: p.eraserHardness / 100, opacity: p.eraserOpacity / 100, flow: p.eraserFlow / 100, spacing: p.brushSpacing, smoothing: p.brushSmoothing, tip: p.brushTip },
              true,
              ctx,
            ),
            points,
          ),
        'Gomme',
      );
      return;
    }
    case 'magic-eraser':
    case 'paint-bucket': {
      if (stroke.type !== 'tap') return;
      const opts = { tolerance: p.tolerance, contiguous: p.contiguous, sampleAll: p.sampleAll, antialias: p.antialias, opacity: p.fillOpacity / 100 };
      if (tool === 'paint-bucket') {
        deps.run((x) => withPaintLayer(x, (y, id) => bucketFill(y, id, stroke, ws().foreground, opts, resources, ctx)), 'Pot de peinture');
        return;
      }
      // Gomme magique : vrai effacement des pixels de couleur proche sur le calque actif.
      let ratio = -1;
      const ok = deps.run(
        (x) =>
          withEditableLayer(
            x,
            resources,
            ctx,
            (y, id) => {
              const out = magicErase(y, id, stroke, opts, resources, ctx);
              ratio = out.erasedRatio;
              return out.doc;
            },
            [stroke],
          ),
        'Gomme magique',
      );
      if (ok && ratio === 0) deps.setNotice('Gomme magique : aucun pixel à effacer à cet endroit (déjà transparent ?).');
      else if (ok && ratio >= 0.85)
        deps.setNotice(`Gomme magique : ${Math.round(ratio * 100)} % du calque effacé. Annuler (Ctrl+Z) si ce n’était pas voulu ; baissez la tolérance pour une zone plus petite.`);
      return;
    }
    case 'gradient': {
      if (stroke.type !== 'box') return;
      deps.run(
        (x) =>
          withPaintLayer(x, (y, id) =>
            gradientStroke(y, id, { x: stroke.x0, y: stroke.y0 }, { x: stroke.x1, y: stroke.y1 }, [ws().foreground, ws().background], p.gradientKind, ctx, {
              opacity: p.gradientOpacity / 100,
              reverse: p.gradientReverse,
              toTransparent: p.gradientTransparent,
            }),
          ),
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

/**
 * Pinceau historique : l'état d'origine est l'état le plus ancien gardé dans
 * l'historique (à l'ouverture du document, tant que l'historique ne l'a pas
 * retiré). Ses tuiles peuvent ne plus être décodées : on les relit d'abord.
 */
async function historyBrush(deps: PixelDeps, points: readonly { x: number; y: number }[], brush: BrushSettings, resources: RenderResources): Promise<void> {
  const id = selectedId();
  const history = useDocumentStore.getState().histories[deps.documentId];
  // Source : l'état choisi dans le panneau Historique (s'il y est encore), sinon le plus ancien.
  const chosen = ws().historySource;
  const origin = chosen && history?.states.some((st) => st.doc === chosen) ? chosen : history?.states[0]?.doc;
  const old = id && origin ? findLayer(origin, id) : undefined;
  if (!id || !origin || !old) {
    deps.setNotice('Pinceau historique : ce calque n’existait pas dans l’état d’origine.');
    return;
  }
  const uris = [...new Set(origin.layers.flatMap((l) => [...(l.type === 'pixel' ? Object.values(l.tiles) : l.type === 'image' ? [l.asset.uri] : [])]))];
  const images = new Map<string, SkImage>();
  for (const uri of uris) {
    const known = resources.images.get(uri) ?? producedImages.get(uri);
    if (known) {
      images.set(uri, known);
      continue;
    }
    try {
      const decoded = Skia.Image.MakeImageFromEncoded(await Skia.Data.fromURI(uri));
      if (decoded) images.set(uri, decoded);
    } catch {
      // Tuile illisible : elle restera transparente dans la source.
    }
  }
  const source = renderLayersImage(origin, [{ ...old, parentId: null, opacity: 1, blendMode: 'normal', visible: true } as typeof old], { ...resources, images });
  deps.run((x) => historyStroke(x, id, points, brush, source, { images: lookup(deps.resources()), sink: tileSink }), 'Pinceau historique');
}

/** Mode Masque : entrer (la sélection devient un masque peint en rouge) ou sortir (le masque redevient la sélection). */
export function toggleQuickMask(deps: PixelDeps): void {
  const d = deps.doc();
  if (!d) return;
  const quick = ws().quickMask;
  const ctx = { images: lookup(deps.resources()), sink: tileSink };
  if (!quick) {
    const tiles = selectionToMaskTiles(d, ctx);
    for (const uri of Object.values(tiles)) pinnedImages.add(uri);
    ws().setQuickMask(tiles);
    deps.setNotice('Mode Masque : peignez en blanc pour sélectionner, en noir pour retirer.');
    return;
  }
  const selection = maskTilesToSelection(d, quick, ctx.images);
  ws().setQuickMask(null);
  pinnedImages.clear();
  deps.run((x) => setSelection(x, selection), 'Mode Masque');
}

/** Commandes des menus Édition et Calque qui touchent aux pixels. */
/** Les actions sélectionnent le calque de pixels qu'elles ont dû créer. */
function withSelection(deps: PixelDeps): PixelDeps {
  return {
    ...deps,
    run: (op, label) => {
      createdLayer = null;
      conversionNotice = null;
      const ok = deps.run(op, label);
      if (ok) {
        selectCreatedLayer();
        if (conversionNotice) deps.setNotice(conversionNotice);
      } else createdLayer = null;
      conversionNotice = null;
      return ok;
    },
  };
}

/**
 * Traitement lourd : l'indicateur s'affiche d'abord (deux images d'écran),
 * puis le calcul s'exécute. Le calcul reste sur le fil JavaScript : l'écran
 * ne répond pas pendant ce temps, mais l'utilisateur sait pourquoi.
 */
export function heavy(label: string, work: () => void): void {
  ws().setBusyLabel(label);
  setTimeout(() => {
    try {
      work();
    } finally {
      ws().setBusyLabel(null);
    }
  }, 60);
}

export function pixelCommands(input: PixelDeps) {
  const deps = withSelection(input);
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
    paste: (inPlace = false) => {
      if (!clipboard) {
        deps.setNotice('Le presse-papiers est vide : copiez d’abord une zone.');
        return;
      }
      const clip = clipboard;
      const id = createLocalId('layer');
      const label = inPlace ? 'Coller sur place' : 'Coller';
      if (deps.run((x) => pasteImage(x, clip, id, tileSink, selectedId(), inPlace), label)) useEditorUiStore.getState().selectLayer(id);
    },
    hasClipboard: () => clipboard !== null,
    clear: () => deps.run((x) => withEditableLayer(x, deps.resources(), ctx(), (y, id) => clearSelection(y, id, ctx())), 'Effacer'),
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
    /** Image › Réglages (sur les pixels du calque actif, dans la sélection). */
    adjust: (kind: AdjustKind, params: AdjustParams, label: string) =>
      heavy(label, () => deps.run((x) => withEditableLayer(x, deps.resources(), ctx(), (y, id) => applyPixelFunction(y, id, (data) => applyAdjustment(data, kind, params), ctx())), label)),
    /** Filtre (sur les pixels du calque actif, dans la sélection). */
    filter: (kind: FilterKind, params: FilterParams, label: string) =>
      heavy(label, () => deps.run((x) => withEditableLayer(x, deps.resources(), ctx(), (y, id) => applyPixelFunction(y, id, (data, w, h) => applyFilter(data, w, h, kind, params), ctx())), label)),
    setClipped: (id: string, clipped: boolean) => deps.run((x) => setClipped(x, id, clipped), clipped ? 'Créer un masque d’écrêtage' : 'Libérer le masque d’écrêtage'),
    addMask: (id: string, mode: 'reveal' | 'hide' | 'selection') => deps.run((x) => addLayerMask(x, id, mode, ctx()), 'Ajouter un masque de fusion'),
    deleteMask: (id: string) => {
      ws().setMaskEditing(false);
      return deps.run((x) => deleteLayerMask(x, id), 'Supprimer le masque de fusion');
    },
    applyMask: (id: string) => {
      ws().setMaskEditing(false);
      return heavy('Appliquer le masque de fusion', () => deps.run((x) => applyLayerMask(x, id, ctx()), 'Appliquer le masque de fusion'));
    },
    setMaskEnabled: (id: string, enabled: boolean) => deps.run((x) => setLayerMaskEnabled(x, id, enabled), enabled ? 'Activer le masque de fusion' : 'Désactiver le masque de fusion'),
    setEffects: (id: string, effects: LayerEffects | null) => deps.run((x) => setLayerEffects(x, id, effects), 'Style de calque'),
    /** Panneau Couches : pixels dont la couche (ou la luminosité) est claire. */
    channelSelection: (channel: 'rgb' | 'r' | 'g' | 'b') => {
      const d = deps.doc();
      if (!d) return;
      const raster = rasterize(d, 'all', deps.resources());
      const mask = new Uint8Array(raster.width * raster.height);
      for (let i = 0; i < mask.length; i += 1) {
        const o = i * 4;
        const v =
          channel === 'r' ? raster.data[o]! : channel === 'g' ? raster.data[o + 1]! : channel === 'b' ? raster.data[o + 2]! : 0.299 * raster.data[o]! + 0.587 * raster.data[o + 1]! + 0.114 * raster.data[o + 2]!;
        mask[i] = raster.data[o + 3]! > 0 && v >= 128 ? 1 : 0;
      }
      const shape = maskToSelection(mask, raster.width, raster.height, raster.scale, d);
      if (!shape) deps.setNotice('Cette couche n’a aucun pixel clair.');
      else deps.run((x) => setSelection(x, shape), 'Charger la couche');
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

