# Audit des outils et commandes — mission « 100 % opérationnel »

Audit du 29/11/2026, fait sur le code (branche `claude/youthful-rubin-3miiu6`,
commit `fac6d17`), avant toute modification. États :
**Fonctionnel** · **Partiel** (fonctionne, avec une limite écrite) ·
**Non fonctionnel** (affiché, mais sans effet) · **Non implémenté** (affiché
désactivé « Prévu ») · **Bloqué** (dépend d'une technologie absente).

Aucun élément affiché aujourd'hui n'est « non fonctionnel » au sens d'un bouton
qui fait semblant : tout ce qui n'agit pas est désactivé et porte son module.
C'est cette dette d'éléments « Prévu » que la mission doit résorber.

## 1. Socle technique

| Élément | Constat |
|---|---|
| Framework | Expo SDK 58, React Native 0.88, TypeScript strict, Expo Router |
| Rendu | `@shopify/react-native-skia` 2.14 (GPU sur Android / iOS, CanvasKit WebAssembly sur le web) |
| Gestes | Gesture Handler 3 + Reanimated 4 (worklets sur le thread UI) |
| État | Zustand (documents, historique, espace de travail, interface) |
| Stockage | SQLite (WAL) sur appareil, stockage du navigateur sur le web ; fichiers `.zdesign` (zip fflate) |
| Tests | Jest (382 tests), parcours navigateur Playwright rejouables (`e2e/`) |

**Ce que Skia 2.14 permet réellement** (vérifié dans les types installés) :
tous les modes de fusion courants (Produit, Écran, Superposition, Densité
couleur +/−, Lumière tamisée / crue, Différence, Exclusion, Teinte,
Saturation, Couleur, Luminosité…), filtres d'image (flou, matrice de
couleur, dilatation / érosion, ombre portée, décalage), effets programmables
(`RuntimeEffect`, SkSL) pour courbes, niveaux, vibrance, flous directionnels,
bruit ; lecture et écriture de pixels (`readPixels`, `MakeImage`),
surfaces hors écran, opérations booléennes sur les tracés (`PathOp`),
mesure de contour. **Le moteur peut donc porter un vrai éditeur de pixels.**

Limites du socle : pas de CMJN ni de 16/32 bits (surfaces RGBA 8 bits) ;
pas de modèle d'apprentissage embarqué (sélection de sujet) ; une seule
police livrée (Inter) ; sur le web, stockage du navigateur limité à quelques
Mo (incompatible avec des calques de pixels).

## 2. Moteur actuel

| Domaine | État | Détail |
|---|---|---|
| Document | Fonctionnel | Format versionné (v3 : repères), migrations, lecture stricte |
| Types de calques | Partiel | Forme (rectangle, ellipse, ligne), texte, image importée. **Absents** : pixels, remplissage, dégradé, réglage, groupe, masque |
| Propriétés de calque | Partiel | Nom, visibilité, verrou (global), opacité, position, taille, rotation. **Absents** : mode de fusion, fond, verrous fins, effets, masque, écrêtage |
| Rendu | Fonctionnel | Une image (Picture) par calque, matrices pendant les gestes ; export par le même code |
| Historique | Fonctionnel, à revoir | 50 états complets du document. Suffisant pour des objets ; **intenable avec des pixels** (mémoire) |
| Sélection (de pixels) | **Fait (phase 3)** | Contour vectoriel dans le document, une étape d'historique par changement ; contour progressif : phase 4 |
| Filtres | Non implémenté | — |
| Commandes | Partiel | Chaque action est une fonction pure `document → document` nommée dans l'historique : bonne base, mais pas d'opérations asynchrones (filtres lourds) |

## 3. Barre d'outils (51 outils, 20 familles)

Fonctionnels : **2** · Partiels : **5** · Non implémentés : **44**.

