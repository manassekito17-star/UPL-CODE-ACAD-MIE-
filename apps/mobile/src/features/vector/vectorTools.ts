import type { ToolId, ToolStroke } from '@/engine/canvas';
import type { GraphicDocument } from '@/engine/documents';
import { LayerError, addLayer, createTextLayer, findLayer, hitCandidates, hitTest, type VectorNode } from '@/engine/layers';
import type { RenderResources } from '@/engine/renderer';
import { setSelection } from '@/engine/selection';
import {
  createPathLayer,
  layerOutline,
  moveNode,
  nearestNode,
  nodesToPath,
  perspectiveWarp,
  setVectorMask,
  setWarp,
  simplifyPoints,
  skewWarp,
  smoothNodes,
  textMaskSelection,
  textToShape,
} from '@/engine/vector';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { createLocalId } from '@/utils/id';

/**
 * Outils vectoriels et de texte (phase 5) : plume (points et courbes),
 * plume libre, plume de courbure, sélection directe des nœuds, texte posé au
 * doigt (horizontal, vertical), masque de texte ; commandes : convertir le
 * texte en forme, masque vectoriel, sélection depuis un calque, inclinaison,
 * perspective, torsion.
 */

export interface VectorDeps {
  run: (operation: (d: GraphicDocument) => GraphicDocument, label: string) => boolean;
  select: (shape: string | null, label: string) => boolean;
  resources: () => RenderResources;
  setNotice: (message: string | null) => void;
  doc: () => GraphicDocument | undefined;
  /** Points écran par point du document (pour les distances au doigt). */
  scale: () => number;
}

const VECTOR_TOOLS: readonly ToolId[] = ['pen', 'freeform-pen', 'curvature-pen', 'direct-select', 'type-horizontal', 'type-vertical', 'type-mask'];
export const isVectorTool = (tool: ToolId) => VECTOR_TOOLS.includes(tool);

const ws = () => useWorkspaceStore.getState();
const ui = () => useEditorUiStore.getState();

/** Distance (points écran) sous laquelle toucher le premier nœud ferme le tracé. */
const CLOSE_DISTANCE = 14;

function pathStyle(closed: boolean) {
  const stroke = ws().shapeStroke;
  const fg = ws().foreground.toUpperCase();
  // Tracé ouvert : un contour (celui de la barre d'options, ou 2 px de la couleur de premier plan).
  return closed
    ? { fill: fg, filled: true, stroke: stroke.width > 0 ? stroke : undefined }
    : { fill: fg, filled: false, stroke: stroke.width > 0 ? stroke : { color: fg, width: 2 } };
}

function insertPath(deps: VectorDeps, nodes: readonly VectorNode[], closed: boolean, label: string): void {
  const id = createLocalId('layer');
  const above = ui().selectedLayerId;
  if (
    deps.run((d) => {
      const layer = createPathLayer(d, id, nodes, closed, pathStyle(closed));
      const current = above ? findLayer(d, above) : undefined;
      return addLayer(d, { ...layer, parentId: current?.type === 'group' ? current.id : (current?.parentId ?? null) }, current?.id ?? null);
    }, label)
  )
    ui().selectLayer(id);
}

/** Termine le tracé de la plume (ou de la plume de courbure) en cours. */
export function finishPen(deps: VectorDeps, closed: boolean): void {
  const pending = ws().penNodes;
  const tool = ui().activeTool;
  ws().setPenNodes([]);
  if (pending.length < 2) return;
  const nodes = tool === 'curvature-pen' ? smoothNodes(pending, closed) : pending;
  insertPath(deps, nodes, closed && pending.length > 2, tool === 'curvature-pen' ? 'Plume de courbure' : 'Plume');
}

/** Aperçu (SVG, document) du tracé en cours. */
export function pendingPenSvg(tool: ToolId, nodes: readonly VectorNode[]): string | null {
  if (nodes.length < 2) return null;
  return nodesToPath(tool === 'curvature-pen' ? smoothNodes(nodes, false) : nodes, false).toSVGString();
}

