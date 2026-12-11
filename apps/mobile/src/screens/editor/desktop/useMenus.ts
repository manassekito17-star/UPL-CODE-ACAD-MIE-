import { router } from 'expo-router';

import { ADJUSTMENT_NAMES, COLOR_LABELS, TEXT_FONTS, findLayer, isDocumentWide, isEffectivelyLocked } from '@/engine/layers';
import { COLOR_LABEL_NAMES , blendEntries } from './panels/LayersPanel';
import { DEFAULT_EXPORT, exportLayers, exportPdf, exportSelection, exportSlices, type FileResult } from '@/engine/renderer';
import { selectionBounds } from '@/engine/selection';
import { shareFile } from '@/services/export/exportFiles';
import { useRenderResources } from '@/features/rendering/RenderResourcesProvider';
import { useExport, useExportStore } from '@/features/export';
import { guideActions } from '@/features/guides/guideActions';
import { useHistory } from '@/features/history/useHistory';
import { openImageAsNewDocument, useImageImport } from '@/features/image-import/useImageImport';
import { useLayerActions } from '@/features/layers/useLayerActions';
import { useDocumentTools } from '@/features/tools/useDocumentTools';
import { ADJUST_DEFS, FILTER_DEFS, toAdjustParams } from '@/features/tools/EffectDialogs';
import type { AdjustKind, FilterKind } from '@/engine/adjust';
import { usePhoneLayout } from '@/hooks/usePhoneLayout';
import { useEditorUiStore } from '@/stores/editorUiStore';
import { ALL_PANELS, BUILTIN_WORKSPACES, DEFAULT_WORKSPACE, useWorkspaceStore } from '@/stores/workspaceStore';

import { commandClose, commandInfo, commandOpenFile, commandSave, commandSaveAs, commandSaveCopy } from '@/features/files/fileCommands';
import { chordFor, type CommandId } from '@/features/shortcuts/catalog';
import { useShortcutHelp } from '@/features/shortcuts/dispatcher';
import { isApple } from '@/features/shortcuts/ShortcutsRoot';
import { useDocumentStore } from '@/stores/documentStore';
import { formatChord } from '@/utils/keyChords';

import { goHome } from '../EditorTopBar';
import { requestCloseTab, showDocument } from './DocChrome';
import { useInsertMenu } from '../useInsertMenu';
import { PANEL_LABELS } from './panelMeta';
import type { MenuEntry } from '@/components/workspace/ui';
import { ZOOM_STEP, useWorkspace } from './WorkspaceContext';

export interface MenuDef {
  title: string;
  entries: MenuEntry[];
  /** Menu propre à l'espace tablette (Fenêtre : colonnes de panneaux). */
  studioOnly?: boolean;
}

const planned = (label: string, module: string): MenuEntry => ({ type: 'item', label, planned: true, right: module });
const sep: MenuEntry = { type: 'separator' };
/** Raccourci affiché à droite d'une commande. */
const k = (command: CommandId): string | undefined => {
  const chord = chordFor(command);
  return chord ? formatChord(chord, isApple) : undefined;
};


/**
 * Contenu des menus. Une commande disponible déclenche une vraie action ;
 * une commande prévue est désactivée et affiche son module ; une commande
 * sans objet (aucun calque sélectionné…) est désactivée.
 */
