# Architecture

ZENORA DESIGN, studio graphique mobile (nom technique `studio-graphic`).
Ce document décrit l'organisation du code et les règles qui la protègent.

## Vue d'ensemble

```
apps/mobile/
├── src/
│   ├── app/            Routes Expo Router (fichiers minces : une route = un écran)
│   ├── screens/        Écrans (composition de l'interface)
│   ├── components/     Composants réutilisables (ui/, brand/)
│   ├── engine/         Moteur graphique, indépendant de l'interface
│   │   ├── documents/  Modèle de document versionné, validation
│   │   ├── layers/     Calques et opérations pures
│   │   ├── transformations/  Matrices, coordonnées document ↔ écran
│   │   ├── renderer/   Rendu Skia (écran et hors écran), cache
│   │   ├── canvas/     Vue : zoom, déplacement, arbitrage des gestes
│   │   └── history/    Commandes réversibles (Undo/Redo)
│   ├── features/       Cas d'usage : projects, image-import, typography, shapes, export
│   ├── stores/         États partagés (Zustand)
│   ├── services/       Accès au système : SQLite, fichiers, galerie
│   ├── hooks/          Hooks React partagés
│   ├── theme/          Couleurs, espacements, typographie
│   ├── types/          Types transverses
│   └── utils/          Fonctions pures
├── tests/              unit/ et integration/ (Jest)
├── docs/               Documentation technique
└── assets/             Icônes et écran de démarrage
```

## Dépendances autorisées entre couches

```
app ──► screens ──► components ──► theme, utils, types
          │   └────► features ──► engine, services, stores
          └────────► stores ────► engine, services
engine ──► theme, utils, types, @shopify/react-native-skia
```

Règles appliquées par ESLint (`eslint.config.js`, règle `no-restricted-imports`) :

| Couche | Ne doit pas importer |
|---|---|
| `src/engine` | `app`, `screens`, `components`, `stores`, `features`, `expo-router` |
| `src/theme`, `src/utils`, `src/types` | toute couche applicative (y compris `engine`, `services`) |
| `src/services`, `src/stores` | `app`, `screens`, `components` |
| `src/components` | `app`, `screens` |
| `src/screens` | `app` |

Une violation fait échouer `npm run lint` (vérifié lors de la phase 1 avec un
fichier volontairement fautif).

## Navigation

Expo Router (routage par fichiers, solution recommandée par Expo SDK 58), pile
native (`Stack`) et thème sombre (`src/theme/navigationTheme.ts`).

| Route | Fichier | Écran |
|---|---|---|
| `/` | `src/app/index.tsx` | `HomeScreen` (en-tête masqué) |
| `/new-document` | `src/app/new-document.tsx` | `NewDocumentScreen` |
| `/editor/[projectId]` | `src/app/editor/[projectId].tsx` | `EditorScreen` |
| `/settings` | `src/app/settings.tsx` | `SettingsScreen` |
| toute autre adresse | `src/app/+not-found.tsx` | `NotFoundScreen` |

Les routes sont typées (`experiments.typedRoutes`) : un `router.push` vers une
route inexistante est une erreur TypeScript. Les types sont générés dans
`.expo/types/` par `expo start` ou `expo export`.

`GestureHandlerRootView` enveloppe toute l'application : il est requis par les
gestes du canvas (phase 3).

## Thème

- Palette imposée (fond `#101114`, secondaire `#191B20`, panneaux `#22252C`,
  accent `#3685FF`, textes `#FFFFFF` / `#A5AAB5`) dans `src/theme/colors.ts`.
- Jetons dérivés, choisis pour respecter WCAG 2.2 AA (contrôlé par
  `tests/unit/theme.test.ts`) :
  - `accentText` `#5C9DFF` : l'accent imposé n'atteint que 4,35:1 comme texte
    sur un panneau ; `#3685FF` reste utilisé pour la sélection, le focus et les
    remplissages (≥ 3:1 partout).
  - `accentSolid` `#1F68E0` : fond des boutons principaux. Le blanc sur
    `#3685FF` n'atteint que 3,5:1.
