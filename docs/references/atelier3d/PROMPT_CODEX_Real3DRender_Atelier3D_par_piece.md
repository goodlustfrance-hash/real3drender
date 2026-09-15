# REAL3DRENDER — ATELIER 3D PAR PIÈCE ET CRÉATION À PARTIR DE COTES

## Mandat produit

Je veux aménager Real3DRender comme dans la capture de référence jointe : je sélectionne une pièce, je vois son intérieur, je choisis une porte, une fenêtre, un canapé ou un élément de cuisine dans un catalogue visuel, je le place et je règle ses dimensions directement. Je veux aussi créer une pièce sans importer de document, simplement avec ses cotes, puis utiliser exactement les mêmes outils.

**Deux entrées, un seul éditeur :**

1. **Mon projet déjà reconstruit en 3D → choisir une pièce → l’aménager.**
2. **Créer une pièce avec ses dimensions → l’aménager dans le même Studio.**

Le terme « après le rendu 3D » désigne ici le modèle 3D interactif obtenu après reconstruction. Si une image finale a déjà été générée, « Modifier l’aménagement » doit ramener à cette scène éditable, puis permettre de produire une nouvelle image. Il ne faut pas prétendre transformer les pixels d’un ancien PNG en objets 3D éditables.

La capture IKEA est une référence d’ergonomie : vue dégagée de la pièce, sélection claire, dimensions locales, catalogue illustré, panneau contextuel et action « Fait ». Développe cette expérience dans **Real3DRender**, avec sa marque et son moteur. Ne construis pas une iframe IKEA, ne récupère pas son code ou ses modèles propriétaires et ne présente pas une intégration partenaire inexistante.

Ce mandat complète le cahier de livraison intégré précédent. Il autorise les évolutions nécessaires du Studio, des éditeurs, du catalogue et de la création de projet pour cet atelier. Il ne relance pas le moteur d’interprétation PDF/image/DWG et n’annule aucune protection de production, de données, de droits d’accès ou de dépenses.

## 1. Reprise sans perte du travail

Dernier état rapporté : **code preview `90d3aea`, documentation `62cdfad`**, espace de travail `/tmp/real3d-integrated-review`. Ces indications sont historiques : vérifie le HEAD, les changements locaux, le processus et le chemin réellement servis sur `127.0.0.1:3002`. Conserve les travaux plus récents. Un seul agent écrit dans le worktree.

Ne reviens pas au snapshot `3e24f20`. Les fichiers de ce snapshot mentionnés plus bas servent seulement à retrouver les composants existants. Lis `docs/ETAT_REAL3DRENDER.md` et les consignes du dépôt avant de modifier.

Travaille jusqu’à une livraison intégrée sur le preview. Ne me renvoie pas une nouvelle consigne à chaque composant. Fais des commits cohérents et décide des choix techniques ordinaires. N’écrase aucun travail concurrent et ne présente pas une maquette sans persistance comme une fonctionnalité.

## 2. Réutiliser les briques existantes

Dans l’archive `3e24f20` examinée, les éléments suivants existent. Vérifie leur état actuel et réutilise-les ; leur présence n’est pas une preuve de fonctionnement dans le dernier preview.

| Domaine | Points d’entrée existants à examiner |
| --- | --- |
| Scène et sélection | `src/components/3d/Real3DScene.tsx`, `ProjectPlanScene.tsx`, `RoomSurface.tsx`, `EntityPropertiesPanel.tsx` |
| Ajout architectural | `src/components/3d/StructurePanel.tsx`, `WallMesh.tsx`, `src/lib/3d/scene-edits.ts` |
| Mobilier et manipulation | `AddFurniturePanel.tsx`, `ReplaceFurniturePanel.tsx`, `FurnitureContextToolbar.tsx`, `FurnitureGizmo.tsx`, `SceneDropTarget.tsx`, `src/lib/3d/furniture-snap.ts` |
| Bibliothèque et import | `src/components/catalog/ImportFromDevice.tsx`, `ImportedModelPreview.tsx`, `AssetLibraryBrowser.tsx`, `src/lib/catalog/catalog-model-validation.ts` |
| Modèle et éditions | `src/types/index.ts`, `src/lib/3d/types.ts`, `src/lib/3d/scene-edits.ts`, `src/lib/architecture/room-topology.ts` |
| Sauvegarde et projets | `src/components/projects/use-scene-edits-autosave.ts`, `src/lib/projects/create-project-handler.ts`, `save-edits-handler.ts`, routes projets existantes |

