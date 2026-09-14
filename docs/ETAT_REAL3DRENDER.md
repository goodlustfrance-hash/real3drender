# État Real3DRender après revue — preview uniquement

**Statut global : partiel.** Le parcours local de correction, persistance et export est démontré. La correspondance architecturale complète du DWG et la génération photoréaliste ne sont pas déclarées validées.

Le mandat `PROMPT_CODEX_Real3DRender_apres_revue_du_code.md` et la revue
`Real3DRender_revue_code_3e24f20.md` ont été lus intégralement ; leurs preuves ont été
consultées dans l'extraction autorisée de `/tmp/Real3DRender_pour_Codex.zip`, sans
écrasement des documents existants. Les trois défauts synthétiques ont été
reproduits sur `3e24f20` avant correction : petite pièce supprimée, réserve non-CAD
promue en documentaire et traits neutres annoncés comme bâtiment cohérent.

Le dossier de preuves est `/tmp/real3drender-revue-chatgpt/livraison` : les chemins
relatifs mentionnés ci-dessous s'y rapportent. `INDEX.html` est la galerie locale,
`README.md` le rapport de livraison et `commits.txt` la liste exacte des lots.
Les documents source et captures de cette validation restent dans ce dossier
local ; ils ne sont ni publiés sur GitHub ni ajoutés à un jeu de données public.

## Référence et environnement

- Base préservée : `3e24f20ae2c0009e36b5c579df34667f6c765127`, revue de la copie propre `d22415a84aa41565468d809a3707bc3430d8d8d0`.
- Code effectivement servi : `90d3aea7e228aad2b00abdb560c12a8c895d02b2` (les commits ultérieurs de documentation ne changent pas ce build).
- Projet de validation : `http://localhost:3002/projets/e8a4f500-b272-48d8-817e-41fd4c2c0239`.
- Branche de travail isolée : `fix/integrated-review`, répertoire `/tmp/real3d-integrated-review`.
- Le candidat antérieur, la copie de publication et les modifications en cours du répertoire serveur ont été préservés.
- Preview : `http://localhost:3002`, écoute uniquement `127.0.0.1:3002`.
- Répertoire : `/tmp/claude-1001/-var-www-real3drender/1abed0ba-bd43-41b5-a24e-fb231105cb6e/scratchpad/preview`.
- `preview-build.txt` indique le build et le commit effectivement servis ; `browser/preview-project-url.txt` indique le projet réimporté pour cette validation.
- Tunnel existant : `ssh -N -L 3002:127.0.0.1:3002 real3d@real3drender.com`. Utiliser le compte de test déjà autorisé, sans identifiant ni secret dans ce dossier.

Aucun déploiement de production, changement de branche dans le répertoire de production, redémarrage de PM2 production, changement de Nginx ou intervention sur aidarasa. Aucun push. Les builds ont été créés dans des dossiers distincts du worktree isolé, puis copiés dans le seul preview avant arrêt du seul PID vérifié sur 3002. Configuration et données existantes du preview préservées ; les seuls projets créés ou modifiés sont ceux de la validation avec le compte de test autorisé. Le constat initial du dépôt serveur reste `6e5ef23086ee5c91ddd938d21a900a1ebd456c24`, branche `master`, avec ses modifications locales : il ne désigne pas le code du preview livré.

Démarrage du build de livraison, **dans le répertoire preview** :

```sh
DWG_LOCAL_CONVERTER=/home/real3d/libredwg/bin/dwg2dxf \
NEXT_DIST_DIR=.next-integrated-material \
node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3002
```

Cette commande suppose le port preview libre. Ne pas utiliser les scripts de déploiement production. Le marqueur `.integrated-review-commit` et `preview-build.txt` permettent d'identifier le code servi.

## Corrections effectivement réalisées

