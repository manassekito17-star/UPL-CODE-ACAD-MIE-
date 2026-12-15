# Journal des versions

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/),
versions selon [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Application Android (APK)

- Nouveau projet `android-twa/` : application Android de 4 Mo qui ouvre le site en plein écran, sans barre du navigateur (Trusted Web Activity). Paquet `app.zenora.design`, icône de l'oiseau, écran de démarrage, liens du site ouverts dans l'application.
- APK signé publié à `/telecharger/zenora-design.apk`, avec un bouton sur la page `/installer/` visible sur Android. Fichier `/.well-known/assetlinks.json` (empreinte de la clé de signature) pour le plein écran.

### Installation comme une vraie application

- Bouton **« Installer l’application »** sur la page d’accueil des liens et dans Paramètres › Application. Quand le navigateur le permet (Chrome, Edge, Samsung Internet), il ouvre directement sa fenêtre d’installation ; sinon (iPhone, navigateur intégré de WhatsApp ou Facebook…), il ouvre la page de consignes `/installer/`. Une fois l’application installée, Paramètres l’indique.
- Manifeste : captures d’écran téléphone et ordinateur (fenêtre d’installation complète sur Android et ordinateur), `prefer_related_applications: false`, raccourci « Nouveau document », description à jour.
- Page `/installer/` : mentionne l’inscription demandée à la première ouverture (elle disait « aucune inscription »), conseille « Installer » plutôt que « Créer un raccourci » sur Android, et explique comment sortir du navigateur intégré de WhatsApp ou Facebook.
- Service worker v22. Test e2e `parcours-installation.js` (installabilité vérifiée par Chrome, bouton, fenêtre simulée, iPhone).

### Logo « Envol »

- Le logo devient l'oiseau « Envol » choisi parmi trois propositions originales (généré avec Recraft via ElevenLabs, sans image de banque d'images), à la place de l'oiseau fourni précédemment. Même emplacements : composant `Logo`, icône de l'application, icônes Android, écran de démarrage, onglet du navigateur, icônes d'installation.
- Service worker v21.

### Nouveau logo : l'oiseau multicolore

- Le logo de ZENORA DESIGN devient l'oiseau multicolore fourni, détouré sur fond transparent (`assets/brand/oiseau.png`). Il remplace les trois plaques dessinées dans le composant `Logo` (page d'accueil des liens, inscription, accueil de l'application, administration).
- Icônes refaites à partir du même oiseau sur le fond sombre de l'application : icône de l'application, icône adaptative Android (premier plan, fond, version monochrome), écran de démarrage, icône de l'onglet du navigateur, icônes d'installation sur l'écran d'accueil (192, 512, « maskable », Apple).
- Service worker v20 pour que les téléphones récupèrent les nouvelles icônes.

### Inscriptions et administration hébergées sur Vercel

- Le projet Supabase utilisé jusqu'ici a été mis en pause (limite de 2 projets gratuits), ce qui bloquait l'inscription (« Connexion au serveur impossible »). L'inscription et la page d'administration ne dépendent plus de Supabase.
- Nouvelles fonctions serveur Vercel (`api/`) : `POST /api/inscription` (validation côté serveur, limite de fréquence par adresse), `GET /api/admin/etat`, `POST /api/admin/configuration` (création unique du compte administrateur avec le code `ADMIN_SETUP_CODE`), `POST /api/admin/connexion` (mot de passe haché avec scrypt, session signée de 12 h), `GET /api/admin/inscrits`.
- Données dans un stockage Vercel Blob **privé** (`zenora-inscriptions`), lisible seulement par le serveur. Un appareil qui corrige son profil ne crée pas de doublon.
- Page `/admin` : à la première visite, formulaire « Créer le compte administrateur » (code, e-mail, mot de passe, confirmation) ; ensuite, connexion par e-mail et mot de passe. Session expirée → retour à la connexion.
- `@supabase/supabase-js` retiré (plus utilisé). Les inscriptions déjà faites dans l'ancien projet Supabase restent dans ce projet en pause.
- Page admin : bouton « Supprimer » sur chaque inscrit (avec confirmation), pour retirer les essais ou les doublons.
- Service worker v19 : les appels `/api/` ne passent jamais par le cache.

### Page d'accueil des liens et inscription obligatoire

- Toute personne qui ouvre un lien de ZENORA DESIGN, quelle que soit l'adresse, arrive sur une page d'accueil. Celle-ci explique à quoi sert le lien, présente les outils réels et les étapes, et montre un diaporama de photos de personnes qui retouchent sur téléphone (illustrations générées par IA, signalées en bas de page). Elle s'affiche avant le chargement du moteur graphique, donc vite.
- **Inscription obligatoire** avant l'éditeur : nom, prénom, poste, province (liste des 26 provinces de la RDC) et numéro de téléphone (normalisé au format +243), avec une case de consentement. Les erreurs sont indiquées champ par champ. Si le serveur est injoignable, un message clair s'affiche et l'on reste sur le formulaire. Après l'inscription, l'application s'ouvre à l'adresse du lien reçu ; à la visite suivante, on entre directement.
- Données : table Supabase `zenora_profils`. Chaque personne ne peut lire et modifier que son propre profil (règles RLS). Les inscriptions ZENORA ne créent pas de compte dans l'académie : le déclencheur `handle_new_user` les ignore (métadonnée `app = 'zenora'`). Les photos et les projets ne sont toujours pas envoyés.
- **Paramètres** : panneau Compte (nom, poste, province, téléphone) et bouton « Se déconnecter de cet appareil ». Le texte de confidentialité est mis à jour : il disait qu'aucun compte n'était nécessaire.
- **Connexion Google** : pas encore proposée. L'adresse du site doit d'abord être autorisée dans Supabase (Authentication › URL Configuration).
- **Aperçu des liens** (WhatsApp, Facebook, SMS) : titre, description et image.
- **Anciens téléphones** : des compléments (polyfills) sont chargés avant l'application : `findLast`, `findLastIndex`, `at`, `Object.hasOwn`, `requestIdleCallback`, `structuredClone`. Si le navigateur ne peut pas faire tourner l'éditeur (pas de WebAssembly ni de WebGL, code non compris, fichier non téléchargé, démarrage bloqué), un message en français explique quoi faire au lieu d'une page vide. Il conseille notamment d'ouvrir le lien hors du navigateur intégré de WhatsApp ou Facebook.
- Tests :
  - Jest : `tests/unit/access-profile.test.ts` et `tests/integration/access.test.tsx`.
  - Nouveau parcours `e2e/parcours-acces.js`, sous Chromium et WebKit, contre le vrai serveur ; les comptes de test sont supprimés ensuite.
  - Les parcours de l'éditeur enregistrent un profil de test avant le chargement (`e2e/acces-test.js`).

### Menus complétés (voir docs/AUDIT_MENUS.md)