Le snapshot contient déjà des opérations d’ajout/suppression de murs et ouvertures, des transformations de mobilier, une barre contextuelle, des matériaux par pièce, un import d’assets et la sélection de pièce. **Complète leurs contrats et leurs parcours : ne crée pas un second magasin de données, un second viewer ou une bibliothèque parallèle.**

## 3. Entrée A — aménager chaque pièce d’un projet importé

Après import PDF, image ou DWG, affiche l’action **« Aménager une pièce »**. L’utilisateur choisit une pièce en cliquant son sol en plan/3D ou dans une liste visuelle organisée par niveau.

Dans l’atelier, montre **Projet → Niveau → Pièce**, le nom, la surface et le bouton « Toute la maison ». La sélection doit distinguer deux pièces superposées ayant les mêmes coordonnées XY mais des niveaux différents.

Le cadrage vise la pièce sélectionnée. Offre une vue de dessus cotée, une vue 3D en coupe et une vue intérieure. En coupe, rends le plafond et les murs proches de la caméra temporairement masqués ou transparents. C’est un état d’affichage : **aucun mur, toit ou objet ne doit être supprimé du modèle enregistré**. Revenir à toute la maison restaure la visibilité appropriée.

Les autres pièces restent conservées. Aménager le séjour ne déplace pas les meubles de la chambre et ne change pas le matériau de la face voisine d’un mur mitoyen. Une modification architecturale partagée doit au contraire mettre à jour toutes ses représentations concernées après une explication claire de son impact.

Si une zone n’est pas reconnue comme pièce fermée, propose « Délimiter cette zone pour l’aménager » ou la correction de limite déjà disponible. Une zone d’aménagement manuelle peut accueillir du mobilier sans inventer un mur : distingue-la d’une pièce architecturalement validée. Ne bloque pas tout l’aménagement à cause d’une réserve ailleurs dans la maison et ne masque pas les incertitudes de la zone sélectionnée.

## 4. Entrée B — créer une pièce uniquement à partir de cotes

Sur « Nouveau projet », place côte à côte **« Importer mes plans »** et **« Créer une pièce avec ses dimensions »**. Ce second parcours doit fonctionner sans fournisseur IA, sans fichier et sans pièce de démonstration préchargée.

Commence par deux formes réellement abouties : **rectangle** et **L**. Réutilise un éditeur de contour libre s’il est déjà fiable, mais ne retarde pas cette livraison pour développer un logiciel de CAO universel.

Pour le rectangle : nom, longueur intérieure, largeur intérieure, hauteur sous plafond et épaisseur de mur. Pour le L : aperçu coté avec longueurs extérieures et dimensions du décroché, calcul cohérent des côtés restants, refus des combinaisons impossibles. Pas de contour auto-intersectant ni de cote silencieusement ignorée.

Les dimensions sont **utiles intérieures, entre faces finies**, et non des distances entre axes de murs. Par exemple, une pièce saisie à 400 × 320 cm doit offrir 12,8 m² intérieurs, indépendamment de l’épaisseur choisie. La dalle suit la pièce, ses murs partent du même niveau et la hauteur est cohérente.

Affiche cm ou m, accepte la virgule décimale française et montre toujours l’unité. Respecte le contrat d’unités existant du projet ; réalise les conversions aux frontières sans multiplier deux fois une échelle. Un changement cm/m ne change pas la taille physique du modèle.

L’aperçu 2D/3D se met à jour pendant la saisie. « Créer ma pièce » génère les vrais murs, le sol et la pièce dans le **modèle architectural commun**, avec provenance utilisateur. Un plafond de présentation peut être affiché/masqué ; ne crée pas une toiture extérieure ou des fondations prétendument mesurées à partir de trois dimensions de pièce.

