import type { GraphicDocument } from '@/engine/documents';
import type { BlendMode, VectorNode } from '@/engine/layers';
import { create } from 'zustand';

import { DEFAULT_GRID, type GridSettings } from '@/engine/guides';
import type { ShapeKind } from '@/engine/layers/types';
import type { SelectionMode } from '@/engine/selection';

import {
  BUILTIN_WORKSPACES,
  DEFAULT_LAYOUT,
  groupOf as groupIn,
  layoutOf,
  moveGroup,
  movePanel,
  type PanelGroupId,
  type PanelId,
  type PanelTarget,
  type WorkspaceLayout,
} from './workspaceLayout';

/**
 * État de l'espace de travail tablette et grand écran : outil choisi dans
 * chaque famille, options de l'outil Déplacement, couleurs de premier plan et
 * d'arrière-plan, panneaux (onglet actif, visibilité, repli, dock réduit en
 * icônes, colonne d'icônes), règles, mode d'écran, barre d'état, et boîtes de
 * dialogue ouvertes depuis les menus.
 */

export {
  ALL_PANELS,
  BUILTIN_WORKSPACES,
  DEFAULT_LAYOUT,
  PANEL_GROUPS,
  STRIP_PANELS,
  type DockGroup,
  type PanelGroupId,
  type PanelId,
  type PanelTarget,
  type WorkspaceLayout,
} from './workspaceLayout';

/** Espace de travail fourni par l'application (disposition par défaut). */
export type DocumentDialog = 'imageSize' | 'canvasSize' | 'grow' | 'contract' | 'smooth' | 'border' | 'feather' | 'colorRange' | 'fill' | 'stroke' | 'saveSelection' | 'textMask' | 'skew' | 'perspective' | 'distort' | 'adjust' | 'filter' | 'layerStyle' | 'toolPreset' | 'newPalette';

export interface PaintSettings {
  brushSize: number;
  /** 0 à 100 %. */
  brushHardness: number;
  brushOpacity: number;
  pencilSize: number;
  eraserSize: number;
  eraserHardness: number;
  eraserOpacity: number;
  /** Tolérance des outils par couleur (0 à 255). */
  tolerance: number;
  contiguous: boolean;
  /** Analyser tous les calques visibles (sinon le calque actif). */
  sampleAll: boolean;
  gradientKind: 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond';
  /** Lasso magnétique : rayon de recherche des bords (px). */
  edgeRadius: number;
  /** Outils de retouche : intensité (1 à 100 %). */
  strength: number;
  /** Mode de fusion du pinceau et du crayon. */
  brushMode: BlendMode;
  /** Contour progressif appliqué aux nouvelles sélections (px). */
  selectionFeather: number;
  /** Pinceau : flux (1 à 100 %), espacement (% du diamètre), lissage (%), pointe. */
  brushFlow: number;
  brushSpacing: number;
  brushSmoothing: number;
  brushTip: 'round' | 'square';
  /** Gomme : flux (1 à 100 %). */
  eraserFlow: number;
  /** Gomme magique et pot de peinture : bords lissés, opacité (1 à 100 %). */
  antialias: boolean;
  fillOpacity: number;
  /** Dégradé : opacité (%), inversion, seconde couleur transparente. */
  gradientOpacity: number;
  gradientReverse: boolean;
  gradientTransparent: boolean;
}

export const DEFAULT_PAINT: PaintSettings = {
  brushSize: 20,
  brushHardness: 80,
  brushOpacity: 100,
  pencilSize: 2,
  eraserSize: 30,
  eraserHardness: 100,
  eraserOpacity: 100,
  tolerance: 32,
  contiguous: true,
  sampleAll: true,
  gradientKind: 'linear',
  edgeRadius: 10,
  strength: 50,
  brushMode: 'normal',
  selectionFeather: 0,
  brushFlow: 100,
  brushSpacing: 10,
  brushSmoothing: 0,
  brushTip: 'round',
  eraserFlow: 100,
  antialias: true,
  fillOpacity: 100,
  gradientOpacity: 100,
  gradientReverse: false,
  gradientTransparent: false,
};

export interface ColorPickerRequest {
  id: number;
  title: string;
  initial: string;
  /** Applique la couleur validée ; renvoie un message d'erreur ou null. */
  apply: (hex: string) => string | null;
}

export interface UserPalette {
  name: string;
  colors: readonly string[];
}

export const DEFAULT_WORKSPACE = 'Essentiels';
export const WORKSPACE_NAME_MAX = 40;

