import { useMemo, type RefObject } from 'react';

import type { CanvasController, ToolId, ToolStroke } from '@/engine/canvas';
import type { GraphicDocument } from '@/engine/documents';
import { LayerError, createShapeInBox, findLayer } from '@/engine/layers';
import { NO_RESOURCES, type RenderResources } from '@/engine/renderer';
import { isPixelTool, pixelCommands, pixelToolStroke, toggleQuickMask } from '@/features/pixels/pixelTools';
import { currentResources, producedImages } from '@/features/rendering/tileCache';
import { finishPen, isVectorTool, pendingPenSvg, vectorCommands, vectorToolStroke } from '@/features/vector/vectorTools';
import { nodesInDocument } from '@/engine/vector';
import {
  combineSelection,
  borderSelection,
  growSelection,
  smoothSelection,
  invertSelection,
  lassoPath,
  marqueePath,
  reselect,
  selectAllPath,
  selectionBounds,
  setSelection,
  type MarqueeKind,
} from '@/engine/selection';
import { cropDocument, flipImage, flipLayer, resizeCanvas, resizeImage, rotateImage, rotateLayer, type Anchor } from '@/engine/transform';
import { useLayerActions, type LayerActions } from '@/features/layers/useLayerActions';
import { useDocumentStore } from '@/stores/documentStore';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { createLocalId } from '@/utils/id';

/** Libellé d'historique d'une sélection selon l'outil. */
const SELECTION_LABELS: Partial<Record<ToolId, string>> = {
  'marquee-rect': 'Sélection rectangulaire',
  'marquee-ellipse': 'Sélection elliptique',
  'marquee-row': 'Sélection de ligne',
  'marquee-column': 'Sélection de colonne',
  lasso: 'Lasso',
  'lasso-polygon': 'Lasso polygonal',
};

const MARQUEE: Partial<Record<ToolId, MarqueeKind>> = {
  'marquee-rect': 'rect',
  'marquee-ellipse': 'ellipse',
  'marquee-row': 'row',
  'marquee-column': 'column',
};

/** Distance (points écran) sous laquelle un point du lasso polygonal referme le tracé. */
const CLOSE_DISTANCE = 12;
/** Forme posée d'un simple toucher : côté par défaut (fraction du plus petit côté du document). */
const TAP_SHAPE = 0.25;

export interface DocumentTools {
  /** Geste d'un outil de tracé sur la toile. */
  onToolStroke: (stroke: ToolStroke) => void;
  selectAll: () => void;
  deselect: () => void;
  reselect: () => void;
  invert: () => void;
  /** Dilater (> 0) ou contracter (< 0) de n pixels ; renvoie l'erreur ou null. */
  grow: (radius: number) => string | null;
  /** Sélection › Modifier › Lisser : arrondit les angles et retire les petits îlots. */
  smooth: (radius: number) => string | null;
  /** Sélection › Modifier › Bordure : bande de la largeur donnée centrée sur le bord. */
  border: (width: number) => string | null;
  closePolygon: () => void;
  cancelPolygon: () => void;
  applyCrop: () => void;
  cancelCrop: () => void;
  cropToSelection: () => void;
  imageSize: (width: number, height: number) => string | null;
  canvasSize: (width: number, height: number, anchor: Anchor) => string | null;
  rotateImage: (degrees: 90 | 180 | 270) => void;
  flipImage: (axis: 'horizontal' | 'vertical') => void;
  flipLayer: (id: string, axis: 'horizontal' | 'vertical') => void;
  /** Édition › Transformation du calque : rotation autour du centre du calque. */
  rotateLayer: (id: string, degrees: 90 | 180 | 270) => void;
  clearSlices: () => void;
  /** Mode Masque : entrer ou sortir. */
  toggleQuickMask: () => void;
  /** Contour progressif (px, 0 = net) ; renvoie l'erreur ou null. */
  feather: (radius: number) => string | null;
  saveSelection: (name: string) => string | null;
  loadSelection: (name: string) => void;
  deleteSavedSelection: (name: string) => void;
  /** Pixels : couper, copier, coller, remplir, contour, pixelliser, fusionner, aplatir, plage de couleurs. */
  pixels: ReturnType<typeof pixelCommands>;
  /** Vectoriel et texte : convertir, masques vectoriels, déformations, plume. */
  vector: ReturnType<typeof vectorCommands> & { finishPen: (closed: boolean) => void; cancelPen: () => void };
}

/**
 * Commandes du document : sélections (outils et menu Sélection), formes
 * tracées, recadrage, taille de l'image et de la zone de travail, rotation
 * et symétries. Chaque commande est une étape nommée de l'historique ; un
 * refus est affiché, jamais ignoré.
 */