Une modification ultérieure d’une cote recalcule la géométrie et les dépendances. Refuse les valeurs nulles, négatives ou non finies. Si la pièce devient trop petite pour un meuble ou une ouverture, explique le conflit et propose un ajustement ; ne déplace et ne supprime rien en silence.

Les pièces créées apparaissent dans les projets normaux, se sauvegardent et se rouvrent dans le même atelier. L’utilisateur peut y revenir sans refaire l’assistant.

## 5. Un catalogue visuel unique pour tous les objets

Dans la pièce sélectionnée, propose un bouton **« Ajouter »** avec des catégories compréhensibles :

- Portes et fenêtres ;
- Canapés, fauteuils, tables et chaises ;
- Lits et rangements ;
- Cuisine : éléments bas, hauts, colonnes et électroménager ;
- Salle de bain, luminaires et décoration ;
- Mes objets / Importer un modèle 3D.

Les catégories utilisent le catalogue commun et personnel existant. Chaque carte a une vignette cohérente avec le modèle réel, un nom et ses dimensions. Une recherche et quelques filtres suffisent ; aucun rayon rempli de cartes dont « Ajouter » n’a pas d’effet.

Prévois un jeu de base utilisable de portes/fenêtres paramétriques et de mobilier générique, avec modèles autorisés ou créés pour le projet. Le test canapé doit afficher un canapé reconnaissable, pas une boîte servant de preuve finale. Identifie honnêtement un gabarit simplifié ; ne le présente pas comme un modèle produit détaillé.

**« N’importe quel objet » signifie une chaîne ouverte d’assets compatibles**, pas la promesse d’accepter tous les formats ou de reconstituer exactement un meuble depuis une photographie. Priorité au GLB autonome et aux glTF réellement pris en charge avec leurs ressources. Réutilise la validation serveur et client existante. Explique le refus d’un modèle incomplet, vide ou trop lourd et permets de reprendre sans perdre la fiche.

Avant placement : aperçu du modèle, unité, orientation et dimensions contrôlables. Les textures et la géométrie doivent être conservées à la réouverture ; aucune dépendance à une URL Blob expirée. L’ajout à la bibliothèque personnelle puis la réutilisation dans une autre pièce doivent fonctionner.

Une fiche avec seulement une photo reste une référence 2D tant qu’aucun modèle exploitable n’existe. Ne l’affiche pas comme « modèle 3D importé ». Aucune génération payante automatique de modèle.

## 6. Placement et manipulation aussi directs que dans la référence

Deux gestes équivalents : glisser une carte dans la pièce, ou cliquer « Ajouter » puis choisir son emplacement. La seconde voie est obligatoire pour le tactile, le clavier et les utilisateurs qui ne maîtrisent pas le glisser-déposer.

Pendant le placement, affiche un aperçu transparent, sa position et un retour compréhensible si l’emplacement n’est pas possible. Échap ou Annuler enlève l’aperçu sans rien enregistrer. Une confirmation ajoute une seule instance.

Après sélection, une barre courte près de l’objet permet **Déplacer — Tourner — Dupliquer — Remplacer — Supprimer**. Le panneau contextuel expose nom, modèle, dimensions, position/hauteur et finition. Montre les distances utiles aux murs proches pour l’objet sélectionné, pas des étiquettes partout.

Le placement tient compte de la forme réelle de la pièce, de son niveau, du sol et de l’emprise transformée de l’objet, pas uniquement de son point d’origine ni d’une boîte englobante de pièce. Prévois un accrochage désactivable aux murs et alignements, fondé sur des coordonnées stables et la taille de l’objet. Déplacer et orbiter la caméra ne doivent pas se déclencher ensemble.

Distingue les conflits : traverser un mur ou dépasser un plancher est un placement invalide à expliquer ; un tapis sous une table ou un objet posé sur un support n’est pas un conflit à interdire. Une bibliothèque contre un mur peut s’aligner ; un meuble haut de cuisine doit être fixé à une hauteur, pas tomber systématiquement au sol.

Rotation et taille sont numériques et manipulables à l’écran. Respecte les proportions par défaut pour les modèles importés. Un produit commercial conserve ses dimensions nominales ; une mise à l’échelle personnalisée est clairement marquée, elle ne devient pas une fausse variante officielle.