export interface SavedWorkspace {
  name: string;
  layout: WorkspaceLayout;
}

/** Information affichée dans la barre d'état. */
export type StatusInfo = 'docSize' | 'dimensions' | 'layers' | 'tool';

export const DEFAULT_FOREGROUND = '#000000';
export const DEFAULT_BACKGROUND = '#FFFFFF';

export interface WorkspaceState extends WorkspaceLayout {
  /** Outil désigné dans la barre d'outils (clé de toolFamilies). */
  railToolKey: string;
  /** Dernier outil choisi dans chaque famille (icône affichée dans la barre). */
  familyChoice: Record<string, string>;
  setRailTool: (familyId: string, toolKey: string) => void;
  toggleToolRailDouble: () => void;

  /** Outil Déplacement : sélection du calque touché. */
  autoSelect: boolean;
  /** Outil Déplacement : poignées de transformation. */
  showTransformControls: boolean;
  setAutoSelect: (value: boolean) => void;
  setShowTransformControls: (value: boolean) => void;

  foreground: string;
  background: string;
  setForeground: (color: string) => void;
  setBackground: (color: string) => void;
  swapColors: () => void;
  resetColors: () => void;

  /** Panneau de la colonne d'icônes ouvert en fenêtre flottante. */
  openStripPanel: PanelId | null;
  showPanel: (panel: PanelId) => void;
  togglePanelVisible: (panel: PanelId) => void;
  closeGroup: (group: PanelGroupId) => void;
  toggleGroupCollapsed: (group: PanelGroupId) => void;
  toggleDockCollapsed: () => void;
  setOpenStripPanel: (panel: PanelId | null) => void;
  /** Déplace un panneau vers un groupe d'onglets, la colonne d'icônes ou un nouveau groupe. */
  movePanel: (panel: PanelId, target: PanelTarget) => void;
  /** Monte (-1) ou descend (+1) un groupe d'onglets dans le dock. */
  moveGroup: (group: PanelGroupId, direction: -1 | 1) => void;
  /** Remet la disposition enregistrée de l'espace de travail actuel. */
  resetWorkspace: () => void;

  /** Espace de travail actuel (DEFAULT_WORKSPACE ou un espace enregistré). */
  workspaceName: string;
  /** Espaces enregistrés par l'utilisateur, dans l'ordre de création. */
  savedWorkspaces: readonly SavedWorkspace[];
  /** Enregistre la disposition actuelle sous ce nom (remplace un espace du même nom) ; renvoie une erreur ou null. */
  saveWorkspace: (name: string) => string | null;
  applyWorkspace: (name: string) => void;
  deleteWorkspace: (name: string) => void;
  /** Boîte ouverte depuis Fenêtre › Espace de travail. */
  workspaceDialog: 'new' | 'delete' | null;
  setWorkspaceDialog: (dialog: 'new' | 'delete' | null) => void;

  rulersVisible: boolean;
  toggleRulers: () => void;
  /** Mode d'écran : panneaux, barre d'outils et barre d'options masqués. */
  panelsHidden: boolean;
  togglePanelsHidden: () => void;
  statusInfo: StatusInfo;
  setStatusInfo: (info: StatusInfo) => void;

