import assert from "node:assert/strict";
import test from "node:test";
import { canRedo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { applyFurnitureEdits, hasSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import { assetCatalog, findAssetDefinition } from "../src/lib/3d/asset-catalog.ts";
import { findMaterialDefinition, materialCatalog } from "../src/lib/3d/material-catalog.ts";
import type { FurniturePlacement, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Room, Wall } from "../src/types/index.ts";

// Ce fichier couvre la fondation "Materials + Asset Catalog" : ajout/suppression de mobilier et
// application d'un matériau de mur, tous les trois via le moteur d'édition réel
// (commitSceneEdit/applySceneEditOperation), jamais un chemin parallèle. Aucun de ces mécanismes
// n'existait avant cette étape.

const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const OTHER_WALL: Wall = { id: "wall-2", start: { x: 0, y: 0 }, end: { x: 0, y: 3 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const ROOM: Room = { id: "room-1", name: "Séjour", type: "living", position: { x: 0, y: 0 }, dimensions: { width: 4, height: 3 }, confidence: 0.9 };
const EXISTING_PLACEMENT: FurniturePlacement = { entityId: "furniture-existing", entityType: "furniture", assetId: "asset-table-placeholder", transform: { position: { x: 1, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };
// asset-sofa-placeholder est le seul asset du catalogue de démonstration à porter de vraies
// variantes ("lin-naturel"/"velours-ocre", voir furniture-catalog.ts) : utilisé spécifiquement
// pour les tests furniture-variant ci-dessous.
const VARIANT_PLACEMENT: FurniturePlacement = { entityId: "furniture-sofa-1", entityType: "furniture", assetId: "asset-sofa-placeholder", transform: { position: { x: 3, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };

function context(): SceneEditContext {
  return { placements: [EXISTING_PLACEMENT, VARIANT_PLACEMENT], levelIds: [], catalog: demoFurnitureCatalog, walls: [WALL, OTHER_WALL], openings: [], rooms: [ROOM], unit: "m" };
}

function newPlacement(id: string): FurniturePlacement {
  return { entityId: id, entityType: "furniture", assetId: "asset-sofa-placeholder", transform: { position: { x: 2, y: 2 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, provenance: { source: "user" } };
}

// --- Catalogue ---

test("le catalogue d'assets réellement disponible contient les 17 placeholders, les modèles GLTF existants, 7 modules de cuisine et les collections générique, Poly Haven et Kenney", () => {
  // 85 entrées historiques + 41 génériques + 63 Poly Haven + 55 Kenney = 244 : les collections
  // ajoutées par lots entrent dans la bibliothèque du Studio, plus seulement dans l'éditeur de tracé.
  assert.equal(assetCatalog.length, 244);
  assert.equal(assetCatalog.filter(a=>a.id.startsWith("asset-generic-")).length,41);
  assert.equal(assetCatalog.filter(a=>a.id.startsWith("asset-ph-")).length,63);
  assert.equal(assetCatalog.filter(a=>a.id.startsWith("asset-kenney-")).length,55);
  assert.equal(assetCatalog.filter(a=>a.id.startsWith("asset-kitchen-")&&!a.id.endsWith("placeholder")).length,7);
  assert.ok(assetCatalog.every((asset) => demoFurnitureCatalog.some((source) => source.id === asset.id)));
  // Ordre d'affichage (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 3) : la collection
  // contemporaine d'abord, les placeholders en dernier — vérifié sur le catalogue RÉEL, jamais sur
  // une liste d'identifiants recopiée dans le test.
  // Ordre étendu à l'étape "CONSOLIDATION PRODUIT" (points 18-19) : Premium, puis contemporain,
  // puis les autres modèles réels, puis les placeholders, puis les assets retirés (datés,
  // scolaires, victoriens) — vérifié sur le catalogue RÉEL, jamais sur une liste recopiée.
  const rank = (id: string) => {
    const source = demoFurnitureCatalog.find((asset) => asset.id === id);
    if (source?.metadata?.retired === true) return 4;
    if (source?.metadata?.premium === true) return 0;
    if (source?.metadata?.style === "contemporain") return 1;
    return source?.kind === "gltf" ? 2 : 3;
  };
  const ranks = assetCatalog.map((asset) => rank(asset.id));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), "le catalogue affiché doit rester trié par rang");
  assert.equal(ranks.filter((value) => value === 0).length, 34, "34 modèles Premium réellement livrés");
  assert.equal(ranks.filter((value) => value === 1).length, 15, "15 modèles de la collection contemporaine");
  // 3 modèles datés + la cuisinière retirée à l'étape "FINAL PRODUCT PASS" (point 11).
  assert.equal(ranks.filter((value) => value === 4).length, 4, "4 modèles retirés de la collection active");
  assert.equal(rank(assetCatalog[0].id), 0, "un modèle Premium ouvre le catalogue");
});

test("findAssetDefinition renvoie undefined pour un identifiant inconnu, jamais une exception", () => {
  assert.equal(findAssetDefinition("asset-inconnu"), undefined);
  assert.equal(findAssetDefinition("asset-sofa-placeholder")?.category, "Canapés");
});

// Étape "MASTER PRODUCT PASS", point 9 : le catalogue contient désormais aussi des matériaux
// texturés PBR réels (Bois/Pierre/Carrelage/Béton/Métal/Tissu, voir MEDIA-SOURCES.md pour la
// provenance CC0 ambientCG) en plus des couleurs de peinture unies — jamais une texture référencée
// qui ne serait pas réellement versionnée sous public/assets/textures/.
test("le catalogue de matériaux contient des couleurs de peinture ET des matériaux texturés PBR réels", () => {
  assert.ok(materialCatalog.length > 0);
  assert.ok(materialCatalog.every((material) => typeof material.baseColor === "string" && material.baseColor.startsWith("#")));
  const painted = materialCatalog.filter((material) => material.category === "Peinture");
  const textured = materialCatalog.filter((material) => material.textures);
  assert.ok(painted.length > 0);
  assert.ok(textured.length > 0);
  // Une peinture est une teinte LIBREMENT choisie : c'est sa vraie règle produit (point 14), pas
  // l'absence de texture. « Enduit à la chaux » est bien un fini de mur peint, avec un grain réel.
  assert.ok(painted.every((material) => material.tintable === true), "toute peinture doit être recolorable");
  for (const material of textured) {
    assert.ok(material.textures?.colorMapRef?.startsWith("/assets/textures/"));
  }
});

test("findMaterialDefinition renvoie undefined pour un identifiant inconnu, jamais une exception", () => {
  assert.equal(findMaterialDefinition("materiau-inconnu"), undefined);
});

// --- Ajout de mobilier ---

test("furniture-add : un asset connu est accepté, apparaît dans addedFurniture et est undoable/redoable", () => {
  const history = createEditHistory();
  const placement = newPlacement("furniture-new-1");
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.addedFurniture, [placement]);
  assert.equal(hasSceneEdits(commit.history.present), true);

  const rendered = applyFurnitureEdits([EXISTING_PLACEMENT], commit.history.present);
  assert.equal(rendered.length, 2);
  assert.ok(rendered.some((item) => item.entityId === "furniture-new-1"));

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.addedFurniture, []);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], undone.present).length, 1);
  assert.equal(canRedo(undone), true);

  const redone = redo(undone);
  assert.deepEqual(redone.present.addedFurniture, [placement]);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], redone.present).length, 2);
});

