# Studio professionnel — audit, maquette, architecture, plan, risques

Réponse au cahier des charges « véritable studio graphique professionnel de
niveau bureau » (30 novembre 2026). Ce document part de l'état réel du dépôt
après les phases 1 à 9 de la mission précédente ; il ne recommence rien de
ce qui existe et marche.

Nom : l'application s'appelle **ZENORA DESIGN** depuis le changement de nom
demandé ; le cahier des charges dit « ZENTECH DESIGN ». Le nom affiché n'a
pas été changé : il suffit de le demander pour revenir à ZENTECH (les
identifiants techniques, eux, sont restés « zentech » pour la compatibilité
des projets).

## 1. Audit technique (état au 30 novembre 2026)

| Exigence | État | Où |
|---|---|---|
| Menus Fichier → Aide, déroulants, commandes réelles | Fait | `screens/editor/desktop/useMenus.ts` |
| Barre d'options contextuelle | Faite pour chaque outil ; manquaient : mode de fusion du pinceau, contour progressif de sélection → **lot 1** | `OptionsBar.tsx` |
| 50 outils en familles (appui long) | 49 utilisables ; Sélection de sujet bloquée (modèle de segmentation) | `toolFamilies.ts`, `features/pixels`, `features/vector` |
| Barre adaptée au téléphone | Faite (barre défilante + familles) ; interface simplifiée en option | `ToolRail.tsx`, `CompactWorkspace` |
| Toile : damier, règles, repères, grille, onglets, zoom, déplacement, poignées, aperçus | Fait | `engine/canvas/DocumentCanvas.tsx` |
| Calques : ajouter… effets | Fait (masques de fusion et vectoriels, styles, écrêtage, liens, étiquettes) | `panels/LayersPanel.tsx` |
| Canaux : RVB, R, V, B ; **canaux alpha** (créer, supprimer) | RVB/R/V/B faits ; canaux alpha → **lot 1** | `panels/MorePanels.tsx` |
| Tracés : créer, modifier, enregistrer, en sélection | Fait (tracés = calques de forme « tracé ») | `engine/vector` |
| Historique | Fait (50 états, retour à un état, source du pinceau historique) | `panels/HistoryPanel.tsx` |
| Couleur : HEX, RVB, **TSL saisissables** | HEX saisissable, RVB/TSL affichés seulement → **lot 1** | `panels/ColorPanels.tsx` |
| Nuancier : **créer et enregistrer des palettes** | Nuances fixes seulement → **lot 1** | idem |
| Propriétés, Navigateur | Faits | |
| Ajustements (10 listés) | Tous disponibles ; 9 en calques non destructifs, Courbes/Vibrance appliqués aux pixels (limite Skia web) | `engine/adjust`, `renderer/compose` |
| Caractère / Paragraphe : **crénage**, **espacement** | Police, taille, interlignage, approche, alignement, orientation faits ; crénage et espacement des mots → **lot 1** | `MorePanels.tsx`, `drawDocument.ts` |
| Retouche : suppression d'objets, imperfections, détourage, cheveux, arrière-plan, couleurs, portrait, dodge & burn, netteté, bruit, flous, transformations, filtres non destructifs | Faits : imperfections (correcteurs, approximation), couleurs, dodge & burn, netteté, bruit, flous gaussien et directionnel, transformations, perspective, torsion, flou dynamique. **Non faits** : détourage automatique, cheveux, remplacement d'arrière-plan automatique, flou de profondeur, suppression d'objets par analyse de contenu (voir risques) | |
| Espaces de travail : déplacer, réduire, masquer, réorganiser, enregistrer, restaurer | Fait ; **6 espaces fournis** (Photographie…) → **lot 1** | `stores/workspaceLayout.ts` |
| Raccourcis | Faits (catalogue + aide Ctrl+/) | `features/shortcuts` |
| Téléphone / tablette / grand écran | Faits (studio téléphone, studio tablette, interface simplifiée) | `hooks/useBreakpoint` |
| Aucun blocage pendant les opérations lourdes | **Partiel** : les calculs tournent sur le fil JavaScript ; indicateur de traitement → **lot 1**, calcul en arrière-plan → lot 4 | |
| Tests réels Android et iOS | **Impossible ici** (aucun appareil ni émulateur) ; tout est vérifié dans le navigateur et par Jest | |

## 2. Maquette (grand écran et tablette)

