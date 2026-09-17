# Export path tracing intégré — preview uniquement

## État : PARTIEL — validation matérielle et visuelle à réaliser

Code testé : `be0f61e8ddbc16fc9a5808eaf6daa2da29cbac73`. Reprise de `22b22a8`, après `c1dd554`. Atelier, imports, cuisine, opérations et rendu courant conservés. Aucun appel IA/fournisseur, installation système, déploiement ou accès à aidarasa.

- [Validation depuis votre navigateur](http://localhost:3002/validation-rendu)
- [Galerie et preuves](http://localhost:3002/revue-livraison/atelier-pathtracing.html)
- [Comparaisons raster précédentes](ATELIER_QUALITE_VISUELLE_2026-09-16.md)

## Parcours commun

Le projet reconstruit ouvre déjà `ProjectStudio` dans `/projets/[id]` ; la sélection d’une pièce importée mène à l’atelier existant. La nouvelle action d’export est disponible dans cet atelier et dans le panneau Rendu. Elle utilise le même état, sans nouvel import ou reconstruction indépendante. « Modifier l’aménagement » ferme le résultat et revient à ce projet. L’enregistrement en cours/échoué et les propositions non appliquées empêchent le lancement.

La création par cotes reste disponible à l’entrée du Studio. Une liaison a été ajoutée dans « Atelier par pièce » pour créer une pièce rectangulaire **dans le projet ouvert**, sur un niveau choisi. Elle réutilise `roomFromDimensions`, quatre `wall-add` et `zone-set` dans un seul `review-batch` annulable. Les contacts avec des murs ou emprises existantes sont refusés. La pièce est une conception utilisateur ; son raccord et sa couverture restent explicitement à définir. Aucun étirement ni doublage automatique de murs partagés.

## Bibliothèque et compatibilité

Versions verrouillées : `three-gpu-pathtracer 0.0.24`, `three-mesh-bvh 0.9.5`, `xatlas-web 0.1.0` (dépendance pair déclarée, dépliage UV non utilisé). Licences MIT. Three `0.185.1`, React `19.2.8`, Next `16.3.3` inchangés. Drei garde sa propre version BVH `0.8.3`.

Sources primaires examinées : [manifest du projet](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/package.json), [API et limites](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/README.md), [licence MIT](https://github.com/gkjohnson/three-gpu-pathtracer/blob/main/LICENSE), ainsi que les sources exactes des paquets installés. Le pair Three exige `>=0.180.0`. Compilation et types vérifiés avec les versions locales ; compatibilité GPU réelle encore à mesurer.

L’ancien `node_modules` était un lien vers la production. Il a été remplacé dans le worktree par une installation locale ; aucune installation n’a été effectuée dans la production. Les composants PT et le worker BVH sont chargés à la demande. Activation limitée au preview par `NEXT_PUBLIC_PATH_TRACING_PREVIEW=1` ; aucune activation par défaut.

## Instantané, matériaux et lumière

- Le mode d’export restitue tous les niveaux, y compris ceux masqués pendant l’édition, les éléments voisins et les dalles existantes. Les réserves et vides du modèle restent présents ; aucune ouverture n’est bouchée.
- La copie reprend les maillages effectifs, groupes de matériaux, transformations mondiales et caméra/projection. Les instances sont développées avec leur matrice et couleur. Les attributs entrelacés sont copiés dans des buffers séparés.
- Géométries, matériaux et objets Texture appartiennent à la copie. Les pixels source sont partagés en lecture. Leur libération ne détruit pas les ressources du Studio.
- Les matériaux standard/physiques, couleurs, rugosité, métal, émission, normales et textures restent issus des objets choisis. Les menuiseries transparentes génériques utilisent, dans la copie, une transmission 0,92, IOR 1,5 et épaisseur 8 mm. Aucun meuble n’est remplacé.
- Les sols sans finition restent des couleurs de repérage converties en matériau mat ; cette adaptation apparaît dans les diagnostics. Ils ne deviennent pas des matériaux documentés.
- Un matériau non supporté, shader personnalisé, maillage animé/groupé, UV secondaire actif, relief non supporté, reflet local ou répétition/filtrage incompatible provoque un refus nommé, jamais une omission silencieuse. Les traits de contour ajoutés par l’éditeur sont signalés et exclus, leur géométrie reste présente.
- Lumière solaire choisie conservée ; ciel unique dérivé de l’ambiance choisie. Pas de spots de fenêtre, de sonde de réflexion locale, de GTAO ni d’AO précalculée dans la passe PT. Leurs compensations demeurent dans la référence raster uniquement.
- Accumulation linéaire, puis ACES/exposition et conversion sRGB une seule fois par le matériau d’affichage de la bibliothèque. Aucun débruitage ni retouche générative.

## Budgets et cycle de vie

800/1 200/1 600 px ; 32/128/256 échantillons ; 8 rebonds ; textures communes 1 024 px ; 750 000 triangles, 12 000 maillages et 64 textures maximum ; estimation conservatrice limitée à 512 Mio. Ces limites peuvent refuser un projet plus lourd au profit de l’export actuel.

WebGL 2, cibles flottantes et filtrage linéaire vérifiés. SwiftShader/llvmpipe/autres rendus logiciels et GPU non identifiables refusés. Test de framebuffer, puis vérification initiale de 32 × 32 px, plafonnée à 8 s. Préparation BVH dans un worker du navigateur, plafond 30 s ; session totale plafonnée à 180 s. Aucun calcul serveur PT n’est lancé.

Un export à la fois. Rendu par tuiles et retour à la boucle d’événements entre les tuiles ; Studio en rendu à la demande durant la capture. Annulation, erreur, perte du contexte, épuisement des ressources : résultat non final, worker arrêté et ressources temporaires libérées. Une commande GPU déjà soumise dépend du pilote pour terminer ; les vérifications et budgets ne garantissent pas le délai d’un pilote bloqué.

Le résultat terminé contient la paire Présentation/PT, à caméra et résolution identiques, les temps séparés de préparation, référence raster, calcul et encodage, les échantillons réellement atteints, le navigateur/GPU, les réglages et les empreintes du plan/éditions. Les temps de préparation mesurent l’instantané et la préparation du moteur ; le chargement initial du module et des ressources précède cette mesure. Les téléchargements sont locaux ; la sauvegarde du projet reste celle du Studio.

## Preuves et limites

Le navigateur de contrôle est Chromium sur SwiftShader, restreint à deux cœurs et exécuté avec priorité réduite. Il est **logiciel**, pas représentatif du GPU d’un ordinateur ou téléphone utilisateur. Aucun contournement de la détection n’a été utilisé.

Sur le build servi, les deux scènes se rouvrent ; la largeur de la table d’appoint passe de 60 à 61 cm puis Annuler restitue exactement les éditions sauvegardées.

Les deux scènes existantes ont passé la copie et le refus logiciel : pièce cotée, 33 maillages / 26 438 triangles ; maison importée, 440 maillages / 32 100 triangles. Leurs plans et aménagements restent identiques après réouverture. La galerie conserve les images raster antérieures avec leur libellé exact ; **aucune comparaison PT réelle n’est disponible tant qu’un navigateur matériel ne l’a pas calculée**.

Le contrôle tactile à 390 px vérifie l’annulation pendant la préparation, le retour au projet, la relance volontaire refusée sur logiciel et la réouverture. La réussite d’un calcul PT, son annulation au milieu de l’accumulation, son téléchargement et sa qualité visuelle restent à vérifier sur matériel. La perte du contexte est testée au niveau du cycle d’annulation indépendant du GPU ; elle n’est pas présentée comme un calcul matériel interrompu au navigateur.

Le modèle personnel `table-damier` a également été inspecté : `Plateau_damier / map` utilise un filtrage non supporté par l’atlas à interpolation linéaire de la bibliothèque. L’export PT le refuse explicitement, sans retirer l’objet ou modifier sa texture. Une prise en charge de filtres distincts par texture dans l’atlas serait nécessaire pour conserver exactement cet échantillonnage ; elle doit être validée sur GPU avant d’élargir le support. Les instances sont, elles, couvertes par les tests de matrice et de teinte, avec développement dans la copie.

Une texture normale volontairement bloquée au navigateur est signalée explicitement. Aucune modification de données. La création d’une pièce dans le même projet, Annuler/Refaire, téléchargement raster et réouverture ont été contrôlés sur une copie séparée. Un premier script de test a échoué sur l’enveloppe du format d’éditions ; l’ajout temporaire a été retiré via l’API normale et l’égalité exacte avec les éditions de la preuve précédente a été vérifiée. Les scènes de démonstration et celles de collision restent distinctes.

76 tests ciblés réussis. ESLint des fichiers modifiés réussi. Build final `.next-path-5` réussi, TypeScript applicatif inclus. Les builds ont été successifs ; un contrôle intermédiaire a signalé une union de types trop étroite dans la vérification des filtres de texture, corrigée avant le build final. Détails et commit servi dans `docs/evidence/atelier-pathtracing/`. Aucun full test suite.

**Le photoréalisme n’est pas validé.** Sur GPU, examiner bruit résiduel, contacts, vitrage, reflets et détails ; distinguer les limites du matériau source et les réserves architecturales. La page de validation lance l’export depuis vos vrais projets, sans console ni commande.
