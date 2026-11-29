import { useMemo } from 'react';

import type { GraphicDocument } from '@/engine/documents';
import {
  ADJUSTMENT_NAMES,
  createAdjustmentLayer,
  createFillLayer,
  createGradientLayer,
  createGroupLayer,
  createPixelLayer,
  defaultGradient,
  descendantIds,
  groupLayers,
  setBlendMode,
  setFillOpacity,
  setGroupCollapsed,
  setLayerLocks,
  ungroupLayer,
  updateAdjustment,
  updateGradient,
  type AdjustmentKind,
  type BlendMode,
  type GradientDef,
  type LayerLocks,
  addLayer,
  alignLayer,
  bringForward,
  bringToFront,
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  duplicateLayer,
  findLayer,
  hitCandidates,
  hitTest,
  removeLayer,
  renameLayer,
  sendBackward,
  sendToBack,
  setLayerLocked,
  setLayerVisibility,
  translateLayer,
  toggleLinkBelow,
  updateLayerGeometry,
  updateLayerStyle,
  type AlignEdge,
  type ImageAsset,
  type Layer,
  type LayerGeometry,
  type LayerPatch,
  type LayerStylePatch,
  type ShapeKind,
} from '@/engine/layers';
import { measureTextHeight } from '@/engine/renderer';
import { useRenderResources } from '@/features/rendering/RenderResourcesProvider';
import { useDocumentStore } from '@/stores/documentStore';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';
import { createLocalId } from '@/utils/id';

export interface LayerActions {
  addShape: (kind: ShapeKind) => void;
  addText: () => void;
  addImage: (asset: ImageAsset) => void;
  /** Compatibilité phase 4. */
  addRectangle: () => void;
  duplicate: (id: string) => void;
  /** Supprime CE calque (appelé seulement après confirmation dans l'interface). */
  remove: (id: string) => void;
  /** Renvoie le message d'erreur à afficher dans la boîte de saisie, ou null si renommé. */
  rename: (id: string, name: string) => string | null;
  setVisible: (id: string, visible: boolean) => void;
  setLocked: (id: string, locked: boolean) => void;
  moveUp: (id: string) => void;
  moveDown: (id: string) => void;
  toFront: (id: string) => void;
  toBack: (id: string) => void;
  align: (id: string, edge: AlignEdge) => void;
  /** Renvoie le message d'erreur à afficher dans le champ concerné, ou null si appliqué. */
  update: (id: string, patch: LayerPatch) => string | null;
  /** Couleur, texte, taille, alignement, gras. Même convention que `update`. */
  setStyle: (id: string, patch: LayerStylePatch) => string | null;
  translate: (id: string, dx: number, dy: number) => boolean;
  /** Géométrie issue d'une manipulation au doigt (déplacer, redimensionner, tourner). */
  transform: (id: string, geometry: LayerGeometry) => boolean;
  select: (id: string | null) => void;
  /** Sélectionne le calque visible le plus haut au point du document, ou rien. */
  selectAt: (x: number, y: number) => void;

  /** Insère un calque préparé (au-dessus du calque sélectionné, dans son groupe) et le sélectionne. */
  insertLayer: (make: (doc: GraphicDocument) => Layer, label: string) => void;
  /** Nouveau calque de pixels vide (transparent). */
  addPixel: () => void;
  /** Calque de couleur unie (couleur de premier plan). */
  addFill: () => void;
  /** Calque de dégradé (premier plan → arrière-plan). */
  addGradient: () => void;
  addAdjustment: (kind: AdjustmentKind) => void;
  /** Grouper le calque (ou créer un groupe vide si aucun calque n'est donné). */
  group: (id: string | null) => void;
  ungroup: (id: string) => void;
  setCollapsed: (id: string, collapsed: boolean) => void;
  setBlendMode: (id: string, mode: BlendMode) => void;
  /** « Fond », en pourcentage ; renvoie l'erreur à afficher ou null. */
  setFillOpacity: (id: string, percent: number) => string | null;
  setLocks: (id: string, patch: Partial<LayerLocks>) => void;
  /** Lier au calque du dessous, ou délier. */
  toggleLink: (id: string) => void;
  setGradient: (id: string, patch: Partial<GradientDef>) => string | null;
  setAdjustment: (id: string, patch: Parameters<typeof updateAdjustment>[2]) => string | null;
}

const BLEND_LABEL = 'Mode de fusion';

/**
 * Pour un texte, ajuste la hauteur du calque à celle du texte mis en page
 * (dans la même opération que la modification : une seule étape
 * d'historique en phase 6). Sans police chargée, la hauteur est laissée telle quelle.
 */
function withTextFitted(
  operation: (doc: GraphicDocument) => GraphicDocument,
  id: string,
  fonts: Parameters<typeof measureTextHeight>[1],
): (doc: GraphicDocument) => GraphicDocument {
  return (doc) => {
    const next = operation(doc);
    const layer = findLayer(next, id);
    if (!layer || layer.type !== 'text' || layer.locked) return next;
    const measured = measureTextHeight(layer, fonts);
    if (measured === null) return next;
    const height = Math.max(Math.ceil(measured), Math.ceil(layer.fontSize));
    return height === layer.height ? next : updateLayerGeometry(next, id, { height });
  };
}