| Famille | Outils | État |
|---|---|---|
| Déplacement (V) | Déplacement | Fonctionnel (sélection auto, poignées, rotation, magnétisme) |
| Sélections de forme (M) | Rectangle, ellipse, ligne, colonne | **Fait (phase 3)** : glisser, modes nouvelle / ajouter / soustraire / intersection |
| Lassos (L) | Lasso, polygonal, magnétique | **Fait (phase 3)** : lasso et polygonal (Entrée ou toucher le 1er point pour fermer) ; magnétique : phase 4 |
| Sélection intelligente (W) | Sélection rapide, baguette magique | Non implémenté (phase 4 : lecture des pixels) |
| | Sélection de sujet | **Bloqué** (modèle de segmentation embarqué nécessaire) |
| Recadrage (C) | Recadrage, tranche | **Recadrage fait (phase 3)** : cadre tracé, Valider / Annuler, Entrée / Échap ; tranche : phase 7 |
| Pipettes (I) | Pipette, échantillonneur | Non implémenté |
| Correcteurs (J) | Correcteur localisé, correcteur | Non implémenté |
| Tampons (S) | Duplication, motif | Non implémenté |
| Pinceaux (B) | Pinceau, crayon, remplacement de couleur, mélangeur | Non implémenté |
| Pinceau historique (Y) | — | Non implémenté |
| Gommes (E) | Gomme, magique, d'arrière-plan | Non implémenté |
| Remplissages (G) | Dégradé, pot de peinture | Non implémenté |
| Flou / netteté / doigt (R) | 3 outils | Non implémenté |
| Densité (O) | Densité −, densité +, éponge | Non implémenté |
| Plumes (P) | Plume, libre, courbure | Non implémenté |
| Texte (T) | Texte horizontal | Partiel (inséré au centre, pas au doigt) |
| | Texte vertical, masque de texte | Non implémenté |
| Sélection de tracé (A) | 2 outils | Non implémenté |
| Formes (U) | Rectangle, ellipse, ligne | **Fait (phase 3)** : tracées au doigt (toucher : forme par défaut), fond, contour |
| | Rectangle arrondi, polygone, forme personnalisée | **Fait (phase 3)** : coins, nombre de côtés ; formes personnalisées étoile, cœur, flèche |
| Main (H) | Main | Fonctionnel |
| Zoom (Z) | Zoom | **Fait (phase 3)** : toucher = zoom avant / arrière sous le doigt |

L'appui long ouvre déjà les outils regroupés, sur téléphone comme sur tablette.

## 4. Menus

| Menu | Fonctionnel | Non implémenté (« Prévu ») |
|---|---|---|
| Fichier | Nouveau, Ouvrir, Ouvrir récent, Fermer, Fermer tout, Enregistrer, Enregistrer sous, Enregistrer une copie, Exporter, Exportation rapide PNG, Exporter sous, Importer (calque, document), Informations | Paramètres du document (absent) |
| Édition | Annuler, Rétablir (nommés), Transformation manuelle, Préférences, Raccourcis | Couper, Copier, Coller, Remplir, Contour, Torsion / perspective ; Effacer (absent) |
| Image | Dupliquer, **Taille de l'image, Taille de la zone de travail, Rotation (180°, 90°), Symétries, Recadrer (phase 3)** | Réglages (phase 6) ; Mode (absent) |
| Calque | Nouveau (texte, formes, image), Dupliquer, Supprimer, Renommer, Disposition (4 commandes) | Calque de pixels, Grouper, Fusionner, Aplatir, Masque de fusion, Masque vectoriel, Style de calque ; Dissocier, Écrêtage, Afficher/Masquer, Verrouiller (absents du menu, présents dans le panneau) |
| Texte | Police (Inter), Gras | Interlignage, approche, crénage, orientation verticale, autres polices ; Italique, Souligné (absents) |
| Sélection | **Tout sélectionner, Désélectionner, Resélectionner, Intervertir, Dilater, Contracter (phase 3)** | Plage de couleurs, Contour progressif, Mémoriser (phase 4) ; Sujet (bloqué) |
| Filtre | — | **Tout le menu** (6 commandes) |
| Affichage | 15 commandes (zoom, règles, grille, repères, magnétisme, plein écran…) | Limites du document (absent) |
| Fenêtre | 11 panneaux (afficher / masquer), espaces de travail | Bibliothèques (absent) |
| Aide | À propos, Raccourcis clavier | Guide des outils ; Documentation, Tutoriels, Diagnostic (absents) |

## 5. Panneaux

