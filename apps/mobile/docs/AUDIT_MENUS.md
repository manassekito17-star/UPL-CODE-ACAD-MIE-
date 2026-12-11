# Audit et complément des menus

Date : 11 décembre 2026. Portée : la barre de menus de l'espace studio (téléphone, tablette, ordinateur), qui couvre Fichier, Édition, Image, Calque, Texte, Sélection, Filtre, Affichage, Fenêtre et Aide.

## 1. Méthode

1. **Inventaire automatique.** Un script Playwright a ouvert chaque menu dans le navigateur et relevé ses 209 entrées, avec leur état (actif ou grisé) selon le contexte.
2. **Lecture du code.** Pour chaque entrée, j'ai suivi le chemin de `useMenus.ts` jusqu'à l'opération du moteur, puis vérifié que l'action passe par `mutateDocument` (historique) et par le rendu.
3. **Classement** : fonctionnelle, partielle, absente ou visuelle seulement.
4. **Priorités** : d'abord ce qui manque au scénario obligatoire, puis les commandes demandées qui manquent, puis les finitions.

### Architecture constatée (conservée)

Le « moteur de commandes » central existe déjà. Je ne l'ai donc pas reconstruit.

- **Opérations pures** du moteur (`src/engine/**`) : elles prennent un document et en rendent un nouveau. Elles se testent sans interface, avec le vrai Skia sous Jest.
- **`mutateDocument(id, op, libellé)`** : c'est le point d'entrée unique. Il applique l'opération, enregistre l'état dans l'historique (50 états) et transforme une `LayerError` en message affiché, sans perte de données.
- **`useDocumentTools`** et **`pixelCommands`** : ils vérifient le contexte (calque cible, verrou, sélection) puis appellent l'opération.
- **Menus** : chaque entrée a un `onPress` réel et un `disabled` calculé selon le contexte. Une seule entrée est marquée « prévue » et grisée avec son module : Sélection › Sujet, bloquée faute de modèle de segmentation.

Aucune entrée n'était décorative. Les manques portaient sur des commandes absentes, pas sur des commandes factices.

## 2. Manques trouvés et travail réalisé