  /** Affichage › Afficher › Grille. */
  gridVisible: boolean;
  /** Affichage › Afficher › Repères. */
  guidesVisible: boolean;
  /** Affichage › Verrouiller les repères : ils ne se déplacent plus à l'outil Déplacement. */
  guidesLocked: boolean;
  /** Affichage › Magnétisme. */
  snapEnabled: boolean;
  grid: GridSettings;
  toggleGrid: () => void;
  toggleGuides: () => void;
  toggleGuidesLocked: () => void;
  toggleSnap: () => void;
  setGrid: (grid: GridSettings) => void;
  /**
   * Interface sur téléphone : « studio » (menus, options, outils, colonne de
   * panneaux flottants, comme sur ordinateur) ou « simple » (tiroir de
   * menus, panneaux en feuilles, grands boutons).
   */
  phoneInterface: 'studio' | 'simple';
  setPhoneInterface: (value: 'studio' | 'simple') => void;
  /** Outils de sélection : nouvelle sélection, ajouter, soustraire, intersection. */
  selectionMode: SelectionMode;
  setSelectionMode: (mode: SelectionMode) => void;
  /** Outils de forme : forme tracée, contour (couleur, épaisseur ; 0 = aucun). */
  shapeKind: ShapeKind;
  setShapeKind: (kind: ShapeKind) => void;
  shapeStroke: { color: string; width: number };
  setShapeStroke: (stroke: { color: string; width: number }) => void;
  /** Outil Zoom : zoom arrière au toucher. */
  zoomOut: boolean;
  setZoomOut: (out: boolean) => void;
  /** Réglages des outils de peinture et de sélection par couleur. */
  paint: PaintSettings;
  setPaint: (patch: Partial<PaintSettings>) => void;
  /** Plume en cours : nœuds déjà posés (repère du document). */
  penNodes: readonly VectorNode[];
  setPenNodes: (nodes: readonly VectorNode[]) => void;
  /** Masque de texte : point touché, en attente du texte. */
  textMaskPoint: { x: number; y: number } | null;
  setTextMaskPoint: (point: { x: number; y: number } | null) => void;
  /** Tampon, correcteur : point source, prochain toucher = source, décalage fixé au premier coup. */
  cloneSource: { x: number; y: number } | null;
  pickingSource: boolean;
  cloneOffset: { dx: number; dy: number } | null;
  setCloneState: (patch: Partial<{ cloneSource: { x: number; y: number } | null; pickingSource: boolean; cloneOffset: { dx: number; dy: number } | null }>) => void;
  /** Peindre dans le masque de fusion du calque actif (au lieu de ses pixels). */
  maskEditing: boolean;
  setMaskEditing: (on: boolean) => void;
  /** Réglage ou filtre de la boîte ouverte (Image › Réglages, Filtre). */
  adjustKind: string | null;
  setAdjustKind: (kind: string | null) => void;
  /** Recherche, guide des outils, personnalisation de la barre d'outils. */
  studioDialog: 'search' | 'guide' | 'toolbar' | 'start' | 'diagnostic' | null;
  setStudioDialog: (dialog: 'search' | 'guide' | 'toolbar' | 'start' | 'diagnostic' | null) => void;
  /** Échantillonneur de couleurs : points (au plus 4). */
  colorSamplers: readonly { x: number; y: number }[];
  setColorSamplers: (points: readonly { x: number; y: number }[]) => void;
  /** Mode Masque : masque de sélection en cours d'édition (tuiles, repère du document), ou null. */
  quickMask: Readonly<Record<string, string>> | null;
  setQuickMask: (tiles: Readonly<Record<string, string>> | null) => void;
  /** Paramètres prédéfinis d'outils (réglages de peinture nommés). */
  toolPresets: readonly { name: string; paint: PaintSettings }[];
  setToolPresets: (presets: readonly { name: string; paint: PaintSettings }[]) => void;
  /** Pinceau historique : état source (document), ou null = le plus ancien gardé. */
  historySource: GraphicDocument | null;
  setHistorySource: (doc: GraphicDocument | null) => void;
  /** Calque de texte en cours de saisie (fenêtre d'édition avec clavier), ou null. */
  textEditId: string | null;
  setTextEditId: (id: string | null) => void;
  /** Sélecteur de couleurs ouvert : titre, couleur de départ, application à la validation. */
  colorPicker: ColorPickerRequest | null;
  openColorPicker: (request: Omit<ColorPickerRequest, 'id'>) => void;
  closeColorPicker: () => void;
  /** Couleurs récentes (validées dans le sélecteur), gardées sur l'appareil. */
  recentColors: readonly string[];
  setRecentColors: (colors: readonly string[]) => void;
  /** Barre d'options : proportions conservées en modifiant largeur ou hauteur. */
  lockRatio: boolean;
  setLockRatio: (on: boolean) => void;
  /** Traitement lourd en cours (réglage, filtre, fusion…) : libellé affiché, ou null. */
  busyLabel: string | null;
  setBusyLabel: (label: string | null) => void;
  /** Palettes de l'utilisateur (conservées sur l'appareil). */
  userPalettes: readonly UserPalette[];
  setUserPalettes: (palettes: readonly UserPalette[]) => void;
  /** Palette affichée dans le nuancier (fournie ou de l'utilisateur). */
  activePalette: string;
  setActivePalette: (name: string) => void;
  /** Familles d'outils masquées dans la barre. */
  hiddenFamilies: readonly string[];
  toggleFamilyHidden: (id: string) => void;
  /** Lasso polygonal en cours (points du document) et recadrage en attente de validation. */
  polygonPoints: readonly { x: number; y: number }[];
  setPolygonPoints: (points: readonly { x: number; y: number }[]) => void;
  cropBox: { x: number; y: number; width: number; height: number } | null;
  /** Boîte de dialogue des menus Image et Sélection ouverte. */
  documentDialog: DocumentDialog | null;
  setDocumentDialog: (dialog: DocumentDialog | null) => void;
  setCropBox: (box: { x: number; y: number; width: number; height: number } | null) => void;
  /** Boîte ouverte depuis le menu Affichage. */
  viewDialog: 'newGuide' | 'grid' | null;
  setViewDialog: (dialog: 'newGuide' | 'grid' | null) => void;

