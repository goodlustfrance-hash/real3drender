# Assets 3D locaux

Ce dossier est le **point d'intégration** des modèles GLTF/GLB du mobilier.

Aucun modèle réel n'est versionné à ce jour : le catalogue de démonstration
(`src/lib/3d/furniture-catalog.ts`) ne contient que des placeholders.

## Ajouter un vrai asset

1. Déposer le fichier ici, par exemple `public/models/canape.glb`.
   Aucune URL `http://`, `https://` ou `//cdn` n'est acceptée : `isLocalModelRef`
   (`src/lib/3d/furniture.ts`) rejette toute référence distante à l'exécution.

2. Déclarer l'entrée dans le catalogue (`src/lib/3d/furniture-catalog.ts`) :

   ```ts
   {
     id: "asset-canape-gltf",
     kind: "gltf",
     format: "glb",
     name: "Canapé",
     modelRef: "/models/canape.glb",
     thumbnailRef: "/assets/thumbnails/canape.jpg", // facultatif, voir public/assets/thumbnails/
     nominalDimensions: { width: 2.1, depth: 0.9, height: 0.75 },
     manufacturer: "Nom du fabricant", // facultatif — Phase 4, Asset & Material Foundation
     sku: "REF-1234", // facultatif
     variants: [{ id: "lin-naturel", name: "Lin naturel", materialRef: "tissu-lin" }],
     metadata: { unit: "m", origine: "local" },
   }
   ```

3. Vérifier l'entrée avec `describeAssetRefProblem(asset)` — elle renvoie `null`
   si l'asset est exploitable, sinon la raison du refus.

Aucune autre modification n'est nécessaire : `furnitureRenderPlan` bascule seule
sur le chemin GLTF, et la transformation (position, rotation, échelle) est portée
par le groupe parent, identique au chemin placeholder.

## Caractéristiques attendues du premier GLB réel

Le pipeline (chargement, fallback, transformation) est prêt et audité (Phase 4 —
Asset & Material Foundation) ; seul un modèle réel manque. Pour qu'il s'intègre sans
réglage supplémentaire :

- **Format** : `.glb` (binaire, textures et matériaux inclus dans un seul fichier).
- **Origine du modèle** : au centre de la base de l'objet (le point qui touche le
  sol), jamais au centre vertical — le groupe parent positionne l'objet par ce point,
  exactement comme le fait le placeholder actuel (`PlaceholderModel`).
- **Orientation** : Y vertical (Y-up), à plat, face "avant" logique vers +Z.
- **Échelle** : unités réelles en mètres (un canapé de 2,1 m de large doit mesurer
  2.1 dans le fichier), cohérente avec `nominalDimensions`.
- **Complexité** : raisonnable pour un rendu temps réel (quelques dizaines de
  milliers de triangles maximum, textures 2K maximum).
- **Licence** : claire et vérifiable (achat avec droits d'usage commercial, ou
  CC0/domaine public) — à confirmer explicitement avant tout ajout au catalogue.

## `diagnostic-invalid.glb`

Fichier **volontairement corrompu**. Ce n'est pas un modèle : il ne sert qu'à
vérifier que le chemin d'erreur (Suspense + ModelErrorBoundary) retombe sur le
placeholder sans exception ni boucle de rendu. Ne pas le référencer ailleurs.
