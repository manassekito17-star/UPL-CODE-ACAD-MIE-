import { router } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useExportStore } from '@/features/export';
import { commandClose, commandOpenFile, commandSave, commandSaveAs, commandSaveCopy } from '@/features/files/fileCommands';
import { useHistory } from '@/features/history/useHistory';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useDocumentTools } from '@/features/tools/useDocumentTools';
import { SHORTCUTS, TOOL_KEYS } from '@/features/shortcuts/catalog';
import { activeCanvasController, pushShortcutHandler, useShortcutHelp, useToast } from '@/features/shortcuts/dispatcher';
import { useDocumentStore } from '@/stores/documentStore';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { useWorkspaceStore } from '@/stores/workspaceStore';

import { closeDocumentTab, showDocument } from './desktop/DocChrome';
import { goHome } from './EditorTopBar';
import { TOOL_FAMILIES, isUsable, toolMode } from './toolFamilies';

const ZOOM_STEP = Math.SQRT2;

/**
 * Raccourcis de l'éditeur. `studio` : espace tablette (barre d'outils par
 * familles, panneaux) ; sinon, téléphone (Déplacement et Main seulement).
 */
export function useEditorShortcuts(documentId: string, studio: boolean): void {
  const actions = useLayerActions(documentId);
  const history = useHistory(documentId);
  const tools = useDocumentTools(documentId);
  // Les valeurs courantes, sans réinscrire le gestionnaire à chaque rendu.
  const latest = useRef({ actions, history, studio, tools });
  useEffect(() => {
    latest.current = { actions, history, studio, tools };
  });

  useEffect(() => {
    const toast = (m: string) => useToast.getState().show(m);
    const selected = () => useEditorUiStore.getState().selectedLayerId;
    const ws = () => useWorkspaceStore.getState();

    const tool = (letter: string, next: boolean): boolean => {
      const familyId = TOOL_KEYS.get(letter);
      const family = TOOL_FAMILIES.find((f) => f.id === familyId);
      if (!family) return false;
      const items = family.items;
      const currentKey = ws().familyChoice[family.id] ?? items[0]?.key;
      let target = items.find((t) => t.key === currentKey) ?? items[0];
      if (next && items.length > 1) {
        // Maj + lettre : outil suivant de la famille, en sautant ceux qui ne sont pas encore disponibles.
        const i = items.findIndex((t) => t.key === currentKey);
        const following = Array.from({ length: items.length - 1 }, (_, k) => items[(i + 1 + k) % items.length]);
        target = following.find((t) => t && isUsable(t)) ?? following[0];
      }
      if (!target) return false;
      if (!isUsable(target)) {
        toast(`${target.label} (${family.shortcut}) : prévu (${target.note ?? ''}), pas encore disponible.`);
        return true;
      }
      if (target.behavior.kind === 'none') return true;
      if (!latest.current.studio && !['move', 'hand'].includes(target.key)) {
        toast(`${target.label} : utilisez la barre d’outils en bas de l’écran.`);
        return true;
      }
      ws().setRailTool(family.id, target.key);
      // Texte et formes : l'outil est choisi ; le calque s'ajoute par la barre d'outils ou le menu Calque.
      if (target.behavior.kind === 'shape') ws().setShapeKind(target.behavior.shape);
      const mode = toolMode(target);
      if (mode) useEditorUiStore.getState().setTool(mode);
      return true;
    };

    const run = (command: string): boolean => {
      const { actions: a, history: h, studio: isStudio, tools: t } = latest.current;
      const zoom = activeCanvasController();
      switch (command) {
        case 'file.new':
          router.push('/new-document');
          return true;
        case 'file.open':
          void commandOpenFile();
          return true;
        case 'file.save':
          void commandSave(documentId);
          return true;
        case 'file.saveAs':
          commandSaveAs(documentId, (id) => (id !== documentId ? showDocument(id) : undefined));
          return true;
        case 'file.saveCopy':
          commandSaveCopy(documentId);
          return true;
        case 'file.close':
          commandClose([documentId], () => (isStudio ? closeDocumentTab(documentId, documentId) : goHome()));
          return true;
        case 'file.exportAs':
          useExportStore.getState().open(documentId);
          return true;
        case 'edit.undo':
          if (h.canUndo) h.undo();
          else toast('Rien à annuler.');
          return true;
        case 'edit.redo':
          if (h.canRedo) h.redo();
          else toast('Rien à rétablir.');
          return true;
        case 'layer.duplicate': {
          const id = selected();
          if (id) a.duplicate(id);
          else toast('Sélectionnez d’abord un calque.');
          return true;
        }
        case 'layer.new':
          a.addPixel();
          return true;
        case 'layer.group':
          a.group(selected());
          return true;
        case 'layer.ungroup': {
          const id = selected();
          const layer = id ? useDocumentStore.getState().documents[documentId]?.layers.find((l: { id: string }) => l.id === id) : undefined;
          if (layer?.type !== 'group') return false;
          a.ungroup(layer.id);
          return true;
        }
        case 'layer.delete': {
          const id = selected();
          if (!id) return false;
          // Avec une sélection sur un calque de pixels : Suppr efface les pixels sélectionnés.
          const current = useDocumentStore.getState().documents[documentId];
          if (current?.selection && current.layers.find((l) => l.id === id)?.type === 'pixel') {
            t.pixels.clear();
            return true;
          }
          ws().requestDeleteLayer(id);
          return true;
        }
        case 'view.fit':
          zoom?.fitToScreen();
          return true;
        case 'view.actual':
          zoom?.setZoomPercent(100);
          return true;
        case 'view.zoomIn':
          zoom?.zoomBy(ZOOM_STEP);
          return true;
        case 'view.zoomOut':
          zoom?.zoomBy(1 / ZOOM_STEP);
          return true;
        case 'view.rulers':
          if (isStudio) ws().toggleRulers();
          return isStudio;
        case 'view.grid':
          ws().toggleGrid();
          return true;
        case 'view.guides':
          ws().toggleGuides();
          return true;
        case 'view.snap':
          ws().toggleSnap();
          return true;
        case 'view.lockGuides':
          ws().toggleGuidesLocked();
          return true;
        case 'view.panels':
          if (isStudio) ws().togglePanelsHidden();
          return isStudio;
        case 'edit.cut':
          t.pixels.cut();
          return true;
        case 'edit.copy':
          t.pixels.copy(false);
          return true;
        case 'edit.copyMerged':
          t.pixels.copy(true);
          return true;
        case 'edit.paste':
          t.pixels.paste();
          return true;
        case 'edit.fill':
          ws().setDocumentDialog('fill');
          return true;
        case 'layer.mergeDown': {
          const id = selected();
          if (id) t.pixels.mergeDown(id);
          return true;
        }
        case 'layer.clip': {
          const id = selected();
          const layer = id ? useDocumentStore.getState().documents[documentId]?.layers.find((l) => l.id === id) : undefined;
          if (layer) t.pixels.setClipped(layer.id, !layer.clipped);
          return true;
        }
        case 'layer.mergeVisible':
          t.pixels.mergeVisible();
          return true;
        case 'select.quickMask':
          if (!isStudio) return false;
          t.toggleQuickMask();
          return true;
        case 'select.feather':
          ws().setDocumentDialog('feather');
          return true;
        case 'select.all':
          t.selectAll();
          return true;
        case 'select.none':
          t.deselect();
          return true;
        case 'select.reselect':
          t.reselect();
          return true;
        case 'select.invert':
          t.invert();
          return true;
        case 'image.size':
          ws().setDocumentDialog('imageSize');
          return true;
        case 'image.canvasSize':
          ws().setDocumentDialog('canvasSize');
          return true;
        case 'tool.confirm':
          // Entrée : seulement s'il y a un recadrage ou un lasso polygonal en cours.
          if (ws().cropBox) t.applyCrop();
          else if (ws().polygonPoints.length >= 3) t.closePolygon();
          else if (ws().penNodes.length >= 2) t.vector.finishPen(false);
          else return false;
          return true;
        case 'tool.cancel':
          if (ws().cropBox) t.cancelCrop();
          else if (ws().polygonPoints.length > 0) t.cancelPolygon();
          else if (ws().penNodes.length > 0) t.vector.cancelPen();
          else return false;
          return true;
        case 'color.default':
          ws().resetColors();
          return true;
        case 'color.swap':
          ws().swapColors();
          return true;
        case 'help.search':
          if (!isStudio) return false;
          ws().setStudioDialog('search');
          return true;
        case 'help.shortcuts':
          useShortcutHelp.getState().setOpen(true);
          return true;
        default:
          return false;
      }
    };

    return pushShortcutHandler((chord) => {
      const def = SHORTCUTS.find((s) => s.chord === chord);
      if (def) return run(def.command);
      const m = /^(shift\+)?([a-z])$/.exec(chord);
      return m ? tool(m[2] as string, !!m[1]) : false;
    });
  }, [documentId]);
}