1. Petites cellules CAD : suppression du seuil arbitraire de 1,5 m² ; largeur utile, limites et accès utilisés ; cellules ambiguës conservées avec localisation. La planche réelle récupère deux cellules fermées de 1,427 m².
2. Réserves des ouvertures conservées quel que soit le fournisseur. Une ambiguïté sur l'existence ou l'hôte empêche la découpe ; une dimension d'aperçu reste explicitement provisoire. La confirmation utilisateur ne devient pas une preuve documentaire.
3. Géométrie construisible, correspondance au document et complétude séparées. Une collection de traits extrudables n'est pas qualifiée de bâtiment vérifié.
4. Panneau de vérification paginé sans troncature à 40 éléments : source CAD dans le même repère, localisation 3D, dimensions/hôte/type, exclusions motivées, prévisualisation des hauteurs de fenêtres, calibration CAD et confirmation d'un arc comme axe de mur. Historique et sauvegarde communs aux éditions Studio. Les exclusions de dalles précèdent leurs diagnostics et compteurs.
5. Même contrat de toiture pour le lecteur CAD et l'import interactif : traits de toiture inconnus conservés comme preuves, sans pièce ou extrusion pleine hauteur fictive. Les niveaux CAD réutilisent la hauteur d'aperçu de leur lecteur pour éviter un décalage entre murs et planchers ; elle reste non mesurée. Les métadonnées des réserves suivent le recalage et le niveau correspondant.
6. Présentation locale : ombres, UV métriques, limites de qualité, cadrage des niveaux isolés et vue de dessus corrigés. Export WebGL à résolution finale, attente des matériaux, conversion des couleurs/exposition puis téléchargement PNG. La capture retire les outils de travail. L'export et le canvas ont été comparés sur leurs pixels, hors contours. Le matériau choisi reste visible pendant la sélection du mur, avec vérification navigateur puis rechargement exact.
7. Rendu fidèle : contrôle obligatoire avec et sans décor, caméra des guides cohérente avec la capture, résultat rejeté/non comparable exclu des rendus exploitables et des sources vidéo. Identité utilisateur et règles de débit conservées ; pas de promesse de remboursement d'un appel fournisseur terminé.
8. Défaut raster préexistant reproduit : petits fragments détachés de texte devenus murs et faussant l'échelle. Ils restent maintenant des réserves localisées. Un plan mesurable sans ouverture demeure importable avec son diagnostic, sans ouverture inventée.

## Luxury villa holidays.dwg : ce qui est prouvé et ce qui reste ouvert

Le réimport interactif retrouve **15 régions** : trois plans habitables et une toiture sont utilisés ; coupes, façades et autres vues documentaires ne sont pas extrudées. `browser/region-proof.json` distingue les 15 vues du document source (16 enregistrements au total).

| Niveau | Murs architecturaux | Poteaux SOLID | Portes | Fenêtres | Autres ouvertures | Pièces | Dalles | Périmètre |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| RDC | 26 | 17 | 8 | 14 | 3 | 7 | 3 | needs_confirmation |
| Étage 1 | 23 | 12 | 11 | 10 | 6 | 9 | 2 | needs_confirmation |
| Étage 2 | 6 | 6 | 2 | 8 | 1 | 2 | 1 | résolu géométriquement |
| Toiture | 0 | 0 | 0 | 0 | 0 | 0 | 0 | rôle de couverture, pas un étage habitable |

Les altitudes d'aperçu sont 0 / 2,75 / 5,50 / 8,25 m ; les trois niveaux habitables utilisent la même hauteur provisoire de mur de 2,50 m. Ces valeurs harmonisent l'empilement, sans devenir des cotes documentaires.

Les 90 représentations affichables comprennent **55 murs et 35 poteaux**, pas 90 murs architecturaux. Les 27 anciennes représentations de murs de toiture restent des réserves source. Les 63 ouvertures sont découpables dans l'aperçu ; leurs hauteurs/allèges et certains types restent à confirmer. Les vues exportées montrent les trous réels, mais ne constituent pas une validation exhaustive de chacune des menuiseries du dossier. La sonde finale `final-plan-proof.json`, exécutée sur les éditions enregistrées, retrouve 63 identifiants de découpe distincts, zéro découpe rejetée et 49 ouvertures encore assorties de réserves après les 14 confirmations de test.