| Onglet | Commande | État initial | Travail réalisé | État final |
|---|---|---|---|---|
| Filtre | Flou radial, Tourbillon, Ondulation, Sphérisation, Sépia | Absents | Algorithmes réels dans `engine/adjust`. Le rééchantillonnage est bilinéaire et prémultiplié, avec le bord répété (aucune transparence ajoutée). Chaque filtre a ses paramètres bornés. | Fonctionnel et testé |
| Filtre | Classement | Liste à plat | Rubriques Flou, Netteté, Bruit, Distorsion, Pixellisation, Esthétiques, Correction | Fonctionnel et testé |
| Filtre, Image › Réglages | Aperçu | Absent | Case « Aperçu » : l'effet est réellement calculé sur la toile. Annuler, ou un changement de réglage, le retire de l'historique (sans état « Rétablir » fantôme). OK garde l'aperçu sans le recalculer. | Fonctionnel et testé |
| Sélection | Lisser… | Absent | Ouverture puis fermeture morphologiques : retire les îlots, arrondit les angles. Refus expliqué si la sélection disparaîtrait. | Fonctionnel et testé |
| Sélection | Bordure… | Absent | Bande centrée sur le bord, de la largeur choisie | Fonctionnel et testé |
| Édition | Coller sur place | Absent | Colle à la position d'origine, même si une partie dépasse. Refus si la zone est entièrement hors du document. | Fonctionnel et testé |
| Édition | Rotation du calque 180°, 90° horaire, 90° antihoraire | Absent (seule l'image entière tournait) | Rotation autour du centre du calque. Refusée, avec un message, sur un groupe, un calque couvrant tout le document ou un calque verrouillé. | Fonctionnel et testé |
| Calque | Appliquer le masque | Absent | Les pixels masqués deviennent transparents et le masque est retiré, en une seule étape d'historique. Refus expliqué sans masque, avec un masque désactivé ou sur un calque autre que de pixels. | Fonctionnel et testé |
| Texte | Barré | Absent du modèle | Nouveau champ `strikethrough` (rendu Skia, enregistrement, relecture, historique) | Fonctionnel et testé |
| Texte | Justifier | Absent du modèle | Alignement `justify` (rendu Skia, enregistrement, relecture) | Fonctionnel et testé |
| Affichage | Ajuster à la largeur / à la hauteur | Absent | Calcul pur `fitToAxis`, testé, borné par les limites de zoom | Fonctionnel ; calcul testé, commande à tester davantage à l'écran |
| Fenêtre | Documents ouverts | Absent | Liste des documents ouverts : coche sur l'actif, un toucher bascule | Fonctionnel et testé |
| Aide | Guide de démarrage | Absent | Huit étapes qui citent les vrais noms de menus | Fonctionnel et testé |
| Aide | Signaler un problème… | Absent | Informations à copier : version, plateforme, fenêtre, taille du document, nombre de calques, historique, dernière action. **Rien n'est envoyé.** | Fonctionnel et testé |

## 3. Tableau final par onglet

Les statuts utilisés sont :

- **Fonctionnel et testé** : test Jest (moteur ou interface) ou parcours navigateur.
- **Fonctionnel mais à tester davantage** : implémenté, mais pas couvert par un test de bout en bout.
- **Partiellement fonctionnel**
- **Non implémenté**
- **Bloqué par une dépendance**

| Onglet | Commandes | Test | Résultat | Limites |
|---|---|---|---|---|
| Fichier | Nouveau, Ouvrir, récents, Fermer, Fermer tout, Enregistrer, Enregistrer sous, copie | Scénario étapes 1, 12, 13 et 14 ; parcours tablette | Fonctionnel et testé | — |
| Fichier | Importer une image comme calque | Étape 2 ; import d'un fichier illisible refusé (E2) | Fonctionnel et testé | — |
| Fichier | Exporter sous (PNG, JPEG, WebP), PDF, tranches, calques ZIP | Étape 15 (PNG relu pixel par pixel) ; parcours phase 8 | Fonctionnel et testé | — |
| Fichier | Ouvrir plusieurs documents | Onglets, Fenêtre › Documents ouverts | Fonctionnel et testé | Les fichiers s'ouvrent un par un, pas plusieurs à la fois depuis le sélecteur |
| Édition | Annuler, Rétablir (menu, raccourcis, boutons de la toile) | Étape 11 | Fonctionnel et testé | 50 états |
| Édition | Couper, Copier, Copier avec fusion, Coller, Coller sur place, Effacer | Jest moteur ; parcours phase 4 | Fonctionnel et testé | Presse-papiers interne à l'application, pas celui du système |
| Édition | Remplir, Contour | Étape 6 | Fonctionnel et testé | — |
| Édition | Transformation manuelle, symétries, rotations du calque, Inclinaison, Perspective, Torsion, Retirer la déformation | Étape 8 ; Jest | Fonctionnel et testé | Pas de rotation pour les groupes |
| Image | 16 réglages (avec aperçu), Taille de l'image, Taille de la zone de travail, rotations et symétries de l'image, Recadrer, Dupliquer | Jest ; parcours phase 6 | Fonctionnel et testé | — |
| Calque | Nouveaux calques (pixels, texte, formes, image, remplissage, réglage), Dupliquer, Supprimer, Renommer, Masquer, Verrouiller, ordre, Grouper, Dissocier | Étapes 3 et 10 ; Jest | Fonctionnel et testé | — |
| Calque | 16 modes de fusion, fusion vers le bas, fusion des visibles, Aplatir, Pixelliser | Jest ; parcours phase 4 | Fonctionnel et testé | — |
| Calque | Masques de fusion (ajouter, désactiver, peindre, appliquer, supprimer), écrêtage, masque vectoriel | Jest (application relue au pixel) | Fonctionnel et testé | « Appliquer » : calques de pixels seulement |
| Calque | Fusionner les calques sélectionnés | — | Non implémenté | Le panneau Calques n'a pas de sélection multiple |
| Calque | Style de calque : flou dynamique, ombre portée, lueur externe, contour, incrustation couleur | Jest ; parcours phase 6 | Fonctionnel et testé | Lueur interne et biseau : **non implémentés** |
| Texte | Modifier, polices, gras, italique, souligné, barré, alignements (dont justifié), vertical, convertir en forme, pixelliser | Étape 4 (barré visible à l'écran, coches relues) ; Jest | Fonctionnel et testé | La justification n'agit que sur les lignes coupées par la largeur du calque. Texte déformé (warp) : non implémenté. |
| Sélection | Tout, Désélectionner, Resélectionner, Intervertir, Plage de couleurs, depuis le calque, Dilater, Contracter, Lisser, Bordure, Contour progressif, Mémoriser, Récupérer | Étape 5 ; Jest (vrai Skia) | Fonctionnel et testé | — |
| Sélection | Sujet | E1 (grisée, module indiqué) | Bloqué par une dépendance | Aucun modèle de segmentation embarqué |
| Filtre | 13 filtres en 7 rubriques, avec paramètres et aperçu, limités à la sélection, annulables | Étape 7 (aperçu, Annuler, OK) ; Jest pour chaque algorithme | Fonctionnel et testé | Calcul sur le fil JavaScript (indicateur affiché pendant le calcul) |
| Affichage | Zooms, Ajuster à l'écran, 100 %, Ajuster à la largeur et à la hauteur, règles, plein écran, grille, repères, magnétisme, interface simplifiée | Jest (calcul) ; parcours studio | Fonctionnel et testé (largeur et hauteur : à tester davantage à l'écran) | — |
| Fenêtre | 11 panneaux, espaces de travail, Documents ouverts | Jest interface | Fonctionnel et testé | Menu réservé à l'espace studio |
| Aide | À propos, Raccourcis, Guide de démarrage, Guide des outils, Rechercher, Signaler un problème | Jest interface | Fonctionnel et testé | « Signaler » n'envoie rien : informations à copier |
| Couleur | Sélecteur (HEX, RVB, TSL), récentes, nuancier, palettes | Étape 9 ; parcours palettes | Partiellement fonctionnel | Pas de canal alpha dans la couleur (opacité réglée par calque ou par outil) |

## 4. Scénario obligatoire : `e2e/parcours-menus.js`

Conditions : navigateur Chromium, tablette 1180 × 820, document 300 × 200 sur fond blanc. Les couleurs sont lues à l'écran ; à l'étape 15, elles sont relues dans le PNG exporté.

| Étape | Résultat mesuré |
|---|---|
| 1. Créer un document | Fond #FFFFFF |
| 2. Importer une image | Calque « Image 1 », rouge #FF0000 à l'écran |
| 3. Plusieurs calques | Calque 1 et Image 1 |
| 4. Texte | « Menus » créé, Barré et Justifier cochés, barre visible à l'écran |
| 5. Sélectionner une zone | Désélectionner, Lisser et Bordure deviennent actifs |
| 6. Remplir la sélection | #000000 dans la zone, #FFFFFF à côté |
| 7. Filtre Sépia avec aperçu | Sous la boîte : #660000, puis #28231B avec l'aperçu. Après Annuler : #FF0000. Après OK : #645945. |
| 8. Rotation 180° du calque | Le carré foncé passe du haut (150, 30) au bas (150, 170) |
| 9. Changer la couleur | Le pinceau peint #12AB34 |
| 10. Masquer / afficher | Masqué : #645945 ; affiché : #000000 |
| 11. Annuler / Rétablir | Annulé : #FFFFFF ; rétabli : #12AB34 |
| 12. Enregistrer | « Enregistré à … » |
| 13. Fermer, recharger l'application, rouvrir | Projet rouvert depuis l'accueil |
| 14. Données conservées | Mêmes calques et mêmes couleurs aux trois points mesurés |
| 15. Exporter | PNG 300 × 200 : #000000, #12AB34, #584E3D, #FFFFEF |

Cas d'erreur :

- **E1, commande indisponible.** Sélection › Sujet est grisée.
- **E2, import illisible.** Un faux PNG est refusé avec le message « Dimensions de l'image inconnues : import impossible. ». Aucun calque n'est ajouté.
- **E3, enregistrement interrompu.** La page est rechargée 30 ms après Ctrl+S. Le projet se rouvre lisible, avec 4 calques : l'enregistrement s'était déjà terminé. Ce test ne garantit donc pas d'avoir coupé une écriture en cours. L'écriture des projets n'est pas transactionnelle de bout en bout ; je ne l'ai pas modifiée.
- **E4, document trop grand.** Pour 9000 × 9000, le bouton Créer est grisé et le message « La largeur doit être comprise entre 1 et 8 192 px. » s'affiche.

## 5. Défaut trouvé pendant les tests

Les premières versions des filtres de distorsion rendaient les bords **partiellement transparents** : alpha 246 au lieu de 255 sur une image unie. Le test Jest l'a détecté. Correction : le rééchantillonnage répète désormais le bord de l'image.

## 6. Non fait (honnêtement)

- **Bloqué par une dépendance** : sélection du sujet.
- **Non implémenté** :
  - lueur interne et biseau ;
  - fusion des calques sélectionnés (pas de sélection multiple) ;
  - texte déformé ;
  - canal alpha dans le sélecteur de couleur ;
  - envoi automatique d'un signalement (seul le texte à copier existe).
- **À tester davantage** :
  - « Ajuster à la largeur / à la hauteur » à l'écran, sur appareil réel ;
  - l'aperçu des filtres sur de grandes images : le calcul complet bloque l'écran le temps du calcul, avec l'indicateur affiché.