- Cibles tactiles d'au moins 48 dp (`touchTarget`).
- Classes de largeur (`useBreakpoint`) : `compact` < 600 ≤ `medium` < 900 ≤
  `expanded`, pour replier les panneaux sur petit écran.

## Documents (phase 2)

- `engine/documents` : modèle `GraphicDocument` versionné (`formatVersion`),
  validation de la saisie (`validateDocumentInput`), formats prédéfinis,
  orientation, estimation mémoire. Fonctions pures, testées sans rendu.
- Limites (`DOCUMENT_LIMITS`, **provisoires**, à mesurer en phase 9) :
  1 à 8192 px par côté, 16 777 216 px au plus (4096², 64 Mo par calque RGBA),
  avertissement au-delà de 8 388 608 px.
- Format « Écran » : fenêtre en pixels physiques (points × densité), en
  portrait, réduit proportionnellement s'il dépasse les limites.
- `stores/documentStore` : documents de l'application, chargés depuis
  l'appareil au démarrage et enregistrés automatiquement (voir
  « Enregistrement (M3) »).
- Suppression : la boîte de confirmation mémorise le document complet et le
  nomme ; seule cette entrée est supprimée (testé avec trois projets).

## Espace de travail (phase 2, refondu au module M1)

| Écran | Disposition |
|---|---|
| Téléphone : `compact` (< 600 dp), ou hauteur < 520 dp (téléphone en paysage) | Barre supérieure, zone de travail, barre inférieure (outils + boutons Calques / Propriétés). Un panneau à la fois, en feuille refermable. |
| Tablette et grand écran : `medium` / `expanded` et hauteur ≥ 520 dp | **Espace studio** (`screens/editor/desktop/`), voir ci-dessous. |

La règle est dans `EditorScreen` (`STUDIO_MIN_HEIGHT`). État d'affichage du
téléphone dans `stores/editorUiStore`, séparé du document.

### Espace studio (M1)

```
┌ MenuBar ─ Fichier Édition Image Calque Texte Sélection Filtre Affichage Fenêtre Aide ┐
├ OptionsBar ─ contenu selon l'outil actif ────────────────────────────────────────────┤
│ ToolRail │ DocTabs (nom @ zoom (calque, RVB/8) *)            │ Dock                   │
│ 20       │ RulersFrame ┌───────────────────────────────┐     │  Couleur | Nuancier    │
│ familles │             │ DocumentCanvas (vue partagée) │     │  Propriétés | Ajust.   │
│ 51 outils│             └───────────────────────────────┘     │  Calques | Canaux | …  │
├──────────┴────────────────────────────────────────────────────┴────────────────────────┤
└ StatusBar ─ zoom, dimensions, mémoire, état d'enregistrement ──────────────────────────┘
```

- `theme/workspace.ts` : palette graphite (`ws`) et métriques denses
  (`wsMetrics`) ; contrastes vérifiés par `tests/unit/theme.test.ts`.
- `stores/workspaceStore.ts` : outil choisi par famille, couleurs de premier
  plan et d'arrière-plan, onglets, disposition des panneaux, règles, grille,
  affichage et verrou des repères, magnétisme, espaces de travail, demandes
  venues des menus. Rien de cet état n'est dans le document (les repères,
  eux, le sont).
- `stores/workspaceLayout.ts` : disposition du dock en données (groupes
  d'onglets ordonnés, colonne d'icônes, onglet actif, panneaux masqués,
  groupes repliés) et fonctions pures `movePanel`, `moveGroup`,
  `normalizeLayout` (relecture : chaque panneau une seule fois).
  `features/workspace/workspacePersistence.ts` la conserve dans la table des
  réglages (clé `workspaces` : disposition en cours, espace actuel, espaces
  enregistrés), lue une fois par lancement puis réécrite 300 ms après chaque
  changement.
