import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import type { ToolStroke } from '@/engine/canvas';
import { addLayer, type ShapeLayer } from '@/engine/layers';
import { createDocumentTools } from '@/features/tools/useDocumentTools';
import { resetDocumentStore, useDocumentStore } from '@/stores/documentStore';
import { resetEditorUiStore, useEditorUiStore } from '@/stores/editorUiStore';
import { resetWorkspaceStore, useWorkspaceStore } from '@/stores/workspaceStore';

// Tablette en paysage : espace studio complet, dock large.
jest.mock('@/hooks/useBreakpoint', () => ({
  ...jest.requireActual('@/hooks/useBreakpoint'),
  useBreakpoint: () => 'expanded',
}));

// Les contours de sélection (opérations booléennes de Skia) sont vérifiés
// avec le vrai moteur dans tests/integration/selection.test.ts ; ici, le
// moteur simulé de Skia n'en calcule pas : on garde une trace lisible.
jest.mock('@/engine/selection', () => ({
  ...jest.requireActual('@/engine/selection'),
  marqueePath: (kind: string, b: { x0: number; y0: number; x1: number; y1: number }) => `${kind}(${b.x0},${b.y0},${b.x1},${b.y1})`,
  combineSelection: (current: string | null | undefined, next: string | null, mode: string) => (mode === 'new' || !current ? next : `${mode}[${current}|${next}]`),
}));

let docId = '';
const doc = () => useDocumentStore.getState().documents[docId];
const layers = () => doc()?.layers ?? [];
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const menuItem = (name: string) => within(screen.getByTestId('menu-dropdown')).getByRole('menuitem', { name });

async function openStudio() {
  docId = useDocumentStore.getState().createDocument({ width: 1000, height: 500, background: 'white', name: 'Affiche' }).id;
  await renderRouter('src/app', { initialUrl: `/editor/${docId}` });
}

async function openMenu(title: string) {
  await fireEvent.press(button(`Menu ${title}`));
}

/**
 * Geste d'outil sur la toile : les gestes natifs ne tournent pas sous Jest,
 * on appelle le même gestionnaire que la toile (le tracé réel est vérifié
 * dans le navigateur, e2e/).
 */
async function toolStroke(stroke: ToolStroke) {
  const { mutateDocument } = useDocumentStore.getState();
  const tools = createDocumentTools({
    documentId: docId,
    mutate: mutateDocument,
    setNotice: useEditorUiStore.getState().setNotice,
    insertLayer: (make, label) =>
      void mutateDocument(
        docId,
        (d) => {
          const layer = make(d);
          useEditorUiStore.getState().selectLayer(layer.id);
          return addLayer(d, layer);
        },
        label,
      ),
  });
  await act(async () => tools.onToolStroke(stroke));
}

/** Ajoute un rectangle par le menu Calque. */
async function addRectangle() {
  await openMenu('Calque');
  await fireEvent.press(menuItem('Rectangle'));
}

beforeEach(() => {
  resetDocumentStore();
  resetEditorUiStore();
  resetWorkspaceStore();
});

describe('espace studio : disposition', () => {
  it('affiche menus, options, outils, onglet, règles, toile, dock et barre d’état', async () => {
    await openStudio();
    for (const id of ['menu-bar', 'options-bar', 'tool-rail', 'doc-tabs', 'rulers', 'document-canvas', 'dock', 'status-bar']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    for (const title of ['Fichier', 'Édition', 'Image', 'Calque', 'Texte', 'Sélection', 'Filtre', 'Affichage', 'Fenêtre', 'Aide']) {
      expect(button(`Menu ${title}`)).toBeTruthy();
    }
    expect(screen.getByLabelText('Document Affiche @ …% (Arrière-plan, RVB/8), modifications non enregistrées')).toBeTruthy();
    // 1000 × 500 × 3 octets aplatis = 1,43M ; un document sans calque.
    expect(screen.getByLabelText('Taille du document : Doc : 1,43M/1,43M')).toBeTruthy();
    for (const tab of ['Couleur', 'Nuancier', 'Propriétés', 'Réglages', 'Calques', 'Couches', 'Tracés']) {
      expect(screen.getByRole('tab', { name: tab })).toBeTruthy();
    }
    for (const panel of ['Historique', 'Navigateur', 'Caractère', 'Paragraphe']) {
      expect(within(screen.getByTestId('panel-strip')).getByRole('button', { name: panel })).toBeTruthy();
    }
    // L'espace téléphone n'est pas rendu.
    expect(screen.queryByTestId('editor-toolbar')).toBeNull();
  });

  it('le zoom de l’onglet et de la barre d’état suit la toile', async () => {
    await openStudio();
    await act(async () => {
      fireEvent(screen.getByTestId('document-canvas'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 500 } } });
    });
    // 1000 px dans 552 points (marges de 24) : 0,552 point par pixel, densité 2 → 110 %.
    expect(screen.getByTestId('status-zoom').props.value).toBe('110');
    expect(screen.getByLabelText(/^Document Affiche @ 110% /)).toBeTruthy();
    await openMenu('Affichage');
    await fireEvent.press(menuItem('100 %'));
    expect(screen.getByTestId('status-zoom').props.value).toBe('100');

    // Saisie directe du zoom dans la barre d'état.
    const field = screen.getByTestId('status-zoom');
    await fireEvent.changeText(field, '50');
    await fireEvent(field, 'submitEditing');
    expect(screen.getByLabelText(/^Document Affiche @ 50% /)).toBeTruthy();
  });

  it('la barre d’état change d’information par son menu', async () => {
    await openStudio();
    await addRectangle();
    // Le rectangle (4 octets par pixel de sa surface) s'ajoute au document aplati.
    const r = layers()[0] as ShapeLayer;
    const layered = ((1000 * 500 * 3 + r.width * r.height * 4) / 1048576).toFixed(2).replace('.', ',');
    expect(screen.getByLabelText(`Taille du document : Doc : 1,43M/${layered}M`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('status-info'));
    await fireEvent.press(within(screen.getByTestId('status-menu')).getByRole('menuitem', { name: 'Dimensions du document' }));
    expect(screen.getByLabelText('Dimensions du document : 1000 × 500 px')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('status-info'));
    await fireEvent.press(within(screen.getByTestId('status-menu')).getByRole('menuitem', { name: 'Outil actif' }));
    expect(screen.getByLabelText('Outil actif : Déplacement')).toBeTruthy();
  });
});

describe('espace studio : document transparent', () => {
  it('un document créé sur fond transparent n’a pas d’arrière-plan (panneau Calques, onglet)', async () => {
    docId = useDocumentStore.getState().createDocument({ width: 1000, height: 500, background: 'transparent', name: 'Calque' }).id;
    await renderRouter('src/app', { initialUrl: `/editor/${docId}` });
    expect(within(screen.getByTestId('layers-panel')).queryByTestId('layer-background')).toBeNull();
    expect(screen.getByLabelText('Document Calque @ …% (RVB/8), modifications non enregistrées')).toBeTruthy();
    await addRectangle();
    expect(screen.getByLabelText('Document Calque @ …% (Rectangle 1, RVB/8), modifications non enregistrées')).toBeTruthy();
    // Une forme n'a pas de pixels : les filtres restent désactivés tant qu'elle n'est pas pixellisée.
    await openMenu('Filtre');
    expect(menuItem('Flou gaussien…')).toBeDisabled();
  });
});

