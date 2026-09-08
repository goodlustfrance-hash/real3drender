import assert from "node:assert/strict";
import test from "node:test";
import { buildEntityPanelView, TYPE_LABEL } from "../src/lib/3d/entity-panel-view.ts";
import type { ResolvedEntity } from "../src/lib/3d/types.ts";

function wall(overrides: Partial<ResolvedEntity> = {}): ResolvedEntity {
  return { entityId: "wall-1", entityType: "wall", unit: "m", height: 2.5, heightStatus: "known", thickness: 0.2, thicknessStatus: "known", ...overrides };
}

test("le titre retombe sur le libellé du type quand l'entité n'a pas de nom (mur, porte, fenêtre)", () => {
  assert.equal(buildEntityPanelView(wall(), "simple").title, TYPE_LABEL.wall);
  assert.equal(buildEntityPanelView({ entityId: "d1", entityType: "door", unit: "m" }, "simple").title, "Porte");
});

test("le titre utilise le nom de l'entité quand il existe (mobilier, pièce)", () => {
  const view = buildEntityPanelView({ entityId: "f1", entityType: "furniture", unit: "m", name: "Canapé" }, "simple");
  assert.equal(view.title, "Canapé");
});

test("showTechnicalDetails est vrai en Mode Pro et faux en Mode Simple, quel que soit le type d'entité", () => {
  assert.equal(buildEntityPanelView(wall(), "pro").showTechnicalDetails, true);
  assert.equal(buildEntityPanelView(wall(), "simple").showTechnicalDetails, false);
});

test("aucune mention 'À confirmer' quand heightStatus est 'known', dans aucun des deux modes", () => {
  const known = wall({ heightStatus: "known" });
  assert.equal(buildEntityPanelView(known, "simple").heightEstimateLabel, null);
  assert.equal(buildEntityPanelView(known, "pro").heightEstimateLabel, null);
});

test("heightStatus 'preview-default' ou 'derived-from-level' affiche 'À confirmer : <valeur> <unité>' avec la hauteur courante, dans les deux modes", () => {
  for (const heightStatus of ["preview-default", "derived-from-level"] as const) {
    const entity = wall({ heightStatus, height: 2.5 });
    for (const mode of ["simple", "pro"] as const) {
      const label = buildEntityPanelView(entity, mode).heightEstimateLabel;
      assert.equal(label, "À confirmer : 2.5 m — vous pouvez la corriger.");
    }
  }
});

test("thicknessStatus 'unknown' affiche une mention 'À confirmer' pour l'épaisseur ; 'known' n'en affiche aucune", () => {
  const unknown = wall({ thicknessStatus: "unknown", thickness: 0.18 });
  assert.equal(buildEntityPanelView(unknown, "simple").thicknessEstimateLabel, "À confirmer : 0.18 m — vous pouvez la corriger.");
  const known = wall({ thicknessStatus: "known" });
  assert.equal(buildEntityPanelView(known, "simple").thicknessEstimateLabel, null);
});

test("les statuts estimés ne s'appliquent jamais à une entité qui n'est pas un mur (porte, mobilier)", () => {
  const door: ResolvedEntity = { entityId: "d1", entityType: "door", unit: "m", positionStatus: "derived-from-host-wall" };
  const furniture: ResolvedEntity = { entityId: "f1", entityType: "furniture", unit: "m" };
  assert.equal(buildEntityPanelView(door, "simple").heightEstimateLabel, null);
  assert.equal(buildEntityPanelView(door, "simple").thicknessEstimateLabel, null);
  assert.equal(buildEntityPanelView(furniture, "simple").heightEstimateLabel, null);
});

test("une hauteur estimée absente (height undefined) ne produit aucune étiquette, même avec un statut non 'known'", () => {
  const entity = wall({ heightStatus: "preview-default", height: undefined });
  assert.equal(buildEntityPanelView(entity, "simple").heightEstimateLabel, null);
});