export function useMenus(): MenuDef[] {
  const { document, controller } = useWorkspace();
  const actions = useLayerActions(document.id);
  const insertMenu = useInsertMenu(document.id);
  const history = useHistory(document.id);
  const tools = useDocumentTools(document.id, controller);
  const hasSelection = !!document.selection;
  // Sans paramètre (Négatif, Désaturation, Égaliser…) : appliqué tout de suite, comme sur ordinateur.
  // Exports par lot : calcul puis partage (téléchargement sur le web) ; un refus est affiché.
  const resources = useRenderResources();
  const batch = (make: () => FileResult) => {
    setNotice('Export en cours…');
    setTimeout(() => {
      try {
        const file = make();
        void shareFile(file).then(
          () => setNotice(`Exporté : ${file.fileName}`),
          (e: unknown) => setNotice(`Export impossible : ${e instanceof Error ? e.message : String(e)}`),
        );
      } catch (e) {
        setNotice(`Export impossible : ${e instanceof Error ? e.message : String(e)}`);
      }
    }, 30);
  };
  const openAdjust = (kind: AdjustKind) => {
    if (ADJUST_DEFS[kind].fields.length === 0) {
      tools.pixels.adjust(kind, toAdjustParams(kind, {}, ws.foreground, ws.background), ADJUST_DEFS[kind].label);
      return;
    }
    ws.setAdjustKind(kind);
    ws.setDocumentDialog('adjust');
  };
  const openFilter = (kind: FilterKind) => {
    if (FILTER_DEFS[kind].fields.length === 0) {
      tools.pixels.filter(kind, {}, FILTER_DEFS[kind].label);
      return;
    }
    ws.setAdjustKind(kind);
    ws.setDocumentDialog('filter');
  };
  const quickExport = useExport();
  const openExport = useExportStore((s) => s.open);
  const imageImport = useImageImport();
  const selectedId = useEditorUiStore((s) => s.selectedLayerId);
  const setTool = useEditorUiStore((s) => s.setTool);
  const setNotice = useEditorUiStore((s) => s.setNotice);
  const ws = useWorkspaceStore();
  const phone = usePhoneLayout();
  const documents = useDocumentStore((s) => s.documents);
  const order = useDocumentStore((s) => s.order);
  const recent = order
    .slice(0, 8)
    .map((id) => documents[id])
    .filter((d): d is NonNullable<typeof d> => !!d);
  const layer = selectedId ? findLayer(document, selectedId) : undefined;
  const text = layer?.type === 'text' ? layer : undefined;
  // Réglages et filtres : calque de pixels, image (convertie) ou, sans calque actif, l'arrière-plan.
  const pixelEditable = layer?.type === 'pixel' || layer?.type === 'image' || (!layer && document.background !== 'transparent');

  const openImage = async () => {
    const { asset, error } = await imageImport.pick();
    if (asset) openImageAsNewDocument(asset);
    else if (error) setNotice(error);
  };

  return [
    {
      title: 'Fichier',
      entries: [
        { type: 'item', label: 'Nouveau…', icon: 'file-plus-outline', right: k('file.new'), onPress: () => router.push('/new-document') },
        { type: 'item', label: 'Ouvrir…', icon: 'folder-open-outline', right: k('file.open'), onPress: () => void commandOpenFile() },
        { type: 'header', label: 'Ouvrir récent' },
        ...recent.map(
          (d): MenuEntry => ({ type: 'item', label: d.name, icon: 'file-outline', checked: d.id === document.id, onPress: () => showDocument(d.id) }),
        ),
        sep,
        { type: 'item', label: 'Fermer', right: k('file.close'), onPress: () => requestCloseTab(document.id, document.id) },
        {
          type: 'item',
          label: 'Fermer tout',
          onPress: () =>
            commandClose(ws.openDocuments.includes(document.id) ? ws.openDocuments : [...ws.openDocuments, document.id], () => {
              ws.closeAllDocuments();
              goHome();
            }),
        },
        sep,
        { type: 'item', label: 'Enregistrer', icon: 'content-save-outline', right: k('file.save'), onPress: () => void commandSave(document.id) },
        { type: 'item', label: 'Enregistrer sous…', right: k('file.saveAs'), onPress: () => commandSaveAs(document.id, (id) => (id !== document.id ? showDocument(id) : undefined)) },
        { type: 'item', label: 'Enregistrer une copie…', right: k('file.saveCopy'), onPress: () => commandSaveCopy(document.id) },
        { type: 'header', label: 'Exporter' },
        {
          type: 'item',
          label: 'Exportation rapide au format PNG',
          icon: 'export-variant',
          onPress: () =>
            void quickExport.run(document, { ...DEFAULT_EXPORT, format: 'png', scale: 1 }, 'share').then((o) => {
              if (o.ok === false) setNotice(`Export impossible : ${o.message}`);
            }),
        },
        { type: 'item', label: 'Exporter sous…', right: k('file.exportAs'), onPress: () => openExport(document.id) },
        { type: 'item', label: 'Exporter en PDF', icon: 'file-pdf-box', onPress: () => batch(() => exportPdf(document, resources)) },
        { type: 'item', label: 'Exporter les tranches (ZIP)', disabled: !document.slices?.length, onPress: () => batch(() => exportSlices(document, resources)) },
        { type: 'item', label: 'Exporter les calques en fichiers (ZIP)', disabled: document.layers.length === 0, onPress: () => batch(() => exportLayers(document, resources)) },
        { type: 'item', label: 'Exporter la sélection (PNG)', disabled: !hasSelection, onPress: () => batch(() => exportSelection(document, selectionBounds(document.selection, document), resources)) },
        { type: 'header', label: 'Importer' },
        { type: 'item', label: 'Image comme nouveau calque…', icon: 'image-plus', onPress: () => void insertMenu.insert('image') },
        { type: 'item', label: 'Image comme nouveau document…', onPress: () => void openImage() },
        sep,
        { type: 'item', label: 'Informations du document…', icon: 'information-outline', onPress: () => commandInfo(document.id) },
      ],
    },
    {
      title: 'Édition',
      entries: [
        {
          type: 'item',
          label: history.undoLabel ? `Annuler : ${history.undoLabel}` : 'Annuler',
          icon: 'undo',
          right: k('edit.undo'),
          disabled: !history.canUndo,
          onPress: history.undo,
        },
        {
          type: 'item',
          label: history.redoLabel ? `Rétablir : ${history.redoLabel}` : 'Rétablir',
          icon: 'redo',
          right: k('edit.redo'),
          disabled: !history.canRedo,
          onPress: history.redo,
        },
        sep,
        { type: 'item', label: 'Couper', right: k('edit.cut'), disabled: !hasSelection || layer?.type !== 'pixel', onPress: () => tools.pixels.cut() },
        { type: 'item', label: 'Copier', right: k('edit.copy'), disabled: !layer, onPress: () => tools.pixels.copy(false) },
        { type: 'item', label: 'Copier avec fusion', right: k('edit.copyMerged'), onPress: () => tools.pixels.copy(true) },
        { type: 'item', label: 'Coller', right: k('edit.paste'), onPress: () => tools.pixels.paste() },
        { type: 'item', label: 'Coller sur place', onPress: () => tools.pixels.paste(true) },
        { type: 'item', label: 'Effacer', disabled: !hasSelection || layer?.type !== 'pixel', onPress: () => tools.pixels.clear() },
        sep,
        { type: 'item', label: 'Remplir…', right: k('edit.fill'), onPress: () => ws.setDocumentDialog('fill') },
        { type: 'item', label: 'Contour…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('stroke') },
        sep,
        {
          type: 'item',
          label: 'Transformation manuelle',
          disabled: !layer || layer.locked,
          onPress: () => {
            setTool('select');
            ws.setRailTool('move', 'move');
          },
        },
        { type: 'header', label: 'Transformation du calque' },
        ...(
          [
            ['Symétrie axe vertical', 'horizontal'],
            ['Symétrie axe horizontal', 'vertical'],
          ] as const
        ).map(
          ([label, axis]): MenuEntry => ({
            type: 'item',
            label,
            disabled: !layer || isEffectivelyLocked(document, layer.id),
            onPress: () => layer && tools.flipLayer(layer.id, axis),
          }),
        ),
        ...(
          [
            ['Rotation 180°', 180],
            ['Rotation 90° horaire', 90],
            ['Rotation 90° antihoraire', 270],
          ] as const
        ).map(
          ([label, degrees]): MenuEntry => ({
            type: 'item',
            label,
            disabled: !layer || layer.type === 'group' || isDocumentWide(layer) || isEffectivelyLocked(document, layer.id),
            onPress: () => layer && tools.rotateLayer(layer.id, degrees),
          }),
        ),
        { type: 'item', label: 'Inclinaison…', disabled: !layer || layer.locked, onPress: () => ws.setDocumentDialog('skew') },
        { type: 'item', label: 'Perspective…', disabled: !layer || layer.locked, onPress: () => ws.setDocumentDialog('perspective') },
        { type: 'item', label: 'Torsion…', disabled: !layer || layer.locked, onPress: () => ws.setDocumentDialog('distort') },
        { type: 'item', label: 'Retirer la déformation', disabled: !layer?.warp, onPress: () => layer && tools.vector.clearWarp(layer.id) },
        sep,
        { type: 'item', label: 'Préférences…', onPress: () => router.push('/settings') },
      ],
    },
    {
      title: 'Image',
      entries: [
        { type: 'header', label: 'Réglages (calque de pixels actif)' },
        ...(Object.keys(ADJUST_DEFS) as AdjustKind[]).map(
          (kind): MenuEntry => ({ type: 'item', label: `${ADJUST_DEFS[kind].label}${ADJUST_DEFS[kind].fields.length ? '…' : ''}`, disabled: !pixelEditable, onPress: () => openAdjust(kind) }),
        ),
        sep,
        { type: 'item', label: 'Taille de l’image…', right: k('image.size'), onPress: () => ws.setDocumentDialog('imageSize') },
        { type: 'item', label: 'Taille de la zone de travail…', right: k('image.canvasSize'), onPress: () => ws.setDocumentDialog('canvasSize') },
        { type: 'header', label: 'Rotation de l’image' },
        { type: 'item', label: '180°', icon: 'rotate-3d-variant', onPress: () => tools.rotateImage(180) },
        { type: 'item', label: '90° horaire', icon: 'rotate-right', onPress: () => tools.rotateImage(90) },
        { type: 'item', label: '90° antihoraire', icon: 'rotate-left', onPress: () => tools.rotateImage(270) },
        { type: 'item', label: 'Symétrie horizontale de la zone de travail', onPress: () => tools.flipImage('horizontal') },
        { type: 'item', label: 'Symétrie verticale de la zone de travail', onPress: () => tools.flipImage('vertical') },
        sep,
        { type: 'item', label: 'Recadrer', icon: 'crop', disabled: !hasSelection, onPress: tools.cropToSelection },
        sep,
        { type: 'item', label: 'Dupliquer…', onPress: () => ws.requestSaveAs({ documentId: document.id, mode: 'duplicate' }) },
      ],
    },
    {
      title: 'Calque',
      entries: [
        { type: 'header', label: 'Nouveau calque' },
        { type: 'item', label: 'Calque', icon: 'checkerboard', right: k('layer.new'), onPress: actions.addPixel },
        { type: 'item', label: 'Texte', icon: 'format-text', onPress: () => void insertMenu.insert('text') },
        { type: 'item', label: 'Rectangle', icon: 'square-outline', onPress: () => void insertMenu.insert('rectangle') },
        { type: 'item', label: 'Ellipse', icon: 'circle-outline', onPress: () => void insertMenu.insert('ellipse') },
        { type: 'item', label: 'Ligne', icon: 'minus', onPress: () => void insertMenu.insert('line') },
        { type: 'item', label: 'Image de la galerie…', icon: 'image-plus', onPress: () => void insertMenu.insert('image') },
        { type: 'header', label: 'Nouveau calque de remplissage' },
        { type: 'item', label: 'Couleur unie…', icon: 'format-color-fill', onPress: actions.addFill },
        { type: 'item', label: 'Dégradé…', icon: 'gradient-horizontal', onPress: actions.addGradient },
        { type: 'header', label: 'Nouveau calque de réglage' },
        ...(['brightness-contrast', 'levels', 'exposure', 'hue-saturation', 'color-balance', 'black-white', 'photo-filter', 'channel-mixer', 'invert'] as const).map(
          (kind): MenuEntry => ({ type: 'item', label: `${ADJUSTMENT_NAMES[kind]}…`, onPress: () => actions.addAdjustment(kind) }),
        ),
        sep,
        { type: 'item', label: 'Dupliquer le calque', right: k('layer.duplicate'), disabled: !layer, onPress: () => layer && actions.duplicate(layer.id) },
        {
          type: 'item',
          label: 'Supprimer le calque…',
          right: k('layer.delete'),
          disabled: !layer || isEffectivelyLocked(document, layer.id),
          onPress: () => layer && ws.requestDeleteLayer(layer.id),
        },
        { type: 'item', label: 'Renommer le calque…', disabled: !layer, onPress: () => layer && ws.requestRenameLayer(layer.id) },
        sep,
        {
          type: 'item',
          label: layer?.visible === false ? 'Afficher le calque' : 'Masquer le calque',
          disabled: !layer,
          onPress: () => layer && actions.setVisible(layer.id, !layer.visible),
        },
        {
          type: 'item',
          label: layer?.locked ? 'Déverrouiller le calque' : 'Verrouiller le calque',
          disabled: !layer,
          onPress: () => layer && actions.setLocked(layer.id, !layer.locked),
        },
        sep,
        { type: 'header', label: 'Disposition' },
        { type: 'item', label: 'Premier plan', disabled: !layer, onPress: () => layer && actions.toFront(layer.id) },
        { type: 'item', label: 'Avancer', disabled: !layer, onPress: () => layer && actions.moveUp(layer.id) },
        { type: 'item', label: 'Reculer', disabled: !layer, onPress: () => layer && actions.moveDown(layer.id) },
        { type: 'item', label: 'Arrière-plan', disabled: !layer, onPress: () => layer && actions.toBack(layer.id) },
        sep,
        { type: 'item', label: layer ? 'Grouper les calques' : 'Nouveau groupe', right: k('layer.group'), onPress: () => actions.group(layer?.id ?? null) },
        { type: 'item', label: 'Dissocier les calques', right: k('layer.ungroup'), disabled: layer?.type !== 'group', onPress: () => layer && actions.ungroup(layer.id) },
        sep,
        { type: 'header', label: 'Mode de fusion' },
        ...blendEntries(layer && !isEffectivelyLocked(document, layer.id) ? layer : undefined, (mode) => layer && actions.setBlendMode(layer.id, mode)),
        sep,
        { type: 'item', label: 'Fusionner vers le bas', right: k('layer.mergeDown'), disabled: !layer, onPress: () => layer && tools.pixels.mergeDown(layer.id) },
        { type: 'item', label: 'Fusionner les calques visibles', right: k('layer.mergeVisible'), disabled: document.layers.length === 0, onPress: () => tools.pixels.mergeVisible() },
        { type: 'item', label: 'Aplatir l’image', disabled: document.layers.length === 0, onPress: () => tools.pixels.flatten() },
        {
          type: 'item',
          label: 'Pixelliser',
          disabled: !layer || layer.type === 'pixel' || layer.type === 'group' || layer.type === 'adjustment',
          onPress: () => layer && tools.pixels.rasterize(layer.id),
        },
        sep,
        { type: 'header', label: 'Masque de fusion' },
        { type: 'item', label: 'Tout faire apparaître', disabled: !layer || !!layer.mask, onPress: () => layer && tools.pixels.addMask(layer.id, 'reveal') },
        { type: 'item', label: 'Tout masquer', disabled: !layer || !!layer.mask, onPress: () => layer && tools.pixels.addMask(layer.id, 'hide') },
        { type: 'item', label: 'Faire apparaître la sélection', disabled: !layer || !!layer.mask || !hasSelection, onPress: () => layer && tools.pixels.addMask(layer.id, 'selection') },
        {
          type: 'item',
          label: layer?.mask?.enabled === false ? 'Activer le masque' : 'Désactiver le masque',
          disabled: !layer?.mask,
          onPress: () => layer?.mask && tools.pixels.setMaskEnabled(layer.id, !layer.mask.enabled),
        },
        { type: 'item', label: 'Peindre dans le masque', checked: ws.maskEditing, disabled: !layer?.mask, onPress: () => ws.setMaskEditing(!ws.maskEditing) },
        { type: 'item', label: 'Appliquer le masque', disabled: !layer?.mask || layer.type !== 'pixel' || layer.mask.enabled === false, onPress: () => layer && tools.pixels.applyMask(layer.id) },
        { type: 'item', label: 'Supprimer le masque', disabled: !layer?.mask, onPress: () => layer && tools.pixels.deleteMask(layer.id) },
        sep,
        {
          type: 'item',
          label: layer?.clipped ? 'Libérer le masque d’écrêtage' : 'Créer un masque d’écrêtage',
          right: k('layer.clip'),
          disabled: !layer,
          onPress: () => layer && tools.pixels.setClipped(layer.id, !layer.clipped),
        },
        { type: 'item', label: 'Masque vectoriel : sélection actuelle', disabled: !layer || !hasSelection, onPress: () => layer && tools.vector.vectorMaskFromSelection(layer.id) },
        { type: 'item', label: 'Supprimer le masque vectoriel', disabled: !layer?.vectorMask, onPress: () => layer && tools.vector.removeVectorMask(layer.id) },
        { type: 'item', label: 'Style de calque…', disabled: !layer || layer.type === 'group' || layer.type === 'adjustment', onPress: () => ws.setDocumentDialog('layerStyle') },
        { type: 'item', label: 'Effacer le style de calque', disabled: !layer?.effects, onPress: () => layer && tools.pixels.setEffects(layer.id, null) },
        { type: 'header', label: 'Étiquette de couleur' },
        ...([null, ...COLOR_LABELS] as const).map(
          (c): MenuEntry => ({
            type: 'item',
            label: c ? COLOR_LABEL_NAMES[c] : 'Aucune',
            checked: (layer?.colorLabel ?? null) === c,
            disabled: !layer,
            onPress: () =>
              layer &&
              useDocumentStore.getState().mutateDocument(
                document.id,
                (d) => ({ ...d, layers: d.layers.map((l) => (l.id === layer.id ? ({ ...l, colorLabel: c ?? undefined } as typeof l) : l)) }),
                'Étiquette de couleur',
              ),
          }),
        ),
      ],
    },
    {
      title: 'Texte',
      entries: [
        { type: 'item', label: 'Modifier le texte…', icon: 'keyboard-outline', disabled: !text || text.locked, onPress: () => text && ws.setTextEditId(text.id) },
        sep,
        { type: 'header', label: 'Police' },
        ...TEXT_FONTS.map(
          (f): MenuEntry => ({ type: 'item', label: f, checked: text?.fontFamily === f, disabled: !text || text.locked, onPress: () => text && actions.setStyle(text.id, { fontFamily: f }) }),
        ),
        sep,
        {
          type: 'item',
          label: 'Gras',
          checked: text?.bold,
          disabled: !text || text.locked,
          onPress: () => text && actions.setStyle(text.id, { bold: !text.bold }),
        },
        { type: 'item', label: 'Italique', checked: !!text?.italic, disabled: !text || text.locked, onPress: () => text && actions.setStyle(text.id, { italic: !text.italic }) },
        { type: 'item', label: 'Souligné', checked: !!text?.underline, disabled: !text || text.locked, onPress: () => text && actions.setStyle(text.id, { underline: !text.underline }) },
        { type: 'item', label: 'Barré', checked: !!text?.strikethrough, disabled: !text || text.locked, onPress: () => text && actions.setStyle(text.id, { strikethrough: !text.strikethrough }) },
        sep,
        ...(['left', 'center', 'right', 'justify'] as const).map(
          (align): MenuEntry => ({
            type: 'item',
            label: { left: 'Aligner à gauche', center: 'Centrer', right: 'Aligner à droite', justify: 'Justifier' }[align],
            checked: text?.align === align,
            disabled: !text || text.locked,
            onPress: () => text && actions.setStyle(text.id, { align }),
          }),
        ),
        sep,
        { type: 'item', label: 'Orientation verticale', checked: !!text?.vertical, disabled: !text || text.locked, onPress: () => text && actions.setStyle(text.id, { vertical: !text.vertical }) },
        { type: 'item', label: 'Convertir en forme', disabled: !text || text.locked, onPress: () => text && tools.vector.textToShape(text.id) },
        { type: 'item', label: 'Pixelliser le texte', disabled: !text || text.locked, onPress: () => text && tools.pixels.rasterize(text.id) },
      ],
    },
    {
      title: 'Sélection',
      entries: [
        { type: 'item', label: 'Tout sélectionner', right: k('select.all'), onPress: tools.selectAll },
        { type: 'item', label: 'Désélectionner', right: k('select.none'), disabled: !hasSelection, onPress: tools.deselect },
        { type: 'item', label: 'Resélectionner', right: k('select.reselect'), disabled: hasSelection || !document.lastSelection, onPress: tools.reselect },
        { type: 'item', label: 'Intervertir', right: k('select.invert'), onPress: tools.invert },
        sep,
        planned('Sujet', 'bloqué : modèle de segmentation'),
        { type: 'item', label: 'Plage de couleurs…', onPress: () => ws.setDocumentDialog('colorRange') },
        { type: 'item', label: 'Sélection depuis le calque', disabled: !layer, onPress: () => layer && tools.vector.selectionFromLayer(layer.id) },
        { type: 'header', label: 'Modifier' },
        { type: 'item', label: 'Dilater…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('grow') },
        { type: 'item', label: 'Contracter…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('contract') },
        { type: 'item', label: 'Lisser…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('smooth') },
        { type: 'item', label: 'Bordure…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('border') },
        { type: 'item', label: 'Contour progressif…', right: k('select.feather'), disabled: !hasSelection, onPress: () => ws.setDocumentDialog('feather') },
        sep,
        { type: 'item', label: 'Mémoriser la sélection…', disabled: !hasSelection, onPress: () => ws.setDocumentDialog('saveSelection') },
        { type: 'header', label: 'Récupérer la sélection' },
        ...(document.savedSelections ?? []).map((saved): MenuEntry => ({ type: 'item', label: saved.name, onPress: () => tools.loadSelection(saved.name) })),
      ],
    },
    {
      title: 'Filtre',
      entries: [
        ...(Object.keys(FILTER_DEFS) as FilterKind[]).flatMap((kind, index, all): MenuEntry[] => {
          const def = FILTER_DEFS[kind];
          const item: MenuEntry = { type: 'item', label: `${def.label}${def.fields.length ? '…' : ''}`, disabled: !pixelEditable, onPress: () => openFilter(kind) };
          const previous = index > 0 ? all[index - 1] : undefined;
          const first = !previous || FILTER_DEFS[previous].group !== def.group;
          return first ? [{ type: 'header', label: def.group }, item] : [item];
        }),
        sep,
        {
          type: 'item',
          label: 'Flou dynamique (non destructif)…',
          disabled: !layer || layer.type === 'group' || layer.type === 'adjustment',
          onPress: () => ws.setDocumentDialog('layerStyle'),
        },
      ],
    },
    {
      title: 'Affichage',
      entries: [
        { type: 'item', label: 'Zoom avant', icon: 'magnify-plus-outline', right: k('view.zoomIn'), onPress: () => controller.current?.zoomBy(ZOOM_STEP) },
        { type: 'item', label: 'Zoom arrière', icon: 'magnify-minus-outline', right: k('view.zoomOut'), onPress: () => controller.current?.zoomBy(1 / ZOOM_STEP) },
        { type: 'item', label: 'Ajuster à l’écran', icon: 'fit-to-screen-outline', right: k('view.fit'), onPress: () => controller.current?.fitToScreen() },
        { type: 'item', label: 'Ajuster à la largeur', onPress: () => controller.current?.fitToAxis('width') },
        { type: 'item', label: 'Ajuster à la hauteur', onPress: () => controller.current?.fitToAxis('height') },
        { type: 'item', label: '100 %', right: k('view.actual'), onPress: () => controller.current?.setZoomPercent(100) },
        sep,
        { type: 'item', label: 'Règles', studioOnly: true, right: k('view.rulers'), checked: ws.rulersVisible, onPress: ws.toggleRulers },
        { type: 'item', label: 'Mode plein écran avec barre de menus', studioOnly: true, right: 'F', checked: ws.panelsHidden, onPress: ws.togglePanelsHidden },
        sep,
        { type: 'header', label: 'Afficher' },
        { type: 'item', label: 'Grille', icon: 'grid', right: k('view.grid'), checked: ws.gridVisible, onPress: ws.toggleGrid },
        { type: 'item', label: 'Repères', right: k('view.guides'), checked: ws.guidesVisible, onPress: ws.toggleGuides },
        sep,
        { type: 'item', label: 'Magnétisme', icon: 'magnet', right: k('view.snap'), checked: ws.snapEnabled, onPress: ws.toggleSnap },
        sep,
        { type: 'item', label: 'Verrouiller les repères', right: k('view.lockGuides'), checked: ws.guidesLocked, onPress: ws.toggleGuidesLocked },
        { type: 'item', label: 'Effacer les repères', disabled: document.guides.length === 0, onPress: () => guideActions.clear(document.id) },
        { type: 'item', label: 'Nouveau repère…', onPress: () => ws.setViewDialog('newGuide') },
        { type: 'item', label: 'Paramètres de la grille…', onPress: () => ws.setViewDialog('grid') },
        ...(phone
          ? [
              sep,
              {
                type: 'item',
                label: 'Interface simplifiée (téléphone)',
                checked: ws.phoneInterface === 'simple',
                onPress: () => ws.setPhoneInterface(ws.phoneInterface === 'simple' ? 'studio' : 'simple'),
              } as MenuEntry,
            ]
          : []),
      ],
    },
    {
      title: 'Fenêtre',
      studioOnly: true,
      entries: [
        // Panneaux par ordre alphabétique de leur nom.
        ...[...ALL_PANELS].sort((a, b) => PANEL_LABELS[a].localeCompare(PANEL_LABELS[b], 'fr')).map(
          (panel): MenuEntry => ({
            type: 'item',
            label: PANEL_LABELS[panel],
            checked: !ws.hiddenPanels.includes(panel),
            onPress: () => ws.togglePanelVisible(panel),
          }),
        ),
        sep,
        { type: 'header', label: 'Documents ouverts' },
        ...(ws.openDocuments.includes(document.id) ? ws.openDocuments : [...ws.openDocuments, document.id])
          .map((id) => documents[id])
          .filter((d): d is NonNullable<typeof d> => !!d)
          .map((d): MenuEntry => ({ type: 'item', label: d.name, checked: d.id === document.id, onPress: () => showDocument(d.id) })),
        sep,
        { type: 'header', label: 'Espace de travail' },
        {
          type: 'item',
          label: `${DEFAULT_WORKSPACE} (par défaut)`,
          checked: ws.workspaceName === DEFAULT_WORKSPACE,
          onPress: () => ws.applyWorkspace(DEFAULT_WORKSPACE),
        },
        ...Object.keys(BUILTIN_WORKSPACES).map((name): MenuEntry => ({ type: 'item', label: name, checked: ws.workspaceName === name, onPress: () => ws.applyWorkspace(name) })),
        ...ws.savedWorkspaces.map(
          (w): MenuEntry => ({ type: 'item', label: w.name, checked: ws.workspaceName === w.name, onPress: () => ws.applyWorkspace(w.name) }),
        ),
        sep,
        { type: 'item', label: `Réinitialiser ${ws.workspaceName}`, onPress: ws.resetWorkspace },
        { type: 'item', label: 'Nouvel espace de travail…', onPress: () => ws.setWorkspaceDialog('new') },
        {
          type: 'item',
          label: 'Supprimer l’espace de travail…',
          disabled: ws.workspaceName === DEFAULT_WORKSPACE,
          onPress: () => ws.setWorkspaceDialog('delete'),
        },
      ],
    },
    {
      title: 'Aide',
      entries: [
        { type: 'item', label: 'À propos de ZENORA DESIGN', onPress: () => router.push('/settings') },
        { type: 'item', label: 'Raccourcis clavier…', icon: 'keyboard-outline', right: k('help.shortcuts'), onPress: () => useShortcutHelp.getState().setOpen(true) },
        { type: 'item', label: 'Guide de démarrage', onPress: () => ws.setStudioDialog('start') },
        { type: 'item', label: 'Guide des outils', icon: 'book-open-variant', onPress: () => ws.setStudioDialog('guide') },
        { type: 'item', label: 'Rechercher…', icon: 'magnify', right: k('help.search'), onPress: () => ws.setStudioDialog('search') },
        sep,
        { type: 'item', label: 'Signaler un problème…', onPress: () => ws.setStudioDialog('diagnostic') },
      ],
    },
  ];
}
