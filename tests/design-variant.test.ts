import assert from "node:assert/strict";
import test from "node:test";
import { isDesignVariantShape, validateDesignVariantAgainstCatalog } from "../src/lib/design/design-variant.ts";
import type { DesignSuggestionInput } from "../src/lib/design/types.ts";
import type { DesignVariant } from "../src/lib/3d/types.ts";
import { canUndo, commitSceneEdit, createEditHistory, redo, undo } from "../src/lib/3d/edit-history.ts";
import { applySceneEditOperation, editedEntityIds, hasSceneEdits, validateDesignVariantApplication } from "../src/lib/3d/scene-edits.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import type { FurniturePlacement, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Room, Wall } from "../src/types/index.ts";

// Couvre DesignVariant (Imagine ✨ V1) à deux niveaux : validation pure (forme + contre catalogue,
// voir design-variant.ts) et application dans SceneEdits (voir scene-edits.ts,
// "design-variant-apply") — jamais l'architecture, toujours undoable/autosaved/rejetant les
// identifiants inconnus, jamais de mutation du ProjectPlan. Le fournisseur IA lui-même (generate)
// est couvert par design-suggestion-service.test.ts.

const ROOM: Room = { id: "room-1", name: "Salon", type: "salon", position: { x: 2, y: 2 }, confidence: 0.9 };
const WALL: Wall = { id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 };
const EXISTING_FURNITURE: FurniturePlacement = { entityId: "f1", entityType: "furniture", assetId: "asset-sofa-placeholder", transform: { position: { x: 1, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } }, confidence: 0.8 };

function editContext(): SceneEditContext {
  return { placements: [EXISTING_FURNITURE], levelIds: [], catalog: demoFurnitureCatalog, walls: [WALL], openings: [], rooms: [ROOM], unit: "m" };
}

function suggestionInput(): DesignSuggestionInput {
  return {
    room: { roomId: ROOM.id, roomName: ROOM.name, roomType: ROOM.type },
    catalog: {
      wallMaterials: [{ id: "paint-warm-white", name: "Blanc chaud", category: "Peinture" }],
      roomMaterials: [{ id: "paint-sand", name: "Sable", category: "Peinture" }],
      furnitureAssets: [{ id: "asset-table-placeholder", name: "Table basse", category: "table", variants: [] }],
      lightingPresets: [{ id: "light-warm-sunset", name: "Chaud" }],
      environmentPresets: [{ id: "env-sunset", name: "Coucher de soleil" }],
      existingFurniture: [{ entityId: "f1", assetId: "asset-sofa-placeholder", variants: [{ id: "velours-ocre", name: "Velours ocre" }] }],
      wallIds: ["wall-1"],
    },
    prompt: "salon japandi chaleureux",
    count: 3,
  };
}

function validVariant(overrides: Partial<DesignVariant> = {}): DesignVariant {
  return { id: "design-variant-1", name: "A — Naturel", summary: "Un salon japandi chaleureux.", roomId: ROOM.id, sourcePrompt: "salon japandi chaleureux", wallMaterials: { "wall-1": "paint-warm-white" }, roomMaterial: "paint-sand", furnitureSuggestions: [{ assetId: "asset-table-placeholder" }], furnitureVariants: { f1: "velours-ocre" }, lightingPresetId: "light-warm-sunset", environmentId: null, createdAt: "2026-01-01T00:00:00.000Z", ...overrides };
}

// --- Validation structurelle + catalogue (couche design/) ---

test("isDesignVariantShape accepte une variante bien formée", () => { assert.equal(isDesignVariantShape(validVariant()), true); });
test("isDesignVariantShape rejette une valeur non-objet ou un champ manquant", () => {
  assert.equal(isDesignVariantShape(null), false);
  assert.equal(isDesignVariantShape({ ...validVariant(), name: "" }), false);
  assert.equal(isDesignVariantShape({ ...validVariant(), wallMaterials: "pas-un-objet" }), false);
});

test("validateDesignVariantAgainstCatalog accepte une variante dont toutes les références existent dans le catalogue transmis", () => {
  assert.equal(validateDesignVariantAgainstCatalog(validVariant(), suggestionInput()), null);
});

test("validateDesignVariantAgainstCatalog rejette un assetId inconnu (jamais inventé)", () => {
  const rejection = validateDesignVariantAgainstCatalog(validVariant({ furnitureSuggestions: [{ assetId: "asset-inexistant" }] }), suggestionInput());
  assert.ok(rejection?.includes("meuble inconnu"));
});

test("validateDesignVariantAgainstCatalog rejette un materialId inconnu", () => {
  const rejection = validateDesignVariantAgainstCatalog(validVariant({ roomMaterial: "materiau-inexistant" }), suggestionInput());
  assert.ok(rejection?.includes("matériau de sol inconnu"));
});

test("validateDesignVariantAgainstCatalog rejette un mur hors du catalogue transmis", () => {
  const rejection = validateDesignVariantAgainstCatalog(validVariant({ wallMaterials: { "wall-inconnu": "paint-warm-white" } }), suggestionInput());
  assert.ok(rejection?.includes("mur inconnu"));
});