- `engine/guides` : repères (`addGuide`, `moveGuide`, `removeGuide`,
  `clearGuides`), grille (`gridLines`) et magnétisme (`snapMove`,
  `snapGuidePosition`, worklets exécutés sur le thread UI pendant le geste).
  `DocumentCanvas` dessine grille, repères et lignes d'alignement d'un point
  écran ; le repère glissé (depuis une règle ou à l'outil Déplacement) passe
  par `view.guideDraft`, valeur partagée entre les règles et la toile.
- Téléphone : `screens/editor/MenuDrawer.tsx` (mêmes `useMenus` que la
  tablette, entrées `studioOnly` retirées) et `phonePanels.tsx` (panneaux en
  feuille) ; l'espace téléphone fournit le même `WorkspaceContext`.
- `screens/editor/toolFamilies.ts` : catalogue des 51 outils. Statut `ok`,
  `partial` (avec la limite écrite) ou `todo` (avec son module). Un outil
  `todo` n'a aucun comportement : la barre ouvre sa famille, où il est
  désactivé et affiche « Prévu · Mx ». Vérifié par `tests/unit/studio.test.ts`.
- `useMenus.ts` : chaque entrée de menu est une vraie action, désactivée
  quand elle est sans objet, ou « prévue » (désactivée, module affiché).
- `WorkspaceContext` : document, contrôleur et valeurs partagées de la vue.
  `DocumentCanvas` accepte une vue fournie par le parent (`view`), ce qui
  permet aux règles de suivre zoom et déplacement sur le thread UI sans
  rendu React.
- `measure.ts` : ancrage des menus (`measureInWindow`), isolé pour être
  remplacé dans les tests (la doublure native de Jest ne répond jamais).
- Les panneaux Réglages, Couches, Tracés, Historique, Caractère et
  Paragraphe sont en place mais n'affichent aucune donnée inventée : leurs
  entrées sont désactivées et nomment leur module (M9, M15, M12, M2, M13).
- `Dock.tsx` : colonne d'icônes (`STRIP_PANELS`, panneaux en fenêtre
  flottante) puis dock à trois groupes (`PANEL_GROUPS`), réductible en
  icônes ; `panelMeta.ts` donne nom et icône de chaque panneau.
- Navigateur : vignette enregistrée avec `recordDocumentPicture` (le même
  code que la toile et l'export) ; le cadre de la vue est calculé sur le
  thread UI à partir de `ViewSharedValues` (échelle, décalage, taille).
- Outil Déplacement : `pickDragLayer` (`engine/canvas/gestures.ts`) choisit
  le calque déplacé selon l'option « Sélection auto ».
- Référence visuelle : l'utilisateur a autorisé (26/11/2026) la reproduction
  de l'interface des logiciels de retouche de référence, sans logo ni icône
  Adobe. Les icônes viennent de Material Community Icons (licence Apache 2.0).

## Moteur graphique (phase 3)

```
DocumentCanvas (engine/canvas)
 ├─ gestes : pincement, pan 2 doigts, pan 1 doigt (outil Vue), double tap
 │    └─ worklets sur le thread UI → valeurs partagées scale, x, y
 ├─ Skia <Canvas>
 │    └─ <Group transform = [x, y, scale]>     ← matrice lue sur le thread UI
 │         ├─ Picture « damier » (fond transparent seulement)
 │         ├─ Picture « document »              ← engine/renderer/drawDocument
 │         └─ bordure (épaisseur 1 / scale)
 └─ contrôleur (ajuster, zoomer, 100 %) appelé par les boutons de l'interface
```

- **Coordonnées** : `écran = document × scale + (x, y)` ; fonctions pures dans
  `engine/transformations/viewport.ts`, marquées `'worklet'` pour servir à la
  fois aux tests et aux gestes.
- **Cache** : le document est enregistré une fois dans une `SkPicture`,
  recalculée seulement quand son contenu change. Zoomer ou déplacer ne
  modifie que la matrice : aucun rendu React, aucun nouvel enregistrement.
- **Écran = export** : `drawDocument` est l'unique code de dessin, rejoué à
  l'écran (Picture) et sur une surface hors écran (`renderDocumentToImage`,
  futur export PNG). Le damier n'en fait pas partie.