- **Filtre** : cinq nouveaux filtres réels (Flou radial, Tourbillon, Ondulation, Sphérisation, Sépia), menu classé par rubriques, et case **Aperçu** dans les boîtes de filtres et de réglages. L'effet est calculé sur la toile ; Annuler le retire de l'historique.
- **Sélection** : Lisser… et Bordure…
- **Édition** : Coller sur place, et rotation du calque (180°, 90° horaire, 90° antihoraire).
- **Calque** : Appliquer le masque (les pixels masqués deviennent transparents).
- **Texte** : Barré et Justifier, enregistrés dans le projet.
- **Affichage** : Ajuster à la largeur, Ajuster à la hauteur.
- **Fenêtre** : liste des documents ouverts.
- **Aide** : Guide de démarrage, et Signaler un problème… (informations à copier ; rien n'est envoyé).
- Défaut corrigé avant publication : les filtres de distorsion rendaient les bords partiellement transparents.
- Tests : 512 Jest, dont `tests/integration/menus-engine.test.ts` (17 tests sur le vrai moteur Skia). Nouveau parcours navigateur `e2e/parcours-menus.js` : les 15 étapes du scénario obligatoire, plus 4 cas d'erreur.

### Boutons Annuler et Rétablir sur la toile

- Espace studio (téléphone, tablette, ordinateur) : deux boutons ↶ Annuler et ↷ Rétablir en bas à gauche de la toile, à portée de doigt. Ils sont grisés quand il n'y a rien à annuler ou à rétablir, et leur description indique l'action concernée (« Annuler : Gomme »). Avant, il fallait ouvrir le panneau Historique ou le menu Édition, ou utiliser Ctrl+Z.
- Tests : Jest (grisés, annulent, rétablissent) ; parcours `e2e/parcours-telephone-gomme.js` (iPhone 13, au toucher : gomme, Annuler rend la photo, Rétablir refait la gomme).

### Gommes sur téléphone : elles agissent sur la photo

- Retour utilisateur (vidéo sur iPhone) : sans calque sélectionné, un geste de gomme commencé sur le fond blanc effaçait l'arrière-plan **sous** la photo, et la photo ne bougeait pas. Les gommes (gomme, gomme magique, gomme d'arrière-plan) et la retouche agissent désormais sur le calque visible le plus haut que traverse le geste. Ce calque devient actif et un message l'annonce.
- Sur téléphone, les messages des outils s'affichent désormais en bandeau sur la toile. Avant, ils n'apparaissaient que dans le panneau Calques, replié.
- Tests : 491 Jest ; nouveau parcours `e2e/parcours-telephone-gomme.js` (iPhone 13, tactile).

### Moteur d'outils : les outils modifient vraiment l'image (voir docs/AUDIT_MOTEUR.md)

