# Reprise après revue — livraison intégrée en cours

Statut : **partiel**. Mandat et revue lus intégralement depuis l'archive autorisée
`/tmp/Real3DRender_pour_Codex.zip`, extraite sans écrasement dans
`/tmp/real3drender-revue-chatgpt`. Les preuves jointes ont été consultées.

## Base préservée

Base de travail : `3e24f20ae2c0009e36b5c579df34667f6c765127`, candidat de la revue
de la copie propre `d22415a84aa41565468d809a3707bc3430d8d8d0`.
Nouveau worktree : `/tmp/real3d-integrated-review`, branche `fix/integrated-review`.
Le candidat antérieur, la copie partageable et les deux modifications non commitées
du répertoire serveur sont préservés. Leurs variantes ne sont pas réappliquées.

Preview contrôlé au démarrage : processus dans
`/tmp/claude-1001/-var-www-real3drender/1abed0ba-bd43-41b5-a24e-fb231105cb6e/scratchpad/preview`,
écoute effective `127.0.0.1:3002`, marqueur `3e24f20` et fichiers source identiques
au candidat. Ces constats sont un état initial, pas une validation du nouveau code.

## Premier lot : contrats généraux

Les trois reproductions jointes à la revue ont été relancées sur le candidat :
petite pièce fermée absente, réserve non-CAD promue en documentaire, traits neutres
annoncés comme bâtiment cohérent. Les trois défauts sont confirmés.

Corrections : conservation des petites cellules CAD par largeur utile, limites et
accès plutôt que seuil de surface ; localisation des cellules ambiguës ; réserves
des ouvertures conservées indépendamment du fournisseur et blocage des trous dont
l'existence ou l'hôte reste incertain ; hauteur provisoire distincte d'une preuve ;
distinction entre géométrie construisible, correspondance source et complétude ;
rôle des traits CAD simples non confirmé automatiquement.

Validation ciblée : 103 tests, 102 réussis, zéro échec, un ignoré (dossier privé
non fourni à `R3D_HEIGHT_PROJECT`). Les tests CAD/régions/import/DWG et bâtiment
existants font partie de cette sélection. TypeScript et ESLint du lot contrôlés.
Les journaux de cette livraison restent dans
`/tmp/real3drender-revue-chatgpt/livraison` ; ils ne constituent pas une preuve
de conformité visuelle complète.

## Travaux encore à livrer

Actions de résolution persistantes et annulables, réserves toutes accessibles,
limites CAD et rôle de toiture, présentation et export WebGL, garde-fou du rendu
fidèle avec ou sans décor, parcours quatre étapes, tests intégrés et validation
visuelle desktop/laptop/mobile. Les validations payantes ne sont pas autorisées.

Aucun déploiement de production, aucune nouvelle dépense fournisseur. Le premier
lot ne constitue pas la livraison finale ; le preview n'est pas encore mis à jour.

## Résolutions locales et parcours Studio (candidat intégré)

Les décisions sur les ouvertures/murs et les exclusions motivées utilisent désormais SceneEdits : même historique, même sauvegarde, provenance source conservée. Le modèle effectif reconstruit les diagnostics et surfaces après édition locale ; les ouvertures changent réellement de mur hôte. Le panneau de vérification pagine toutes les réserves, permet les dimensions/rattachements et propose une prévisualisation des hauteurs de fenêtres homogènes avant confirmation groupée. Les quatre étapes principales sont visibles, avec les outils avancés conservés.

Validation locale : 25 tests des contrats/résolutions puis 40 tests ciblés de l’édition, migration, sauvegarde et navigation réussis ; TypeScript et ESLint des fichiers modifiés réussis. Ces contrôles ne prouvent pas encore la validation navigateur, la superposition au CAD brut ni la qualité d’une image finale. La vue 2D actuelle compare l’interprétation importée aux corrections ; elle l’indique explicitement. Preview toujours sur le candidat antérieur à ce lot à ce stade.

## Rendu fidèle sans décor

Le service et la route imposent les guides géométriques également sans mise en situation. Une architecture rejetée ou une comparaison indisponible ne rejoint plus l’historique des rendus utilisables. Les preuves et le coût réel d’un appel terminé restent conservés ; la politique de débit n’est pas changée. Tests simulés : 40 réussis, 1 ignoré (fixture externe) ; aucun appel fournisseur réel. TypeScript réussi, ESLint sans erreur (un avertissement préexistant de variable non utilisée dans la route). Le contrôle de contours reste une mesure partielle, sans certification exhaustive.

## Intégration pour contrôle navigateur

Le candidat comprend maintenant : tracés CAD source recalés et calibration explicite annulable ; conversion manuelle des arcs ambigus avec un écart géométrique plafonné à 1 cm ; rôle de toiture séparé des niveaux habitables ; export PNG WebGL à résolution finale (2560 px desktop, 1600 px mobile, limite 8 Mpx) ; matériaux métriques, éclairage et ombres en présentation ; repères de travail retirés de la capture. Le panneau de résultat permet le téléchargement et le retour à la scène.

La caméra des guides doit correspondre à celle de la capture (position, direction, FOV, ratio). Les anciens rendus explicitement rejetés ou non comparables ne sont plus proposés pour une vidéo. Les contrôles restent partiels : aucune certification de fidélité photoréaliste n'est revendiquée.

Un défaut raster préexistant a été reproduit : des fragments compacts de texte augmentaient l'emprise mesurée. Ils deviennent des réserves localisées ; un plan géométriquement mesurable sans ouverture reste importable avec son diagnostic NO_OPENING, sans création d'ouvertures.

La commande `npm run test:review` couvre les suites pertinentes disponibles. Les fixtures privées absentes sont explicitement ignorées. TypeScript ciblé et ESLint sans erreur ; six avertissements de variables inutilisées restent documentés. Le build et le parcours navigateur sont en cours et seront rapportés après exécution. Aucun appel payant.

Démarrage isolé prévu : dans le preview autorisé, `NEXT_DIST_DIR=.next-integrated-review node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3002`, après copie du build distinct et arrêt du seul processus vérifié sur 3002. Préserver les fichiers de configuration et les données du preview. Cette procédure n'utilise pas le déploiement de production.
