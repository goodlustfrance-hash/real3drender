# Atelier — retour visuel du 15 septembre 2026

**Livraison locale pour validation visuelle. Le rendu reste une présentation WebGL simplifiée, pas du photoréalisme validé.**

## Intégration

Reprise de `a94c302`, en conservant les commits et les anciens fichiers non suivis. Aucun moteur d’import, catalogue, cuisine ou projet source recréé. Intégration principale conservée dans le commit `0093776`, puis correction finale des actions mobiles et de l’en-tête fixe dans `2a9297a`.

- Coupe centrée sur la pièce, voisins masqués temporairement, murs proches escamotés selon la caméra. Les géométries et identifiants enregistrés restent intacts. « Toute la maison » restaure la vue générale.
- Dessus, coupe, intérieur, cotes, ajout et export réunis hors du canvas. Le cadrage attend la fermeture du sélecteur de pièce.
- Un inspecteur : aperçu du modèle sélectionné, largeur/profondeur/hauteur en cm, rotation, hauteur de pose, distances aux faces finies. Les coordonnées et échelles restent dans les réglages avancés.
- Sol et face de mur donnent accès au sélecteur de matériaux existant. Les finitions des deux faces restent indépendantes via la même opération, le même historique et la même sauvegarde.
- Portes/fenêtres illustrées dans Ajouter ; dimensions et distance depuis le début du mur, finition et aperçu paramétrique. Une menuiserie non documentée reste explicitement distinguée d’un modèle détaillé.
- Après « Fait », liste des objets de la pièce pour sélectionner au clavier/toucher. Panneau remis en haut à chaque nouvelle sélection ; en-tête « Fait » conservé pendant le défilement.

## Causes du rendu précédent

Le diagnostic utilise le plan **effectif**, après les éditions déjà enregistrées, et non seulement le JSON source.

1. Fenêtres importées sans fiche de menuiserie : un simple volume translucide, sans cadre. Ajout d’un contour de présentation sans inventer de vantaux ni modifier les percements ambigus.
2. Point lumineux près du plafond : éclaircissement local et contraste dur. Retrait de cette source ; rééquilibrage des lumières ambiante, hémisphérique et directionnelle existantes.
3. Couverture brune : sous-face assombrie. Finition de présentation neutralisée, sans changement de géométrie ou de statut.
4. Grande bande claire : **visibilité et géométrie**, deux causes distinctes. La couverture du RDC exclut les zones couvertes par les étages, mais le filtre de niveau cachait aussi les dalles supérieures. L’intérieur restitue la dalle du niveau immédiatement supérieur, avec ses trous et son statut. Les zones sans dalle ni couverture restent ouvertes.

Sondes du RDC : à `(4,4)` une couverture existe à 2,50 m ; à `(12,6)` une dalle de l’étage existe avec sous-face à 2,50 m et statut à confirmer ; à `(8,4)` ni couverture RDC ni dalle du premier étage. Cette dernière réserve n’a pas été bouchée. Voir `effective-scene-diagnosis.json` dans la galerie.

## Démonstrations distinctes des essais de collision

- Pièce créée par le formulaire : **400 × 320 cm, HSP 260 cm, murs 20 cm, 12,80 m²**. Projet `568a7b42-2446-4d20-994c-e1283e53410a`.
- Maison : duplication par le menu normal du projet autorisé, nettoyage des objets d’essai dans cette seule copie, puis aménagement. Projet `5c57f28f-e171-4d9b-97fb-1178a3a8195a`.
- Mobilier, cuisine, matériaux et réglages ont été placés par l’application. Les anciens projets de collision et d’import personnel sont conservés séparément.
- L’objet GLB personnel déjà importé est réutilisé dans son projet d’essai, avec aperçu, modification numérique, Undo/Redo et rechargement exact. Aucun nouveau moteur ni appel payant.

## Vérifications et limites

- **81 tests ciblés réussis**, aucun ignoré. Unités, pièces cotées, isolation, distances, faces, ouvertures, cuisine, éditions et persistance. ESLint ciblé sans erreur.
- Builds isolés successifs, hors du `.next` actif, avec TypeScript. Aucun déploiement. Le premier essai `delivery` a terminé sa sortie de build mais son processus a retourné 143 : il n’est pas compté comme réussi. Les reprises ont un code de sortie explicitement vérifié.
- `tsc --noEmit` directement dans le worktree signale trois erreurs hors fichiers modifiés : `LayoutProps` sans types Next générés, une fixture Wall dans `kitchen-composition.test.ts`, une fixture ValidationSummary dans `render-review.test.ts`. Cette commande n’est pas présentée comme réussie ; le build propre de l’application passe.
- Le premier enregistrement navigateur manuel a terminé les assertions desktop puis rencontré une erreur du harnais tactile/enregistrement vidéo. Le contrôle mobile a été repris dans un contexte tactile ; les essais intermédiaires ne sont pas comptés comme succès.
- Le cadrage intérieur de la maison est enregistré dans **Vue personnalisée 6** : Intérieur → Caméra → Vue personnalisée 6. Déplacement latéral par les contrôles normaux ; aucun objet déplacé pour composer cette vue. Sauvegarde et rappel après rechargement vérifiés.
- Le plan source de la maison aménagée est strictement identique à celui du projet original.
- Les exports sont les PNG téléchargés du Studio, sans retouche. Captures examinées visuellement, pas seulement tests de clic.
- Contrôle final sur les deux projets à 1280/390 px : aucun débordement horizontal, barre d’actions terminée à y=423 et inspecteur commençant à y=423, trois boutons accessibles ; « Fait » entièrement visible et actionnable après défilement. Plan et éditions identiques avant/après. Aucun `pageerror` ni appel payant tenté.
- Galerie : 34 liens de ressources vérifiés en HTTP 200.
- Chromium serveur avec rendu logiciel et mobile émulé : aucune certification de performance sur téléphone physique.
- Réserves architecturales, réfraction, lumière indirecte et finesse du rendu restent distinctes de l’intégration de l’atelier. La conformité visuelle finale attend votre validation.

## Accès

Galerie : http://localhost:3002/revue-livraison/atelier-visuel.html

Les preuves comprennent les deux parcours, les vues sélectionnées à 1280 px et 390 px, les exports directs des mêmes aménagements et les compléments cuisine/menuiseries/objet personnel. Le manifeste identifie les fichiers et leurs empreintes.

Aucun appel IA payant, aucune modification de production, de PM2/Nginx ou d’aidarasa, aucun push.

## Build servi et traçabilité

- Build final : `Gd1E_1ywu7L7uBCo4IIIX`, sortie `0`, TypeScript et génération des pages réussis. Journal : `docs/evidence/atelier-visual/atelier-build-review-ready.log`.
- Copie isolée : `/tmp/real3d-atelier-visual-delivery`, sortie `.next-visual-review-ready`. Les 676 fichiers de `src/` correspondent au worktree.
- Preview locale sur `127.0.0.1:3002`, lanceur `serve-review-ready.mjs` (PID de lancement 2025355). Aucun service de production utilisé.
- Les vidéos prouvent les parcours ; les captures finales 1280/mobile et leur JSON contrôlent les derniers ajustements CSS. Les captures intermédiaires de diagnostic ne constituent pas une validation visuelle finale.