- **Mémoire** : le rendu hors écran refuse toute surface au-delà de
  `DOCUMENT_LIMITS.maxPixels` et libère la surface aussitôt (`dispose`).
- **Arbitrage des gestes** (`engine/canvas/gestures.ts`) : deux doigts = vue,
  toujours ; un doigt = vue avec l'outil Vue, calque touché avec l'outil
  Sélection (phase 4), rien sinon. Un calque ne peut donc pas bouger pendant
  un zoom.
- **Web** : uniquement pour les captures de vérification ; Skia y passe par
  CanvasKit (`DocumentCanvasHost.web.tsx`, `npm run web:setup`).
- **Performances** : architecture prévue pour la fluidité (thread UI,
  Picture en cache), mais **non mesurée sur appareil**. Mesures prévues en
  phase 9.

## Calques (phase 4)

- **Modèle** (`engine/layers/types.ts`) : `(x, y)` coin supérieur gauche de la
  boîte non tournée, rotation en degrés (sens horaire) autour du centre,
  opacité 0–1. L'ordre d'affichage est l'index dans `document.layers`
  (0 = bas) : un champ séparé pourrait se désynchroniser.
- **Opérations pures** (`engine/layers/operations.ts`) : document → nouveau
  document ; les calques non modifiés sont partagés (pas de copie). Base des
  commandes réversibles de la phase 6. Les refus sont des `LayerError`
  typées, transformées en message par `documentStore.mutateDocument`.
- **Une seule géométrie** : `layerMatrix()` (matrice 3 × 3) sert à l'écran
  (prop `matrix` des groupes Skia), à l'export (`canvas.concat`) et, inversée,
  au test d'atteinte. Test « écran = export » pixel par pixel.
- **Rendu écran** : fond en Picture + un groupe par calque (contenu en
  Picture recalculée seulement si le contenu change, opacité par composition
  `saveLayer`). Déplacer ou tourner un calque ne réenregistre rien.
- **Glisser un calque** : décalage tenu dans des valeurs partagées (thread
  UI), appliqué au calque et à son contour ; au relâchement, décalage arrondi
  et enregistré, puis remis à zéro une fois la nouvelle position rendue
  (`useLayoutEffect`) pour éviter un retour visuel en arrière. À confirmer
  sur appareil.
- **Erreurs à l'utilisateur** : une action refusée affiche un message dans le
  panneau Calques ; une saisie refusée (nom, champ numérique) affiche l'erreur
  sous le champ concerné, une seule fois.

## Images, texte, formes et poignées (phase 5)

- **Types de calques** (`engine/layers/types.ts`) : `shape` (rectangle,
  ellipse, ligne), `text` (contenu, taille, couleur, alignement, gras, police
  Inter), `image` (référence à deux fichiers locaux : original intact et copie
  de travail). Une copie de calque image partage les fichiers : aucune donnée
  binaire n'est dupliquée.
- **Ressources de rendu** (`RenderResources`) : la police et les images
  décodées sont passées explicitement à `drawDocument`, jamais lues dans une
  variable globale. L'éditeur les charge une fois
  (`features/rendering/RenderResourcesProvider`, images décodées une seule
  fois, retirées du cache quand elles ne servent plus) ; l'export utilisera
  les mêmes.
- **Texte** : mis en page par Skia Paragraph dans la largeur du calque ; la
  hauteur du calque est recalculée (même opération, donc une seule étape
  d'historique) quand le texte, sa taille ou la largeur changent.
- **Import d'image** (`services/imageImport.ts`) : décision pure
  (`planImageImport`) + accès natifs injectables (`ImportDeps`), testés
  séparément. Fichiers dans `Documents/assets/`, partagés entre les
  projets (une copie de document réutilise les mêmes fichiers).
- **Poignées** (`engine/layers/geometry.ts`) : `hitHandle`,
  `resizeFromCorner`, `rotateFromPointer`, fonctions pures « worklet ». Le
  canvas tient une seule « manipulation » (mode, géométrie de départ,
  aperçu) sur le thread UI pour déplacer, redimensionner et tourner ; le
  contenu est étiré en aperçu (`layerMatrixForContent`) puis réenregistré au
  relâchement.
- **Tap ou glisser** : un tap échoue au-delà de 10 points de déplacement ;
  sans cette borne, relâcher un calque hors de sa boîte le désélectionnait.
- **Web** : CanvasKit est chargé une fois pour toute l'application
  (`components/SkiaGate.web.tsx`) ; Android et iOS n'attendent rien.
  L'import d'images n'est pas disponible sur le web (pas de système de
  fichiers) : ce n'est pas une plateforme cible.

