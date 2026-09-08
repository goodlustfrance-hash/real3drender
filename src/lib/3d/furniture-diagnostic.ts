import type { FurnitureAssetRef, FurniturePlacement } from "./types";

/** Catalogue de diagnostic — jamais utilisé par le produit. Il pointe vers un fichier local
 *  volontairement corrompu afin de valider en conditions réelles que le chemin GLTF retombe
 *  sur le placeholder sans exception ni boucle de rendu.
 *  Aucun modèle réel n'étant versionné, c'est le seul chargement GLTF observable aujourd'hui. */
export const DIAGNOSTIC_INVALID_MODEL_REF = "/models/diagnostic-invalid.glb";

export const diagnosticGltfCatalog: FurnitureAssetRef[] = [
  { id: "asset-diagnostic-gltf", kind: "gltf", format: "glb", name: "Asset GLTF (diagnostic)", modelRef: DIAGNOSTIC_INVALID_MODEL_REF, category: "diagnostic", nominalDimensions: { width: 1.4, depth: 0.7, height: 0.8 }, variants: [{ id: "neutre", name: "Neutre" }], metadata: { unit: "m", origine: "fixture-invalide" } },
];

/** Deux placements du même fichier, un par niveau : la convention d'axes et le rattachement
 *  au niveau se vérifient sans ajouter un second asset. */
export const diagnosticGltfFurniture: FurniturePlacement[] = [
  { entityId: "furniture-gltf-rdc", entityType: "furniture", levelId: "level-0", assetId: "asset-diagnostic-gltf", transform: { position: { x: 4.5, y: 2.6, space: "plan" }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, variant: "neutre", confidence: 1, provenance: { source: "user" } },
  { entityId: "furniture-gltf-etage", entityType: "furniture", levelId: "level-1", assetId: "asset-diagnostic-gltf", transform: { position: { x: 2.4, y: 1.4, space: "plan" }, elevationZ: 0, rotationZ: Math.PI / 2, scale: { x: 1.5, y: 1, z: 2 } }, variant: "neutre", confidence: 1, provenance: { source: "user" } },
];
