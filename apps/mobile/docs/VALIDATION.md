# Validation des parcours (lot F)

Les six parcours demandés, exécutés le 28/11/2026. Un parcours n'est marqué
« réussi » que s'il a été exécuté ; ce qui n'a pas pu l'être est dit.

## Résultats

| Parcours | Tests automatisés (Jest) | Navigateur, tablette 1180 × 820 | Navigateur, téléphone 390 × 844 | Appareil Android / iPhone réel |
|---|---|---|---|---|
| TEST 1 — Nouveau projet 1920 × 1080, RVB, fond transparent, Créer | Réussi | Réussi | Réussi | Non testé |
| TEST 2 — Image, texte, forme, déplacer les calques, enregistrer | Réussi | Réussi | Réussi | Non testé |
| TEST 3 — Fermer, accueil, rouvrir, calques conservés | Réussi | Réussi (après rechargement complet, et par un fichier `.zdesign`) | Réussi (après rechargement complet) | Non testé |
| TEST 4 — Exporter sous PNG, dimensions, vérifier le fichier | Réussi | Réussi | Réussi | Non testé |
| TEST 5 — JPEG et WebP | Réussi | Réussi | Réussi | Non testé |
| TEST 6 — Fermer sans enregistrer : avertissement | Réussi | Réussi | Réussi | Non testé |

### Détail des passages dans le navigateur

- **TEST 1** : la fenêtre Nouveau document propose 1920 × 1080 px, mode
  « Couleurs RVB » ; fond Transparent ; le document créé mesure
  1920 × 1080 px, fond transparent (panneau Propriétés).
- **TEST 2** : image importée par le sélecteur de fichiers (`e2e/paysage.png`,
  400 × 300), calque de texte, rectangle ; le rectangle est déplacé à l'outil
  Déplacement (X, Y changent), puis envoyé à l'arrière-plan de la pile
  (Calque › Disposition) ; le premier Enregistrer ouvre « Enregistrer sous »,
  puis l'état devient « Enregistré à hh:mm ».
- **TEST 3** : fermer sans avertissement (rien à enregistrer), retour à
  l'accueil, **rechargement complet de la page** (équivalent d'un redémarrage),
  « Ouvrir » depuis l'accueil : mêmes calques, même ordre. Tablette en plus :
  « Enregistrer une copie… › Dans un dossier » produit un `.zdesign`
  (images `assets/image-1.png`, `image-2.png`), rouvert par « Ouvrir » avec
  les mêmes calques.
- **TEST 4 et 5** : fichiers vérifiés par `e2e/verifier-exports.py` (Pillow) :

  | Fichier | Format | Dimensions | Transparence | Résolution |
  |---|---|---|---|---|
  | tablette PNG | PNG | 960 × 540 | oui (86 % de pixels transparents) | 72 ppp |
  | tablette JPEG | JPEG | 1280 × 720 | non (format sans transparence) | 72 ppp |
  | tablette WebP | WebP | 640 × 360 | oui | non écrite (le WebP n'a pas de champ standard) |
  | téléphone PNG | PNG | 1080 × 608 | oui | 72 ppp |
  | téléphone JPEG | JPEG | 720 × 405 | non | 72 ppp |
  | téléphone WebP | WebP | 480 × 270 | oui | non écrite |

  Chaque fichier contient l'image importée (dégradé) et le rectangle noir.
- **TEST 6** : après une modification, Fermer affiche « Enregistrer les
  modifications apportées au document « … » avant de fermer ? » avec
  Annuler / Ne pas enregistrer / Enregistrer ; Annuler laisse le document
  ouvert ; Ne pas enregistrer (tablette) rouvre la version enregistrée.

## Défauts trouvés pendant la validation, et corrigés

- L'aperçu web ne savait pas importer d'image (le service de fichiers natif
  n'existe pas dans le navigateur) : import ajouté pour le web, images
  gardées en URI `data:` dans le document.
- Sur le web, les images d'un `.zdesign` rouvert recevaient des adresses
  `blob:` perdues au rechargement : elles sont maintenant durables.
- Dans un `.zdesign` écrit depuis le web, les images étaient nommées d'après
  un morceau de leurs données : elles s'appellent maintenant `image-N.png`.
- Un document créé sur fond transparent affichait une ligne « Arrière-plan »
  dans le panneau Calques et dans le titre de l'onglet : il n'en a pas.

## Ce qui n'a pas été vérifié

- **Appareils réels** (Android, iPhone, iPad) : aucun dans cet
  environnement. Le code natif est compilé pour Android (APK de débogage),
  pas pour iOS (il faut un Mac, voir BUILD_IOS.md). Les sélecteurs natifs de
  la galerie, des fichiers et des dossiers, la feuille de partage et le
  bouton retour d'Android ne sont testés qu'à travers des simulations (Jest).
- **Bouton Précédent du navigateur** : il ne déclenche pas l'avertissement
  de fermeture (le web est un aperçu de développement, pas une plateforme
  cible ; le bouton retour d'Android, lui, est couvert par les tests).
- Dans l'aperçu web, les projets sont gardés dans le stockage du navigateur
  (quelques Mo) : un projet avec de grandes photos peut ne pas y tenir ;
  l'échec est alors affiché.

## Rejouer les parcours

```sh
npx expo export --platform web --output-dir dist/e2e-web
node e2e/parcours-tablette.js  dist/e2e-web dist/e2e-out/tablette  e2e/paysage.png
node e2e/parcours-telephone.js dist/e2e-web dist/e2e-out/telephone e2e/paysage.png
python3 e2e/verifier-exports.py dist/e2e-out/tablette dist/e2e-out/telephone
```

Il faut Playwright et Chromium (`require('playwright')`), et Pillow pour la
vérification. Chaque script affiche le détail de chaque parcours et se
termine en erreur si l'un échoue. Les tests Jest : `npm test`.