/** Libellé d'historique d'une modification saisie dans un champ. */
export function geometryLabel(patch: LayerPatch): string {
  const keys = Object.keys(patch);
  if (keys.length === 1 && keys[0] === 'opacity') return 'Opacité du calque';
  if (keys.every((k) => k === 'x' || k === 'y')) return 'Déplacer';
  return 'Transformation manuelle';
}

/** « Déplacer » si seule la position change, sinon « Transformation manuelle ». */
export function transformLabel(doc: GraphicDocument | undefined, id: string, geometry: LayerGeometry): string {
  const layer = doc ? findLayer(doc, id) : undefined;
  if (layer && layer.width === geometry.width && layer.height === geometry.height && layer.rotation === geometry.rotation) {
    return 'Déplacer';
  }
  return 'Transformation manuelle';
}

function styleLabel(doc: GraphicDocument | undefined, id: string): string {
  const layer = doc ? findLayer(doc, id) : undefined;
  return layer?.type === 'text' ? 'Modifier le calque de texte' : 'Modifier le calque de forme';
}

/**
 * Actions sur les calques du document `documentId`. Chaque action passe par
 * une opération pure du moteur ; un refus (calque verrouillé, valeur
 * invalide) est affiché à l'utilisateur, jamais ignoré.
 */