test("furniture-add : un meuble ajouté reste ensuite déplaçable (le contexte doit le reconnaître comme un placement connu)", () => {
  const history = createEditHistory();
  const placement = newPlacement("furniture-new-2");
  const added = commitSceneEdit(history, { kind: "furniture-add", placement }, context()).history;
  // Le contexte d'édition réel (Real3DScene.tsx) inclut addedFurniture dans `placements` — on le
  // reproduit ici pour vérifier que la transformation d'un meuble ajouté est bien acceptée.
  const ctxWithAdded: SceneEditContext = { ...context(), placements: [EXISTING_PLACEMENT, ...added.present.addedFurniture] };
  const moved = commitSceneEdit(added, { kind: "furniture-transform", entityId: "furniture-new-2", patch: { position: { x: 5, y: 5 } } }, ctxWithAdded);
  assert.equal(moved.rejected, null);
  const rendered = applyFurnitureEdits([EXISTING_PLACEMENT], moved.history.present);
  assert.deepEqual(rendered.find((item) => item.entityId === "furniture-new-2")?.transform.position, { x: 5, y: 5 });
});

test("furniture-add : un asset inconnu est refusé proprement, sans exception, sans modifier l'historique", () => {
  const history = createEditHistory();
  const placement = { ...newPlacement("furniture-new-3"), assetId: "asset-totalement-inconnu" };
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context());
  assert.notEqual(commit.rejected, null);
  assert.equal(commit.history, history);
});