export function vectorToolStroke(deps: VectorDeps, tool: ToolId, stroke: ToolStroke): void {
  const d = deps.doc();
  if (!d) return;
  switch (tool) {
    case 'pen':
    case 'curvature-pen': {
      const nodes = ws().penNodes;
      const at = stroke.type === 'box' ? { x: stroke.x0, y: stroke.y0 } : stroke.type === 'tap' ? { x: stroke.x, y: stroke.y } : null;
      if (!at) return;
      const first = nodes[0];
      if (first && nodes.length > 2 && Math.hypot(at.x - first.x, at.y - first.y) * deps.scale() <= CLOSE_DISTANCE) {
        finishPen(deps, true);
        return;
      }
      // Plume : glisser depuis le point tire ses poignées (symétriques), comme sur ordinateur.
      if (tool === 'pen' && stroke.type === 'box') {
        const dx = stroke.x1 - stroke.x0;
        const dy = stroke.y1 - stroke.y0;
        ws().setPenNodes([...nodes, { x: at.x, y: at.y, outX: at.x + dx, outY: at.y + dy, inX: at.x - dx, inY: at.y - dy }]);
      } else ws().setPenNodes([...nodes, { x: at.x, y: at.y }]);
      return;
    }
    case 'freeform-pen': {
      if (stroke.type !== 'path' || stroke.points.length < 2) return;
      const tolerance = 2 / deps.scale();
      const pts = simplifyPoints(stroke.points, tolerance);
      const first = pts[0] as { x: number; y: number };
      const last = pts[pts.length - 1] as { x: number; y: number };
      const closed = pts.length > 3 && Math.hypot(last.x - first.x, last.y - first.y) * deps.scale() <= CLOSE_DISTANCE;
      insertPath(deps, smoothNodes(closed ? pts.slice(0, -1) : pts, closed), closed, 'Plume libre');
      return;
    }
    case 'direct-select': {
      if (stroke.type !== 'box') return;
      const id = ui().selectedLayerId;
      const layer = id ? findLayer(d, id) : undefined;
      if (!layer || layer.type !== 'shape' || !layer.nodes) {
        deps.setNotice('Sélection directe : choisissez d’abord un tracé (créé à la plume).');
        return;
      }
      const index = nearestNode(layer, stroke.x0, stroke.y0, 16 / deps.scale());
      if (index < 0) return;
      deps.run((x) => moveNode(x, layer.id, index, stroke.x1 - stroke.x0, stroke.y1 - stroke.y0), 'Déplacer un point');
      return;
    }
    case 'type-horizontal':
    case 'type-vertical': {
      if (stroke.type !== 'tap') return;
      // Toucher un texte existant : on le modifie (le clavier s'ouvre).
      const touched = hitTest(hitCandidates(d.layers), stroke.x, stroke.y);
      const touchedLayer = touched ? findLayer(d, touched.id) : undefined;
      if (touchedLayer?.type === 'text') {
        ui().selectLayer(touchedLayer.id);
        ws().setTextEditId(touchedLayer.id);
        return;
      }
      const id = createLocalId('layer');
      const vertical = tool === 'type-vertical';
      if (
        deps.run((x) => {
          const base = createTextLayer(x, id);
          const layer = { ...base, x: Math.round(stroke.x), y: Math.round(stroke.y), color: ws().foreground.toUpperCase(), ...(vertical ? { vertical: true, width: Math.max(40, base.fontSize * 1.6) } : {}) };
          return addLayer(x, layer);
        }, vertical ? 'Texte vertical' : 'Texte')
      ) {
        ui().selectLayer(id);
        // Saisie tout de suite : la fenêtre d'édition ouvre le clavier.
        ws().setTextEditId(id);
      }
      return;
    }
    case 'type-mask': {
      if (stroke.type !== 'tap') return;
      ws().setTextMaskPoint({ x: stroke.x, y: stroke.y });
      ws().setDocumentDialog('textMask');
      return;
    }
    default:
  }
}

/** Commandes des menus Texte, Calque, Sélection et Édition › Transformation. */
export function vectorCommands(deps: VectorDeps) {
  return {
    textToShape: (id: string) => deps.run((d) => textToShape(d, id, deps.resources(), createLocalId('layer')), 'Convertir en forme'),
    textMask: (text: string, size: number) => {
      const at = ws().textMaskPoint;
      if (!at) return 'Touchez d’abord l’image.';
      if (!text.trim()) return 'Saisissez un texte.';
      if (!(size >= 4 && size <= 5000)) return 'Taille : entre 4 et 5000 px.';
      const shape = textMaskSelection(text, at.x, at.y, size, deps.resources());
      if (!shape) return 'Polices pas encore chargées, ou texte sans lettre visible.';
      deps.select(shape, 'Masque de texte');
      return null;
    },
    vectorMaskFromSelection: (id: string) =>
      deps.run((d) => {
        if (!d.selection) throw new LayerError('Masque vectoriel : faites d’abord une sélection.', 'invalid');
        return setVectorMask(d, id, d.selection);
      }, 'Masque vectoriel'),
    removeVectorMask: (id: string) => deps.run((d) => setVectorMask(d, id, null), 'Supprimer le masque vectoriel'),
    selectionFromLayer: (id: string) => {
      const d = deps.doc();
      const layer = d ? findLayer(d, id) : undefined;
      if (!d || !layer) return;
      const outline = layerOutline(layer, deps.resources());
      if (!outline) {
        deps.setNotice('Ce calque n’a pas de contour à sélectionner.');
        return;
      }
      deps.run((x) => setSelection(x, outline), 'Sélection depuis le calque');
    },
    skew: (id: string, degreesX: number, degreesY: number) => {
      if (!(Math.abs(degreesX) < 80 && Math.abs(degreesY) < 80)) return 'Angles : entre −80° et 80°.';
      const layer = deps.doc() ? findLayer(deps.doc() as GraphicDocument, id) : undefined;
      if (!layer) return 'Calque introuvable.';
      return deps.run((d) => setWarp(d, id, skewWarp(layer.width, layer.height, degreesX, degreesY)), 'Inclinaison') ? null : 'Refusé.';
    },
    perspective: (id: string, horizontal: number, vertical: number) => {
      if (!(Math.abs(horizontal) <= 45 && Math.abs(vertical) <= 45)) return 'Entre −45 % et 45 %.';
      const layer = deps.doc() ? findLayer(deps.doc() as GraphicDocument, id) : undefined;
      if (!layer) return 'Calque introuvable.';
      return deps.run((d) => setWarp(d, id, perspectiveWarp(layer.width, layer.height, horizontal, vertical)), 'Perspective') ? null : 'Refusé.';
    },
    distort: (id: string, offsets: number[]) => (deps.run((d) => setWarp(d, id, offsets), 'Torsion') ? null : 'Refusé.'),
    clearWarp: (id: string) => deps.run((d) => setWarp(d, id, null), 'Annuler la déformation'),
  };
}