Un glisser complet représente une action Annuler, pas un historique de chaque frame. Remplacer conserve l’emplacement et l’orientation lorsque c’est possible et signale les conflits du nouvel encombrement. Les variantes et matériaux se mettent à jour visuellement et sont persistés.

## 7. Portes et fenêtres : menuiserie réelle, pas objet collé sur un mur

Le catalogue architectural est lié aux **ouvertures du modèle commun**. Choisir une porte puis un mur compatible doit produire simultanément :

1. une ouverture rattachée au bon mur et au bon niveau ;
2. le percement correspondant dans le mur ;
3. une représentation visible de la menuiserie — cadre, vantail pour la porte, cadre et vitrage pour la fenêtre.

Propose des modèles génériques configurables : porte simple, double, coulissante ; fenêtre simple, double et baie vitrée. Ne confonds pas ces assemblages avec le mobilier libre.

Pour chaque porte : largeur et hauteur d’ouverture, position sur le mur, distance au jambage/angle choisi, côté charnière, sens d’ouverture, angle du vantail et finition. Pour chaque fenêtre : largeur, hauteur, **hauteur d’allège au-dessus du sol fini**, position et finition. Explique ce que cote l’interface — baie, hors-tout du cadre ou vantail — au lieu de mélanger ces mesures.

L’aperçu peut montrer le débattement de porte et les cotes, sans les exporter dans l’image finale. Ouvrir un vantail visuellement n’agrandit pas la baie. Changer la largeur ajuste proprement le cadre et les composants paramétriques ; ne déforme pas arbitrairement toute la menuiserie comme un cube.

Déplacer une ouverture rebouche son ancienne position et perce la nouvelle dans une seule transaction. Supprimer ou remplacer un objet conserve un modèle cohérent et reste annulable. Réutilise la segmentation des murs existante et ses règles de rejet.

Bloque ou signale les cas invalides : hôte absent, mauvais étage, dépassement du mur, allège + hauteur dépassant la hauteur utile, chevauchement d’une autre ouverture. Deux espaces adjacents voient **la même ouverture du mur mitoyen**, pas deux copies superposées.

Une ouverture importée est modifiable par le même panneau. Une correction utilisateur garde sa provenance ; elle n’est pas requalifiée en mesure lue sur le plan. Les incertitudes non résolues restent explicites.

Un GLB de porte personnalisé n’est pas automatiquement une découpe valide : il doit être associé à un contrat de baie et à un mur avant de devenir une menuiserie architecturale. À défaut, l’interface explique la différence.

## 8. Cuisine réellement composable dans la pièce

Il ne suffit pas d’ajouter un gros objet « cuisine ». Permets d’assembler des éléments bas, hauts, colonnes, éléments d’angle compatibles, plan de travail et appareils représentés par des modèles disponibles.

Les éléments peuvent s’aligner entre eux et au mur choisi, avec distances visibles et hauteur de pose. Gère au minimum une composition droite et une composition en L. Les angles atypiques restent ajustables ou explicitement signalés ; n’impose pas une intersection géométriquement fausse.

Chaque module est sélectionnable et remplaçable. Une sélection multiple ou un groupement permet de déplacer une composition sans perdre les positions relatives. Les appareils à dimensions fixes ne sont pas étirés silencieusement pour remplir un vide.

Le plan de travail suit les modules concernés, avec jonctions visibles correctes et sans recouvrir une circulation. Une zone évier/plaque représentée doit être cohérente avec le meuble support ; n’ouvre pas un chantier de calcul plomberie/électricité ou de conformité d’installation.

Reprends les assets et opérations existants. Si des modules indispensables manquent, produis des composants paramétriques génériques identifiés, pas des copies de références IKEA. Aucun configurateur commercial complet, devis ou tunnel d’achat n’est requis.

## 9. Matériaux, vue de pièce et rendu après aménagement

Les vignettes de sols, murs et finitions donnent un aperçu immédiat. Applique un sol à son vrai polygone en conservant les vides ; peindre la face intérieure d’un mur mitoyen ne repeint pas la pièce voisine.