test("furniture-add : un identifiant déjà utilisé (collision) est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement: newPlacement("furniture-existing") }, context());
  assert.notEqual(commit.rejected, null);
});

test("furniture-add : une transformation non finie est refusée", () => {
  const history = createEditHistory();
  const placement = { ...newPlacement("furniture-new-4"), transform: { position: { x: Number.NaN, y: 0 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };
  const commit = commitSceneEdit(history, { kind: "furniture-add", placement }, context());
  assert.notEqual(commit.rejected, null);
});

// --- Suppression de mobilier ---

test("furniture-delete : un meuble existant (issu du plan) est masqué, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-delete", entityId: "furniture-existing" }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.deletedFurniture, ["furniture-existing"]);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], commit.history.present).length, 0);

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.deletedFurniture, []);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], undone.present).length, 1);

  const redone = redo(undone);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], redone.present).length, 0);
});

test("furniture-delete : un meuble ajouté par l'utilisateur peut lui aussi être supprimé puis restauré par annuler", () => {
  const history = createEditHistory();
  const placement = newPlacement("furniture-new-5");
  const added = commitSceneEdit(history, { kind: "furniture-add", placement }, context()).history;
  const ctxWithAdded: SceneEditContext = { ...context(), placements: [EXISTING_PLACEMENT, ...added.present.addedFurniture] };
  const deleted = commitSceneEdit(added, { kind: "furniture-delete", entityId: "furniture-new-5" }, ctxWithAdded);
  assert.equal(deleted.rejected, null);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], deleted.history.present).some((item) => item.entityId === "furniture-new-5"), false);
  const undone = undo(deleted.history);
  assert.equal(applyFurnitureEdits([EXISTING_PLACEMENT], undone.present).some((item) => item.entityId === "furniture-new-5"), true);
});

test("furniture-delete : un identifiant inconnu est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-delete", entityId: "furniture-inconnu" }, context());
  assert.notEqual(commit.rejected, null);
});

test("furniture-delete : supprimer deux fois le même meuble est un no-op stable (même référence d'edits)", () => {
  const history = createEditHistory();
  const first = commitSceneEdit(history, { kind: "furniture-delete", entityId: "furniture-existing" }, context()).history;
  const second = commitSceneEdit(first, { kind: "furniture-delete", entityId: "furniture-existing" }, context());
  assert.equal(second.history, first);
});

// --- Matériau de mur ---

test("wall-material : appliquer un matériau connu à un mur, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-sage-green" }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.wallMaterials, { "wall-1": "paint-sage-green" });

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.wallMaterials, {});
  const redone = redo(undone);
  assert.deepEqual(redone.present.wallMaterials, { "wall-1": "paint-sage-green" });
});

test("wall-material : changer de matériau remplace la valeur précédente, sans affecter les autres murs", () => {
  let history = createEditHistory();
  history = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-sage-green" }, context()).history;
  history = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-2", materialId: "paint-terracotta" }, context()).history;
  history = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-charcoal" }, context()).history;
  assert.deepEqual(history.present.wallMaterials, { "wall-1": "paint-charcoal", "wall-2": "paint-terracotta" });
});

test("wall-material : materialId null retire l'assignation existante", () => {
  const history = createEditHistory();
  const applied = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-sand" }, context()).history;
  const removed = commitSceneEdit(applied, { kind: "wall-material", entityId: "wall-1", materialId: null }, context());
  assert.equal(removed.rejected, null);
  assert.deepEqual(removed.history.present.wallMaterials, {});
});

test("wall-material : un mur inconnu est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-inconnu", materialId: "paint-sand" }, context());
  assert.notEqual(commit.rejected, null);
});

test("wall-material : un identifiant de matériau inconnu du catalogue est accepté au commit (forme valide) — le repli sûr a lieu au rendu, pas ici", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "materiau-jamais-catalogue" }, context());
  assert.equal(commit.rejected, null);
  // Le rendu (WallMesh) retombe sur le matériau par défaut : on vérifie ici la moitié "sans
  // exception" en confirmant que le catalogue ne connaît vraiment pas cet identifiant.
  assert.equal(findMaterialDefinition("materiau-jamais-catalogue"), undefined);
});