## Historique (M2)

- `engine/history` : fonctions pures sur `{ states, index }` (`record`,
  `undo`, `redo`, `goTo`, `deleteFrom`, `clearHistory`). Un état est le
  document immuable lui-même : les opérations du moteur ne modifient jamais
  le document reçu, donc les calques inchangés sont partagés entre états et
  les images (références de fichiers) ne sont jamais copiées. 50 états par
  document (`HISTORY_LIMIT`).
- `stores/documentStore` : `histories[id]` à côté de `documents[id]`.
  `mutateDocument(id, opération, libellé)` est le seul point d'écriture ; il
  enregistre un état si le document a changé. `undo`, `redo`,
  `goToHistoryState`, `deleteHistoryFrom`, `clearHistory`.
- `features/history/useHistory` : contrôles pour l'interface ; retire la
  sélection si son calque n'existe plus dans l'état affiché.
- Les libellés viennent de `useLayerActions` (`geometryLabel`,
  `transformLabel`) : une manipulation au doigt est « Déplacer » si seule la
  position change, sinon « Transformation manuelle ».

## Enregistrement (M3)

```
documentStore ──(chaque changement)──▶ Autosaver ──(600 ms sans modification)──▶ ProjectRepository
      ▲                                    │  file d'écriture par document               │
      └── hydrate() au démarrage ◀─────────┴── PersistenceGate / startPersistence ◀──────┘
```

- **Format** (`engine/project`) : JSON versionné
  `{ kind: "zentech-design/project", formatVersion, document }` (version 3 :
  repères ; 2 : résolution et couleur de fond). Lecture
  stricte, champ par champ ; un champ inconnu est ignoré, un champ invalide
  fait refuser le projet (« Projet endommagé — … ») ; les anciennes versions
  sont migrées (`MIGRATIONS`) ; une version plus récente que l'application
  est refusée. À chaque changement incompatible du modèle : incrémenter
  `DOCUMENT_FORMAT_VERSION` ET écrire la migration.