Conserve les améliorations de présentation existantes : matériaux à l’échelle, lumière, ombres, vitrage et cadrage. Vue de travail et vue de présentation partagent **la même architecture et les mêmes objets**. Ne cache pas une erreur de modèle dans une « belle image ».

Après aménagement, l’utilisateur choisit **« Voir le résultat »**, puis exporte un PNG depuis la scène. Attends les modèles et textures réellement chargés. Retire les cotes, surbrillances, grilles et outils de l’export. La coupe de visualisation ne doit pas supprimer les murs/plafond nécessaires au rendu intérieur : distingue visibilité d’édition et visibilité de rendu.

Le rendu photoréaliste existant, quand il est configuré et autorisé, reçoit l’état effectif du projet : pièce, niveau, objets, matériaux, lumière et caméra. Capture et guides correspondent au même instant. Une génération ne doit pas retirer le canapé choisi, déplacer une porte ou inventer une autre cuisine sans que le résultat soit signalé comme non fidèle.

Une image déjà calculée garde sa version de scène. Après modification, elle est un rendu antérieur, pas une image prétendument à jour. **Aucun nouvel appel payant automatique** après chaque déplacement. Le bouton « Modifier l’aménagement » revient à la scène sauvegardée sans refaire l’import source.

Une image d’inspiration éventuellement conservée reste distincte d’un rendu fidèle. La qualité photoréaliste n’est pas déclarée sur la seule existence d’un PNG.

## 10. Une interface ludique, claire et utilisable

Prends la capture jointe comme référence de clarté, sans en recopier les actifs : grande vue 3D dégagée, panneau clair illustré, une sélection à la fois, cotes près de l’objet actif, actions explicites et bouton « Fait » pour terminer une manipulation.

Garde la marque Real3DRender. Dans l’atelier, une palette sobre, des contrastes lisibles et une hiérarchie visuelle claire priment sur les grandes listes de codes et les cadres d’erreur. Pas de personnages ou animations inutiles pour rendre l’interface « ludique ».

Affiche en permanence la pièce/niveau actif, l’état Enregistrement/Enregistré/Erreur, Annuler/Refaire et l’accès « Toute la maison ». Les étapes restent compréhensibles : **Créer ou importer — Vérifier — Aménager — Rendre et exporter**.

Le panneau de droite change avec la sélection : pièce, porte, fenêtre, meuble, cuisine ou matériau. Un seul inspecteur principal défile jusqu’au dernier contrôle ; il ne se superpose pas à plusieurs panneaux permanents ni à la barre inférieure.

Sur laptop/desktop, garde la scène dominante. Sur mobile, utilise un panneau rétractable ou une feuille basse avec hauteur maîtrisée. Les commandes de placement restent réalisables au toucher ; une fonction ne doit pas devenir introuvable parce que seuls des raccourcis clavier existent. Les libellés essentiels restent visibles et les icônes portent des noms accessibles.

Clavier : Tab pour les commandes, Échap pour annuler une prévisualisation, suppression uniquement hors champs de saisie, raccourcis Undo/Redo cohérents. Les déplacements fins ont une alternative numérique. Respecte la réduction des animations. Réduis les cotes superposées plutôt que de couvrir la pièce de badges.

## 11. Contrat de données et persistance

Une géométrie importée ou créée manuellement converge vers les mêmes types et le même moteur d’édition. N’invente pas un identifiant de document PDF pour un projet manuel. Étends le modèle existant de façon rétrocompatible lorsque nécessaire.

Conserve des identités stables pour les entités, pièces/zones, niveaux, murs hôtes, assets et groupes. La relation d’un objet à sa pièce ne dépend pas d’un index ou du nom de pièce. Si un recalcul scinde/fusionne une pièce, remappe explicitement les appartenances à partir du niveau et de la géométrie ; conserve les positions monde sans dupliquer ni perdre l’objet.

Sépare les états temporaires de vue — isolation, panneau, aperçu de placement — des changements persistants du projet. Une édition architecturale met à jour les surfaces et les diagnostics concernés sans effacer le mobilier, les dimensions manuelles ou les confirmations antérieures.