`NO_PERIMETER_WALL` subsiste au RDC et à l'étage 1 : des supports dépassent les faces fermées et certaines courbes/limites restent sémantiquement ambiguës. Le correctif ne les remplace pas par un rectangle ou une enveloppe inventée. `NO_OPENING` n'est plus émis sur les niveaux où les preuves d'ouvertures sont retenues.

**Limites concrètes :** hauteur des niveaux et dalle provisoires ; toiture réelle non résolue en pente/altitudes ; courbes pouvant désigner un mur, une rive ou un garde-corps ; traits non appariés et objets non interprétés. Les couvertures neutres visibles sont des hypothèses d'aperçu, retirables dans Structure, et ne sont pas présentées comme une toiture documentaire. Les boutons de vérification permettent de traiter ces points ; aucune décision architecturale absente du document n'a été fabriquée pour terminer le test.

## Parcours exécutés dans le navigateur

- Import neuf, vérification des régions, vues du RDC, des deux étages et du bâtiment complet.
- Consultation des réserves au-delà des 40 premières.
- Confirmation à facteur 1 de l'unité millimètre sur le projet de test.
- Prévisualisation puis confirmation groupée de 14 hauteurs de fenêtres à **1,35 m pour l'essai** ; annulation, refaire et persistance. Cette valeur n'est **pas** une cote certifiée du DWG.
- Application d'un matériau via l'interface ; sauvegarde, reload, réouverture et vérification des décisions encore visibles. Un second essai applique la brique à un mur de 9,10 m pour contrôler visuellement le résultat pendant la sélection : deux affectations de matériau sont conservées, avec rechargement exact (`browser/material-result.json`). L'égalité des éditions persistées a été contrôlée, pas seulement l'existence du canvas.
- Confirmation expérimentale d'un arc source comme axe, création de dix segments, puis annulation exacte. Cette modification ne reste pas dans le projet livré et ne prouve pas la nature architecturale de l'arc.
- Retrait réversible des couvertures pour une vue sans toiture, vue intérieure, façade, retour à l'état précédent.
- Exports desktop/laptop/mobile et téléchargement effectif du PNG, octets contrôlés. Résolution maximale demandée 2560 px desktop/laptop et 1600 px mobile ; limite générale 4096 px et 8 Mpx. Les mesures détaillées sont dans `browser/export-result.json`.
- Largeurs de viewport 1600, 1280 et 390 px ; les quatre étapes restent visibles. Il s'agit d'un navigateur Chromium sur serveur, **pas** d'une mesure de performances sur téléphone physique.

Les six comptes rendus navigateur concernent le même projet et ne rapportent aucune erreur console, page ou HTTP. La comparaison des couleurs (`export-color-check.json`) donne une différence médiane nulle par canal ; le 95e percentile reste entre 1 et 1,67 sur 255 sur les pixels colorés intérieurs échantillonnés. Ce contrôle ne mesure ni la fidélité du bâtiment au plan ni la qualité photoréaliste.

Les PNG `browser/export-*.png` sont calculés par le vrai moteur WebGL. Les fichiers HTML/SVG de `cad-delivery/` et `corpus-*/` sont des diagnostics et restent distincts de ces images. `INDEX.html` donne accès aux preuves visuelles.

## Tests, build et corpus