- **Stockage** (`services/projects`) : SQLite (`zentech-design.db`, mode
  WAL) sur Android et iOS ; une ligne par projet ; écriture par une seule
  instruction `INSERT … ON CONFLICT`, donc atomique (une interruption laisse
  l'ancienne version intacte). Schéma versionné par `PRAGMA user_version`,
  migrations transactionnelles. Sur le web (aperçu), stockage du navigateur
  au même format.
- **Images** : chemins rattachés au dossier actuel de l'application au
  chargement (`relocateAssets` ; iOS change ce chemin à chaque mise à jour).
  Au démarrage, les fichiers qu'aucun projet ne référence sont supprimés ;
  à la suppression d'un projet, ses fichiers le sont s'ils ne servent plus à
  aucun document ni à aucun état d'historique.
- **Sauvegarde automatique** (`features/persistence/autosave.ts`) : compare
  par identité d'objet (documents immuables), regroupe les modifications
  rapprochées, une seule écriture à la fois par document, la plus récente
  gagne ; écriture immédiate à « Enregistrer » et quand l'application passe
  en arrière-plan. Les échecs sont affichés (barre d'état, barre supérieure).
- **Projets illisibles** : signalés sur l'accueil, conservés tels quels,
  supprimés seulement à la demande. **Base inaccessible** : écran « Projets
  inaccessibles » avec « Réessayer », rien n'est écrit.
- **Onglets** (`workspaceStore.openDocuments`) : documents ouverts dans
  l'espace studio ; « Enregistrer sous » crée une copie nommée qui remplace
  l'onglet, « Dupliquer » en ajoute une. L'historique n'est pas enregistré.

## Enregistrement façon bureau (lot B)

- `features/persistence/persistence.ts` : état de chaque document
  (`files[id]` : enregistré au moins une fois, fichier `.zdesign` associé,
  état d'écriture, récupéré) et sa version enregistrée (`clean[id]`) ;
  « modifié » = document différent de cette version (identité d'objet,
  les documents étant immuables). Commandes : `saveDocument`,
  `saveDocumentAs`, `saveCopy`, `discardChanges`, `openPackageFile`,
  `setAutoSave`.
- Copies de récupération : l'écriture différée (`Autosaver`) écrit chaque
  document modifié dans la table `drafts` et retire la copie quand il est
  enregistré. Au démarrage, une copie remplace la version enregistrée et le
  document est marqué « récupéré ».
- `engine/project/package.ts` : format `.zdesign` (zip). `services/projects/
  packageFiles` : sélecteurs du système (dossier, fichier), lecture et
  écriture des octets ; sur le web, téléchargement et sélecteur de fichier.
- `features/files` : commandes du menu Fichier et fenêtres (Enregistrer
  sous, confirmation de fermeture, informations, messages), rendues une
  fois à la racine (`app/_layout.tsx`).

## Raccourcis clavier (lot D)

- `utils/keyChords.ts` : forme unique « mod+alt+shift+touche » (mod = Ctrl
  ou Cmd), partagée par le web et le module natif ; affichage Windows ou Apple.
- `features/shortcuts/catalog.ts` : raccourcis et lettres d'outils ;
  `dispatcher.ts` : l'écran au premier plan reçoit les combinaisons (pile
  de gestionnaires : l'éditeur au-dessus de l'accueil), toile active pour
  le zoom, message bref, aide.
- `services/keyboard` : `keyboard.web.ts` écoute la page ; `keyboard.ts`
  parle au module natif `modules/zentech-keyboard` (Android : intercepteur
  de Window.Callback qui ne retient que les combinaisons déclarées et ignore
  une lettre seule pendant une saisie ; iOS : module sans capture).
- `screens/editor/useEditorShortcuts.ts` : exécute les commandes (mêmes
  fonctions que les menus).

## Export (M4)

- `engine/renderer/export.ts` : `planExport` (taille, limites, perte de
  transparence), `missingResources` (calques visibles pas encore
  dessinables), `exportDocument` (rendu hors écran + encodage PNG/JPEG),
  `exportFileName`. `renderDocumentToImage` accepte un fond (`matte`) pour
  le JPEG.
- `features/export` : réglages mémorisés (`exportStore`), `useExport` (rend,
  encode, puis partage ou enregistre), `ExportDialog` (commune au téléphone
  et à la tablette, rendue par `EditorScreen` dans le fournisseur de
  ressources de rendu).
- `services/export/exportFiles` : feuille de partage (`expo-sharing`,
  fichier dans le cache) et dossier choisi par l'utilisateur
  (`Directory.pickDirectoryAsync`) ; sur le web, téléchargement.
- Lot C : `exportDocument` gère PNG, JPEG et WebP, la transparence au
  choix et la résolution (`imageMetadata.ts` écrit pHYs / JFIF, testé en
  relisant les fichiers). La fenêtre « Exporter sous » encode réellement
  le fichier pour afficher sa taille et réutilise ces octets à l'export.
- Miniatures : `useThumbnailWriter` (éditeur) rend une image de 256 px au
  plus avec `exportDocument` ; `services/projects/thumbnails` les range dans
  `Documents/thumbnails/<id>.png`.

## Fonctionnalités non encore développées

Elles sont affichées avec le composant `PlannedFeature` et le numéro de la
phase qui les livrera. `grep -rn PlannedFeature src/screens` liste ce qui
reste à faire. Aucun bouton ne prétend faire ce qu'il ne fait pas : par
exemple « Importer une image » est désactivé jusqu'à la phase 5 (vérifié par
un test).

## Décisions techniques

| Décision | Raison |
|---|---|
| Application dans `apps/mobile/`, paquet npm indépendant | Le dépôt héberge déjà le site Next.js ZENTECH ; les deux projets ne partagent ni dépendances ni configuration. La racine exclut `apps/` de son ESLint et de son TypeScript. |
| Expo SDK 58 avec Development Build | SDK stable (sortie le 29/09/2026). Skia, Reanimated et Gesture Handler sont natifs : la validation se fait sur un build de développement, pas dans Expo Go. |
| Expo Router | Recommandé par Expo, liens profonds et routes typées. React Navigation est intégré à `expo-router` 58 (aucune dépendance séparée). |
| Génération native continue (CNG) | `android/` et `ios/` sont générés par `expo prebuild` et ignorés par Git ; toute configuration native passe par `app.json` et les plugins. |
| `react-native-web` installé | Requis par Expo Router, et utile pour des captures d'écran automatisées de l'interface. Le web n'est pas une plateforme cible de la V0.1. |
| Thème indépendant d'Expo Router | `src/theme/index.ts` n'exporte que des valeurs pures ; le thème de navigation est importé séparément par la racine. Le moteur peut ainsi utiliser les couleurs sans tirer la navigation. |

## Moteur central (mission « 100 % opérationnel », phase 2)

- `engine/layers/types.ts` : 8 types de calques ; propriétés communes
  `blendMode`, `fillOpacity`, `locks`, `parentId`. Les groupes sont des
  calques `group` ; leurs calques portent `parentId`. L'ordre se lit niveau
  par niveau (index dans le tableau, parmi les calques de même parent).
- `engine/layers/operations.ts` : opérations pures, conscientes des groupes
  (ordre parmi les frères, suppression et duplication récursives, verrous
  hérités, `groupLayers`, `ungroupLayer`, `setBlendMode`, `setFillOpacity`,
  `setLayerLocks`, `updateGradient`, `updateAdjustment`, `hitCandidates`).
- `engine/layers/files.ts` : seul point qui connaît les fichiers d'un calque
  (images, tuiles) pour l'enregistrement, l'archive, le nettoyage.
- `engine/renderer/compose.ts` : modes de fusion Skia, peinture de calque,
  matrices de réglage, shaders de dégradé (losange en SkSL), calques
  couvrant le document. `drawDocument` compose l'arbre ; la toile
  (`DocumentCanvas`) en fait autant, dans une couche isolée du damier.
- Pixels : tuiles PNG immuables de 256 × 256 (`tiles["col,row"]`) ; modifier
  des pixels créera de nouvelles tuiles, l'historique partage les autres.
- Web : `services/projects/repository.web.ts` — IndexedDB avec copie en
  mémoire, écritures ordonnées, reprise de localStorage.

## Sélections, outils de tracé et transformations (mission, phase 3)

- `engine/selection` : une sélection est un contour fermé (texte SVG) dans
  le repère du document, rangé dans le document (`selection`, et
  `lastSelection` pour « Resélectionner ») : chaque changement est une
  étape d'historique et voyage avec le projet. Combinaisons, inversion,
  dilatation et contraction passent par les opérations booléennes de Skia
  (`Path.MakeFromOp`, `Path.Stroke`), identiques sur Android, iOS et le web
  (pas de `Path.Simplify` côté web : union du tracé avec lui-même).
- `engine/transform` : opérations pures sur le document — taille de l'image
  (tout est mis à l'échelle, sélection et repères compris), taille de la zone
  de travail (9 ancrages), recadrage, rotation par quarts de tour,
  symétries de l'image et du calque (`flipX` / `flipY` sur le calque,
  appliqués dans `layerMatrix`).
- `engine/canvas/gestures.ts` : `drawGestureOf(tool)` dit si un outil
  trace une boîte, un chemin ou agit au toucher. `DocumentCanvas` ajoute deux
  gestes (`drawPan`, `drawTap`) qui envoient un `ToolStroke` en coordonnées
  du document ; il dessine les fourmis (`DashPathEffect` animé), l'aperçu du
  tracé, les points du lasso polygonal et l'ombre du recadrage. Le double
  toucher (ajuster / 100 %) est coupé pour les outils qui agissent au toucher.
  Un changement de taille du document réajuste la vue.
- `features/tools/useDocumentTools` (`createDocumentTools` hors de React) :
  traduit un geste selon l'outil actif et le mode de sélection, et regroupe
  les commandes des menus Sélection, Image et Édition ; état transitoire
  (points du lasso polygonal, cadre de recadrage, mode, forme, contour) dans
  `workspaceStore`. Boîtes : `features/tools/DocumentDialogs`.

## Pixels (mission, phase 4)

- `engine/pixels` : `paintPixels(layer, images, sink, bounds, draw, options)`
  réécrit seulement les tuiles touchées ; `draw` dessine en coordonnées du
  document (la matrice du calque est appliquée ici) ; options : sélection
  (`clip`), contour progressif (masque flou composé en DstIn dans un calque
  à part), gomme (DstOut), verrou de transparence (SrcATop). Analyse :
  `rasterize`, `colorMask` (contigu ou non), `maskToSelection` (segments de
  lignes fusionnés puis union Skia), `snapToEdges`, `sampleColor`.
- `engine/pixels/operations` : opérations de document (pinceau, remplir,
  contour, effacer, pot, dégradé, pixelliser, fusionner, aplatir, copier,
  coller). Le stockage est injecté (`TileSink`).
- `services/pixels/tileFiles(.web)` : tuile → fichier PNG (appareil) ou URI
  `data:` (web). `features/rendering/tileCache` : images produites, gardées
  décodées pour l'affichage immédiat ; ressources de rendu courantes.
- `features/pixels/pixelTools` : gestes des outils et commandes des menus.

## Texte et vectoriel (mission, phase 5)

- Polices : `features/rendering/RenderResourcesProvider` charge chaque
  fichier (famille, graisse, italique) ; `RenderResources.typefaces` sert aux
  contours des lettres (`typefaceFor`), la recherche par nom n'existant pas
  sur le web.
- `engine/vector` : tracés à nœuds (calque de forme `shape: 'path'`, repère
  « naturel » étiré à la boîte), lissage (Catmull-Rom), simplification
  (Ramer-Douglas-Peucker), sélection directe (`moveNode`, boîte recalée),
  texte → forme, masque de texte, `setWarp` (inclinaison, perspective,
  torsion : 4 coins → homographie `quadMatrix`, dans `renderer/warp`),
  masques vectoriels (`vectorMask`, découpe dans `drawLayerNode` et à l'écran).
- `features/vector/vectorTools` : gestes de la plume, du texte, du masque de
  texte ; commandes des menus.

## Réglages, masques, styles, retouche (mission, phase 6)

- `engine/adjust` : réglages et filtres calculés en JavaScript sur des
  pixels RGBA (identiques partout ; pas de filtre programmable dans Skia web).
- `engine/pixels/operations` : `applyPixelFunction` (calque de pixels,
  dans la sélection avec fondu), masques de fusion (`addLayerMask`,
  `paintMaskStroke` : tuiles dans le repère du document), écrêtage
  (`setClipped`), styles (`setLayerEffects`), pinceaux de retouche
  (`retouchStroke` : version modifiée de la zone, peinte à travers la forme
  du pinceau), gomme d'arrière-plan.
- `engine/renderer/effects` : styles en filtres d'image (ombre, lueur,
  contour par dilatation, incrustation) enchaînés par « Blend » ;
  `drawLayerMask` (DstIn) ; `clippingRuns` regroupe base + calques écrêtés
  (SrcATop) ; même logique à l'écran (`LayerTree`).
- `features/tools/EffectDialogs` : boîtes des réglages, des filtres et du
  style de calque, décrites par des tables (`ADJUST_DEFS`, `FILTER_DEFS`).