test("validateDesignVariantAgainstCatalog rejette une variante qui cible une autre pièce que celle demandée", () => {
  const rejection = validateDesignVariantAgainstCatalog(validVariant({ roomId: "autre-piece" }), suggestionInput());
  assert.equal(rejection, "la variante ne cible pas la pièce demandée");
});

// --- Application dans SceneEdits (couche 3d/, "design-variant-apply") ---

test("validateDesignVariantApplication accepte une variante valide contre le contexte réel", () => {
  assert.equal(validateDesignVariantApplication(editContext(), validVariant()), null);
});

test("appliquer une DesignVariant écrit matériaux/mobilier/lumière dans SceneEdits, en une seule opération undoable/redoable", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(commit.rejected, null);
  assert.equal(commit.history.present.wallMaterials["wall-1"], "paint-warm-white");
  assert.equal(commit.history.present.roomMaterials["room-1"], "paint-sand");
  assert.equal(commit.history.present.furnitureVariants.f1, "velours-ocre");
  assert.equal(commit.history.present.lightingId, "light-warm-sunset");
  assert.equal(commit.history.present.addedFurniture.length, 1);
  assert.equal(commit.history.present.addedFurniture[0].assetId, "asset-table-placeholder");
  assert.equal(canUndo(commit.history), true);
  const undone = undo(commit.history);
  assert.equal(hasSceneEdits(undone.present), false);
  const redone = redo(undone);
  assert.equal(redone.present.wallMaterials["wall-1"], "paint-warm-white");
});

test("appliquer une DesignVariant NE modifie jamais l'architecture : aucun champ de mur/ouverture/pièce n'est touché", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(commit.rejected, null);
  assert.deepEqual(commit.history.present.walls, {});
  assert.deepEqual(commit.history.present.openings, {});
});

test("appliquer une DesignVariant référençant un assetId inconnu est refusée, jamais inventée, historique inchangé", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant({ furnitureSuggestions: [{ assetId: "asset-inexistant" }] }) }, editContext());
  assert.notEqual(commit.rejected, null);
  assert.equal(commit.history, history);
});

test("appliquer une DesignVariant référençant un materialId inconnu est refusée", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant({ wallMaterials: { "wall-1": "materiau-inexistant" } }) }, editContext());
  assert.notEqual(commit.rejected, null);
});

test("appliquer une variante ciblant une pièce inconnue est refusée", () => {
  const history = createEditHistory();
  const commit = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant({ roomId: "piece-inconnue" }) }, editContext());
  assert.deepEqual(commit, { history, rejected: "pièce inconnue" });
});

test("appliquer deux fois la MÊME variante est refusé (jamais un doublon de mobilier suggéré)", () => {
  const history = createEditHistory();
  const first = commitSceneEdit(history, { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(first.rejected, null);
  const ctxWithApplied: SceneEditContext = { ...editContext(), placements: [...editContext().placements, ...first.history.present.addedFurniture] };
  const second = commitSceneEdit(first.history, { kind: "design-variant-apply", variant: validVariant() }, ctxWithApplied);
  assert.equal(second.rejected, "cette variante est déjà appliquée");
});

test("le signal d'autosave reflète l'application d'une DesignVariant comme tout autre commit", () => {
  const commit = commitSceneEdit(createEditHistory(), { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(hasSceneEdits(commit.history.present), true);
  assert.ok(editedEntityIds(commit.history.present).includes("wall-1"));
  assert.ok(editedEntityIds(commit.history.present).includes("room-1"));
});

test("appliquer une DesignVariant ne mute jamais les placements existants transmis en contexte (équivalent du ProjectPlan)", () => {
  const original = structuredClone(EXISTING_FURNITURE);
  const commit = commitSceneEdit(createEditHistory(), { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(commit.rejected, null);
  assert.deepEqual(EXISTING_FURNITURE, original);
});

// --- Prévisualisation SANS commit (aucune pollution undo/redo) ---

test("prévisualiser une variante via applySceneEditOperation directement ne touche jamais l'historique : c'est l'appelant qui décide de committer ou non", () => {
  const history = createEditHistory();
  const before = history.present;
  const preview = applySceneEditOperation(history.present, { kind: "design-variant-apply", variant: validVariant() }, editContext());
  assert.equal(preview.ok, true);
  assert.ok(preview.ok && preview.edits.wallMaterials["wall-1"] === "paint-warm-white"); // la preview reflète bien la variante...
  // ...mais l'historique original n'a reçu AUCUNE entrée : même référence qu'avant, ni past, ni
  // changement de present — c'est l'appelant (commit() côté UI) qui déciderait de committer.
  assert.equal(history.present, before);
  assert.equal(canUndo(history), false);
  assert.equal(hasSceneEdits(history.present), false);
});

test("annuler une prévisualisation (ne jamais committer le résultat) laisse l'état réel strictement identique à l'original", () => {
  const history = createEditHistory();
  const before = history.present;
  applySceneEditOperation(history.present, { kind: "design-variant-apply", variant: validVariant() }, editContext());
  // "Annuler" côté UI n'est qu'un abandon de la variante prévisualisée (voir Real3DScene.tsx,
  // setPreviewVariant(null)) : aucun appel à commitSceneEdit n'a jamais eu lieu, `history.present`
  // reste donc la MÊME référence qu'avant la prévisualisation.
  assert.equal(history.present, before);
});