| Panneau | État | Manque |
|---|---|---|
| Calques | Partiel | Liste, visibilité, verrou, opacité, filtre par type, renommer, supprimer, ordre. **Désactivés** : modes de fusion, Fond, verrous fins, 5 boutons du bas (lier, effet, masque, réglage, groupe) |
| Propriétés | Partiel | Document et calque, géométrie, couleur, texte. Manque contour, coins arrondis, paragraphe |
| Couleur | Fonctionnel | Sélecteur, HEX, RVB, TSL, premier plan / arrière-plan |
| Nuancier | Partiel | Choisir une nuance. Manque ajouter, supprimer, renommer, palettes enregistrées |
| Historique | Fonctionnel | Revenir, rétablir, supprimer, effacer |
| Navigateur | Fonctionnel | Aperçu, zoom, déplacement |
| Réglages | Non implémenté | 9 réglages listés désactivés |
| Couches | Non implémenté | RVB, R, V, B listés désactivés |
| Tracés | Non implémenté | — |
| Caractère, Paragraphe | Non implémenté | — |
| Bibliothèques | Absent | — |

## 6. Import, export, enregistrement

| Élément | État |
|---|---|
| Import d'image (galerie, fichier ; original conservé) | Fonctionnel (natif, et web depuis le lot F) |
| `.zdesign` (calques, images, repères, miniature) | Fonctionnel |
| Export PNG / JPEG / WebP (dimensions, qualité, transparence, résolution) | Fonctionnel, fichiers vérifiés |
| Récupération après interruption, sauvegarde automatique | Fonctionnel |

## 7. Bugs et risques relevés

1. **Barre d'options** : « Nouvel espace de travail… » y est encore marqué
   « Prévu » alors qu'il fonctionne depuis le lot E (menu Fenêtre).
2. **Historique** : 50 copies du document ; avec des calques de pixels,
   chaque état copierait les images → mémoire saturée. À refondre avant
   les pinceaux (pixels partagés par référence, budget mémoire).
3. **Web** : projets dans le stockage du navigateur (quelques Mo) ; il faut
   passer à IndexedDB avant les calques de pixels.
4. **Rendu** : une Picture par calque convient aux objets ; les calques de
   réglage et les modes de fusion demandent une composition par couches
   (surfaces intermédiaires), avec cache.
5. **Téléphone (interface simplifiée)** : libellé « Formes » tronqué dans la
   barre du bas.
6. **iOS** : jamais compilé (pas de Mac) ; aucun test sur appareil réel.
7. **Nom** : l'application s'appelle ZENORA DESIGN depuis le 28/11/2026 ;
   la mission parle de ZENTECH DESIGN.

---

# Plan technique

## Principes

- **Un moteur central** (`src/engine`) : document, calques, pixels,
  sélections, masques, filtres, rendu, historique. Les outils et les menus ne
  font qu'émettre des commandes vers ce moteur.
- **Commandes réversibles** : chaque opération est une commande nommée qui
  produit un nouveau document ; les pixels ne sont jamais copiés dans
  l'historique, seulement référencés.
- **Pixels immuables par tuiles** : un calque de pixels est une grille de
  tuiles (256 × 256) ; un coup de pinceau ne remplace que les tuiles
  touchées. L'historique partage les tuiles inchangées → annulation sans
  copie massive.
- **GPU d'abord** (Skia) ; calculs CPU lourds (pot de peinture, baguette
  magique) découpés en tranches pour ne pas figer l'interface ; aperçu
  réduit pour les filtres, calcul complet à la validation.
- **Rien d'affiché sans implémentation** : chaque outil reste désactivé
  (« Prévu ») tant qu'il n'est pas livré et testé.

## Phases