- Commande exécutée : `R3D_REVIEW_PUBLIC=<preview>/public npm run test:review` (remplacer `<preview>` par le répertoire ci-dessus). Résultat : 130 des 212 fichiers de tests sélectionnés pour import, bâtiment, édition, sauvegarde, rendu et crédits ; 1 485 réussites, zéro échec, sept ignorés dans `tests-integrated-final.log`.
- Les derniers ajustements d'empilement CAD ont en plus 59 tests ciblés réussis (`stacking-tests.log`). TypeScript est exécuté par le build isolé ; ESLint ciblé sans erreur. Six avertissements préexistants de variables inutilisées restent listés dans `eslint-delivery.log`.
- Le build final `90d3aea` et ses avertissements sont dans `build-material.log` ; le build précédent de l'empilement est conservé dans `build-delivery.log`. La dernière correction de priorité du matériau est vérifiée dans le navigateur et par ESLint (`material-preview-eslint.log`), sans nouvelle exécution de toute la sélection de tests. La convention Next `middleware` est dépréciée ; elle n'a pas été migrée hors périmètre.
- Sept ignorés : projet Studio documentaire privé absent, exceptions de hauteur Mimoun privées, PNG Nighty protégé absent, fixture réelle de rendu absent, trois contrôles utilisant des PDF/projets privés non fournis. Ils ne valent pas validation de Nighty/Mimoun/Oasis complets.
- `autocad-2018-planche.dwg` : géométrie planimétrique des murs/ouvertures conservée par rapport à `3e24f20`, 49 représentations ; 10 → 12 pièces grâce aux deux petites cellules.
- `autocad-2018-sample.dwg` : 11 représentations, aucune pièce ni ouverture ajoutée artificiellement.
- Les comparaisons du corpus portent sur les murs et ouvertures en plan. L'ajustement ultérieur des altitudes d'aperçu CAD est vérifié séparément par les tests d'empilement ; il n'est pas présenté comme une altitude source retrouvée.
- Blocs transformés/imbriqués, murs obliques, courbes, petites pièces, PDF vectoriel et variantes raster synthétiques : suites ciblées exécutées. Les fixtures partageables d'Oasis/Mimoun/Nighty présentes dans le dépôt sont distinctes de leurs documents privés complets.

## Démonstration courte à rejouer

Sur le projet de test ci-dessus : ouvrir **Vérifier**, choisir un niveau puis une réserve ; **Voir sur le plan** relie la source à la sélection 3D. Pour les fenêtres éligibles, prévisualiser la hauteur commune avant confirmation. **Annuler / Refaire** restaure ou réapplique les décisions ; attendre l'état enregistré, quitter puis rouvrir le projet. Les captures `review-bulk-preview.png`, `review-height-undone.png` et `review-reopened-decisions.png` montrent le parcours exécuté.

Pour une courbe ambiguë, choisir son rôle et confirmer l'axe seulement après examen du tracé source. L'essai conservé dans `curve-result.json` a été annulé : aucune nouvelle courbe de mur n'a été laissée dans le bâtiment. Pour la toiture, les hypothèses de couverture peuvent être retirées dans **Structure** ; leur retrait a été annulé après les captures d'inspection.

Les hauteurs d'essai et le matériau brique sont des choix explicites du projet de validation. Ils permettent de vérifier les outils ; ils ne constituent pas une interprétation certifiée du dossier architectural.

## IA et coûts

**Aucune génération payante exécutée.** Les comparaisons de rendu et de crédits sont des tests simulés. Le préflight du compte de test affiche OpenRouter, Google Gemini, Replicate et fal.ai non configurés ; aucun tarif disponible, bouton de génération désactivé. Les modèles publiés dans le sélecteur ne sont pas une configuration utilisable.

Une validation photoréaliste réelle reste **non testée**. Aucune clé de production n'a été lue ou recopiée pour contourner ce blocage. Avant une éventuelle phase payante : configurer le preview par le parcours normal, puis soumettre une seule demande groupée pour les scénarios avec/sans décor, le fournisseur/modèle réellement disponible, deux requêtes initiales et au maximum deux reprises, avec un budget explicite. Aucun plafond financier garanti n'est revendiqué tant que configuration, tarif et contrôle de dépense ne sont pas établis.

## Statuts de livraison

| Sujet | Statut |
|---|---|
| Contrats généraux, petites pièces, réserves conservées | démontré |
| Correction locale, annuler/refaire, sauvegarde/reload/réouverture | démontré |
| Export PNG WebGL, téléchargement, parcours quatre étapes | démontré |
| Géométrie complète et toiture fidèle au DWG | partiel |
| Non-régression des deux DWG sur la géométrie examinée | démontré, limites du corpus décrites |
| Documents privés complets Nighty/Mimoun/Oasis non fournis | non testé |
| Résultat photoréaliste réel d'un fournisseur | non testé |
