# Audit du moteur d'outils — plan d'ingénierie

Constat de départ : des outils affichaient leurs réglages mais ne modifiaient
pas l'image. Exemple signalé : la gomme magique ne supprimait aucun pixel.

## 1. Causes exactes

Ces causes ont été reproduites dans le navigateur avant correction : couleur
#808078 au point touché, avant et après la gomme magique.

| # | Cause | Effet visible |
|---|---|---|
| 1 | Les outils de pixels ne travaillaient que sur un calque de type `pixel` (`paintTarget` refusait le reste). Une photo importée est un calque `image`. | Gomme, gomme magique, gomme d'arrière-plan et retouche sur une photo : un simple message, aucun pixel modifié. |
| 2 | L'arrière-plan d'un document (blanc, noir, couleur) n'est pas un calque mais une propriété du document. | Rien à gommer sur un document neuf ; la rangée « Arrière-plan » du panneau Calques ne se choisissait pas. |
| 3 | Trouvée pendant les tests navigateur, après la correction 1. Après conversion d'un calque, ses nouvelles tuiles n'étaient visibles que dans le contexte de pixels (`ctx.images`). La lecture des pixels passait par les ressources de rendu figées avant le geste. | Calque converti lu comme vide : « aucun pixel à effacer ». Le test Jest ne le voyait pas, car les deux tables d'images y étaient le même objet. Il les sépare désormais et échoue sans la correction (5 tests). |
| 4 | Gomme magique codée comme « sélection de couleur + effacement » sans réglages propres. | Pas de lissage, pas d'opacité ; aucune alerte sur un effacement massif. |

### Retour utilisateur (vidéo sur iPhone) : « ça ne réagit pas sur l'image »

| # | Cause | Effet visible |
|---|---|---|
| 5 | Sans calque sélectionné (titre « Arrière-plan »), la gomme prenait l'arrière-plan blanc **sous** la photo. Elle choisissait son calque d'après le premier point du geste, et le geste commençait sur le fond blanc à côté de la photo. | La photo restait intacte. Seuls des traits sombres apparaissaient à côté d'elle, là où le fond était gommé. |
| 6 | Sur téléphone, en espace studio, les messages des outils ne s'affichaient que dans le panneau Calques, replié. | Aucune explication à l'écran. |

Corrections :
- Les gommes et la retouche agissent sur le calque **visible le plus haut que traverse le geste** (`editableLayerAt`, `topLayerAlong`). Le calque visé devient le calque actif, et un message le dit.
- Un bandeau de message s'affiche sur la toile du téléphone (`ToolNotice`).
- Parcours `e2e/parcours-telephone-gomme.js` (iPhone 13, tactile) : il rejoue la vidéo et échouait avant la correction.

## 2. Moteur commun

Fichiers : `engine/pixels/operations.ts` et `features/pixels/pixelTools.ts`.

- **`resolvePixelTarget(doc, id, ressources, ctx, nouvelId)`** : un seul point
  d'entrée pour tous les outils et toutes les commandes de pixels.
  - Calque de pixels : utilisé tel quel.
  - Calque image : pixellisé, en gardant son nom et sa place. Un message le signale.
  - Aucun calque actif et fond non transparent : l'arrière-plan devient le calque
    « Arrière-plan », au même rendu.
  - Texte, forme, réglage, groupe : refus avec une explication (« Pixellisez… »).
- **`seeing(ressources, ctx)`** : les lectures de pixels voient aussi les
  tuiles produites dans la même opération (cause 3). Elle sert à la gomme
  magique, au pot de peinture, à la gomme d'arrière-plan et à la retouche.
- **`magicErase`** : couleur sous le doigt, tolérance, contigu ou non, tous
  les calques, lissage, opacité, limité à la sélection active. Il renvoie la
  part effacée : 0 donne un message, 85 % ou plus une alerte avec Annuler.
- **Pinceau par empreintes** : flux, espacement, lissage du tracé, pointe
  ronde ou carrée, dureté et pression du stylet (`stylusData.pressure`).
  L'opacité plafonne le trait entier.