| Phase | Contenu | Livrables vérifiables |
|---|---|---|
| **1 — Audit** | Ce document | Fait |
| **2 — Moteur central** (**livrée**) | Modèle de calques v4 : pixels (tuiles), remplissage, dégradé, réglage, groupe ; propriétés communes (mode de fusion, fond, verrous fins, masque, écrêtage, effets) ; format `.zdesign` v4 + migration ; historique par références + budget mémoire ; compositeur (groupes, modes, réglages) partagé écran / export ; stockage web IndexedDB | Tests du moteur, d'enregistrement et de migration ; rendu comparé pixel à pixel écran / export |
| **3 — Déplacement, sélections, formes, transformations** | Sélections (rectangle, ellipse, ligne, colonne, lasso, polygonal) avec ajout / soustraction / intersection, contour progressif, dilater, contracter, inverser, tout / rien, resélectionner ; fourmis animées ; formes tracées au doigt (rectangle, arrondi, ellipse, polygone, ligne, forme personnalisée) avec fond et contour ; transformation libre, recadrage, taille de l'image et de la zone de travail, rotation ; clic-zoom | Tests A et G |
| **4 — Pixels et couleur** | Calque de pixels ; pinceau, crayon, gomme (taille, dureté, opacité, flux, pression si disponible) ; pipette, échantillonneur ; pot de peinture, baguette magique, sélection rapide, gomme magique ; dégradés (linéaire, radial, angulaire, réfléchi, losange) avec éditeur, points de couleur, opacité, bibliothèque et préréglages ; Remplir, Contour, Couper / Copier / Coller ; nuancier complet | Tests B et C |
| **5 — Texte et vecteurs** | Texte placé au doigt, édition sur la toile, polices libres embarquées (une sélection OFL), taille, graisse, italique, souligné, alignement, interlignage, approche, texte vertical, Caractère, Paragraphe ; Plume, plume libre, courbure, sélection de tracé et directe, panneau Tracés (créer, modifier, enregistrer, supprimer, convertir en sélection) | Test D |
| **6 — Réglages, masques, fusion, filtres** | Calques de réglage non destructifs (luminosité/contraste, niveaux, courbes, exposition, vibrance, teinte/saturation, balance des couleurs, noir et blanc) ; masques de fusion et d'écrêtage ; modes de fusion ; effets (contour, ombre portée, ombre interne, lueur) ; filtres avec aperçu (flou gaussien, directionnel, radial, netteté, bruit, réduction du bruit, distorsion, effets de couleur) respectant la transparence ; outils flou, netteté, doigt, densité −/+, éponge ; panneau Couches | Tests E et F |
| **7 — Menus complets** | Chaque commande des 10 menus active ; Aide : documentation, guide des outils, tutoriels, diagnostic technique ; Paramètres du document ; Bibliothèques (locales : couleurs, dégradés, styles) | Matrice de tests de tous les menus |
| **8 — Enregistrement et export** | `.zdesign` avec tous les nouveaux types ; export avec composition complète ; récupération des calques de pixels | Tests H et I |
| **9 — Optimisation, appareils** | Grandes images (tuiles, mémoire), performances des gestes, interactions souris / clavier / tactile ; essais sur Android réel ; compilation iOS (Mac requis) | Test J ; mesures de performance |

## Ce qui restera bloqué ou limité

| Élément | Raison | Possibilité |
|---|---|---|
| Sélection de sujet | Demande un modèle de segmentation | Module natif : ML Kit (Android), Vision (iOS 17+) ; à faire et tester sur appareils |
| Lasso magnétique | Détection de contours en temps réel | Faisable (« ciseaux intelligents ») après la phase 4, qualité à valider |
| Correcteurs, pinceau mélangeur | Algorithmes de remplissage par motifs | Faisable en version simplifiée, qualité inférieure aux logiciels de bureau |
| CMJN, 16/32 bits | Surfaces Skia RGBA 8 bits | Non proposés (affichés désactivés avec la raison) |
| Polices du système | Non accessibles de façon portable | Polices libres embarquées |
| Tests sur appareils réels | Aucun appareil ici | Vos essais (Android), un Mac (iOS) |

## Avancement

- **Phase 2 livrée** (voir CHANGELOG) : modèle v4, compositeur, nouveaux types de
  calques, panneau Calques et Propriétés, stockage web IndexedDB. Reste dans le
  moteur pour les phases suivantes : écriture de pixels (pinceaux, fusion,
  aplatissement : phase 4), masques et effets (phase 6), sélection de pixels
  (phase 3).

## Ordre recommandé

Commencer par la **phase 2**. Sans un historique par références et un
compositeur par couches, les pinceaux, les réglages et les modes de fusion
satureraient la mémoire ou ne pourraient pas s'afficher correctement. Chaque
phase est livrée et testée séparément, avec son rapport.

## Avancement — phase 3 (terminée)

Fait et testé : sélections (rectangle, ellipse, ligne, colonne, lasso, lasso
polygonal) avec modes ajouter / soustraire / intersection, fourmis animées,
menu Sélection (tout, rien, resélectionner, intervertir, dilater, contracter)
et raccourcis ; formes tracées au doigt (8 types, fond, contour, coins,
côtés) ; recadrage ; taille de l'image ; taille de la zone de travail (9
ancrages) ; rotation de l'image ; symétries de l'image et du calque ;
clic-zoom. Vérifié par tests unitaires (vrai moteur Skia pour les contours),
tests d'interface et gestes de souris réels dans le navigateur
(`e2e/parcours-phase3.js`).

