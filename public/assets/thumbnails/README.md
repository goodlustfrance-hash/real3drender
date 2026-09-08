# Miniatures produit

Point d'intégration des vraies miniatures de mobilier (`AssetDefinition.thumbnailRef` /
`FurnitureAssetRef.thumbnailRef`, voir `src/lib/3d/types.ts`).

Aucune miniature réelle n'est versionnée à ce jour : `AddFurniturePanel` affiche à la
place un carré coloré portant l'initiale du nom — une miniature honnête, pas une fausse
photo produit (voir `AssetThumb` dans `src/components/3d/AddFurniturePanel.tsx`).

## Ajouter une vraie miniature

1. Déposer le fichier ici, par exemple `public/assets/thumbnails/canape-arc.jpg`.
   Comme pour un modèle GLB, aucune URL `http://`, `https://` ou `//cdn` n'est acceptée :
   `isLocalModelRef` (`src/lib/3d/furniture.ts`) rejette toute référence distante, y
   compris pour `thumbnailRef`.
2. Renseigner `thumbnailRef: "/assets/thumbnails/canape-arc.jpg"` sur l'entrée du
   catalogue (`src/lib/3d/furniture-catalog.ts`).
3. Vérifier avec `describeAssetRefProblem(asset)` — `null` si l'entrée est exploitable.

Format recommandé : carré, 512×512px, JPG ou WebP, fond neutre, produit centré.