- **Cause trouvée et corrigée** : les outils de pixels n'acceptaient que les calques de pixels. Une photo importée (calque image) et l'arrière-plan du document (qui n'est pas un calque) n'étaient donc jamais modifiés : la gomme magique ne supprimait rien. Un calque converti pendant le geste était en plus lu comme vide.
- **Calque cible commun** à tous les outils et commandes de pixels : une image est pixellisée (avec un message), un arrière-plan coloré devient le calque « Arrière-plan », un texte ou une forme est refusé avec une explication. La rangée « Arrière-plan » du panneau Calques se choisit.
- **Gomme magique** réelle : tolérance, contigu, tous les calques, lissage, opacité, limitée à la sélection ; message si rien n'est effacé, alerte au-delà de 85 % du calque.
- **Pinceau et gomme** : flux, espacement, lissage du tracé, pointe ronde ou carrée, dureté, pression du stylet. **Pot de peinture** : lissage, opacité. **Dégradé** : linéaire, radial, angulaire, réfléchi, losange ; opacité, inverser, vers transparent.
- **Sélecteur de couleur professionnel**, ouvert depuis les carrés de premier plan et d'arrière-plan et depuis les pastilles de couleur. Il offre : champ saturation-luminosité, teinte, saturation, luminosité, HEX, RVB, TSL, couleur actuelle et nouvelle, couleurs récentes (gardées), palette, Valider, Annuler. La couleur d'un objet se règle séparément du premier plan.
- **Barre contextuelle** enrichie (pinceau, gomme, gomme magique, pot, dégradé, déplacement d'un objet, texte). Le double-toucher sur un texte le rouvre pour modification.
- Tests : 490 Jest, dont `tests/integration/tools-engine.test.ts` (12 tests sur le vrai moteur Skia, export PNG relu). Nouveau parcours navigateur `e2e/parcours-outils-moteur.js` ; tous les parcours précédents rejoués.

### Palettes de couleurs

- **Nuancier à palettes** : 10 palettes fournies (Essentiels, Niveaux de gris, Couleurs primaires, Pastels, Néon, Terre et nature, Tons chair, Océan, Automne, Couleurs web sûres) et **palettes personnelles** : créer (Nouvelle palette…), ajouter la couleur de premier plan (« + »), retirer une couleur (appui long), dupliquer, copier une palette fournie pour la modifier, supprimer.
- **Palette depuis l'image** : relève jusqu'à 10 couleurs dominantes du document (regroupement k-moyennes sur un échantillon de pixels).
- Palettes et palette affichée gardées sur l'appareil ; l'ancienne « Ma palette » est reprise automatiquement.
- Tests : 476 ; parcours navigateur `e2e/parcours-palettes.js` (palette fournie, palette depuis l'image, palette personnelle conservée au rechargement).

### Studio professionnel — lot 1 (voir docs/STUDIO_PRO.md)

- Audit, maquette, composants, architecture, plan par lots et risques : `docs/STUDIO_PRO.md`.
- **Six espaces de travail fournis** : Photographie, Peinture, Illustration, Typographie, Retouche, Composition graphique (Fenêtre › Espace de travail, et liste de la barre d'options) ; modifiables, réinitialisables ; noms réservés.
- **Couleur** : R, V, B et T, S, L saisissables. **Nuancier** : « Ma palette » (ajouter la couleur de premier plan, retirer par appui long, vider), gardée sur l'appareil ; les paramètres prédéfinis d'outils le sont aussi désormais.
- **Pinceau et crayon** : mode de fusion (Normal, Produit, Écran, Incrustation, Obscurcir, Éclaircir, Densité couleur ±, Lumière tamisée / crue, Différence, Teinte, Saturation, Couleur, Luminosité).
- **Sélections** : contour progressif dans la barre d'options, appliqué aux nouvelles sélections.
- **Couches alpha** (panneau Couches) : créer depuis la sélection, charger, supprimer ; enregistrées avec le projet.
- **Caractère** : crénage (métrique ou désactivé), espacement des mots.
- **Traitements lourds** (réglages, filtres) : indicateur « Traitement… » affiché avant le calcul.
- Tests : 475 ; parcours navigateur `e2e/parcours-studio-lot1.js` ; tous les parcours précédents rejoués.

### Texte : saisie au clavier du téléphone

- Outil Texte : toucher la toile pose un texte et ouvre aussitôt une fenêtre de saisie dont le champ prend le focus, ce qui fait apparaître le clavier du téléphone ; toucher un texte existant avec l'outil Texte le rouvre pour le modifier ; aussi par Texte › Modifier le texte…. Auparavant, le texte ne se modifiait que dans le panneau Propriétés.
- Tests : 471 ; parcours téléphone (390 × 844, tactile) : le champ reçoit bien le focus.

### Mission « 100 % opérationnel », phase 9 — Optimisation et appareils

- **Performances** (document de 4000 × 3000 px, Chromium de bureau, `e2e/mesures-performance.js`) : flou gaussien 9,3 s → 5,0 s (calcul natif de Skia au lieu de JavaScript) ; coup de pinceau ≈ 0,7 s ; remplir ≈ 2,7 s (l'encodage PNG des 192 tuiles domine). Les tuiles ne sont plus relues pour rien quand une retouche ne peut pas les vider.
- **Flou dynamique** (filtre non destructif, Filtre › Flou dynamique…, ou Style de calque) : appliqué au rendu, contenu intact, retirable.
- **Étiquettes de couleur des calques** (Calque › Étiquette de couleur) et filtre « Couleur » du panneau Calques.
- **Téléphone** : parcours des nouveaux outils à 390 × 844 (pinceau, réglage, boîtes de dialogue à l'écran, export PDF) : `e2e/parcours-telephone-outils.js`.
- Non fait (dit tel quel) : objets dynamiques ; sélection automatique du groupe avec l'outil Déplacement ; sélection de sujet (modèle de segmentation embarqué nécessaire) ; essais sur de vrais appareils Android et iOS (aucun appareil ni émulateur dans cet environnement).
- Tests : 470 ; tous les parcours navigateur (phases 3 à 8, tablette, téléphone) rejoués.

### Mission « 100 % opérationnel », phase 8 — Enregistrement et export

- **Fichier › Exporter en PDF** : une page à la taille d'impression (d'après la résolution du document), image JPEG ; vérifié avec pypdf et pdfinfo.
- **Exporter les tranches (ZIP)** : une image PNG par tranche ; **Exporter les calques en fichiers (ZIP)** : chaque calque visible de premier niveau seul, sur fond transparent ; **Exporter la sélection (PNG)** : transparente hors du contour.
- Enregistrement : tous les éléments ajoutés depuis la phase 3 (sélections mémorisées, contour progressif, tracés, déformations, masques vectoriels et de fusion, écrêtage, styles, liens, tranches, verrous) sont relus à l'identique ; l'archive `.zdesign` emporte aussi les tuiles des masques.
- Corrigé : sur le web, un nom de fichier accentué était enregistré sous le nom « download » ; les noms téléchargés sont désormais sans accents.
- Tests : 469 (465 avant) ; parcours navigateur `e2e/parcours-phase8.js` + `e2e/verifier-phase8.py`.

### Mission « 100 % opérationnel », phase 7 — Menus, panneaux, outils restants

- **Panneaux** jusque-là en attente, désormais actifs : Réglages (ajoute les 9 calques de réglage), Couches (charger une couche comme sélection), Tracés (liste des tracés, sélection depuis un tracé), Caractère (police, taille, gras, italique, souligné, interlignage, approche, couleur), Paragraphe (alignement, vertical).
- **Calques liés** (bouton du panneau Calques : lier au calque dessous / délier) : ils se déplacent ensemble.
- **Filtres du panneau Calques** : Nom (recherche), Effet, Mode de fusion, Attribut, Sélectionnés ; repères d'écrêtage, de lien, de style et de masque sur chaque ligne.
- **Outils** : Tranche (zones à exporter), Échantillonneur de couleurs (4 points, valeurs dans la barre d'options), Pinceau historique (source choisie dans le panneau Historique) ; **mode Masque** (Q : la sélection devient un masque rouge que l'on peint, puis redevient une sélection).
- **Recherche dans l'application** (Ctrl+F, loupe de la barre d'options) : toutes les commandes des menus et tous les outils ; **Guide des outils** (Aide) ; **Modifier la barre d'outils** (familles affichées) ; **paramètres prédéfinis d'outils** (réglages de peinture nommés, pour la session ; « Réinitialiser l'outil »).
- Reste prévu : sélection automatique du groupe (outil Déplacement), étiquettes de couleur des calques, objets dynamiques (phase 9) ; sélection de sujet (bloquée).
- Tests : 465 (461 avant) ; parcours navigateur `e2e/parcours-phase7.js` ; parcours précédents rejoués.

### Mission « 100 % opérationnel », phase 6 — Réglages, masques, styles, filtres, retouche

- **Image › Réglages** (sur le calque de pixels actif, dans la sélection, contour progressif compris) : Luminosité/Contraste, Niveaux (gamma), Courbes (3 points, courbe monotone), Exposition, Vibrance, Teinte/Saturation, Balance des couleurs, Noir et blanc, Filtre photo, Mélangeur de couches, Négatif, Postériser, Seuil, Courbe de transfert de dégradé, Désaturation, Égaliser. Les réglages sans paramètre s'appliquent tout de suite.
- **Calques de réglage** (non destructifs) ajoutés : Niveaux, Mélangeur de couches, Filtre photo, Balance des couleurs.
- **Filtre** : Flou gaussien, Flou directionnel, Accentuation, Réduction du bruit (médiane), Ajout de bruit, Mosaïque, Estampage, Contours.
- **Styles de calque** : ombre portée, lueur externe, contour, incrustation couleur (même rendu à l'écran et à l'export).
- **Masque d'écrêtage** (Ctrl+Alt+G) et **masque de fusion** (tout faire apparaître, tout masquer, faire apparaître la sélection, désactiver, peindre dans le masque : blanc fait apparaître, noir masque ; supprimer).
- **Outils de retouche** : Flou, Netteté, Doigt, Densité moins, Densité plus, Éponge, Tampon de duplication (« Définir la source »), Tampon de motif, Correcteur (détail de la source, couleur de la destination), Correcteur localisé (diffusion des pixels voisins : approximation, pas d'analyse de contenu), Remplacement de couleur, Pinceau mélangeur, Gomme d'arrière-plan.
- Corrigé : le calque de pixels créé par une action (Remplir, pinceau…) reste sélectionné.
- Limites : la version web de Skia n'a pas de filtre programmable ; Courbes, Niveaux (gamma), Seuil, etc. existent donc en réglages appliqués aux pixels, pas en calques de réglage ; le masque de fusion est attaché au document (il ne suit pas un déplacement du calque) ; filtres dynamiques non destructifs : phase 9.
- Tests : 461 (451 avant), dont 10 tests au pixel près (vrai Skia) ; parcours navigateur `e2e/parcours-phase6.js` ; parcours précédents rejoués.

### Mission « 100 % opérationnel », phase 5 — Texte et vectoriel

- **Texte** : posé au doigt (outils Texte horizontal et Texte vertical), 4 polices embarquées (Inter, Playfair Display, Roboto Mono, Pacifico — licence OFL), gras, italique, souligné, interlignage, approche, orientation verticale ; menu Texte complet ; **Convertir en forme** ; **Masque de texte** (sélection en forme de lettres).
- **Vectoriel** : Plume (toucher = point, glisser = courbe, toucher le premier point = fermer, Entrée = tracé ouvert, Échap = annuler), Plume libre (lissée), Plume de courbure ; Sélection de tracé ; **Sélection directe** (glisser un point ; la boîte suit le tracé) ; tracés fermés remplis, ouverts en contour.
- **Masque vectoriel** (Calque : sélection actuelle / supprimer) ; **Sélection depuis le calque** ; **Inclinaison, Perspective, Torsion** (Édition › Transformation, non destructives, retirables), au même rendu à l'écran et à l'export.
- Sur le web, Skia ne fournit pas le contour vectoriel des lettres : texte → forme et masque de texte y passent par un tracé des pixels du texte rendu à 4 × ; sur Android et iOS, contour vectoriel exact (pas encore vérifié sur appareil).
- Tests : 451 (441 avant) ; parcours navigateur `e2e/parcours-phase5.js` (plume, sélection directe, plume de courbure, texte au doigt, police, conversion, masque de texte, masque vectoriel, perspective, rechargement).

### Mission « 100 % opérationnel », phase 4 — Pixels et couleur

- **Moteur de pixels par tuiles** : peindre ne réécrit que les tuiles touchées (PNG immuables : fichiers sur l'appareil, intégrées au projet sur le web) ; chaque action est une étape d'historique ; les tuiles produites s'affichent tout de suite (pas de clignotement).
- **Outils** : Pinceau (taille, dureté, opacité), Crayon (trait net), Gomme, Gomme magique, Pot de peinture (tolérance, contigu, tous les calques), Dégradé (linéaire ou radial, premier plan → arrière-plan), Pipette, Baguette magique, Sélection rapide, Lasso magnétique (accroché aux bords). Peindre sur un calque qui n'est pas de pixels crée un calque de pixels au-dessus.
- **Sélections** : la peinture, le remplissage et l'effacement respectent la sélection ; **contour progressif** (Maj+F6) ; **plage de couleurs** ; **mémoriser / récupérer la sélection** (enregistrées avec le projet).
- **Édition** : Couper (Ctrl+X), Copier (Ctrl+C), Copier avec fusion (Ctrl+Maj+C), Coller (Ctrl+V, à la même place), Effacer (Suppr avec une sélection), Remplir… (Maj+F5 : premier plan, arrière-plan, noir, blanc, gris, opacité), Contour….
- **Calque** : Pixelliser, Fusionner vers le bas (Ctrl+E), Fusionner les calques visibles (Ctrl+Maj+E), Aplatir l'image ; **verrou des pixels transparents** actif.
- Corrigé : fines lignes aux jointures des tuiles à un zoom fractionnaire.
- Toujours « Prévu » : Échantillonneur de couleurs, Pinceau historique (phase 7) ; Remplacement de couleur, Pinceau mélangeur, Gomme d'arrière-plan, Flou, Netteté, Doigt, Densité, Éponge, Correcteurs, Tampons (phase 6). Raccourcis Maj+F5 / Maj+F6 et Entrée / Échap : clavier du navigateur ; sur Android, par les menus.
- Tests : 441 (429 avant), dont 12 tests au pixel près sur le vrai moteur Skia ; parcours navigateur `e2e/parcours-phase4.js` (pinceau, gomme, pipette, pot, baguette + Suppr, remplir, copier / coller, fusion, rechargement) ; parcours précédents rejoués.

### Mission « 100 % opérationnel », phase 3 — Sélections, formes, recadrage, transformations

- **Sélections** : rectangle, ellipse, ligne et colonne d'un pixel, lasso, lasso polygonal ; modes **nouvelle, ajouter, soustraire, intersection** (barre d'options) ; contour en **fourmis animées** ; chaque sélection est une étape de l'historique et est enregistrée avec le projet.
- **Menu Sélection** : Tout sélectionner (Ctrl+A), Désélectionner (Ctrl+D), Resélectionner (Ctrl+Maj+D), Intervertir (Ctrl+Maj+I), Modifier › Dilater… et Contracter….
- **Formes tracées au doigt** (un toucher pose une forme par défaut) : rectangle, rectangle arrondi, ellipse, polygone, ligne, formes personnalisées (étoile, cœur, flèche) ; **contour** (couleur, épaisseur), remplissage activable, rayon des coins, nombre de côtés — dans la barre d'options et le panneau Propriétés.
- **Recadrage** : cadre tracé sur la toile, Valider / Annuler (Entrée / Échap) ; Image › Recadrer sur la sélection.
- **Menu Image** : Taille de l'image… (Ctrl+Alt+I, pixels ou pourcentage, proportions), Taille de la zone de travail… (Ctrl+Alt+C, 9 points d'ancrage), Rotation 180° / 90° horaire / 90° antihoraire, Symétrie horizontale / verticale de la zone de travail. **Édition** : symétrie du calque. La vue se réajuste quand la taille du document change.
- **Zoom** : toucher la toile avec l'outil Zoom (avant ou arrière, au choix dans la barre d'options).
- **Espaces de travail** : la liste de la barre d'options propose les espaces enregistrés et « Nouvel espace de travail… ».
- Clavier du navigateur : Ctrl+A, Ctrl+Z dans un champ de saisie agissent sur le texte du champ ; Entrée et Échap ne sont retenus que lorsqu'un recadrage ou un lasso polygonal est en cours.
- Toujours « Prévu » (avec leur phase) : contour progressif, plage de couleurs, baguette magique, sélection rapide, lasso magnétique (phase 4) ; torsion, perspective (phase 5) ; liaison des calques (phase 7). Sélection de sujet : bloquée (modèle de segmentation).
- Tests : 429 (410 avant) ; nouveau parcours navigateur `e2e/parcours-phase3.js` (gestes de souris réels) ; parcours TEST 1 à 6 rejoués (tablette et téléphone).

### Mission « 100 % opérationnel », phase 2 — Moteur central, calques avancés

- **Modèle de calques v4** (format de projet 4, migration automatique des projets 1 à 3) : propriétés communes **mode de fusion**, **fond** (opacité du contenu), **verrous fins** (position, contenu), **groupe parent** ; nouveaux types : **calque de pixels** (tuiles de 256 × 256, fichiers immuables partagés par l'historique), **couleur unie**, **dégradé** (linéaire, radial, angulaire, réfléchi, losange ; points de couleur avec position et opacité ; angle, échelle, inversion), **réglage non destructif** (Luminosité/Contraste, Teinte/Saturation, Exposition en lumière linéaire, Noir et blanc, Négatif), **groupe** (isolé ou Transfert, replié/déplié).
- **Compositeur** commun à l'écran et à l'export : 17 modes de fusion (Normal, Obscurcir, Produit, Densité couleur +, Éclaircir, Superposition, Densité couleur −, Densité linéaire −, Incrustation, Lumière tamisée, Lumière crue, Différence, Exclusion, Teinte, Saturation, Couleur, Luminosité) + Transfert pour les groupes ; réglages appliqués à ce qui est dessous sans toucher aux pixels ; damier de transparence isolé de la composition.
- **Panneau Calques** : mode de fusion, Fond et verrous de position et de contenu actifs ; arbre des groupes ; barre du bas : couleur unie, dégradé et réglages, grouper, nouveau calque (vide, image, texte, formes), supprimer. **Propriétés** : couleur unie, dégradé (type, points, angle, échelle, inversion), paramètres de chaque réglage (bornés), groupe, pixels.
- **Menu Calque** : Nouveau calque (Ctrl+Maj+N), calques de remplissage et de réglage, Grouper (Ctrl+G), Dissocier (Ctrl+Maj+G), Mode de fusion.
- **Stockage web** : IndexedDB au lieu de localStorage (centaines de Mo au lieu de quelques Mo) ; projets d'une version précédente repris automatiquement. Vérifié avec un projet de 33 Mo enregistré puis rouvert.
- Corrigé : une grande image importée sur le web rendait le projet illisible à la réouverture (adresse d'image intégrée limitée à 10 000 caractères).
- Toujours « Prévu » (avec leur phase) : Fusionner, Aplatir, Pixelliser (phase 4), masques, écrêtage, effets (phase 6), liaison des calques (phase 3), verrou de transparence (phase 4).
- Tests : 410 (382 avant), dont 21 tests de rendu au pixel près sur le vrai moteur Skia ; parcours TEST 1 à 6 rejoués (tablette et téléphone).

### Téléphone : espace studio, comme sur ordinateur

- Sur téléphone, l'éditeur prend par défaut l'organisation d'un logiciel de bureau : barre de menus (défilante), barre d'options, barre d'outils à gauche, onglet du document, règles, et à droite une colonne d'icônes donnant accès à tous les panneaux ; chaque panneau s'ouvre en fenêtre flottante au-dessus de la toile, avec les onglets de son groupe (ex. Calques | Couches | Tracés).
- L'interface tactile précédente (tiroir de menus, panneaux en feuilles, grands boutons) reste disponible : Affichage › Interface simplifiée (téléphone) ; le choix est conservé sur l'appareil.
- Bouton retour d'Android : l'avertissement des modifications non enregistrées s'applique maintenant aussi dans l'espace studio (téléphone et tablette).
- Tests : 382 (379 avant). Parcours TEST 1 à 6 rejoués dans le navigateur : réussis.

### Nouveau nom : ZENORA DESIGN

- L'application s'appelle désormais **ZENORA DESIGN** (auparavant ZENTECH DESIGN) : nom de l'application (`expo.name`), écrans, menus, fenêtres, application web installable (manifeste, page d'installation), documentation.
- Inchangés, pour garder la compatibilité des projets déjà créés : identifiants techniques (format `zentech-design/project`, base `zentech-design.db`, extension `.zdesign`, module natif `zentech-keyboard`, slug et schéma d'URL).
- Le projet Android (`android/`, généré) reprendra le nom à la prochaine génération (`npx expo prebuild`).

### Expérience « bureau », lot F — Validation des six parcours

- Les parcours TEST 1 à 6 exécutés de bout en bout dans le navigateur, en tablette et en téléphone, avec une vraie image importée, un rechargement complet de la page, un fichier `.zdesign` relu et les fichiers PNG, JPEG et WebP vérifiés par Pillow : tous réussis. Rapport : `docs/VALIDATION.md` ; scripts rejouables dans `e2e/`.
- Corrigé : import d'image dans l'aperçu web (images intégrées en `data:`) ; images d'un `.zdesign` rouvert sur le web perdues au rechargement ; noms des images intégrées dans l'archive ; un document à fond transparent n'affiche plus de ligne « Arrière-plan » (panneau Calques, titre de l'onglet).
- Non vérifié : appareils réels Android et iOS.
- Tests : 379 (376 avant).

### Expérience « bureau », lot E — Téléphone, repères et grille, espaces de travail

- **Téléphone** : bouton « Menus » dans la barre supérieure ; tiroir à gauche avec les mêmes menus que la tablette (Fichier, Édition, Image, Calque, Texte, Sélection, Filtre, Affichage, Aide) en sections dépliables, entrées de 48 points ; les commandes propres à la tablette (Règles, mode plein écran, colonnes de panneaux) n'y figurent pas. « Fenêtre » ouvre en feuille les panneaux Calques, Propriétés, Couleur, Nuancier, Historique et Navigateur (les quatre derniers sont ceux du dock de la tablette, maintenant accessibles au téléphone).
- **Repères** (enregistrés dans le document, format de projet 3 avec migration des projets 2) : glisser depuis la règle du haut (repère horizontal) ou de gauche (vertical) ; Affichage › Nouveau repère… (orientation, position en px, contrôlée) ; déplacer à l'outil Déplacement, retirer en le relâchant hors du document ; Effacer les repères ; Verrouiller les repères. Chaque changement est une étape de l'historique (« Nouveau repère », « Déplacer le repère », « Supprimer le repère », « Effacer les repères ») et marque le document modifié.
- **Grille** : Affichage › Afficher › Grille, lignes principales et subdivisions d'un point écran quel que soit le zoom ; Paramètres de la grille… (pas en px, subdivisions), validés.
- **Magnétisme** (Affichage › Magnétisme, actif par défaut) : un calque déplacé aligne ses bords ou son centre sur les bords et le centre du document, les repères, les autres calques et, si elle est affichée, la grille, à moins de 8 points écran ; la ligne atteinte s'affiche pendant le geste. Un repère glissé est attiré par les bords, le centre et la grille.
- Raccourcis : Ctrl+' (grille), Ctrl+; (repères), Ctrl+Maj+; (magnétisme), Ctrl+Alt+; (verrouiller les repères) ; le module Android reconnaît ces touches.
- **Réarrangement des panneaux** (tablette) : le menu ≡ de chaque groupe déplace l'onglet actif vers un autre groupe, un nouveau groupe ou la colonne d'icônes, monte ou descend le groupe ; un panneau de la colonne d'icônes a le même menu pour revenir dans le dock. Pas de glisser-déposer des onglets.
- **Espaces de travail** : Fenêtre › Espace de travail › Nouvel espace de travail… (disposition des panneaux et de la barre d'outils), choisir un espace, Réinitialiser l'espace actuel (version enregistrée), Supprimer l'espace de travail… ; « Essentiels » est l'espace fourni. Disposition en cours et espaces enregistrés conservés sur l'appareil (réglages), relus au lancement.
- Menus déroulants : restent dans l'écran (alignés à gauche près du bord droit, ouverts au-dessus quand la place manque en bas) ; panneaux du menu Fenêtre triés par nom.
- Tests : 376 (342 avant).

### Expérience « bureau », lot D — Raccourcis clavier

- Raccourcis : Ctrl/Cmd+N, O, S, Maj+S, Alt+S (copie), W (fermer), Alt+Maj+W (exporter sous), Z, Maj+Z (et Y), J (dupliquer le calque), Suppr / Retour arrière (supprimer le calque, avec confirmation), 0 (ajuster), 1 (100 %), + / − (zoom), R (règles), / (aide) ; Tab et F (panneaux), D (couleurs par défaut), X (permuter) ; une lettre par famille d'outils (V, M, L, W, C, I, J, S, B, Y, E, G, R, O, P, T, A, U, H, Z) et Maj + lettre pour l'outil suivant disponible de la famille. Un outil pas encore disponible l'annonce dans un message bref, sans rien simuler.
- Une lettre seule n'agit jamais pendant une saisie de texte ; Ctrl/Cmd + touche oui.
- Menus : raccourcis affichés à droite des commandes (« Ctrl+Maj+S » ou « ⌘⇧S » selon le système) ; Aide › Raccourcis clavier (liste complète).
- Navigateur : écoute du clavier de la page. Android : module natif local `modules/zentech-keyboard` (Kotlin) qui intercepte les combinaisons déclarées au niveau de la fenêtre et les envoie au JavaScript (clavier Bluetooth, USB, Chromebook) ; compilé dans l'APK. iOS : le module existe mais ne capte encore rien (il faut un Mac et un iPad pour développer et tester la capture) ; l'aide le dit.
- Tests : 342 (332 avant).

### Expérience « bureau », lot C — Exporter sous

- Fenêtre « Exporter sous » : aperçu (même rendu que la toile, damier si la transparence est gardée), format PNG / JPEG / **WebP**, qualité (JPEG, WebP), case Transparence (PNG, WebP), couleur des zones transparentes sinon, largeur / hauteur / échelle liées (proportions conservées), résolution (par défaut celle du document), espace sRGB, aucune métadonnée personnelle.
- Taille du fichier exacte : l'image est réellement encodée pour l'estimation, et ce même fichier est celui exporté (pas de second calcul).
- Résolution écrite dans le fichier : bloc pHYs du PNG, en-tête JFIF du JPEG (le WebP n'a pas de champ standard : la fenêtre le dit).
- Après l'export : confirmation, dimensions, poids, emplacement (dossier choisi et nom du fichier, ou feuille de partage), et « Partager » du fichier enregistré.
- Parcours TEST 4 et TEST 5 exécutés : fichiers PNG, JPEG et WebP produits dans le navigateur et vérifiés par Pillow (format, dimensions, transparence, 300 ppp, couleurs).
- Tests : 332 (328 avant).

### Expérience « bureau », lot B — Parcours d'enregistrement

- Modèle des logiciels de bureau : un nouveau document est « Jamais enregistré » ; le premier Fichier › Enregistrer ouvre « Enregistrer sous » (nom, emplacement) ; ensuite Enregistrer met à jour la version enregistrée. Indicateur dans l'onglet (« * »), la barre d'état et la barre du téléphone (« Modifications non enregistrées », « Enregistré à 14:27 · Affiche.zdesign »).
- Format natif `.zdesign` : archive zip (manifeste, document au format versionné, images de travail ET originales, miniature) ; lecture stricte (fichier étranger, version plus récente, chemin d'image hostile, image manquante, archive démesurée : refusés avec un message). Bibliothèque `fflate` (MIT, JavaScript pur).
- Fichier › Nouveau, Ouvrir… (fichier `.zdesign` choisi par le sélecteur du système), Ouvrir récent, Fermer, Fermer tout, Enregistrer, Enregistrer sous… (sur cet appareil ou dans un dossier), Enregistrer une copie…, Exporter, Importer (image comme calque ou comme document), Informations du document…
- Confirmation avant fermeture si des modifications seraient perdues : Enregistrer / Ne pas enregistrer / Annuler (onglet, Fermer, Fermer tout, bouton retour du téléphone et d'Android). « Ne pas enregistrer » rétablit la version enregistrée, ou abandonne un document jamais enregistré.
- Récupération après interruption : chaque modification non enregistrée est copiée en continu (copie de récupération) ; au démarrage, les documents concernés sont rétablis et signalés sur l'accueil.
- Préférences › Enregistrement : sauvegarde automatique des projets déjà enregistrés (désactivée, 30 s, 1 min, 5 min).
- Accueil : « Ouvrir… » ouvre un fichier `.zdesign` ; projets non enregistrés signalés.
- Stockage : schéma v3 (copies de récupération, fichier associé à chaque projet) ; enregistrement et retrait de la copie de récupération dans une même transaction.
- Tests : 328 (316 avant), dont les parcours TEST 2, 3 et 6 de la demande.

### Expérience « bureau », lot A — Accueil et Nouveau document

- Audit et plan : `docs/PS_EXPERIENCE_PLAN.md`.
- Accueil refait : Nouveau projet, Ouvrir, Importer ; Accueil / Fichiers ; création rapide de formats courants ; projets récents en grille ou en liste, tri, filtre ; menu par projet (Ouvrir, Renommer, Dupliquer, Informations, Supprimer) ; fiche d'informations. Renommer un projet n'entre pas dans l'historique.
- Fenêtre Nouveau document : 8 catégories (Récent, Enregistré, Photo, Impression, Illustration, Web, Mobile, Film et vidéo), préréglages en px, cm, mm ou pouces, résolution (px/pouce ou px/cm), orientation, fond blanc / noir / transparent / couleur personnalisée, aperçu (pixels, taille d'impression, mémoire), préréglages personnels enregistrés. Seuls RVB et 8 bits/couche sont proposés : CMJN, niveaux de gris, 16 et 32 bits sont affichés désactivés (« non pris en charge par le moteur »).
- Format de projet v2 : résolution et couleur de fond ; les projets v1 sont migrés à la lecture. Base de données : schéma v2 (table des réglages), migration transactionnelle.
- Contrôles denses déplacés dans `components/workspace` (partagés par l'éditeur, l'accueil et le Nouveau document).
- Tests : 316 (301 avant).

### Module M4 — Export PNG et JPEG

- Export par le même code de dessin que la toile (`drawDocument`) sur une surface hors écran, encodé par Skia : dimensions exactes, transparence conservée en PNG, calques visibles seulement, ordre de la pile, transformations et opacité ; le damier n'est jamais exporté.
- Boîte « Exporter » (téléphone : bouton Exporter ; tablette : Fichier › Exporter sous…, icône d'export de la barre d'options) : PNG ou JPEG, taille 25 / 50 / 100 / 200 %, qualité JPEG 1–100, fond blanc ou noir des zones transparentes en JPEG (avec avertissement), taille finale en pixels. Fichier › Exportation rapide au format PNG.
- Destinations : feuille de partage du système (Photos, Fichiers, applications) et « Enregistrer dans un dossier… » (sélecteur du système). Aucune autorisation demandée ; iOS déclare seulement la phrase d'ajout à Photos.
- Garde-fous : taille au-delà des limites de l'appareil refusée avant tout calcul ; un texte sans police ou une image non décodée bloque l'export au lieu d'être omis ; échecs affichés.
- Miniatures réelles des projets dans « Projets récents », rendues par le même code 1,5 s après la dernière modification ; supprimées avec le projet, orphelines nettoyées au démarrage.
- Dépendance : `expo-sharing` (partage sortant uniquement : l'application ne reçoit aucun partage).
- Tests : 301 (289 avant), dont l'export vérifié sur de vrais fichiers PNG et JPEG décodés (CanvasKit).

### Module M3 — Enregistrement des projets

- Les projets sont enregistrés sur l'appareil (SQLite, mode WAL) et retrouvés au démarrage, triés du plus récent au plus ancien. Aucun compte, aucun envoi.
- Format de projet versionné (`zentech-design/project`, version 1), lecture stricte avec migrations ; un projet endommagé ou d'une version plus récente est signalé sur l'accueil, conservé, et supprimable sur demande.
- Sauvegarde automatique 600 ms après la dernière modification, écriture immédiate à « Enregistrer » et au passage en arrière-plan ; écritures atomiques (une interruption laisse l'ancienne version intacte) ; état affiché (« Enregistré à 18:11 », « Enregistrement… », échec en clair) dans la barre d'état et la barre supérieure.
- Images : chemins rattachés au dossier actuel au chargement (iOS change ce chemin à chaque mise à jour) ; images orphelines supprimées au démarrage ; celles d'un projet supprimé le sont si plus aucun document ni état d'historique ne les utilise.
- Espace studio : documents ouverts en onglets (passer de l'un à l'autre, fermer, « * » tant qu'une modification n'est pas écrite) ; Fichier › Enregistrer, Enregistrer sous… (copie nommée qui remplace l'onglet), Fermer, Fermer tout, Projets récents ; Image › Dupliquer… ; Historique › Nouveau document à partir de l'état.
- Écran de chargement des projets ; écran « Projets inaccessibles » avec « Réessayer » si la base ne peut pas être lue (rien n'est écrit ni effacé).
- Tests : 289 (262 avant), dont la couche SQL sur une vraie base SQLite (sql.js) et un redémarrage simulé de l'application. Dépendance de développement : `sql.js`.

### Module M2 — Historique (Annuler / Rétablir)

- Moteur (`engine/history`) : chaque action réussie devient un état nommé ; Annuler, Rétablir, aller à un état, supprimer un état et les suivants, effacer l'historique. 50 états par document ; une nouvelle action après un retour abandonne les états rétablissables. Les documents étant immuables, un état est le document lui-même : les calques inchangés sont partagés et les images ne sont jamais copiées.
- Store des documents : `mutateDocument(id, opération, libellé)` enregistre l'état ; une opération refusée ou sans effet n'en crée pas. Un document ouvert depuis une image part de l'état « Ouvrir » (rien à annuler).
- Actions nommées : Nouveau calque de forme / de texte, Importer une image, Dupliquer, Supprimer, Renommer, Afficher / Masquer, Verrouiller / Déverrouiller, Disposition des calques, Aligner, Déplacer, Transformation manuelle, Opacité du calque, Modifier le calque de texte / de forme.
- Après Annuler ou Rétablir, la sélection est retirée si son calque n'existe plus.
- Téléphone : boutons Annuler et Rétablir de la barre supérieure actifs (l'action est annoncée aux lecteurs d'écran).
- Tablette : menu Édition « Annuler : Déplacer » / « Rétablir : … » ; panneau Historique réel (états, état courant, états annulés grisés, compteur sur 50, annuler, rétablir, effacer et supprimer avec confirmation ; « Nouveau document à partir de l'état » prévu M3).
- L'historique vit en mémoire avec le document : il n'est pas enregistré (comme dans les logiciels de retouche), l'enregistrement du document arrive avec M3.
- Tests : 262 (250 avant).

### Module M1 (partie 2) — Interface fidèle aux références

- Décision de l'utilisateur (26/11/2026) : l'interface peut reproduire celle des logiciels de retouche de référence ; ni logo ni icône Adobe, nom et identité ZENTECH DESIGN conservés.
- Barre d'options : bouton Accueil, outil et menu de l'outil (réinitialiser), cases « Sélection auto : Calque » et « Afficher les options de transformation » (réelles : sans sélection auto, un tap ne change pas la sélection et un glisser déplace le calque sélectionné ; sans options de transformation, pas de poignées), à droite recherche (prévue M17), espace de travail (réinitialiser Essentiels), partage (prévu M4).
- Barre d'outils : « >> » une ou deux colonnes, « … » (prévu), couleurs de premier plan / arrière-plan avec permuter et par défaut, mode Masque (prévu M6), mode plein écran avec barre de menus (réel, aussi dans Affichage).
- Onglet du document : fermeture à gauche, « Affiche @ 38% (Texte 1, RVB/8) * ».
- Colonne d'icônes à gauche du dock : Historique, Navigateur, Caractère, Paragraphe, ouverts en fenêtre flottante. **Navigateur réel** : vignette du document (même rendu que la toile), cadre rouge de la partie visible, toucher pour centrer, zoom.
- Dock : « << / >> » réduit le dock en icônes ; menu « ≡ » par groupe (réduire, fermer l'onglet, fermer le groupe) ; toucher l'onglet actif réduit le groupe ; onglets renommés Réglages et Couches.
- Panneau Calques : « Type » avec filtres image / texte / forme cumulables et interrupteur (réels ; réglage et objet dynamique prévus), mode de fusion et « Opacité : », « Verrou : » et « Fond : » (prévu M7), liste défilante.
- Barre d'état : zoom saisissable, « Doc : 5,93M/7,81M » (estimation aplatie / avec calques), menu « › » pour afficher dimensions, nombre de calques ou outil actif.
- Moteur : `pickDragLayer`, options `autoSelect` et `showTransformControls` de la toile, `centerOn`, taille de la vue dans les valeurs partagées.
- Tests : 250 (241 avant).

### Module M1 (partie 1) — Espace studio tablette et grand écran

- Nouvel espace de travail sur tablette et grand écran (hauteur ≥ 520 dp ; le téléphone, y compris en paysage, garde son espace) : barre de menus (Fichier, Édition, Image, Calque, Texte, Sélection, Filtre, Affichage, Fenêtre, Aide), barre d'options contextuelle, barre d'outils verticale par familles, onglet du document, règles, toile, dock de panneaux à onglets, barre d'état. Palette graphite dense, identité propre (aucune icône ni marque tierce).
- Menus : actions réelles (nouveau, ouvrir une image, fermer, insérer texte / formes / image, dupliquer, supprimer avec confirmation, renommer, masquer, verrouiller, disposition, gras et alignement du texte, zoom, règles, panneaux, réinitialisation de l'espace) ; les commandes futures sont désactivées et nomment leur module.
- Outils : 51 outils en 20 familles. Disponibles : Déplacement, Main, Zoom, Texte horizontal, Rectangle, Ellipse, Ligne. Les autres ouvrent leur famille, désactivés, avec leur module.
- Barre d'options : X, Y, L, H, angle et six alignements sur le document (Déplacement) ; zoom (Main, Zoom) ; graisse, taille, alignement et couleur (Texte) ; remplissage et géométrie (Formes).
- Couleurs de premier plan et d'arrière-plan (permuter, par défaut) ; les nouvelles formes et les nouveaux textes prennent la couleur de premier plan.
- Panneau Couleur (sélecteur TSV dessiné par Skia, code hexadécimal, valeurs RVB et TSL), Nuancier, Propriétés (transformation, aspect, texte, image, document), Calques (filtre par type, opacité, tout verrouiller, visibilité, vignettes, arrière-plan verrouillé, renommage par appui long, ajout, suppression confirmée). Ajustements, Canaux, Tracés et Historique : présents, contenu annoncé pour M9, M15, M12 et M2.
- Règles horizontale et verticale en pixels du document, qui suivent le zoom et le déplacement sur le thread UI ; masquables sans recréer la toile.
- Moteur : `alignLayer` (boîte englobante du calque tourné) ; `DocumentCanvas` accepte une vue partagée et une couleur de table de travail.
- Tests : 241 au total, 195 avant le module (espace studio, catalogue d'outils, alignement, état de l'espace, règles, conversions TSV). Les tests des panneaux du téléphone les rendent désormais directement (`tests/helpers/PhonePanels.tsx`).
- Aucune nouvelle dépendance, aucune nouvelle autorisation.

### Phase 5 — Images, texte, formes, transformations

- Import d'images : galerie système (aucune autorisation demandée sur Android 13+ et iOS 14+), copie intacte de l'original dans le dossier de l'application, copie de travail JPEG ou PNG (HEIC converti) réduite si elle dépasse 4096 px ou 16,7 Mpx ; nettoyage si l'import échoue. Depuis l'accueil (nouveau document aux dimensions de la photo) ou dans l'éditeur (nouveau calque).
- Texte : vrai calque éditable (contenu, taille, couleur, alignement, gras), police Inter embarquée (rendu identique sur toutes les plateformes et à l'export), retour à la ligne dans la largeur, hauteur ajustée au contenu.
- Formes : rectangle, cercle (ellipse), ligne aux extrémités arrondies ; couleur par nuancier ou code hexadécimal.
- Transformations tactiles : poignées de coin (redimensionner, coin opposé fixe même tourné ; proportions gardées pour les images) et poignée de rotation (aimantée à 45°) ; aperçu sur le thread UI, enregistrement au relâchement.
- Barre d'outils : modes (Sélection, Vue) et insertions (Texte, Formes, Image) ; menu « Ajouter un calque ».
- Ressources de rendu (police, images décodées) fournies explicitement, partagées par l'écran et le futur export.
- Corrections trouvées pendant la phase : détection PNG/GIF par le nom de fichier, tap déclenché à la fin d'un glisser, cadre de sélection qui mordait sur le contenu, vignette de ligne invisible, chargement de Skia sur le web.
- Dépendances : `expo-image-manipulator`, `@expo-google-fonts/inter` ; `@types/node` (tests).

### Phase 4 — Calques

- Modèle de calque (`engine/layers`) : identifiant, nom, type, x, y, largeur, hauteur, rotation, opacité, visibilité, verrouillage ; l'ordre d'affichage est la position dans la pile. Premier type concret : rectangle (cercle, ligne, texte et image en phase 5).
- Opérations pures et testées : ajouter (au-dessus de la sélection), supprimer, renommer, dupliquer, masquer/afficher, verrouiller, opacité, monter/descendre, premier plan/arrière-plan, déplacer, modifier position/taille/rotation. Un identifiant inconnu lève une erreur au lieu d'agir sur un autre calque ; un calque verrouillé ne peut être ni déplacé, ni transformé, ni supprimé.
- Panneau Calques : pile (le haut en premier), sélection, actions, visibilité et verrou par calque, suppression confirmée nommant le calque (la cible est figée à l'ouverture de la boîte), renommage dans une boîte de saisie.
- Panneau Propriétés : X, Y, largeur, hauteur, rotation, opacité, validés en fin de saisie (une seule validation même si Entrée puis perte du focus).
- Canvas : chaque calque rendu par la même matrice et la même composition d'opacité que l'export (vérifié pixel par pixel) ; contenu en cache par calque ; contour de sélection deux tons.
- Outil Sélection : toucher sélectionne le calque visible le plus haut (ou désélectionne), glisser déplace un calque déverrouillé sur le thread UI ; position arrondie au pixel et enregistrée au relâchement. Deux doigts agissent toujours sur la vue.

### Phase 3 — Moteur graphique

- Canvas Skia du document (`engine/canvas/DocumentCanvas`) : rendu GPU, bordure d'un point quel que soit le zoom, damier de transparence (repère d'affichage, jamais exporté).
- Code de dessin unique (`engine/renderer`) pour l'écran (Picture mise en cache) et le rendu hors écran (base de l'export PNG), vérifié pixel par pixel avec le vrai Skia.
- Géométrie de la vue (`engine/transformations`) : conversions document ↔ écran, ajustement à l'écran (évite la barre de zoom), zoom autour d'un point fixe, bornes (¼ de l'ajustement → 32 pixels physiques par pixel), le document ne peut pas sortir de la vue.
- Gestes (Gesture Handler 3 + Reanimated 4, thread UI) : pincer pour zoomer, glisser à deux doigts, glisser à un doigt avec l'outil Vue, double tap (ajuster / 100 %). Règle d'arbitrage vue ↔ calques définie et testée (`engine/canvas/gestures.ts`).
- Commandes de zoom : dézoomer, zoomer (×√2), valeur en % (100 % = 1 pixel du document par pixel physique), ajuster à l'écran. Réajustement automatique à la rotation ou à l'ouverture des panneaux.
- Outil « Vue » disponible et actif par défaut.
- Tests : doublures Skia et Reanimated pour les tests d'interface (la doublure officielle de Reanimated 4.7 échoue avec jest-expo).

### Phase 2 — Interface

- Nom commercial : **ZENTECH DESIGN** (nom affiché, logo, paramètres, autorisation photos). Slug Expo `zentech-design`, schéma de liens `zentechdesign://`.

- Création de document : formats prédéfinis (écran de l'appareil, carré, story, Full HD, 4K, A4 300 dpi), largeur et hauteur libres, orientation (inversion automatique), fond blanc, noir ou transparent, nom, aperçu et mémoire estimée.
- Protection mémoire : 1 à 8192 px par côté, 16,7 Mpx au plus (64 Mo par calque), avertissement au-delà de 8,4 Mpx. Valeurs provisoires, à mesurer en phase 9.
- Modèle de document versionné (`engine/documents`) et store de session (Zustand).
- Accueil : projets récents (vignette, dimensions, fond, date), ouverture, suppression avec confirmation nommant le projet.
- Espace de travail : barre supérieure, zone de travail, barre d'outils, panneaux Calques et Propriétés ; colonne repliable sur grand écran, feuille sur téléphone ; projet introuvable signalé.
- Composants : icônes, bouton-icône, champ de saisie, sélecteur segmenté, puce, boîte de confirmation, panneau repliable, aperçu de fond.
- Accessibilité : nouveau rouge `dangerSolid` pour les boutons destructifs (contrastes testés).
- Ajout de `@expo/vector-icons`, `expo-font`, `expo-asset`.

### Phase 1 — Initialisation

- Projet Expo SDK 58 / React Native 0.88 / TypeScript strict dans `apps/mobile/`.
- Navigation Expo Router : accueil, nouveau projet, éditeur, paramètres, écran introuvable.
- Thème sombre (palette imposée, jetons dérivés conformes WCAG 2.2 AA), composants de base.
- Architecture modulaire (`engine`, `features`, `stores`, `services`…) et frontières contrôlées par ESLint.
- Tests Jest : thème et contrastes, classes de largeur, navigation sur les vraies routes, rendu Skia hors écran et encodage PNG.
- Documentation : architecture, dépendances, tests, compilation Android et iOS.