- **Dégradés de l'outil** : cinq types (linéaire, radial, angulaire, réfléchi,
  losange), opacité, inversion, vers transparent.
- Annuler et rétablir : chaque geste reste une seule étape d'historique,
  conversion comprise.

## 3. Interface

- **Sélecteur de couleur** (`features/color/ColorPickerDialog.tsx`). Il s'ouvre
  depuis le carré de premier plan, celui d'arrière-plan, les pastilles de la
  barre d'options et les couleurs du panneau Propriétés.
  - Contenu : champ saturation-luminosité, teinte, barres de saturation et de
    luminosité, HEX, R V B, T S L, couleur actuelle et nouvelle, couleurs
    récentes (gardées), palette active, ajout à la palette, Valider, Annuler.
  - La couleur d'un objet (remplissage, contour, texte) se règle par sa
    propre pastille. Changer le premier plan ne la touche pas.
- **Barre contextuelle**. Selon l'outil :
  - pinceau ou gomme : flux, pointe, espacement, lissage ;
  - gomme magique ou pot : tolérance, contigu, tous les calques, lissage, opacité ;
  - dégradé : cinq types, inverser, vers transparent, opacité ;
  - déplacement : proportions, opacité, symétries ; pour une forme, remplissage, contour, épaisseur et angles ;
  - texte : style, interlignage, approche, angle, « Modifier le texte… ».
- **Gestes** : double-toucher sur un texte avec l'outil Déplacement pour le modifier.
- **Calques** : la rangée « Arrière-plan » se choisit pour gommer ou peindre le fond.
- **Menus** : Image › Réglages et Filtre sont actifs sur une image ou sur un
  fond non transparent (conversion automatique), inactifs sur une forme ou un texte.

## 4. Tests réels

| Domaine | Test | Résultat |
|---|---|---|
| Moteur (vrai Skia, Jest) | `tests/integration/tools-engine.test.ts` : 12 tests (image importée, arrière-plan, refus texte et forme, gomme magique fond blanc, tolérance, contigu, opacité, fond déjà transparent, annuler/rétablir, export PNG relu, pinceau flux, espacement, pression, dureté, gomme avec flux, cinq dégradés) | réussis |
| Interface (Jest) | sélecteur : ouverture, Annuler, HEX → RVB, Valider, récentes, arrière-plan distinct ; couleur d'objet sans toucher au premier plan, annulable | réussis |
| Navigateur | `e2e/parcours-outils-moteur.js`, tablette 1180 × 820. Photo importée (`e2e/cible-gomme.png`) : blanc effacé (alpha 0 dans le PNG exporté), objets intacts (alpha 255) ; annuler (tout à 255) et rétablir ; contigu (un carré) ou non (deux carrés) ; tolérance 40 (rouge foncé aussi). Fond blanc d'un document : rangée Arrière-plan choisie, fond effacé, trait bleu intact. Sélecteur : #12AB34 → R 18 V 171 B 52, le pinceau peint #12AB34. Texte : création, barre, double-toucher. Cinq dégradés mesurés à l'écran. | réussis, aucune erreur de console |
| Ensemble | 490 tests Jest ; parcours phases 3 à 8, lot 1, palettes, téléphone, téléphone-outils, tablette rejoués | réussis |

## 5. Limites connues, non masquées

- **Gomme pendant le geste** : l'aperçu en direct est un trait gris
  translucide. L'effacement réel apparaît au lever du doigt.
- **Pression du stylet** : lue et appliquée par le moteur (testé), mais non
  essayée sur un vrai stylet. Ce n'est pas possible depuis le navigateur sans tablette.
- **Version web de Skia** : le losange passe par un shader compilé. S'il
  manquait, il retomberait sur un dégradé linéaire. Le parcours navigateur
  mesure un losange correct (symétrique : 127 et 130 à égale distance).
- **Vignette du calque** : tous les calques de pixels, y compris une image
  convertie, ont une icône générique (damier) dans le panneau Calques, et
  non un aperçu de leur contenu. C'était déjà le cas avant ce lot.
