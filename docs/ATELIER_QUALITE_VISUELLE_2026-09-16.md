> Suite autorisée : [export path tracing intégré, contrôles et validation matérielle](ATELIER_PATH_TRACING_2026-09-16.md). Les images de ce rapport restent des rendus raster.

# Atelier — qualité visuelle, 16 septembre 2026

Preview locale uniquement. Interface conservée ; pas de nouveau catalogue, cuisine, import ou fournisseur. Le photoréalisme n’est pas déclaré validé.

## Diagnostic du chemin effectif

`Real3DScene → SceneCapture → capturePresentation` rendait une passe WebGL, puis une conversion HDR vers l’affichage par `OutputPass`. Le PNG haute résolution ne calculait ni lumière indirecte, ni occlusion de contact, ni environnement de réflexion. La capture locale calculait aussi inutilement les guides destinés au fournisseur IA.

Dans la pièce cotée effectivement chargée : ambiante 1,76, hémisphérique 1,21, soleil 0,975 ; 27 matériaux standard, 8 avec texture couleur et normale ; aucun environnement de réflexion. Le vitrage était une surface transparente à 50 %. Le soleil utilisait une projection d’ombre de 80 m de côté et un décalage normal de 25 mm, peu adapté aux petits contacts des pieds de mobilier.

La première variante avec réflexion locale ajoutait encore trop de lumière uniforme : conservée comme essai, pas retenue comme amélioration suffisante. La seconde a fait apparaître des stries d’auto-ombrage ; la précision et le biais des ombres de fenêtres ont été corrigés spécifiquement. Les stries marquées sont atténuées ; un léger grain et des approximations d’ombres subsistent.

## Export de présentation

- Même scène, mêmes modèles, textures, teintes, proportions et caméra. Aucune image retouchée ni génération IA.
- Mode **Studio** conservé pour la comparaison. Mode **Présentation** : occlusion GTAO à courte portée, sonde de réflexion de la scène réelle, vitrage physique sur les panneaux existants, anticrénelage MSAA et éclairage local issu des fenêtres.
- Deux échantillons lumineux par fenêtre, au maximum trois fenêtres proches ; cartes d’ombre 1024². Ce sont des approximations d’éclairage de présentation, pas de nouveaux objets ou équipements documentés.
- Les lumières, matériaux de vitrage et ressources supplémentaires sont temporaires et libérés après export. Les couleurs des matériaux et la température du soleil choisi sont conservées. Les réglages de précision et les contrôles architecturaux restent en place.
- Les guides géométriques restent calculés pour le parcours fournisseur existant ; seule la capture locale les omet. Aucun appel fournisseur n’a été lancé.
- Les trous, dalles et couvertures provisoires restent ceux du modèle. L’éclairage ne remplace pas une validation des raccords.

## Mobile

Le manipulateur existant fonctionne au toucher. Le panneau peut être replié ; l’étiquette sur la scène devient un petit repère, tandis que les cotes restent dans l’inspecteur. Les poignées sont agrandies sur les petits écrans. « Fait » est aussi accessible quand les propriétés sont repliées.

Preuve tactile à 390 px : scène de 230 px ouverte, 456 px repliée ; déplacement X 2 → 2,45 m avec panneau ouvert, Annuler/Refaire exacts ; déplacement X 2 → 2,20 m replié, Fait, sauvegarde, rechargement exact. Les coordonnées ont ensuite été rétablies par les champs existants. Dimensions et plan source conservés.

Le harnais tactile a écrit les assertions finales et sa vidéo ; son processus a ensuite retourné 143 à la fermeture. Ce code de sortie n’est pas présenté comme un succès du processus. Les étapes et l’état sauvegardé sont vérifiables dans la preuve JSON et la vidéo.

## Limites techniques

Le rendu reste une rasterisation WebGL : GTAO ne calcule pas les rebonds lumineux diffus et ne connaît que la géométrie visible à l’écran. Une sonde de réflexion unique ne donne pas la parallaxe exacte de chaque objet. Deux échantillons par fenêtre ne constituent pas une intégration continue de lumière de surface.

L’ajout minimal pour dépasser ces limites serait une passe de lancer de chemins **réservée à l’export**, alimentée par la même scène et la même caméra, avec budget d’échantillons et exécution sur un GPU adapté. Elle ne demande pas de refaire l’atelier ni l’import. Aucune dépendance supplémentaire, installation système ou calcul de ce type n’a été lancé sur le serveur de production.

## Ressources et vérifications

Builds isolés successifs ; commandes lourdes à priorité réduite, limitées aux CPU 0 et 1. Un seul navigateur et un seul export à la fois. Pas de boucle d’accumulation permanente ; résolution de présentation bornée à 1600 px sur ordinateur, 1200 px sur mobile, sonde 128².

Mesures navigateur réalisées sous Chromium avec rendu logiciel et affinité CPU limitée : elles ne certifient pas la fluidité sur un téléphone physique. Les mesures avant/après export servent à vérifier l’absence de passes lourdes persistantes dans l’édition.

## Comparaisons livrées

| Scène | Résolution identique avant/après | Studio | Présentation |
|---|---|---:|---:|
| Pièce cotée | 1600 × 903 | 1.25 s | 11.88 s |
| Maison importée | 1600 × 889 | 3.40 s | 17.96 s |

Temps du calcul et de l’encodage PNG, hors délai d’interface et téléchargement. Les journaux JSON contiennent aussi ces délais et les matrices exactes des caméras, identiques dans chaque paire. La maison utilise sa Vue personnalisée 6.

Sur le même mur sans texture de la pièce cotée (ROI 420,190–760,410), la luminance moyenne passe de 218 à 207,2 ; P95−P05 passe de 0 à 15 niveaux. Cette mesure montre une modulation locale de lumière, pas une validation du réalisme.

Les deux projets ont été rechargés après export, puis une largeur modifiée et annulée par l’inspecteur. Plan et éditions correspondent exactement à l’aménagement sauvegardé.

**33 tests ciblés réussis**, ESLint ciblé sans erreur. Build final `tQL5l53ThjMDKp2ozJIE_`, sortie 0 ; 677 fichiers source identiques au worktree. Les tests tactiles ont utilisé le build 2 avec les mêmes fichiers d’interface ; seul le calcul des ombres à l’export a changé dans le build 3.

Galerie : http://localhost:3002/revue-livraison/atelier-qualite.html

Aucun nouvel appel payant, aucune installation système, aucune modification de production ou d’aidarasa, aucun déploiement.

Code livré : `c1dd554`. Galerie vérifiée dans Chromium à 1280 et 390 px : images décodées, comparateur utilisable au clavier, pas de débordement horizontal, 19 ressources en HTTP 200. Les builds et captures n’ont pas été exécutés concurremment.