Toutes les opérations importantes sont validées côté serveur, autorisées pour le propriétaire du projet, persistées et annulables. Les assets personnels ne doivent pas devenir accessibles à un autre compte. Ne te contente pas d’un filtre visuel de catalogue.

Une erreur de sauvegarde n’affiche pas « Enregistré ». Préserve le brouillon et propose la reprise sans créer un doublon. Réutilise l’autosave existant, les opérations et transactions ; pas d’enregistrement d’objets Three.js ou de secrets dans les données du projet.

## 12. Validations décisives : parcours réels, pas boutons seuls

Exécute les validations sur le preview et dans le vrai navigateur. Aucun appel IA n’est nécessaire pour créer une pièce cotée, placer/modifier des objets ou exporter localement la scène. Utilise les assets autorisés existants et les procédures de test déjà disponibles.

### Parcours A — pièce créée sans plan

Crée une pièce intérieure de **400 × 320 cm, hauteur 260 cm**, avec une épaisseur choisie et explicitement affichée. Vérifie 12,8 m² intérieurs et les conversions cm/m. Ajoute une porte de 90 × 210 cm à une distance cotée d’un angle et une fenêtre de 120 × 100 cm avec allège 90 cm. Observe les vrais percements, cadres, vantail et vitrage.

Ajoute un canapé, une table et un luminaire. Déplace, tourne, duplique puis supprime une copie ; change le sol et la couleur d’une face de mur. Annule/refais. Modifie une cote, vérifie l’impact et les conflits sans perte de données. Sauvegarde, recharge, rouvre et exporte une image nette de la pièce.

Les dimensions de ce scénario sont des données de test, jamais des règles particulières dans le code.

### Parcours B — pièce importée dans une maison existante

Ouvre un projet autorisé déjà reconstruit depuis PDF/DWG/image. Sélectionne une pièce, cadre-la et aménage-la. Passe à une pièce adjacente puis à l’étage supérieur. Confirme que les objets restent dans leur pièce et leur niveau.

Modifie une porte sur mur mitoyen et vérifie une seule ouverture, visible des deux côtés, avec annulation correcte. Masque temporairement un mur en vue de travail puis quitte l’isolation : aucune donnée architecturale n’a été supprimée. Une réserve locale doit être corrigeable par la même interface.

### Parcours C — pièce en L et cuisine

Crée une pièce en L cotée et valide ses dimensions/surface. Pose plusieurs meubles bas, un meuble haut, une colonne, un angle compatible, un appareil et un plan de travail. Manipule un élément puis le groupe, remplace un module et vérifie l’encombrement. Refuse un placement traversant un mur sans interdire un support valide. Sauvegarde et réouvre à l’identique.

### Parcours D — objet personnel

Importe un vrai modèle GLB autorisé, vérifie sa taille physique, ses textures, son aperçu et son placement dans une pièce. Retrouve-le après reload et réutilise-le dans une autre pièce. Teste également le refus explicite d’un glTF incomplet et un échec de chargement, sans réussite fictive ni perte de la fiche.

### Parcours E — interface et rendu

Teste au minimum 1440, 1280 et environ 390 px : sélection, catalogue, panneau contextuel entier, pose par clic/toucher, dimensions, Fait, Annuler/Refaire et retour maison. Fournis une capture et un export réels du même état aménagé. Vérifie qu’une image ancienne est identifiée comme antérieure après changement d’aménagement.

Complète par des tests unitaires/intégration pour : unités et contours ; appartenance pièce/niveau ; mur partagé ; ouverture hors limites/chevauchante ; changement d’hôte ; recalcule des pièces ; validation des assets ; opérations groupées ; Undo/Redo ; sauvegarde et erreurs réseau. Exécute les suites import/bâtiment pertinentes pour protéger l’existant, TypeScript, ESLint et un build isolé. Indique les échecs préexistants et les scénarios ignorés sans les compter comme réussites.

Ne prends pas un hash stable pour une preuve que la scène est correcte : inspecte également les résultats visuels et les dimensions.

## 13. Livraison et limites de périmètre