  /** Documents ouverts en onglets (espace studio), dans l'ordre des onglets. */
  openDocuments: readonly string[];
  openDocument: (id: string) => void;
  /** Retire l'onglet ; renvoie le document à afficher ensuite (onglet voisin), ou null. */
  closeDocument: (id: string) => string | null;
  closeAllDocuments: () => void;
  /** Boîte « Enregistrer sous » / « Dupliquer » ouverte depuis le menu Fichier. */
  saveAsRequest: { documentId: string; mode: 'saveAs' | 'duplicate' } | null;
  requestSaveAs: (request: { documentId: string; mode: 'saveAs' | 'duplicate' } | null) => void;

  /** Calque visé par une suppression ou un renommage demandé depuis un menu. */
  pendingDeleteLayerId: string | null;
  renameLayerId: string | null;
  requestDeleteLayer: (id: string | null) => void;
  requestRenameLayer: (id: string | null) => void;
}

/** Affichage remis par « Réinitialiser l'espace de travail », en plus de la disposition. */
const resetView = {
  openStripPanel: null as PanelId | null,
  rulersVisible: true,
  panelsHidden: false,
};

const initialState = {
  railToolKey: 'hand',
  familyChoice: {} as Record<string, string>,
  autoSelect: true,
  showTransformControls: true,
  foreground: DEFAULT_FOREGROUND,
  background: DEFAULT_BACKGROUND,
  ...DEFAULT_LAYOUT,
  ...resetView,
  workspaceName: DEFAULT_WORKSPACE,
  savedWorkspaces: [] as readonly SavedWorkspace[],
  workspaceDialog: null as 'new' | 'delete' | null,
  statusInfo: 'docSize' as StatusInfo,
  gridVisible: false,
  guidesVisible: true,
  guidesLocked: false,
  snapEnabled: true,
  grid: DEFAULT_GRID,
  viewDialog: null as 'newGuide' | 'grid' | null,
  phoneInterface: 'studio' as 'studio' | 'simple',
  selectionMode: 'new' as SelectionMode,
  shapeKind: 'rectangle' as ShapeKind,
  shapeStroke: { color: '#000000', width: 0 },
  zoomOut: false,
  paint: DEFAULT_PAINT,
  penNodes: [] as readonly VectorNode[],
  textMaskPoint: null as { x: number; y: number } | null,
  cloneSource: null as { x: number; y: number } | null,
  pickingSource: false,
  cloneOffset: null as { dx: number; dy: number } | null,
  maskEditing: false,
  adjustKind: null as string | null,
  studioDialog: null as 'search' | 'guide' | 'toolbar' | 'start' | 'diagnostic' | null,
  hiddenFamilies: [] as readonly string[],
  userPalettes: [{ name: 'Ma palette', colors: [] }] as readonly UserPalette[],
  activePalette: 'Essentiels',
  busyLabel: null as string | null,
  lockRatio: true,
  colorPicker: null as ColorPickerRequest | null,
  recentColors: [] as readonly string[],
  textEditId: null as string | null,
  historySource: null as GraphicDocument | null,
  colorSamplers: [] as readonly { x: number; y: number }[],
  quickMask: null as Readonly<Record<string, string>> | null,
  toolPresets: [] as readonly { name: string; paint: PaintSettings }[],
  polygonPoints: [] as readonly { x: number; y: number }[],
  cropBox: null as { x: number; y: number; width: number; height: number } | null,
  documentDialog: null as DocumentDialog | null,
  openDocuments: [] as readonly string[],
  saveAsRequest: null as { documentId: string; mode: 'saveAs' | 'duplicate' } | null,
  pendingDeleteLayerId: null as string | null,
  renameLayerId: null as string | null,
};