// --- Matériau de sol (Phase 4 — Asset & Material Foundation) ---

test("room-material : appliquer un matériau connu au sol d'une pièce, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "room-material", entityId: "room-1", materialId: "paint-sage-green" }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.roomMaterials, { "room-1": "paint-sage-green" });

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.roomMaterials, {});
  const redone = redo(undone);
  assert.deepEqual(redone.present.roomMaterials, { "room-1": "paint-sage-green" });
});

test("room-material : materialId null retire l'assignation existante, sans toucher wallMaterials", () => {
  const history = createEditHistory();
  let applied = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-terracotta" }, context()).history;
  applied = commitSceneEdit(applied, { kind: "room-material", entityId: "room-1", materialId: "paint-sand" }, context()).history;
  const removed = commitSceneEdit(applied, { kind: "room-material", entityId: "room-1", materialId: null }, context());
  assert.equal(removed.rejected, null);
  assert.deepEqual(removed.history.present.roomMaterials, {});
  assert.deepEqual(removed.history.present.wallMaterials, { "wall-1": "paint-terracotta" });
});

test("room-material : une pièce inconnue est refusée", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "room-material", entityId: "room-inconnue", materialId: "paint-sand" }, context());
  assert.notEqual(commit.rejected, null);
});

// --- Variante de mobilier (Phase 4 — Asset & Material Foundation) ---

test("furniture-variant : appliquer une variante réelle de l'asset résolu, undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-variant", entityId: "furniture-sofa-1", variantId: "velours-ocre" }, context());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.furnitureVariants, { "furniture-sofa-1": "velours-ocre" });

  const undone = undo(commit.history);
  assert.deepEqual(undone.present.furnitureVariants, {});
  const redone = redo(undone);
  assert.deepEqual(redone.present.furnitureVariants, { "furniture-sofa-1": "velours-ocre" });
});

test("furniture-variant : une variante qui n'existe pas réellement pour cet asset est refusée (jamais simulée)", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-variant", entityId: "furniture-sofa-1", variantId: "variante-inventee" }, context());
  assert.notEqual(commit.rejected, null);
  assert.deepEqual(commit.history.present.furnitureVariants, {});
});

test("furniture-variant : un asset sans aucune variante (asset-table-placeholder) refuse toute valeur", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-variant", entityId: "furniture-existing", variantId: "quoi-que-ce-soit" }, context());
  assert.notEqual(commit.rejected, null);
});

test("furniture-variant : un meuble inconnu est refusé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "furniture-variant", entityId: "furniture-inconnu", variantId: "lin-naturel" }, context());
  assert.notEqual(commit.rejected, null);
});

test("furniture-variant : variantId null retire l'assignation existante", () => {
  const history = createEditHistory();
  const applied = commitSceneEdit(history, { kind: "furniture-variant", entityId: "furniture-sofa-1", variantId: "lin-naturel" }, context()).history;
  const removed = commitSceneEdit(applied, { kind: "furniture-variant", entityId: "furniture-sofa-1", variantId: null }, context());
  assert.equal(removed.rejected, null);
  assert.deepEqual(removed.history.present.furnitureVariants, {});
});

// --- ProjectPlan jamais muté ---

test("ajout, suppression et matériau de mur ne modifient jamais les objets source (Wall/FurniturePlacement)", () => {
  const wallSnapshot = structuredClone(WALL);
  const placementSnapshot = structuredClone(EXISTING_PLACEMENT);
  let history = createEditHistory();
  const ctx = context();
  history = commitSceneEdit(history, { kind: "furniture-add", placement: newPlacement("furniture-new-6") }, ctx).history;
  history = commitSceneEdit(history, { kind: "furniture-delete", entityId: "furniture-existing" }, ctx).history;
  history = commitSceneEdit(history, { kind: "wall-material", entityId: "wall-1", materialId: "paint-warm-white" }, ctx).history;
  assert.equal(hasSceneEdits(history.present), true);
  assert.deepEqual(WALL, wallSnapshot);
  assert.deepEqual(EXISTING_PLACEMENT, placementSnapshot);
});