export function useLayerActions(documentId: string): LayerActions {
  const mutate = useDocumentStore((s) => s.mutateDocument);
  const selectLayer = useEditorUiStore((s) => s.selectLayer);
  const setNotice = useEditorUiStore((s) => s.setNotice);
  const { fonts } = useRenderResources();

  return useMemo(() => {
    // Chaque modification réussie devient un état nommé de l'historique (M2).
    const run = (operation: (doc: GraphicDocument) => GraphicDocument, label: string): boolean => {
      const result = mutate(documentId, operation, label);
      setNotice(result.ok ? null : result.message);
      return result.ok;
    };
    /** Même chose, mais l'erreur est rendue à l'appelant (affichée sous un champ). */
    const runForField = (operation: (doc: GraphicDocument) => GraphicDocument, label: string): string | null => {
      const result = mutate(documentId, operation, label);
      return result.ok ? null : result.message;
    };
    const currentDoc = () => useDocumentStore.getState().documents[documentId];
    const foreground = () => useWorkspaceStore.getState().foreground.toUpperCase();

    /**
     * Insère au-dessus du calque sélectionné, dans son groupe ; si c'est un
     * groupe, en haut de son contenu. Sinon tout en haut. Sélectionne le
     * nouveau calque et passe à l'outil Sélection.
     */
    const insert = (make: (doc: GraphicDocument) => Layer, label: string, selectTool = true) => {
      const doc = currentDoc();
      if (!doc) return;
      const made = make(doc);
      const ui = useEditorUiStore.getState();
      const selected = ui.selectedLayerId ? findLayer(doc, ui.selectedLayerId) : undefined;
      let above: string | null = null;
      let parentId: string | null = null;
      if (selected?.type === 'group') {
        parentId = selected.id;
        const inside = descendantIds(doc, selected.id);
        above = inside[inside.length - 1] ?? selected.id;
      } else if (selected) {
        parentId = selected.parentId;
        above = selected.id;
      }
      const layer = { ...made, parentId };
      if (run(withTextFitted((d) => addLayer(d, layer, above), layer.id, fonts), label)) {
        selectLayer(layer.id);
        if (selectTool) ui.setTool('select');
      }
    };
    const background = () => useWorkspaceStore.getState().background.toUpperCase();

    return {
      // Les nouvelles formes et les nouveaux textes prennent la couleur de premier plan.
      addShape: (kind) => insert((doc) => createShapeLayer(doc, kind, createLocalId('layer'), foreground()), 'Nouveau calque de forme'),
      addRectangle: () =>
        insert((doc) => createShapeLayer(doc, 'rectangle', createLocalId('layer'), foreground()), 'Nouveau calque de forme'),
      addText: () =>
        insert((doc) => {
          const layer = createTextLayer(doc, createLocalId('layer'));
          const fg = foreground();
          // Un texte de la couleur du fond serait invisible : on garde alors la couleur contrastée.
          const invisible = (doc.background === 'white' && fg === '#FFFFFF') || (doc.background === 'black' && fg === '#000000');
          return invisible ? layer : { ...layer, color: fg };
        }, 'Nouveau calque de texte'),
      addImage: (asset) => insert((doc) => createImageLayer(doc, asset, createLocalId('layer')), 'Importer une image'),
      duplicate: (id) => {
        const newId = createLocalId('layer');
        if (run((d) => duplicateLayer(d, id, newId), 'Dupliquer le calque')) selectLayer(newId);
      },
      remove: (id) => {
        if (run((d) => removeLayer(d, id), 'Supprimer le calque') && useEditorUiStore.getState().selectedLayerId === id) {
          selectLayer(null);
        }
      },
      // L'erreur est affichée dans la boîte de saisie, pas dans le panneau derrière.
      rename: (id, name) => runForField((d) => renameLayer(d, id, name), 'Renommer le calque'),
      setVisible: (id, visible) => {
        run((d) => setLayerVisibility(d, id, visible), visible ? 'Afficher le calque' : 'Masquer le calque');
      },
      setLocked: (id, locked) => {
        run((d) => setLayerLocked(d, id, locked), locked ? 'Verrouiller le calque' : 'Déverrouiller le calque');
      },
      moveUp: (id) => {
        run((d) => bringForward(d, id), 'Disposition des calques');
      },
      moveDown: (id) => {
        run((d) => sendBackward(d, id), 'Disposition des calques');
      },
      toFront: (id) => {
        run((d) => bringToFront(d, id), 'Disposition des calques');
      },
      toBack: (id) => {
        run((d) => sendToBack(d, id), 'Disposition des calques');
      },
      align: (id, edge) => {
        run((d) => alignLayer(d, id, edge), 'Aligner');
      },
      // Une largeur de texte modifiée change le retour à la ligne : on réajuste la hauteur.
      update: (id, patch) =>
        runForField(
          patch.width !== undefined && patch.height === undefined
            ? withTextFitted((d) => updateLayerGeometry(d, id, patch), id, fonts)
            : (d) => updateLayerGeometry(d, id, patch),
          geometryLabel(patch),
        ),
      setStyle: (id, patch) =>
        runForField(withTextFitted((d) => updateLayerStyle(d, id, patch), id, fonts), styleLabel(currentDoc(), id)),
      translate: (id, dx, dy) => run((d) => translateLayer(d, id, dx, dy), 'Déplacer'),
      // Un texte redimensionné garde une hauteur ajustée à son contenu.
      transform: (id, geometry) =>
        run(withTextFitted((d) => updateLayerGeometry(d, id, geometry), id, fonts), transformLabel(currentDoc(), id, geometry)),
      select: (id) => {
        selectLayer(id);
        setNotice(null);
      },
      selectAt: (x, y) => {
        const doc = currentDoc();
        if (!doc) return;
        selectLayer(hitTest(hitCandidates(doc.layers), x, y)?.id ?? null);
        setNotice(null);
      },

      insertLayer: (make, label) => insert(make, label, false),
      addPixel: () => insert((doc) => createPixelLayer(doc, createLocalId('layer')), 'Nouveau calque', false),
      addFill: () => insert((doc) => createFillLayer(doc, createLocalId('layer'), foreground()), 'Nouveau calque de remplissage', false),
      addGradient: () =>
        insert((doc) => createGradientLayer(doc, createLocalId('layer'), defaultGradient(foreground(), background())), 'Nouveau calque de dégradé', false),
      addAdjustment: (kind) => insert((doc) => createAdjustmentLayer(doc, createLocalId('layer'), kind), `Nouveau réglage ${ADJUSTMENT_NAMES[kind]}`, false),
      group: (id) => {
        const doc = currentDoc();
        if (!doc) return;
        const group = createGroupLayer(doc, createLocalId('layer'));
        const ok = id ? run((d) => groupLayers(d, [id], group), 'Grouper les calques') : run((d) => addLayer(d, group), 'Nouveau groupe');
        if (ok) selectLayer(group.id);
      },
      ungroup: (id) => {
        if (run((d) => ungroupLayer(d, id), 'Dissocier les calques')) selectLayer(null);
      },
      setCollapsed: (id, collapsed) => {
        // Replier un groupe n'est qu'un affichage : pas d'étape d'historique propre, mais il est enregistré.
        run((d) => setGroupCollapsed(d, id, collapsed), collapsed ? 'Replier le groupe' : 'Déplier le groupe');
      },
      setBlendMode: (id, mode) => {
        run((d) => setBlendMode(d, id, mode), BLEND_LABEL);
      },
      setFillOpacity: (id, percent) =>
        percent < 0 || percent > 100 ? 'Entre 0 et 100 %.' : runForField((d) => setFillOpacity(d, id, percent / 100), 'Fond du calque'),
      toggleLink: (id) => {
        const layer = currentDoc() ? findLayer(currentDoc() as GraphicDocument, id) : undefined;
        run((d) => toggleLinkBelow(d, id, createLocalId('link')), layer?.linkId ? 'Délier le calque' : 'Lier les calques');
      },
      setLocks: (id, patch) => {
        run((d) => setLayerLocks(d, id, patch), 'Verrouiller');
      },
      setGradient: (id, patch) => runForField((d) => updateGradient(d, id, patch), 'Modifier le dégradé'),
      setAdjustment: (id, patch) => runForField((d) => updateAdjustment(d, id, patch), 'Modifier le réglage'),
    };
  }, [documentId, mutate, selectLayer, setNotice, fonts]);
}