export const useWorkspaceStore = create<WorkspaceState>()((set, get) => ({
  ...initialState,
  setRailTool: (familyId, toolKey) =>
    set((s) => ({ railToolKey: toolKey, familyChoice: { ...s.familyChoice, [familyId]: toolKey } })),
  toggleToolRailDouble: () => set((s) => ({ toolRailDouble: !s.toolRailDouble })),

  setAutoSelect: (autoSelect) => set({ autoSelect }),
  setShowTransformControls: (showTransformControls) => set({ showTransformControls }),

  setForeground: (color) => set({ foreground: color }),
  setBackground: (color) => set({ background: color }),
  swapColors: () => set((s) => ({ foreground: s.background, background: s.foreground })),
  resetColors: () => set({ foreground: DEFAULT_FOREGROUND, background: DEFAULT_BACKGROUND }),

  // Afficher un panneau : il redevient visible ; dans le dock, son groupe se
  // déplie et son onglet passe devant ; dans la colonne d'icônes, il s'ouvre.
  showPanel: (panel) =>
    set((s) => {
      const group = groupIn(s, panel);
      const hiddenPanels = s.hiddenPanels.filter((p) => p !== panel);
      if (group === null) return { hiddenPanels, openStripPanel: panel, panelsHidden: false };
      return {
        hiddenPanels,
        collapsedGroups: s.collapsedGroups.filter((g) => g !== group),
        activeTab: { ...s.activeTab, [group]: panel },
        dockCollapsed: false,
        panelsHidden: false,
      };
    }),
  togglePanelVisible: (panel) =>
    set((s) => {
      const group = groupIn(s, panel);
      if (s.hiddenPanels.includes(panel)) {
        const hiddenPanels = s.hiddenPanels.filter((p) => p !== panel);
        if (group === null) return { hiddenPanels };
        return {
          hiddenPanels,
          activeTab: { ...s.activeTab, [group]: panel },
          collapsedGroups: s.collapsedGroups.filter((g) => g !== group),
        };
      }
      const hiddenPanels = [...s.hiddenPanels, panel];
      if (group === null) return { hiddenPanels, openStripPanel: s.openStripPanel === panel ? null : s.openStripPanel };
      // L'onglet masqué cède sa place au premier onglet encore visible du groupe.
      const fallback = s.groups.find((g) => g.id === group)?.panels.find((p) => !hiddenPanels.includes(p));
      return {
        hiddenPanels,
        activeTab: s.activeTab[group] === panel && fallback ? { ...s.activeTab, [group]: fallback } : s.activeTab,
      };
    }),
  closeGroup: (group) =>
    set((s) => {
      const panels = s.groups.find((g) => g.id === group)?.panels ?? [];
      return { hiddenPanels: [...s.hiddenPanels.filter((p) => !panels.includes(p)), ...panels] };
    }),
  toggleGroupCollapsed: (group) =>
    set((s) => ({
      collapsedGroups: s.collapsedGroups.includes(group)
        ? s.collapsedGroups.filter((g) => g !== group)
        : [...s.collapsedGroups, group],
    })),
  toggleDockCollapsed: () => set((s) => ({ dockCollapsed: !s.dockCollapsed })),
  setOpenStripPanel: (openStripPanel) => set({ openStripPanel }),
  movePanel: (panel, target) => set((s) => ({ ...movePanel(layoutOf(s), panel, target), openStripPanel: s.openStripPanel === panel ? null : s.openStripPanel })),
  moveGroup: (group, direction) => set((s) => moveGroup(layoutOf(s), group, direction)),
  resetWorkspace: () =>
    set((s) => ({ ...(s.savedWorkspaces.find((w) => w.name === s.workspaceName)?.layout ?? BUILTIN_WORKSPACES[s.workspaceName] ?? DEFAULT_LAYOUT), ...resetView })),

  saveWorkspace: (raw) => {
    const name = raw.trim();
    if (name === '') return 'Donnez un nom à l’espace de travail.';
    if (name.length > WORKSPACE_NAME_MAX) return `Le nom ne doit pas dépasser ${WORKSPACE_NAME_MAX} caractères.`;
    if ([DEFAULT_WORKSPACE, ...Object.keys(BUILTIN_WORKSPACES)].some((n) => n.toLocaleLowerCase('fr') === name.toLocaleLowerCase('fr'))) {
      return `« ${name} » est un espace fourni par l’application : choisissez un autre nom.`;
    }
    set((s) => {
      const entry = { name, layout: layoutOf(s) };
      const exists = s.savedWorkspaces.some((w) => w.name === name);
      return {
        savedWorkspaces: exists ? s.savedWorkspaces.map((w) => (w.name === name ? entry : w)) : [...s.savedWorkspaces, entry],
        workspaceName: name,
      };
    });
    return null;
  },
  applyWorkspace: (name) =>
    set((s) => {
      const saved = s.savedWorkspaces.find((w) => w.name === name);
      const builtin = BUILTIN_WORKSPACES[name];
      if (!saved && !builtin && name !== DEFAULT_WORKSPACE) return s;
      return { ...(saved?.layout ?? builtin ?? DEFAULT_LAYOUT), openStripPanel: null, workspaceName: name };
    }),
  deleteWorkspace: (name) =>
    set((s) => ({
      savedWorkspaces: s.savedWorkspaces.filter((w) => w.name !== name),
      workspaceName: s.workspaceName === name ? DEFAULT_WORKSPACE : s.workspaceName,
    })),
  setWorkspaceDialog: (workspaceDialog) => set({ workspaceDialog }),

  toggleRulers: () => set((s) => ({ rulersVisible: !s.rulersVisible })),
  togglePanelsHidden: () => set((s) => ({ panelsHidden: !s.panelsHidden, openStripPanel: null })),
  setStatusInfo: (statusInfo) => set({ statusInfo }),
  toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
  toggleGuides: () => set((s) => ({ guidesVisible: !s.guidesVisible })),
  toggleGuidesLocked: () => set((s) => ({ guidesLocked: !s.guidesLocked })),
  toggleSnap: () => set((s) => ({ snapEnabled: !s.snapEnabled })),
  setGrid: (grid) => set({ grid, gridVisible: true }),
  setViewDialog: (viewDialog) => set({ viewDialog }),
  setPhoneInterface: (phoneInterface) => set({ phoneInterface, openStripPanel: null }),
  setSelectionMode: (selectionMode) => set({ selectionMode }),
  setShapeKind: (shapeKind) => set({ shapeKind }),
  setShapeStroke: (shapeStroke) => set({ shapeStroke }),
  setZoomOut: (zoomOut) => set({ zoomOut }),
  setPaint: (patch) => set((st) => ({ paint: { ...st.paint, ...patch } })),
  setPenNodes: (penNodes) => set({ penNodes }),
  setTextMaskPoint: (textMaskPoint) => set({ textMaskPoint }),
  setCloneState: (patch) => set(patch),
  setMaskEditing: (maskEditing) => set({ maskEditing }),
  setAdjustKind: (adjustKind) => set({ adjustKind }),
  setStudioDialog: (studioDialog) => set({ studioDialog }),
  setColorSamplers: (colorSamplers) => set({ colorSamplers }),
  setUserPalettes: (userPalettes) => set({ userPalettes }),
  setActivePalette: (activePalette) => set({ activePalette }),
  setBusyLabel: (busyLabel) => set({ busyLabel }),
  setLockRatio: (lockRatio) => set({ lockRatio }),
  openColorPicker: (request) => set({ colorPicker: { ...request, id: Date.now() } }),
  closeColorPicker: () => set({ colorPicker: null }),
  setRecentColors: (recentColors) => set({ recentColors }),
  setTextEditId: (textEditId) => set({ textEditId }),
  setHistorySource: (historySource) => set({ historySource }),
  setQuickMask: (quickMask) => set({ quickMask }),
  setToolPresets: (toolPresets) => set({ toolPresets }),
  toggleFamilyHidden: (id) => set((st) => ({ hiddenFamilies: st.hiddenFamilies.includes(id) ? st.hiddenFamilies.filter((f) => f !== id) : [...st.hiddenFamilies, id] })),
  setPolygonPoints: (polygonPoints) => set({ polygonPoints }),
  setCropBox: (cropBox) => set({ cropBox }),
  setDocumentDialog: (documentDialog) => set({ documentDialog }),

  openDocument: (id) => set((s) => (s.openDocuments.includes(id) ? s : { openDocuments: [...s.openDocuments, id] })),
  closeDocument: (id) => {
    const open = get().openDocuments;
    const at = open.indexOf(id);
    const rest = open.filter((d) => d !== id);
    set({ openDocuments: rest });
    return rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? null;
  },
  closeAllDocuments: () => set({ openDocuments: [] }),
  requestSaveAs: (saveAsRequest) => set({ saveAsRequest }),

  requestDeleteLayer: (id) => set({ pendingDeleteLayerId: id }),
  requestRenameLayer: (id) => set({ renameLayerId: id }),
}));

/** Remet l'espace de travail par défaut (tests). */
export function resetWorkspaceStore(): void {
  useWorkspaceStore.setState(initialState);
}
