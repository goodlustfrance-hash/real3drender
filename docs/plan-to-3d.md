# ProjectPlan 1.0 et trajectoire 3D

`ProjectPlan.schemaVersion` vaut exactement `"1.0"`. Une évolution incompatible doit créer `2.0` et ne doit pas modifier silencieusement le sens de `1.0`.

## Conventions garanties

- `CoordinateSystem.unit` est l'unité des coordonnées du plan (`m`, `cm` ou `mm`).
- `origin` est l'origine du repère architectural.
- `axisX` et `axisY` sont des vecteurs finis non nuls.
- `positiveX` et `positiveY` documentent le sens positif dans le document.
- L'espace `image` utilise une origine en haut à gauche.
- L'espace `plan` utilise le repère architectural déclaré.
- L'espace `world` est réservé à la future scène 3D.
- `imageToPlan` applique une échelle, un offset puis une rotation en degrés.
- `sourceDimensions` décrit l'image source ; `planDimensions` décrit l'emprise du plan.
- Les pièces utilisent un polygon non auto-intersectant, fermé implicitement par le dernier segment vers le premier, ou des dimensions positives.
- Les surfaces estimées sont strictement positives et leur écart avec l'aire du polygon ne dépasse pas 25%.
- Les murs sont des segments non nuls avec hauteur et altitude de base. Une épaisseur inconnue reste explicitement inconnue.
- Les ouvertures peuvent référencer un mur hôte, un niveau, une position relative et une orientation.
- Chaque entité peut porter une provenance `ai`, `user`, `computed` ou `imported`.
- Les révisions conservent les valeurs originales et les corrections futures.

## Convention de la couche 3D

La couche `src/lib/3d` convertit systématiquement les longueurs vers les mètres avant toute géométrie. Aucune conversion d'unité n'est implicite : chaque fonction reçoit l'unité source.

Three.js utilise le repère suivant : X = droite, Y = hauteur, Z = profondeur. Le plan architectural utilise X = horizontal et Y = vertical dans le plan. La conversion est donc `plan X → monde X`, `plan Y → monde Z` et `elevationZ → monde Y`.

`pixelToPlanCoordinate` applique une échelle, un offset puis une rotation à un pixel source. `planToWorldCoordinate` convertit les coordonnées du plan en mètres et place l'élévation sur l'axe monde Y.

## Trajectoire

```text
2D image / PDF
→ coordonnées plan via imageToPlan
→ ProjectPlan 1.0 validé
→ coordonnées monde avec élévation de niveau
→ future géométrie (murs, ouvertures, pièces)
→ future scène 3D
```

Les composants de démonstration restent client-side et ne construisent encore aucune entité issue d'un `ProjectPlan`. Les escaliers peuvent relier deux niveaux via `connectsToLevelId`, sans implémenter la génération 3D dans cette étape.
