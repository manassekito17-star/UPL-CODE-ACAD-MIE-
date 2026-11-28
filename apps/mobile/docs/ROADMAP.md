# Feuille de route de la version 0.1

Chaque phase se termine par un rapport et attend une validation avant la suivante.

| Phase | Contenu | État |
|---|---|---|
| 1 | Initialisation : projet Expo SDK 58, TypeScript strict, dépendances, architecture, navigation, thème sombre, outillage de tests | Livrée et validée |
| 2 | Interface : accueil complet, formulaire de création de document (dimensions, orientation, fond, limites mémoire), espace de travail (barres, panneaux repliables) | Livrée et validée |
| 3 | Moteur graphique : modèle de document, canvas Skia, coordonnées document/écran, zoom, déplacement, ajustement | Livrée et validée |
| 4 | Calques : ajout, suppression confirmée, sélection, renommage, duplication, visibilité, opacité, ordre, déplacement | Livrée et validée (premier type de calque : rectangle) |
| 5 | Import d'images (galerie, permissions, original préservé), outil texte éditable, formes (rectangle, cercle, ligne), transformations tactiles | Livrée et validée |
| 6 | Historique Undo/Redo par commandes réversibles (module M2) | Livrée et validée |
| 7 | Sauvegarde : format de projet versionné, SQLite + fichiers, sauvegarde automatique, récupération après interruption, liste des projets récents (module M3) | Livrée et validée |
| 8 | Export PNG fidèle (dimensions, transparence, visibilité, ordre, transformations) (module M4) | **Livrée, en attente de validation** |
| 9 | Tests, mesures de performance sur plusieurs appareils, optimisation, durcissement des permissions | À faire |

## Plan « Studio Pro » (modules M1 à M19)

Détail, maquettes et risques : [PRO_STUDIO_PLAN.md](PRO_STUDIO_PLAN.md). Les
phases 6 à 9 ci-dessus correspondent aux modules M2 (historique), M3
(sauvegarde, onglets), M4 (export) et M19 (qualité).

| Module | Contenu | État |
|---|---|---|
| M1 | Espace studio tablette / grand écran : menus, barre d'options, 20 familles d'outils, règles, onglet, dock (Couleur, Nuancier, Propriétés, Réglages, Calques, Couches, Tracés), colonne d'icônes (Historique, Navigateur, Caractère, Paragraphe), barre d'état | Parties 1 et 2 livrées et validées |
| M1 (suite) | Espaces de travail enregistrés (livrés au lot E), guide des outils | Guide des outils à faire |
| M2 | Historique : Annuler, Rétablir, panneau Historique | Livré et validé |
| M3 | Enregistrement des projets, onglets, Enregistrer sous, Dupliquer | Livré et validé |
| M4 | Export PNG et JPEG, partage, dossier, miniatures des projets | Livré |
| Bureau A | Accueil professionnel, fenêtre Nouveau document (voir PS_EXPERIENCE_PLAN.md) | Livré et validé |
| Bureau B | Enregistrer / Enregistrer sous / copie, fichier `.zdesign`, Ouvrir, fermeture avec confirmation, récupération, sauvegarde automatique réglable | Livré et validé |
| Bureau C | Exporter sous : PNG, JPEG, WebP, aperçu, taille, résolution écrite, taille du fichier, emplacement | Livré et validé |
| Bureau D | Raccourcis clavier (web, Android ; iOS à faire sur Mac), aide, raccourcis dans les menus | Livré et validé |
| Bureau E | Téléphone (menus en tiroir, panneaux en feuilles), grille, repères, magnétisme, panneaux réarrangeables, espaces de travail | **Livré, en attente de validation** |
| Bureau F | Validation finale des 6 parcours (VALIDATION.md) | **Livré, en attente de validation** |
| M5 à M19 | Voir le plan | À faire |