```
┌ Menus : Fichier Édition Image Calque Texte Sélection Filtre Affichage Fenêtre Aide ─────────┐
├ Options de l'outil (taille, dureté, opacité, mode | tolérance… | police…)  🔍  Espace ▾  ⤴ ┤
├──┬─ Onglets : Affiche.zdesign @ 66% ×  | Photo 2 × ─────────────────────────┬─┬────────────┤
│▣ │ règle ─────────────────────────────────────────────────────────────────  │◐│ Couleur    │
│⬚ │ │                                                                       │▦│ Nuancier   │
│⌖ │ │            toile (damier, repères, grille, poignées, fourmis)         │≡│────────────│
│✂ │ │                                                                       │A│ Propriétés │
│✎ │ │                                                                       │¶│ Réglages   │
│… │ │                                                                       │ │────────────│
│■□│ │                                                                       │ │ Calques    │
│◎ │ └──────────────────────────────────────────────────────────────────────  │ │ Couches    │
├──┴─ Zoom 66 % · Doc 6,2 Mo ─────────────────────────────────────────────────┴─┴ Tracés ────┘
```

Téléphone : mêmes menus (défilants), barre d'options défilante, barre
d'outils à gauche par familles, colonne d'icônes à droite ouvrant chaque
panneau en fenêtre flottante ; « Interface simplifiée » pour un usage tactile
pur (tiroirs, feuilles).

## 3. Composants

- Coquille : `MenuBar`, `OptionsBar`, `ToolRail`, `DocChrome` (onglets,
  règles, état), `Dock` (groupes d'onglets), colonne d'icônes, fenêtres
  flottantes, `StudioDialogs` (recherche, guide, barre d'outils).
- Panneaux : Couleur, Nuancier, Propriétés, Réglages, Calques, Couches,
  Tracés, Historique, Navigateur, Caractère, Paragraphe.
- Boîtes : nouveau document, taille de l'image / de la zone, réglages,
  filtres, style de calque, remplir, contour, texte, export.

## 4. Architecture

```
engine/   documents · layers · history · selection · transform · pixels
          (tuiles, peinture, analyse) · adjust (réglages, filtres) · vector
          (tracés, texte → forme, déformation) · renderer (composition,
          styles, export, PDF, ZIP) · canvas (toile Skia, gestes) · project
          (format, archive)
features/ outils (pixelTools, vectorTools, useDocumentTools : un geste →
          une commande nommée), calques, historique, export, raccourcis
stores/   document (historique réversible), interface, espace de travail
services/ stockage (SQLite / IndexedDB), fichiers, partage, clavier
screens/  coquille studio et téléphone
```

Commandes réversibles : chaque action est une fonction pure
`document → document` passée à `mutateDocument(id, op, libellé)` ;
l'historique garde les états (les tuiles de pixels sont immuables et
partagées). Outils « greffons » : un outil = une entrée du catalogue
(`toolFamilies`), un type de geste (`drawGestureOf`) et un gestionnaire
(`pixelToolStroke`, `vectorToolStroke`…).

## 5. Plan par modules

| Lot | Contenu | État |
|---|---|---|
| 1 | Espaces de travail fournis ; nuancier avec palette enregistrée ; couleur RVB/TSL saisissables ; canaux alpha ; mode de fusion du pinceau ; contour progressif dans la barre de sélection ; crénage et espacement des mots ; indicateur pendant les traitements lourds | **fait** (vérifié : Jest, `e2e/parcours-studio-lot1.js`) |
| 2 | Sélection multiple de calques ; distribution et alignement de plusieurs calques ; sélection automatique du groupe | à faire |
| 3 | Flou de profondeur (carte de profondeur dessinée), outil de déformation libre sur la toile (poignées de coins) | à faire |
| 4 | Calculs lourds hors du fil de l'interface (Web Worker sur le web, worklet / module natif sur appareil) | à faire |
| 5 | Sélection de sujet, cheveux, arrière-plan : modèle de segmentation embarqué (ML Kit Android, Vision iOS) | bloqué ici (à tester sur appareils) |
| 6 | Essais sur Android et iPhone réels, mémoire, grands documents | demande des appareils |

## 6. Risques et limites

- **Skia web** n'a ni filtre programmable, ni contour vectoriel des lettres :
  certains réglages sont « appliqués aux pixels » plutôt qu'en calques, et le
  texte → forme y passe par les pixels.
- **Fil JavaScript unique** : un filtre sur 12 Mpx prend plusieurs secondes
  et fige l'interface pendant ce temps (lot 4).
- **Mémoire** : un calque de pixels de 4000 × 3000 occupe 48 Mo décodé ; les
  téléphones modestes imposent la limite de 16,7 Mpx déjà appliquée.
- **Analyse de contenu** (suppression d'objets, sujet, cheveux) : demande des
  modèles d'apprentissage embarqués ; non simulée.
- **Appareils** : aucun essai sur Android ni iOS réel n'a été possible dans
  cet environnement.