export function useDocumentTools(documentId: string, controller?: RefObject<CanvasController | null>): DocumentTools {
  const mutate = useDocumentStore((s) => s.mutateDocument);
  const setNotice = useEditorUiStore((s) => s.setNotice);
  const { insertLayer } = useLayerActions(documentId);
  return useMemo(
    () => createDocumentTools({ documentId, controller, mutate, setNotice, insertLayer, resources: currentResources }),
    [documentId, mutate, setNotice, insertLayer, controller],
  );
}

export interface DocumentToolsDeps {
  documentId: string;
  controller?: RefObject<CanvasController | null>;
  mutate: ReturnType<typeof useDocumentStore.getState>['mutateDocument'];
  setNotice: (message: string | null) => void;
  insertLayer: LayerActions['insertLayer'];
  /** Images décodées et police (outils de pixels, pipette). */
  resources?: () => RenderResources;
}

/** Les commandes elles-mêmes, hors de React (le hook ci-dessus les mémorise). */
export function createDocumentTools({ documentId, controller, mutate, setNotice, insertLayer, resources = () => NO_RESOURCES }: DocumentToolsDeps): DocumentTools {
  {
    const doc = () => useDocumentStore.getState().documents[documentId];
    const ws = () => useWorkspaceStore.getState();
    const run = (operation: (d: GraphicDocument) => GraphicDocument, label: string): boolean => {
      const result = mutate(documentId, operation, label);
      setNotice(result.ok ? null : result.message);
      return result.ok;
    };
    const runForField = (operation: (d: GraphicDocument) => GraphicDocument, label: string): string | null => {
      const result = mutate(documentId, operation, label);
      return result.ok ? null : result.message;
    };
    // Contour progressif de la barre d'options : appliqué à la sélection obtenue.
    const select = (shape: string | null, label: string) =>
      run((d) => {
        const next = setSelection(d, combineSelection(d.selection, shape, ws().selectionMode));
        const feather = ws().paint.selectionFeather;
        return feather > 0 && next.selection ? { ...next, selectionFeather: feather } : next;
      }, label);
    const scale = () => controller?.current?.getScale() ?? 1;
    const pixelDeps = { documentId, run, select, resources, setNotice, doc };
    const vectorDeps = { run, select, resources, setNotice, doc, scale };

    const onToolStroke = (stroke: ToolStroke) => {
      const d = doc();
      if (!d) return;
      const tool = useEditorUiStore.getState().activeTool;
      if (isVectorTool(tool)) {
        try {
          vectorToolStroke(vectorDeps, tool, stroke);
        } catch (e) {
          setNotice(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      if (isPixelTool(tool)) {
        try {
          pixelToolStroke(pixelDeps, tool, stroke);
        } catch (e) {
          setNotice(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      const marquee = MARQUEE[tool];
      if (marquee) {
        // Un toucher avec un outil de forme (sans glisser) retire la sélection, comme sur ordinateur.
        if (stroke.type === 'tap' && (marquee === 'rect' || marquee === 'ellipse')) {
          if (d.selection) run((x) => setSelection(x, null), 'Désélectionner');
          return;
        }
        const box = stroke.type === 'box' ? stroke : stroke.type === 'tap' ? { x0: stroke.x, y0: stroke.y, x1: stroke.x, y1: stroke.y } : null;
        if (box) select(marqueePath(marquee, box, d), SELECTION_LABELS[tool] ?? 'Sélection');
        return;
      }
      if (tool === 'lasso' && stroke.type === 'path') {
        select(lassoPath(stroke.points), 'Lasso');
        return;
      }
      if (tool === 'lasso-polygon' && stroke.type === 'tap') {
        const points = ws().polygonPoints;
        const first = points[0];
        if (first && points.length >= 3 && Math.hypot(stroke.x - first.x, stroke.y - first.y) * scale() <= CLOSE_DISTANCE) {
          tools.closePolygon();
          return;
        }
        ws().setPolygonPoints([...points, { x: stroke.x, y: stroke.y }]);
        return;
      }
      if (tool === 'shape-draw') {
        const kind = ws().shapeKind;
        const side = Math.min(d.width, d.height) * TAP_SHAPE;
        const box = stroke.type === 'box' ? stroke : stroke.type === 'tap' ? { x0: stroke.x - side / 2, y0: stroke.y - side / 2, x1: stroke.x + side / 2, y1: stroke.y + side / 2 } : null;
        if (!box || (stroke.type === 'box' && Math.hypot(box.x1 - box.x0, box.y1 - box.y0) * scale() < 4)) return;
        const fill = ws().foreground.toUpperCase();
        const outline = ws().shapeStroke;
        insertLayer((x) => {
          const layer = createShapeInBox(x, kind, createLocalId('layer'), fill, box);
          return outline.width > 0 ? { ...layer, stroke: { color: outline.color.toUpperCase(), width: outline.width } } : layer;
        }, 'Nouveau calque de forme');
        return;
      }
      if (tool === 'crop' && stroke.type === 'box') {
        const x = Math.round(Math.min(stroke.x0, stroke.x1));
        const y = Math.round(Math.min(stroke.y0, stroke.y1));
        const width = Math.round(Math.abs(stroke.x1 - stroke.x0));
        const height = Math.round(Math.abs(stroke.y1 - stroke.y0));
        if (width >= 1 && height >= 1) ws().setCropBox({ x, y, width, height });
        return;
      }
      if (tool === 'slice' && stroke.type === 'box') {
        const x = Math.max(0, Math.round(Math.min(stroke.x0, stroke.x1)));
        const y = Math.max(0, Math.round(Math.min(stroke.y0, stroke.y1)));
        const x1 = Math.min(d.width, Math.round(Math.max(stroke.x0, stroke.x1)));
        const y1 = Math.min(d.height, Math.round(Math.max(stroke.y0, stroke.y1)));
        if (x1 - x >= 1 && y1 - y >= 1) {
          run((doc0) => ({ ...doc0, slices: [...(doc0.slices ?? []), { id: createLocalId('slice'), x, y, width: x1 - x, height: y1 - y }] }), 'Tranche');
        }
        return;
      }
      if (tool === 'color-sampler' && stroke.type === 'tap') {
        ws().setColorSamplers([...ws().colorSamplers, { x: stroke.x, y: stroke.y }].slice(-4));
        return;
      }
      if (tool === 'zoom' && stroke.type === 'tap') {
        controller?.current?.zoomAtPoint(stroke.x, stroke.y, ws().zoomOut ? 1 / Math.SQRT2 : Math.SQRT2);
      }
    };

    const tools: DocumentTools = {
      onToolStroke,
      selectAll: () => {
        const d = doc();
        if (d) run((x) => setSelection(x, selectAllPath(x)), 'Tout sélectionner');
      },
      deselect: () => {
        if (doc()?.selection) run((x) => setSelection(x, null), 'Désélectionner');
      },
      reselect: () => {
        run(reselect, 'Resélectionner');
      },
      invert: () => {
        run((x) => setSelection(x, invertSelection(x.selection, x)), 'Intervertir la sélection');
      },
      grow: (radius) => {
        if (!Number.isFinite(radius) || radius === 0 || Math.abs(radius) > 1000) return 'Entre 1 et 1000 px.';
        return runForField((x) => (x.selection ? setSelection(x, growSelection(x.selection, radius, x)) : x), radius > 0 ? 'Dilater la sélection' : 'Contracter la sélection');
      },
      smooth: (radius) => {
        if (!Number.isFinite(radius) || radius < 1 || radius > 500) return 'Entre 1 et 500 px.';
        if (!doc()?.selection) return 'Rien n’est sélectionné.';
        return runForField((x) => {
          const next = x.selection ? smoothSelection(x.selection, radius, x) : null;
          if (!next) throw new LayerError('Lisser : la sélection est plus étroite que le rayon et disparaîtrait. Choisissez un rayon plus petit.', 'invalid');
          return setSelection(x, next);
        }, 'Lisser la sélection');
      },
      border: (width) => {
        if (!Number.isFinite(width) || width < 1 || width > 1000) return 'Entre 1 et 1000 px.';
        if (!doc()?.selection) return 'Rien n’est sélectionné.';
        return runForField((x) => {
          const next = x.selection ? borderSelection(x.selection, width, x) : null;
          if (!next) throw new LayerError('Bordure : impossible de tracer la bande autour de cette sélection.', 'invalid');
          return setSelection(x, next);
        }, 'Bordure de la sélection');
      },
      closePolygon: () => {
        const points = ws().polygonPoints;
        ws().setPolygonPoints([]);
        if (points.length >= 3) select(lassoPath(points), 'Lasso polygonal');
      },
      cancelPolygon: () => ws().setPolygonPoints([]),
      applyCrop: () => {
        const box = ws().cropBox;
        if (!box) return;
        if (run((x) => cropDocument(x, box), 'Recadrer')) ws().setCropBox(null);
      },
      cancelCrop: () => ws().setCropBox(null),
      cropToSelection: () => {
        const d = doc();
        const bounds = d ? selectionBounds(d.selection, d) : null;
        if (!bounds) {
          setNotice('Rien n’est sélectionné : faites d’abord une sélection.');
          return;
        }
        run((x) => cropDocument(x, bounds), 'Recadrer');
      },
      imageSize: (width, height) => {
        return runForField((x) => resizeImage(x, width, height), 'Taille de l’image');
      },
      canvasSize: (width, height, anchor) => {
        return runForField((x) => resizeCanvas(x, width, height, anchor), 'Taille de la zone de travail');
      },
      rotateImage: (degrees) => {
        run((x) => rotateImage(x, degrees), 'Rotation de l’image');
      },
      flipImage: (axis) => {
        run((x) => flipImage(x, axis), axis === 'horizontal' ? 'Symétrie horizontale de la zone de travail' : 'Symétrie verticale de la zone de travail');
      },
      feather: (radius) => {
        if (!Number.isFinite(radius) || radius < 0 || radius > 250) return 'Entre 0 et 250 px.';
        return runForField((x) => {
          if (!x.selection) throw new LayerError('Contour progressif : faites d’abord une sélection.', 'invalid');
          return { ...x, selectionFeather: radius };
        }, 'Contour progressif');
      },
      saveSelection: (raw) => {
        const name = raw.trim();
        if (!name) return 'Donnez un nom à la sélection.';
        return runForField((x) => {
          if (!x.selection) throw new LayerError('Rien n’est sélectionné.', 'invalid');
          const others = (x.savedSelections ?? []).filter((s) => s.name !== name);
          return { ...x, savedSelections: [...others, { name, path: x.selection }] };
        }, 'Mémoriser la sélection');
      },
      deleteSavedSelection: (name) => {
        run((x) => ({ ...x, savedSelections: (x.savedSelections ?? []).filter((s) => s.name !== name) }), 'Supprimer le canal alpha');
      },
      loadSelection: (name) => {
        const saved = doc()?.savedSelections?.find((s) => s.name === name);
        if (saved) select(saved.path, 'Récupérer la sélection');
      },
      pixels: pixelCommands(pixelDeps),
      clearSlices: () => {
        if (doc()?.slices?.length) run((x) => ({ ...x, slices: [] }), 'Effacer les tranches');
      },
      toggleQuickMask: () => toggleQuickMask(pixelDeps),
      vector: { ...vectorCommands(vectorDeps), finishPen: (closed) => finishPen(vectorDeps, closed), cancelPen: () => ws().setPenNodes([]) },
      rotateLayer: (id, degrees) => {
        run((x) => rotateLayer(x, id, degrees), degrees === 180 ? 'Rotation du calque 180°' : degrees === 90 ? 'Rotation du calque 90° horaire' : 'Rotation du calque 90° antihoraire');
      },
      flipLayer: (id, axis) => {
        run((x) => flipLayer(x, id, axis), axis === 'horizontal' ? 'Symétrie axe vertical' : 'Symétrie axe horizontal');
      },
    };
    return tools;
  }
}


/** Propriétés des outils de tracé à passer à la toile. */
export function useToolCanvasProps(document: GraphicDocument, controller: RefObject<CanvasController | null>) {
  const tools = useDocumentTools(document.id, controller);
  const pendingPoints = useWorkspaceStore((s) => s.polygonPoints);
  const cropBox = useWorkspaceStore((s) => s.cropBox);
  const tool = useEditorUiStore((s) => s.activeTool);
  const paint = useWorkspaceStore((s) => s.paint);
  const foreground = useWorkspaceStore((s) => s.foreground);
  const brushPreview =
    tool === 'brush'
      ? { color: foreground, size: paint.brushSize, opacity: paint.brushOpacity / 100, erase: false }
      : tool === 'pencil'
        ? { color: foreground, size: paint.pencilSize, opacity: 1, erase: false }
        : tool === 'eraser'
          ? { color: foreground, size: paint.eraserSize, opacity: 1, erase: true }
          : null;
  const penNodes = useWorkspaceStore((s) => s.penNodes);
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const penTool = tool === 'pen' || tool === 'curvature-pen';
  const selectedLayer = selectedId ? findLayer(document, selectedId) : undefined;
  const pendingPathSvg = penTool ? pendingPenSvg(tool, penNodes) : null;
  const anchors = penTool ? penNodes : tool === 'direct-select' && selectedLayer ? nodesInDocument(selectedLayer) : undefined;
  const samplers = useWorkspaceStore((s) => s.colorSamplers);
  const quickTiles = useWorkspaceStore((s) => s.quickMask);
  const quickMask = useMemo(
    () =>
      quickTiles
        ? Object.entries(quickTiles).flatMap(([key, uri]) => {
            const image = producedImages.get(uri);
            const [col, row] = key.split(',').map(Number) as [number, number];
            return image ? [{ col, row, image }] : [];
          })
        : null,
    [quickTiles],
  );
  return {
    selection: quickMask ? null : (document.selection ?? null),
    onToolStroke: tools.onToolStroke,
    pendingPoints,
    cropBox,
    brushPreview,
    pendingPathSvg,
    anchors: tool === 'color-sampler' ? samplers : anchors,
    slices: document.slices,
    quickMask,
    // Double toucher sur un texte (outil Sélection) : saisie au clavier.
    onEditText: (id: string) => {
      useEditorUiStore.getState().selectLayer(id);
      useWorkspaceStore.getState().setTextEditId(id);
    },
  };
}