Livre les deux entrées et le même atelier complet. Ne remplace pas le parcours créé à partir de cotes par une démo préfabriquée ; ne remplace pas les portes par des meubles collés au mur ; ne considère pas un avertissement sans action comme une correction terminée.

N’ajoute pas de BIM complet, calcul de structure, réseaux, devis, boutique, scraper de catalogue, service photo-vers-3D, nouveau moteur de rendu ou intégration IKEA. Ne refais pas la détection d’import pour lancer cet atelier. Si un défaut existant empêche directement un parcours, corrige uniquement sa cause et teste sa non-régression.

Le dernier compte rendu signalait des périmètres CAD, dimensions verticales et toiture encore à confirmer. Ce mandat ne les déclare pas résolus. L’atelier doit permettre les corrections manuelles justifiées tout en conservant leur provenance et leurs limites ; une pièce de démonstration réussie ne valide pas tous les plans importés.

Aucun nouvel appel payant n’est autorisé. Les anciennes autorisations sont consommées. Si un essai photoréaliste réel reste nécessaire après toutes les validations locales, regroupe une seule demande d’autorisation avec fournisseur, modèle, nombre maximal de requêtes incluant les reprises, coût estimé et possibilité réelle de plafonnement. Ne confonds pas présence d’une clé d’analyse et disponibilité d’une clé de rendu.

**Production interdite avant mon approbation de la livraison visuelle.** Pas de bascule de release, `npm run deploy`, modification PM2/Nginx, clés ou données personnelles. Ne touche pas à aidarasa ni aux ports 3000/3001. Preview 3002 uniquement après vérification de l’isolation. Aucun force-push, reset destructif ou contournement de permission.

## 14. Livrable final

Mets à jour `docs/ETAT_REAL3DRENDER.md` et le dossier de livraison existant avec commits réels, tests, captures WebGL, exports, scénarios exécutés et limites. Une courte démonstration doit montrer :

**Créer une pièce avec ses cotes → poser une porte et une fenêtre → meubler → modifier les dimensions et matériaux → annuler/refaire → sauvegarder/réouvrir → exporter.**

Une deuxième démonstration réalise le même aménagement dans une pièce d’un projet importé, sans changer les pièces voisines. Ajoute la composition de cuisine et l’objet personnel dans les preuves.

Rapport de conversation court :

- pièce créée depuis ses cotes : démontré / partiel / non testé ;
- pièce importée sélectionnée et aménagée : … ;
- portes/fenêtres paramétriques et vrais percements : … ;
- catalogue, objet personnel et placement : … ;
- cuisine composable : … ;
- matériaux, intérieur et export : … ;
- interface desktop/laptop/mobile : … ;
- save/reload/réouverture et Undo/Redo : … ;
- rendu photoréaliste réel : démontré / non testé, avec raison ;
- tests, build, commit et URL preview ;
- limites restantes, sans fausse validation globale.

Arrête la livraison pour ma validation visuelle quand ces parcours sont effectivement démontrés. Ne déploie pas de toi-même. **Le résultat attendu est un atelier dans lequel je peux créer ou sélectionner ma pièce et la composer directement, pas une liste de futures fonctionnalités.**

---

### Références de ce mandat

- Demande et capture utilisateur : `reference_ergonomie_piece.png` (la capture illustre un éditeur de porte dans une pièce ; cuisine, objet personnel, création cotée et intégration au bâtiment sont des exigences Real3DRender demandées ici, pas des capacités déduites de cette seule capture).
- Cahier précédent : `PROMPT_CODEX_Real3DRender_apres_revue_du_code.md`, déjà remis à l’agent.
- Repères de code vérifiés dans l’archive utilisateur `real3drender-review-3e24f20.zip`, et non dans le commit preview plus récent : réutiliser seulement après contrôle de l’état courant.
- Pages officielles de contexte IKEA, sans dépendance logicielle à introduire : https://www.ikea.com/us/en/planners/ et https://www.ikea.com/us/en/home-design/ . Elles ne sont pas une licence de réutilisation du code, du catalogue ou des actifs IKEA et ne prouvent pas qu’un connecteur intégrable existe.
