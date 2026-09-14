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