Reste, avec sa phase : contour progressif, plage de couleurs, mémoriser la
sélection, lasso magnétique, baguette magique, sélection rapide (phase 4,
lecture des pixels) ; transformation libre d'une sélection de pixels et
torsion / perspective (phase 5) ; liaison des calques (demande la sélection
multiple, phase 7) ; calques de pixels redimensionnés étirés sans
ré-échantillonnage (phase 4). Entrée / Échap pour le recadrage et le lasso
polygonal : clavier du navigateur ; sur Android, boutons de la barre
d'options.

## Avancement — phase 4 (terminée)

Fait et testé : moteur de pixels par tuiles ; pinceau, crayon, gomme, gomme
magique, pot de peinture, dégradé, pipette, baguette magique, sélection
rapide, lasso magnétique ; contour progressif, plage de couleurs, mémoriser
/ récupérer la sélection ; couper, copier, copier avec fusion, coller,
effacer, remplir, contour ; pixelliser, fusionner vers le bas, fusionner
les calques visibles, aplatir ; verrou des pixels transparents. Vérifié par
tests au pixel près (vrai Skia) et par `e2e/parcours-phase4.js` (gestes
réels, couleurs lues à l'écran, rechargement).

Limites connues : le lasso magnétique accroche chaque point au bord le plus
marqué dans un rayon (pas de « fil » calculé en continu) ; la sélection
rapide réunit les zones de couleur proche sous le tracé ; l'analyse des
couleurs se fait à 4 Mpx au plus (au-delà, à échelle réduite).

## Avancement — phase 5 (terminée)

Fait et testé : texte posé au doigt (horizontal, vertical), 4 polices,
italique, souligné, interlignage, approche ; convertir en forme ; masque de
texte ; plume, plume libre, plume de courbure, sélection de tracé, sélection
directe ; masque vectoriel ; sélection depuis le calque ; inclinaison,
perspective, torsion. Vérifié par tests (vrai Skia) et `e2e/parcours-phase5.js`.

Limites connues : texte → forme sur le web par tracé des pixels (4 ×) ;
approche non reprise dans la conversion sur Android et iOS ; ajout et
suppression de points sur un tracé existant, et poignées éditables une à
une : non (déplacement de points seulement) ; transformation de déformation
par valeurs (pas encore de poignées de coin sur la toile).

## Avancement — phase 6 (terminée)

Fait et testé : 16 réglages appliqués aux pixels, 4 calques de réglage
ajoutés (9 au total), 8 filtres, 4 styles de calque, masque d'écrêtage,
masque de fusion (création, peinture, désactivation, suppression), 12 outils
de retouche et la gomme d'arrière-plan. Vérifié au pixel près (vrai Skia) et
par `e2e/parcours-phase6.js`.

Approximations assumées : correcteur localisé (diffusion des voisins, pas
de remplissage d'après le contenu), correcteur (luminosité de la source sur
la couleur de la destination), doigt (décalage dans le sens du geste).
Restent prévus : filtres dynamiques (phase 9), mode Masque de la barre
d'outils, échantillonneur de couleurs et pinceau historique (phase 7).

## Avancement — phase 7 (terminée)

Fait et testé : panneaux Réglages, Couches, Tracés, Caractère, Paragraphe ;
calques liés ; filtres du panneau Calques ; Tranche ; Échantillonneur de
couleurs ; Pinceau historique ; mode Masque ; recherche ; guide des outils ;
personnalisation de la barre d'outils ; paramètres prédéfinis d'outils.
Tous les outils de la barre sont disponibles sauf la Sélection de sujet
(bloquée : modèle de segmentation embarqué nécessaire).

## Avancement — phase 8 (terminée)

Exports PDF, tranches (ZIP), calques en fichiers (ZIP), sélection (PNG),
en plus des exports PNG / JPEG / WebP et de l'archive `.zdesign`. Vérifiés
dans le navigateur (téléchargements réels) et relus par pypdf, pdfinfo,
zipfile et Pillow (`e2e/verifier-phase8.py`).

## Avancement — phase 9 (terminée) et bilan de la mission

Optimisations mesurées (flou natif, moins de relectures de tuiles), flou
dynamique non destructif, étiquettes de couleur, parcours téléphone des
nouveaux outils.

Bilan : tous les outils de la barre sont disponibles, sauf la Sélection de
sujet (bloquée). Restent non faits : objets dynamiques, sélection
automatique du groupe (outil Déplacement), essais sur appareils réels.
Limites connues : voir les sections « Avancement » des phases 3 à 8.