describe('espace studio : menus', () => {
  it('les commandes prévues sont désactivées et portent leur module', async () => {
    await openStudio();
    await openMenu('Fichier');
    expect(menuItem('Enregistrer')).toBeEnabled();
    expect(menuItem('Exporter sous…')).toBeEnabled();
    expect(menuItem('Nouveau…')).toBeEnabled();
    // Le fond du menu est masqué aux lecteurs d'écran par la fenêtre modale.
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));
    expect(screen.queryByTestId('menu-dropdown')).toBeNull();

    // Fond blanc sans calque actif : l'arrière-plan sera converti en calque, le filtre est donc permis.
    await openMenu('Filtre');
    expect(menuItem('Flou gaussien…')).toBeEnabled();
  });

  it('Calque : insère, duplique, masque, réordonne et supprime après confirmation', async () => {
    await openStudio();
    await openMenu('Calque');
    expect(menuItem('Dupliquer le calque')).toBeDisabled(); // aucun calque sélectionné
    expect(menuItem('Aplatir l’image')).toBeDisabled(); // prévu, phase 4
    await fireEvent.press(menuItem('Rectangle'));
    expect(layers().map((l) => l.name)).toEqual(['Rectangle 1']);
    expect(useEditorUiStore.getState().activeTool).toBe('select');

    await openMenu('Calque');
    await fireEvent.press(menuItem('Dupliquer le calque'));
    expect(layers()).toHaveLength(2);
    const copyId = useEditorUiStore.getState().selectedLayerId;
    await openMenu('Calque');
    await fireEvent.press(menuItem('Arrière-plan'));
    expect(layers()[0]?.id).toBe(copyId);

    await openMenu('Calque');
    await fireEvent.press(menuItem('Masquer le calque'));
    expect(layers()[0]?.visible).toBe(false);

    await openMenu('Calque');
    await fireEvent.press(menuItem('Supprimer le calque…'));
    const dialog = screen.getByTestId('confirm-dialog');
    await fireEvent.press(within(dialog).getByRole('button', { name: 'Supprimer' }));
    expect(layers()).toHaveLength(1);
    expect(layers().some((l) => l.id === copyId)).toBe(false);
  });

  it('Affichage masque les règles ; Fenêtre masque un panneau puis réinitialise', async () => {
    await openStudio();
    await openMenu('Affichage');
    await fireEvent.press(menuItem('Règles'));
    expect(screen.queryByTestId('rulers')).toBeNull();
    expect(screen.getByTestId('document-canvas')).toBeTruthy();

    await openMenu('Fenêtre');
    await fireEvent.press(menuItem('Calques'));
    expect(screen.queryByRole('tab', { name: 'Calques' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Couches' })).toBeSelected();

    await openMenu('Fenêtre');
    await fireEvent.press(menuItem('Réinitialiser Essentiels'));
    expect(screen.getByRole('tab', { name: 'Calques' })).toBeSelected();
    expect(screen.getByTestId('rulers')).toBeTruthy();
  });
});

describe('espace studio : grille, repères et magnétisme', () => {
  const guides = () => doc()?.guides ?? [];

  it('Affichage › Nouveau repère… crée un repère enregistré dans le document et l’historique', async () => {
    await openStudio();
    await openMenu('Affichage');
    expect(menuItem('Effacer les repères')).toBeDisabled(); // aucun repère
    await fireEvent.press(menuItem('Nouveau repère…'));
    const dialog = within(screen.getByTestId('new-guide-dialog'));
    expect(dialog.getByText('Distance depuis le bord haut (le document mesure 500 px de haut).')).toBeTruthy();
    await fireEvent.changeText(dialog.getByTestId('guide-position'), 'abc');
    await fireEvent.press(dialog.getByRole('button', { name: 'OK' }));
    expect(dialog.getByText('Saisissez un nombre.')).toBeTruthy();
    expect(guides()).toEqual([]);

    await fireEvent.changeText(dialog.getByTestId('guide-position'), '120,4');
    await fireEvent.press(dialog.getByRole('button', { name: 'OK' }));
    expect(screen.queryByTestId('new-guide-dialog')).toBeNull();
    expect(guides()).toMatchObject([{ orientation: 'horizontal', position: 120 }]);

    await openMenu('Affichage');
    await fireEvent.press(menuItem('Nouveau repère…'));
    const second = within(screen.getByTestId('new-guide-dialog'));
    await fireEvent.press(second.getByRole('radio', { name: 'Verticale' }));
    expect(second.getByText('Distance depuis le bord gauche (le document mesure 1000 px de large).')).toBeTruthy();
    await fireEvent.changeText(second.getByTestId('guide-position'), '300');
    await fireEvent.press(second.getByRole('button', { name: 'OK' }));
    expect(guides().map((g) => [g.orientation, g.position])).toEqual([
      ['horizontal', 120],
      ['vertical', 300],
    ]);

    // Chaque repère est une étape de l'historique, annulable.
    await openMenu('Édition');
    expect(menuItem('Annuler : Nouveau repère')).toBeEnabled();
    await fireEvent.press(menuItem('Annuler : Nouveau repère'));
    expect(guides()).toHaveLength(1);

    await openMenu('Affichage');
    await fireEvent.press(menuItem('Effacer les repères'));
    expect(guides()).toEqual([]);
    expect(useDocumentStore.getState().histories[docId]?.states.at(-1)?.label).toBe('Effacer les repères');
  });

  it('Grille, Repères, Magnétisme et Verrouiller sont des bascules cochées', async () => {
    await openStudio();
    const checked = (label: string) => menuItem(label).props.accessibilityState?.checked;
    await openMenu('Affichage');
    expect(checked('Grille')).toBeFalsy();
    expect(checked('Repères')).toBe(true);
    expect(checked('Magnétisme')).toBe(true);
    expect(checked('Verrouiller les repères')).toBeFalsy();
    await fireEvent.press(menuItem('Grille'));
    expect(useWorkspaceStore.getState().gridVisible).toBe(true);
    for (const label of ['Repères', 'Magnétisme', 'Verrouiller les repères']) {
      await openMenu('Affichage');
      await fireEvent.press(menuItem(label));
    }
    expect(useWorkspaceStore.getState()).toMatchObject({ gridVisible: true, guidesVisible: false, snapEnabled: false, guidesLocked: true });
    await openMenu('Affichage');
    expect(checked('Grille')).toBe(true);
    expect(checked('Repères')).toBeFalsy();
  });

  it('Paramètres de la grille… valide le pas et les subdivisions puis affiche la grille', async () => {
    await openStudio();
    await openMenu('Affichage');
    await fireEvent.press(menuItem('Paramètres de la grille…'));
    const dialog = within(screen.getByTestId('grid-dialog'));
    expect(dialog.getByTestId('grid-spacing').props.value).toBe('100');
    expect(dialog.getByTestId('grid-subdivisions').props.value).toBe('4');
    await fireEvent.changeText(dialog.getByTestId('grid-subdivisions'), '0');
    await fireEvent.press(dialog.getByRole('button', { name: 'OK' }));
    expect(dialog.getByText('Les subdivisions doivent être un entier entre 1 et 20.')).toBeTruthy();
    await fireEvent.changeText(dialog.getByTestId('grid-spacing'), '50');
    await fireEvent.changeText(dialog.getByTestId('grid-subdivisions'), '5');
    await fireEvent.press(dialog.getByRole('button', { name: 'OK' }));
    expect(screen.queryByTestId('grid-dialog')).toBeNull();
    expect(useWorkspaceStore.getState()).toMatchObject({ grid: { spacing: 50, subdivisions: 5 }, gridVisible: true });
  });

  it('créer un repère alors qu’ils sont masqués les réaffiche ; les règles invitent à glisser', async () => {
    await openStudio();
    expect(screen.getByTestId('ruler-horizontal').props.accessibilityHint).toBe('Glisser vers le document pour créer un repère horizontal');
    expect(screen.getByTestId('ruler-vertical').props.accessibilityHint).toBe('Glisser vers le document pour créer un repère vertical');
    await act(async () => useWorkspaceStore.getState().toggleGuides());
    await openMenu('Affichage');
    await fireEvent.press(menuItem('Nouveau repère…'));
    await fireEvent.press(within(screen.getByTestId('new-guide-dialog')).getByRole('button', { name: 'OK' }));
    expect(guides()).toMatchObject([{ position: 0 }]);
    expect(useWorkspaceStore.getState().guidesVisible).toBe(true);
  });
});

describe('espace studio : barre d’outils et options', () => {
  it('Main par défaut ; Déplacement passe en mode Sélection', async () => {
    await openStudio();
    expect(button('Main')).toBeSelected();
    await fireEvent.press(button('Déplacement'));
    expect(useEditorUiStore.getState().activeTool).toBe('select');
    expect(button('Déplacement')).toBeSelected();
    expect(within(screen.getByTestId('options-bar')).getByRole('checkbox', { name: 'Sélection auto :' })).toBeChecked();
  });

  it('Sélection auto et options de transformation sont de vraies options de l’outil', async () => {
    await openStudio();
    await fireEvent.press(button('Déplacement'));
    await fireEvent.press(screen.getByTestId('opt-auto-select'));
    await fireEvent.press(screen.getByTestId('opt-transform-controls'));
    expect(useWorkspaceStore.getState()).toMatchObject({ autoSelect: false, showTransformControls: false });
    expect(screen.getByTestId('opt-auto-select')).not.toBeChecked();
    // « Réinitialiser l’outil » rétablit les deux options.
    await fireEvent.press(button(/^Outil Déplacement, paramètres prédéfinis/));
    await fireEvent.press(within(screen.getByTestId('select-dropdown')).getByRole('menuitem', { name: 'Réinitialiser l’outil' }));
    expect(useWorkspaceStore.getState()).toMatchObject({ autoSelect: true, showTransformControls: true });
  });

  it('barre d’outils sur deux colonnes ; mode plein écran masque outils, options et panneaux', async () => {
    await openStudio();
    await fireEvent.press(screen.getByTestId('tool-rail-toggle'));
    expect(useWorkspaceStore.getState().toolRailDouble).toBe(true);
    expect(button('Barre d’outils sur une colonne')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('screen-mode'));
    expect(screen.queryByTestId('tool-rail')).toBeNull();
    expect(screen.queryByTestId('options-bar')).toBeNull();
    expect(screen.queryByTestId('dock-area')).toBeNull();
    expect(screen.getByTestId('document-canvas')).toBeTruthy();
    await openMenu('Affichage');
    await fireEvent.press(menuItem('Mode plein écran avec barre de menus'));
    expect(screen.getByTestId('tool-rail')).toBeTruthy();
    expect(screen.getByTestId('dock-area')).toBeTruthy();
  });

  it('un outil prévu ouvre sa famille sans changer d’outil, chaque entrée porte son module', async () => {
    await openStudio();
    await fireEvent(button('Sélection intelligente : Sélection rapide'), 'longPress');
    const flyout = screen.getByTestId('tool-flyout');
    expect(within(flyout).getByRole('menuitem', { name: 'Sélection de sujet' })).toBeDisabled();
    expect(within(flyout).getAllByText('Prévu · bloqué : modèle de segmentation').length).toBe(1);
    expect(useEditorUiStore.getState().activeTool).toBe('pan');
  });

  it('l’outil Rectangle trace une forme de la couleur de premier plan, avec le contour choisi dans la barre d’options', async () => {
    await openStudio();
    await act(async () => useWorkspaceStore.getState().setForeground('#C9645B'));
    await fireEvent.press(button('Formes : Rectangle'));
    expect(useEditorUiStore.getState().activeTool).toBe('shape-draw');
    expect(layers()).toHaveLength(0); // choisir l'outil n'insère rien : on trace
    const width = screen.getByTestId('opt-stroke-width');
    await fireEvent.changeText(width, '4');
    await fireEvent(width, 'blur');
    await fireEvent.press(button('Couleur du contour : couleur de premier plan (#C9645B)'));
    await toolStroke({ type: 'box', x0: 100, y0: 200, x1: 300, y1: 260 });
    const shape = layers()[0] as ShapeLayer;
    expect(shape).toMatchObject({ type: 'shape', shape: 'rectangle', fill: '#C9645B', x: 100, y: 200, width: 200, height: 60, stroke: { color: '#C9645B', width: 4 } });
    await fireEvent.press(button('Déplacement'));

    const x = screen.getByTestId('opt-x');
    await fireEvent.changeText(x, '40');
    await fireEvent(x, 'blur');
    expect(layers()[0]?.x).toBe(40);
  });

  it('la barre d’options Déplacement aligne le calque sur le document', async () => {
    await openStudio();
    await addRectangle();
    await fireEvent.press(button('Déplacement'));
    await fireEvent.press(button('Aligner à droite du document'));
    const shape = layers()[0] as ShapeLayer;
    expect(shape.x + shape.width).toBe(1000);
    await fireEvent.press(button('Aligner en haut du document'));
    expect(layers()[0]?.y).toBe(0);
  });

  it('permute et réinitialise les couleurs de premier plan et d’arrière-plan', async () => {
    await openStudio();
    await fireEvent.press(button('Permuter les couleurs'));
    expect(useWorkspaceStore.getState()).toMatchObject({ foreground: '#FFFFFF', background: '#000000' });
    await fireEvent.press(button('Couleurs par défaut (noir et blanc)'));
    expect(useWorkspaceStore.getState()).toMatchObject({ foreground: '#000000', background: '#FFFFFF' });
  });
});

describe('espace studio : sélections, recadrage et menu Image (phase 3)', () => {
  it('rectangle de sélection, modes ajouter / soustraire, menu Sélection et raccourcis', async () => {
    await openStudio();
    await fireEvent.press(button('Sélections de forme : Sélection rectangulaire'));
    expect(useEditorUiStore.getState().activeTool).toBe('marquee-rect');
    await toolStroke({ type: 'box', x0: 10, y0: 10, x1: 110, y1: 60 });
    expect(doc()?.selection).toBe('rect(10,10,110,60)');
    await fireEvent.press(button('Ajouter à la sélection'));
    await toolStroke({ type: 'box', x0: 500, y0: 300, x1: 600, y1: 400 });
    expect(doc()?.selection).toBe('add[rect(10,10,110,60)|rect(500,300,600,400)]');
    await fireEvent.press(button('Nouvelle sélection'));
    await toolStroke({ type: 'tap', x: 5, y: 5 }); // un toucher désélectionne
    expect(doc()?.selection).toBeNull();
    await openMenu('Édition');
    await fireEvent.press(menuItem('Annuler : Désélectionner'));
    expect(doc()?.selection).toBe('add[rect(10,10,110,60)|rect(500,300,600,400)]');
    await openMenu('Sélection');
    await fireEvent.press(menuItem('Désélectionner'));
    expect(doc()?.selection).toBeNull();
    await openMenu('Sélection');
    await fireEvent.press(menuItem('Resélectionner'));
    expect(doc()?.selection).toBe('add[rect(10,10,110,60)|rect(500,300,600,400)]');
    await openMenu('Sélection');
    await fireEvent.press(menuItem('Dilater…'));
    await fireEvent.changeText(screen.getByTestId('grow-amount'), '0');
    await fireEvent.press(within(screen.getByTestId('grow-dialog')).getByRole('button', { name: 'OK' }));
    expect(screen.getByText('Saisissez un nombre de pixels positif.')).toBeTruthy();
  });

  it('recadrage : cadre tracé, Valider ; Annuler (Ctrl+Z) rend la taille', async () => {
    await openStudio();
    await fireEvent.press(button('Recadrage : Recadrage'));
    await toolStroke({ type: 'box', x0: 100, y0: 50, x1: 500, y1: 350 });
    expect(screen.getByText('400 × 300 px')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('opt-crop-apply'));
    expect(doc()).toMatchObject({ width: 400, height: 300 });
    expect(useWorkspaceStore.getState().cropBox).toBeNull();
    await openMenu('Édition');
    await fireEvent.press(menuItem('Annuler : Recadrer'));
    expect(doc()).toMatchObject({ width: 1000, height: 500 });
  });

  it('Image : taille de l’image (proportions), zone de travail (ancrage), rotation 90°', async () => {
    await openStudio();
    await openMenu('Image');
    await fireEvent.press(menuItem('Taille de l’image…'));
    await fireEvent.changeText(screen.getByTestId('image-size-width'), '500');
    expect(screen.getByTestId('image-size-height').props.value).toBe('250');
    await fireEvent.press(within(screen.getByTestId('image-size-dialog')).getByRole('button', { name: 'OK' }));
    expect(doc()).toMatchObject({ width: 500, height: 250 });

    await openMenu('Image');
    await fireEvent.press(menuItem('Taille de la zone de travail…'));
    await fireEvent.changeText(screen.getByTestId('canvas-size-width'), '0');
    await fireEvent.press(within(screen.getByTestId('canvas-size-dialog')).getByRole('button', { name: 'OK' }));
    expect(screen.getByText(/nombres entiers/)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('canvas-size-width'), '600');
    await fireEvent.press(screen.getByTestId('anchor-top-left'));
    await fireEvent.press(within(screen.getByTestId('canvas-size-dialog')).getByRole('button', { name: 'OK' }));
    expect(doc()).toMatchObject({ width: 600, height: 250 });

    await openMenu('Image');
    await fireEvent.press(menuItem('90° horaire'));
    expect(doc()).toMatchObject({ width: 250, height: 600 });
  });
});

describe('outil Texte : saisie au clavier', () => {
  it('toucher la toile pose un texte et ouvre la saisie ; toucher un texte le modifie', async () => {
    await openStudio();
    await act(async () => useEditorUiStore.getState().setTool('type-horizontal'));
    await toolStroke({ type: 'tap', x: 100, y: 100 });
    const input = screen.getByTestId('text-edit-input');
    await fireEvent.changeText(input, 'Bonjour');
    await fireEvent.press(within(screen.getByTestId('text-edit-dialog')).getByRole('button', { name: 'OK' }));
    const text = layers().find((l) => l.type === 'text');
    expect(text).toMatchObject({ text: 'Bonjour', x: 100, y: 100 });
    expect(screen.queryByTestId('text-edit-dialog')).toBeNull();

    // Toucher ce texte avec l'outil Texte : il s'ouvre pour être modifié, sans nouveau calque.
    await toolStroke({ type: 'tap', x: (text?.x ?? 0) + 5, y: (text?.y ?? 0) + 5 });
    expect(screen.getByTestId('text-edit-input').props.value).toBe('Bonjour');
    await fireEvent.changeText(screen.getByTestId('text-edit-input'), 'Salut');
    await fireEvent.press(within(screen.getByTestId('text-edit-dialog')).getByRole('button', { name: 'OK' }));
    expect(layers().filter((l) => l.type === 'text')).toHaveLength(1);
    expect(layers().find((l) => l.type === 'text')).toMatchObject({ text: 'Salut' });
  });
});

describe('espace studio : dock', () => {
  it('Couleur : le code hexadécimal fixe la couleur de premier plan, un code invalide est refusé', async () => {
    await openStudio();
    const hex = screen.getByTestId('color-hex');
    await fireEvent.changeText(hex, '#3685ff');
    await fireEvent(hex, 'submitEditing');
    expect(useWorkspaceStore.getState().foreground).toBe('#3685FF');
    expect(screen.getByText('R 54  V 133  B 255')).toBeTruthy();

    await fireEvent.changeText(hex, 'bleu');
    await fireEvent(hex, 'blur');
    expect(useWorkspaceStore.getState().foreground).toBe('#3685FF');
    expect(hex.props.value).toBe('#3685FF');
  });

  it('Nuancier : choisir une palette et une nuance ; créer une palette, y ajouter et retirer une couleur', async () => {
    await openStudio();
    await fireEvent.press(screen.getByRole('tab', { name: 'Nuancier' }));
    await fireEvent.press(button('Essentiels : #F7B25B'));
    expect(useWorkspaceStore.getState().foreground).toBe('#F7B25B');
    expect(button('Essentiels : #F7B25B')).toBeSelected();

    await fireEvent.press(screen.getByTestId('palette-select'));
    await fireEvent.press(within(screen.getByTestId('select-dropdown')).getByRole('menuitem', { name: 'Océan' }));
    await fireEvent.press(button('Océan : #0077B6'));
    expect(useWorkspaceStore.getState().foreground).toBe('#0077B6');

    await fireEvent.press(screen.getByTestId('palette-select'));
    await fireEvent.press(within(screen.getByTestId('select-dropdown')).getByRole('menuitem', { name: 'Nouvelle palette…' }));
    await fireEvent.changeText(screen.getByTestId('new-palette-dialog-value'), 'Logo client');
    await fireEvent.press(within(screen.getByTestId('new-palette-dialog')).getByRole('button', { name: 'OK' }));
    expect(useWorkspaceStore.getState().activePalette).toBe('Logo client');
    await fireEvent.press(screen.getByTestId('palette-add'));
    expect(useWorkspaceStore.getState().userPalettes.find((p) => p.name === 'Logo client')?.colors).toEqual(['#0077B6']);
    await fireEvent(button('Logo client : #0077B6'), 'longPress');
    expect(useWorkspaceStore.getState().userPalettes.find((p) => p.name === 'Logo client')?.colors).toEqual([]);
  });

  it('Calques : liste, visibilité, verrou, opacité, filtre, renommage et suppression', async () => {
    await openStudio();
    await addRectangle();
    await openMenu('Calque');
    await fireEvent.press(menuItem('Texte'));
    const panel = within(screen.getByTestId('layers-panel'));
    expect(panel.getByLabelText('Arrière-plan : Blanc, verrouillé')).toBeTruthy();
    expect(panel.getByRole('button', { name: 'Calque Texte 1' })).toBeSelected();

    await fireEvent.press(panel.getByRole('button', { name: 'Masquer Rectangle 1' }));
    expect(layers()[0]?.visible).toBe(false);

    const opacity = screen.getByTestId('layers-opacity');
    await fireEvent.changeText(opacity, '40');
    await fireEvent(opacity, 'blur');
    expect(layers()[1]?.opacity).toBeCloseTo(0.4);

    // Filtre par type : formes seulement, puis interrupteur coupé.
    await fireEvent.press(screen.getByTestId('layers-filter-shape'));
    expect(panel.queryByRole('button', { name: 'Calque Texte 1' })).toBeNull();
    expect(panel.getByRole('button', { name: 'Calque Rectangle 1' })).toBeTruthy();
    expect(screen.getByTestId('layers-filter-switch')).toBeChecked();
    expect(panel.queryByTestId('layer-background')).toBeNull();
    await fireEvent.press(screen.getByTestId('layers-filter-switch'));
    expect(panel.getByRole('button', { name: 'Calque Texte 1' })).toBeTruthy();
    expect(panel.getByTestId('layer-background')).toBeTruthy();
    // « Fond » est l'opacité du contenu du calque sélectionné (Texte 1).
    const fill = screen.getByTestId('layers-fill');
    await fireEvent.changeText(fill, '40');
    await fireEvent(fill, 'blur');
    expect(layers().find((l) => l.name === 'Texte 1')?.fillOpacity).toBeCloseTo(0.4);

    await fireEvent(panel.getByRole('button', { name: 'Calque Rectangle 1' }), 'longPress');
    const prompt = screen.getByTestId('prompt-dialog');
    await fireEvent.changeText(within(prompt).getByLabelText('Nom du calque'), 'Fond rouge');
    await fireEvent.press(within(prompt).getByRole('button', { name: 'Renommer' }));
    expect(layers()[0]?.name).toBe('Fond rouge');

    await fireEvent.press(panel.getByRole('button', { name: 'Calque Fond rouge' }));
    await fireEvent.press(screen.getByTestId('layers-lock'));
    expect(layers()[0]?.locked).toBe(true);
    expect(screen.getByTestId('layers-delete')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('layers-lock'));
    await fireEvent.press(screen.getByTestId('layers-delete'));
    await fireEvent.press(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Supprimer' }));
    expect(layers().map((l) => l.name)).toEqual(['Texte 1']);
  });

  it('Propriétés : modifie la géométrie et la couleur du calque sélectionné', async () => {
    await openStudio();
    await addRectangle();
    const width = screen.getByTestId('prop-width');
    await fireEvent.changeText(width, '320');
    await fireEvent(width, 'submitEditing');
    expect(layers()[0]?.width).toBe(320);

    const color = screen.getByTestId('prop-color');
    await fireEvent.changeText(color, '#00ff00');
    await fireEvent(color, 'blur');
    expect((layers()[0] as ShapeLayer).fill).toBe('#00FF00');
    await fireEvent.changeText(color, 'vert');
    await fireEvent(color, 'blur');
    expect(screen.getByText('Code couleur invalide (ex. #3685FF).')).toBeTruthy();
    expect((layers()[0] as ShapeLayer).fill).toBe('#00FF00');
  });

  it('Paragraphe, Caractère, Réglages agissent ; un groupe se replie', async () => {
    await openStudio();
    await openMenu('Calque');
    await fireEvent.press(menuItem('Texte'));
    await fireEvent.press(screen.getByTestId('strip-paragraph'));
    await fireEvent.press(within(screen.getByTestId('paragraph-panel')).getByRole('button', { name: 'Aligner à droite' }));
    expect(layers().find((l) => l.type === 'text')).toMatchObject({ align: 'right' });
    await fireEvent.press(button('Réduire Paragraphe'));
    expect(screen.queryByTestId('paragraph-panel')).toBeNull();

    await fireEvent.press(screen.getByRole('tab', { name: 'Réglages' }));
    await fireEvent.press(within(screen.getByTestId('adjustments-panel')).getByRole('button', { name: 'Niveaux' }));
    expect(layers().some((l) => l.type === 'adjustment' && l.adjustment.kind === 'levels')).toBe(true);
    // Toucher l'onglet actif réduit le groupe, puis le développe.
    await fireEvent.press(screen.getByRole('tab', { name: 'Réglages' }));
    expect(screen.queryByTestId('adjustments-panel')).toBeNull();
    await fireEvent.press(screen.getByRole('tab', { name: 'Réglages' }));
    expect(screen.getByTestId('adjustments-panel')).toBeTruthy();

    // Menu du panneau : fermer un onglet.
    await fireEvent.press(screen.getByTestId('panel-menu-properties'));
    await fireEvent.press(within(screen.getByTestId('panel-menu')).getByRole('menuitem', { name: 'Fermer Réglages' }));
    expect(screen.queryByRole('tab', { name: 'Réglages' })).toBeNull();
  });

  it('le dock se réduit en icônes ; une icône le développe sur son panneau', async () => {
    await openStudio();
    await fireEvent.press(screen.getByTestId('dock-toggle'));
    const collapsed = within(screen.getByTestId('dock-collapsed'));
    expect(screen.queryByTestId('layers-panel')).toBeNull();
    await fireEvent.press(collapsed.getByRole('button', { name: 'Nuancier' }));
    expect(screen.queryByTestId('dock-collapsed')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Nuancier' })).toBeSelected();
  });

  it('Navigateur : vignette du document et zoom', async () => {
    await openStudio();
    await act(async () => {
      fireEvent(screen.getByTestId('document-canvas'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 600, height: 500 } } });
    });
    await fireEvent.press(screen.getByTestId('strip-navigator'));
    const nav = within(screen.getByTestId('navigator-panel'));
    expect(nav.getByText('110 %')).toBeTruthy();
    await fireEvent.press(nav.getByRole('button', { name: 'Zoom avant' }));
    expect(nav.getByText('156 %')).toBeTruthy();
    expect(nav.getByLabelText('Vignette du document : toucher pour centrer la vue')).toBeTruthy();
  });
});

describe('espace studio : calques avancés (phase 2)', () => {
  const panel = () => within(screen.getByTestId('layers-panel'));
  const popItem = (testID: string, name: string) => within(screen.getByTestId(`${testID}-menu`)).getByRole('menuitem', { name });
  const lastLabel = () => useDocumentStore.getState().histories[docId]?.states.at(-1)?.label;

  it('mode de fusion, verrous fins : appliqués au calque et à l’historique', async () => {
    await openStudio();
    await addRectangle();
    const id = useEditorUiStore.getState().selectedLayerId as string;
    await fireEvent.press(screen.getByTestId('layers-blend'));
    await fireEvent.press(within(screen.getByTestId('select-dropdown')).getByRole('menuitem', { name: 'Produit' }));
    expect(layers().find((l) => l.id === id)?.blendMode).toBe('multiply');
    expect(lastLabel()).toBe('Mode de fusion');
    expect(within(screen.getByTestId(`layer-row-${id}`)).getByText('Produit')).toBeTruthy(); // le mode est rappelé dans la ligne du calque

    await fireEvent.press(screen.getByTestId('layers-lock-position'));
    expect(layers().find((l) => l.id === id)?.locks.position).toBe(true);
    // Position verrouillée : la géométrie est refusée, l'opacité reste modifiable.
    expect(useDocumentStore.getState().mutateDocument(docId, (d) => d, 'x').ok).toBe(true);
    const x = screen.getByTestId('prop-x');
    await fireEvent.changeText(x, '5');
    await fireEvent(x, 'blur');
    expect(layers().find((l) => l.id === id)?.x).not.toBe(5);
    await fireEvent.press(screen.getByTestId('layers-lock-pixels'));
    expect(layers().find((l) => l.id === id)?.locks).toEqual({ position: true, pixels: true });
  });

  it('bouton Remplissage/Réglage : couleur unie, dégradé et réglages, modifiables dans Propriétés', async () => {
    await openStudio();
    await fireEvent.press(screen.getByTestId('layers-adjustment'));
    await fireEvent.press(popItem('layers-adjustment', 'Couleur unie…'));
    expect(layers().at(-1)).toMatchObject({ type: 'fill', color: '#000000' });
    const fillColor = screen.getByTestId('prop-fill-color');
    await fireEvent.changeText(fillColor, '#12AB34');
    await fireEvent(fillColor, 'blur');
    expect(layers().at(-1)).toMatchObject({ type: 'fill', color: '#12AB34' });

    await fireEvent.press(screen.getByTestId('layers-adjustment'));
    await fireEvent.press(popItem('layers-adjustment', 'Dégradé…'));
    expect(layers().at(-1)).toMatchObject({ type: 'gradient', gradient: { kind: 'linear', stops: [{ color: '#000000' }, { color: '#FFFFFF' }] } });
    await fireEvent.press(screen.getByTestId('prop-gradient-kind'));
    await fireEvent.press(within(screen.getByTestId('select-dropdown')).getByRole('menuitem', { name: 'Radial' }));
    const angle = screen.getByTestId('prop-gradient-angle');
    await fireEvent.changeText(angle, '45');
    await fireEvent(angle, 'blur');
    await fireEvent.press(screen.getByTestId('prop-gradient-add-stop'));
    const stop1 = screen.getByTestId('prop-gradient-stop-1-color');
    await fireEvent.changeText(stop1, '#FF0000');
    await fireEvent(stop1, 'blur');
    expect(layers().at(-1)).toMatchObject({ type: 'gradient', gradient: { kind: 'radial', angle: 45 } });
    const g = layers().at(-1);
    expect(g?.type === 'gradient' && g.gradient.stops.map((s) => s.color)).toEqual(['#000000', '#FF0000', '#FFFFFF']);

    await fireEvent.press(screen.getByTestId('layers-adjustment'));
    await fireEvent.press(popItem('layers-adjustment', 'Luminosité/Contraste…'));
    expect(lastLabel()).toBe('Nouveau réglage Luminosité/Contraste');
    const brightness = screen.getByTestId('prop-adjust-brightness');
    await fireEvent.changeText(brightness, '40');
    await fireEvent(brightness, 'blur');
    expect(layers().at(-1)).toMatchObject({ type: 'adjustment', adjustment: { kind: 'brightness-contrast', brightness: 40 } });
    await fireEvent.changeText(brightness, '400');
    await fireEvent(brightness, 'blur');
    // Hors limites : refusé, la valeur précédente est rétablie.
    expect(layers().at(-1)).toMatchObject({ adjustment: { brightness: 40 } });
    expect(screen.getByTestId('prop-adjust-brightness').props.value).toBe('40');

    // Désactiver puis réactiver le réglage : la visibilité (TEST E).
    const adjId = layers().at(-1)?.id as string;
    await fireEvent.press(panel().getByRole('button', { name: /^Masquer Luminosité/ }));
    expect(layers().find((l) => l.id === adjId)?.visible).toBe(false);
    await fireEvent.press(panel().getByRole('button', { name: /^Afficher Luminosité/ }));
    expect(layers().find((l) => l.id === adjId)?.visible).toBe(true);
  });

  it('groupes : grouper, afficher en arbre, replier, nouveau calque dans le groupe, dissocier', async () => {
    await openStudio();
    await addRectangle();
    const rectId = useEditorUiStore.getState().selectedLayerId as string;
    await fireEvent.press(screen.getByTestId('layers-group'));
    const group = layers().find((l) => l.type === 'group');
    expect(group).toBeTruthy();
    expect(layers().find((l) => l.id === rectId)?.parentId).toBe(group?.id);
    expect(lastLabel()).toBe('Grouper les calques');
    expect(panel().getByRole('button', { name: 'Calque Rectangle 1' })).toBeTruthy();

    // Le groupe sélectionné : un nouveau calque va dedans, en haut.
    await fireEvent.press(screen.getByTestId('layers-add'));
    await fireEvent.press(popItem('layers-add', 'Nouveau calque'));
    const pixel = layers().find((l) => l.type === 'pixel');
    expect(pixel).toMatchObject({ parentId: group?.id, tiles: {} });

    await fireEvent.press(screen.getByTestId(`layer-disclosure-${group?.id}`));
    expect(panel().queryByRole('button', { name: 'Calque Rectangle 1' })).toBeNull();
    await fireEvent.press(screen.getByTestId(`layer-disclosure-${group?.id}`));
    expect(panel().getByRole('button', { name: 'Calque Rectangle 1' })).toBeTruthy();

    await act(async () => {
      useEditorUiStore.getState().selectLayer(group?.id ?? null);
    });
    await openMenu('Calque');
    await fireEvent.press(menuItem('Dissocier les calques'));
    expect(layers().some((l) => l.type === 'group')).toBe(false);
    expect(layers().find((l) => l.id === rectId)?.parentId).toBeNull();
  });
});

describe('espace studio : réarrangement des panneaux et espaces de travail', () => {
  const panelMenuItem = (name: string) => within(screen.getByTestId('panel-menu')).getByRole('menuitem', { name });
  const tabsOf = (group: string) => within(screen.getByTestId(`dock-group-${group}`)).getAllByRole('tab').map((t) => t.props.accessibilityLabel as string);

  it('le menu d’un panneau le déplace vers un autre groupe, un nouveau groupe ou la colonne d’icônes', async () => {
    await openStudio();
    // Nuancier → groupe des Calques : il y devient l'onglet actif.
    await fireEvent.press(screen.getByRole('tab', { name: 'Nuancier' }));
    await fireEvent.press(screen.getByTestId('panel-menu-color'));
    await fireEvent.press(panelMenuItem('Vers le groupe Calques, Couches, Tracés'));
    expect(tabsOf('color')).toEqual(['Couleur']);
    expect(tabsOf('layers')).toEqual(['Calques', 'Couches', 'Tracés', 'Nuancier']);
    expect(screen.getByRole('tab', { name: 'Nuancier' })).toBeSelected();

    // Réglages → nouveau groupe, sous Propriétés.
    await fireEvent.press(screen.getByRole('tab', { name: 'Réglages' }));
    await fireEvent.press(screen.getByTestId('panel-menu-properties'));
    await fireEvent.press(panelMenuItem('Vers un nouveau groupe'));
    expect(useWorkspaceStore.getState().groups.map((g) => g.id)).toEqual(['color', 'properties', 'group-1', 'layers']);
    expect(tabsOf('group-1')).toEqual(['Réglages']);

    // Calques → colonne d'icônes : il s'ouvre en panneau flottant.
    await fireEvent.press(screen.getByRole('tab', { name: 'Calques' }));
    await fireEvent.press(screen.getByTestId('panel-menu-layers'));
    await fireEvent.press(panelMenuItem('Vers la colonne d’icônes'));
    expect(screen.queryByRole('tab', { name: 'Calques' })).toBeNull();
    await fireEvent.press(screen.getByTestId('strip-layers'));
    expect(within(screen.getByTestId('strip-popover')).getByTestId('layers-panel')).toBeTruthy();

    // Et retour dans le dock depuis le menu du panneau flottant.
    await fireEvent.press(screen.getByTestId('strip-panel-menu'));
    await fireEvent.press(panelMenuItem('Vers le groupe Couleur'));
    expect(tabsOf('color')).toEqual(['Couleur', 'Calques']);
    expect(screen.queryByTestId('strip-layers')).toBeNull();
  });

  it('monte et descend un groupe ; les commandes impossibles sont désactivées', async () => {
    await openStudio();
    await fireEvent.press(screen.getByTestId('panel-menu-color'));
    expect(panelMenuItem('Monter le groupe')).toBeDisabled();
    await fireEvent.press(panelMenuItem('Descendre le groupe'));
    expect(useWorkspaceStore.getState().groups.map((g) => g.id)).toEqual(['properties', 'color', 'layers']);
    await fireEvent.press(screen.getByTestId('panel-menu-layers'));
    expect(panelMenuItem('Descendre le groupe')).toBeDisabled();
    await fireEvent.press(panelMenuItem('Monter le groupe'));
    expect(useWorkspaceStore.getState().groups.map((g) => g.id)).toEqual(['properties', 'layers', 'color']);
  });

  it('Fenêtre › Nouvel espace de travail… enregistre la disposition ; changer d’espace la restaure', async () => {
    await openStudio();
    await fireEvent.press(screen.getByTestId('panel-menu-layers'));
    await fireEvent.press(panelMenuItem('Vers la colonne d’icônes'));

    await openMenu('Fenêtre');
    expect(menuItem('Essentiels (par défaut)').props.accessibilityState?.checked).toBe(true);
    expect(menuItem('Supprimer l’espace de travail…')).toBeDisabled();
    await fireEvent.press(menuItem('Nouvel espace de travail…'));
    await fireEvent.changeText(screen.getByTestId('prompt-input'), 'Essentiels');
    await fireEvent.press(within(screen.getByTestId('prompt-dialog')).getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('« Essentiels » est un espace fourni par l’application : choisissez un autre nom.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('prompt-input'), 'Atelier');
    await fireEvent.press(within(screen.getByTestId('prompt-dialog')).getByRole('button', { name: 'Enregistrer' }));
    expect(screen.queryByTestId('prompt-dialog')).toBeNull();

    await openMenu('Fenêtre');
    expect(menuItem('Atelier').props.accessibilityState?.checked).toBe(true);
    await fireEvent.press(menuItem('Essentiels (par défaut)'));
    expect(screen.getByRole('tab', { name: 'Calques' })).toBeTruthy();
    expect(screen.queryByTestId('strip-layers')).toBeNull();

    await openMenu('Fenêtre');
    await fireEvent.press(menuItem('Atelier'));
    expect(screen.queryByRole('tab', { name: 'Calques' })).toBeNull();
    expect(screen.getByTestId('strip-layers')).toBeTruthy();

    // Réinitialiser revient à la version enregistrée de l'espace actuel.
    await fireEvent.press(screen.getByTestId('panel-menu-color'));
    await fireEvent.press(panelMenuItem('Descendre le groupe'));
    await openMenu('Fenêtre');
    await fireEvent.press(menuItem('Réinitialiser Atelier'));
    expect(useWorkspaceStore.getState().groups.map((g) => g.id)).toEqual(['color', 'properties', 'layers']);
    expect(screen.getByTestId('strip-layers')).toBeTruthy();

    await openMenu('Fenêtre');
    await fireEvent.press(menuItem('Supprimer l’espace de travail…'));
    await fireEvent.press(screen.getByRole('button', { name: 'Supprimer' }));
    expect(useWorkspaceStore.getState()).toMatchObject({ workspaceName: 'Essentiels', savedWorkspaces: [] });
  });

  it('la disposition et les espaces enregistrés sont conservés sur l’appareil', async () => {
    const { getSettingsRepository } = jest.requireMock('@/services/projects/repository');
    const { resetWorkspacePersistence } = jest.requireActual('@/features/workspace/workspacePersistence');
    await openStudio();
    await act(async () => {
      useWorkspaceStore.getState().movePanel('history', { group: 'color' });
      useWorkspaceStore.getState().saveWorkspace('Atelier');
      useWorkspaceStore.getState().moveGroup('layers', -1);
      jest.advanceTimersByTime(400);
    });
    const stored = JSON.parse((await getSettingsRepository().get('workspaces')) as string);
    expect(stored).toMatchObject({ format: 1, current: 'Atelier', saved: [{ name: 'Atelier' }] });
    expect(stored.live.groups.map((g: { id: string }) => g.id)).toEqual(['color', 'layers', 'properties']);

    // Nouveau lancement : magasin remis à zéro, puis relu depuis les réglages.
    await act(async () => {
      resetWorkspacePersistence();
      resetWorkspaceStore();
    });
    expect(useWorkspaceStore.getState().workspaceName).toBe('Essentiels');
    await act(async () => {
      await jest.requireActual('@/features/workspace/workspacePersistence').loadWorkspaces();
    });
    expect(useWorkspaceStore.getState()).toMatchObject({ workspaceName: 'Atelier', savedWorkspaces: [{ name: 'Atelier' }] });
    expect(useWorkspaceStore.getState().groups.map((g) => g.id)).toEqual(['color', 'layers', 'properties']);
    expect(tabsOf('color')).toEqual(['Couleur', 'Nuancier', 'Historique']);
  });
});

describe('historique (M2)', () => {
  it('Édition annule et rétablit en nommant l’action ; la sélection suit', async () => {
    await openStudio();
    await openMenu('Édition');
    expect(menuItem('Annuler')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));

    await addRectangle();
    const x = screen.getByTestId('prop-x');
    await fireEvent.changeText(x, '10');
    await fireEvent(x, 'blur');
    expect(layers()[0]?.x).toBe(10);

    await openMenu('Édition');
    await fireEvent.press(menuItem('Annuler : Déplacer'));
    expect(layers()[0]?.x).not.toBe(10);
    await openMenu('Édition');
    await fireEvent.press(menuItem('Annuler : Nouveau calque de forme'));
    expect(layers()).toHaveLength(0);
    // Le calque n'existe plus dans l'état affiché : il n'est plus sélectionné.
    expect(useEditorUiStore.getState().selectedLayerId).toBeNull();

    await openMenu('Édition');
    await fireEvent.press(menuItem('Rétablir : Nouveau calque de forme'));
    await openMenu('Édition');
    await fireEvent.press(menuItem('Rétablir : Déplacer'));
    expect(layers()[0]?.x).toBe(10);
  });

  it('panneau Historique : revenir à un état, rétablir, supprimer et effacer', async () => {
    await openStudio();
    await addRectangle();
    await fireEvent.press(button('Masquer Rectangle 1'));
    await fireEvent.press(screen.getByTestId('strip-history'));
    const panel = within(screen.getByTestId('history-panel'));
    expect(panel.getByRole('button', { name: 'État 1 : Nouveau document' })).toBeTruthy();
    expect(panel.getByRole('button', { name: 'État 3 : Masquer le calque' })).toBeSelected();

    await fireEvent.press(panel.getByRole('button', { name: 'État 1 : Nouveau document' }));
    expect(layers()).toHaveLength(0);
    await fireEvent.press(panel.getByRole('button', { name: 'État 3 : Masquer le calque' }));
    expect(layers()[0]?.visible).toBe(false);

    await fireEvent.press(panel.getByRole('button', { name: 'État 2 : Nouveau calque de forme' }));
    await fireEvent.press(screen.getByTestId('history-delete'));
    await fireEvent.press(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Supprimer' }));
    expect(useDocumentStore.getState().histories[docId]?.states.map((s) => s.label)).toEqual(['Nouveau document']);
    expect(layers()).toHaveLength(0);

    await addRectangle();
    await fireEvent.press(screen.getByTestId('history-clear'));
    await fireEvent.press(within(screen.getByTestId('confirm-dialog')).getByRole('button', { name: 'Effacer' }));
    expect(useDocumentStore.getState().histories[docId]?.states).toHaveLength(1);
    expect(layers()).toHaveLength(1);
    expect(screen.getByTestId('history-undo')).toBeDisabled();
  });
});

describe('sélecteur de couleur professionnel', () => {
  it('le carré de couleur de premier plan ouvre le sélecteur ; HEX, RVB, Valider et Annuler', async () => {
    await openStudio();
    const before = useWorkspaceStore.getState().foreground;
    await fireEvent.press(screen.getByTestId('foreground-swatch'));
    expect(screen.getByTestId('color-picker')).toBeTruthy();
    // Annuler : rien ne change.
    await fireEvent.changeText(screen.getByTestId('picker-hex'), '#12AB34');
    await fireEvent(screen.getByTestId('picker-hex'), 'submitEditing');
    await fireEvent.press(screen.getByTestId('picker-cancel'));
    expect(screen.queryByTestId('color-picker')).toBeNull();
    expect(useWorkspaceStore.getState().foreground).toBe(before);

    await fireEvent.press(screen.getByTestId('foreground-swatch'));
    await fireEvent.changeText(screen.getByTestId('picker-hex'), '#12AB34');
    await fireEvent(screen.getByTestId('picker-hex'), 'submitEditing');
    // Les champs RVB et TSL suivent le code saisi.
    expect(screen.getByTestId('picker-r').props.value).toBe('18');
    expect(screen.getByTestId('picker-g').props.value).toBe('171');
    expect(screen.getByTestId('picker-b').props.value).toBe('52');
    await fireEvent.press(screen.getByTestId('picker-ok'));
    expect(screen.queryByTestId('color-picker')).toBeNull();
    expect(useWorkspaceStore.getState().foreground.toUpperCase()).toBe('#12AB34');
    expect(useWorkspaceStore.getState().recentColors[0]?.toUpperCase()).toBe('#12AB34');

    // Arrière-plan : son propre carré, sa propre couleur.
    await fireEvent.press(screen.getByTestId('background-swatch'));
    await fireEvent.changeText(screen.getByTestId('picker-hex'), '#0000FF');
    await fireEvent(screen.getByTestId('picker-hex'), 'submitEditing');
    await fireEvent.press(screen.getByTestId('picker-ok'));
    expect(useWorkspaceStore.getState().background.toUpperCase()).toBe('#0000FF');
    expect(useWorkspaceStore.getState().foreground.toUpperCase()).toBe('#12AB34');
  });

  it('la couleur d’un objet se change sans toucher au premier plan', async () => {
    await openStudio();
    await addRectangle();
    const fg = useWorkspaceStore.getState().foreground;
    await fireEvent.press(screen.getByTestId('opt-color-Remplissage'));
    await fireEvent.changeText(screen.getByTestId('picker-hex'), '#FF8800');
    await fireEvent(screen.getByTestId('picker-hex'), 'submitEditing');
    await fireEvent.press(screen.getByTestId('picker-ok'));
    expect((layers()[0] as ShapeLayer).fill.toUpperCase()).toBe('#FF8800');
    expect(useWorkspaceStore.getState().foreground).toBe(fg);
    // Annulable comme toute modification.
    await act(() => useDocumentStore.getState().undo(docId));
    expect((layers()[0] as ShapeLayer).fill.toUpperCase()).not.toBe('#FF8800');
  });
});

describe('boutons Annuler et Rétablir de la toile', () => {
  it('grisés sans historique ; annulent et rétablissent une action', async () => {
    await openStudio();
    expect(screen.getByTestId('canvas-undo')).toBeDisabled();
    expect(screen.getByTestId('canvas-redo')).toBeDisabled();
    await addRectangle();
    expect(layers()).toHaveLength(1);
    expect(screen.getByTestId('canvas-undo')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('canvas-undo'));
    expect(layers()).toHaveLength(0);
    expect(screen.getByTestId('canvas-undo')).toBeDisabled();
    expect(screen.getByTestId('canvas-redo')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('canvas-redo'));
    expect(layers()).toHaveLength(1);
    expect(screen.getByTestId('canvas-redo')).toBeDisabled();
  });
});

describe('menus complétés (audit des menus)', () => {
  it('Filtre classé par catégories, avec les nouveaux filtres ; Sélection › Lisser et Bordure suivent la sélection', async () => {
    await openStudio();
    await openMenu('Filtre');
    const dropdown = within(screen.getByTestId('menu-dropdown'));
    for (const group of ['Flou', 'Netteté', 'Bruit', 'Distorsion', 'Pixellisation', 'Esthétiques', 'Correction']) expect(dropdown.getByText(group)).toBeTruthy();
    for (const label of ['Flou radial…', 'Tourbillon…', 'Ondulation…', 'Sphérisation…', 'Sépia…']) expect(menuItem(label)).toBeEnabled();
    await fireEvent.press(menuItem('Tourbillon…'));
    expect(screen.getByTestId('filter-dialog-angle')).toBeTruthy();
    expect(screen.getByTestId('filter-dialog-preview')).toBeTruthy();
    await fireEvent.press(button('Annuler'));
    expect(useWorkspaceStore.getState().documentDialog).toBeNull();

    await openMenu('Sélection');
    expect(menuItem('Lisser…')).toBeDisabled();
    expect(menuItem('Bordure…')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));
    // Le moteur simulé de Skia ne calcule pas de contour : sélection posée directement (le calcul réel est testé dans menus-engine.test.ts).
    await act(async () => void useDocumentStore.getState().mutateDocument(docId, (d) => ({ ...d, selection: 'M0 0 L100 0 L100 100 Z' }), 'Sélection'));
    await openMenu('Sélection');
    expect(menuItem('Bordure…')).toBeEnabled();
    await fireEvent.press(menuItem('Bordure…'));
    expect(useWorkspaceStore.getState().documentDialog).toBe('border');
    expect(screen.getByTestId('border-dialog')).toBeTruthy();
  });

  it('Aperçu d’un filtre : retiré de l’historique quand on annule (revertToState)', async () => {
    const { revertToState } = jest.requireActual('@/features/tools/EffectDialogs') as typeof import('@/features/tools/EffectDialogs');
    await openStudio();
    await addRectangle();
    const history = () => useDocumentStore.getState().histories[docId]!;
    const base = history().states[history().index]!.doc;
    const count = history().states.length;
    await addRectangle(); // tient lieu de l'aperçu appliqué
    expect(layers()).toHaveLength(2);
    await act(async () => void revertToState(docId, base));
    expect(layers()).toHaveLength(1);
    expect(history().states).toHaveLength(count); // pas d'état « Rétablir » fantôme
    expect(revertToState(docId, base)).toBe(false); // déjà revenu : rien à faire
  });

  it('Édition, Texte, Affichage, Fenêtre et Aide : nouvelles commandes branchées', async () => {
    await openStudio();
    await addRectangle();
    await openMenu('Édition');
    expect(menuItem('Coller sur place')).toBeEnabled();
    await fireEvent.press(menuItem('Rotation 90° horaire'));
    expect(layers()[0]!.rotation).toBe(90);
    await openMenu('Calque');
    expect(menuItem('Appliquer le masque')).toBeDisabled(); // pas de masque
    await openMenu('Texte');
    expect(menuItem('Barré')).toBeDisabled(); // pas de texte actif
    expect(menuItem('Justifier')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));
    await openMenu('Calque');
    await fireEvent.press(menuItem('Texte'));
    await openMenu('Texte');
    await fireEvent.press(menuItem('Barré'));
    await openMenu('Texte');
    await fireEvent.press(menuItem('Justifier'));
    expect(layers().find((l) => l.type === 'text')).toMatchObject({ strikethrough: true, align: 'justify' });
    await openMenu('Affichage');
    expect(menuItem('Ajuster à la largeur')).toBeEnabled();
    expect(menuItem('Ajuster à la hauteur')).toBeEnabled();
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));
    await openMenu('Fenêtre');
    expect(menuItem('Affiche')).toBeTruthy(); // documents ouverts
    await fireEvent.press(screen.getByLabelText('Fermer le menu', { includeHiddenElements: true }));
    await openMenu('Aide');
    await fireEvent.press(menuItem('Guide de démarrage'));
    expect(screen.getByTestId('start-guide')).toBeTruthy();
    await act(async () => useWorkspaceStore.getState().setStudioDialog(null));
    await openMenu('Aide');
    await fireEvent.press(menuItem('Signaler un problème…'));
    expect(screen.getByTestId('diagnostic-text').props.value).toMatch(/Document : 1000 × 500 px, 2 calque\(s\)/);
  });
});
