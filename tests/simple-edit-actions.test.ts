import assert from "node:assert/strict";
import test from "node:test";
import { NUDGE_STEP, ROTATE_STEP_DEGREES, growScale, nudgePosition, rotateBy, shrinkScale } from "../src/lib/3d/simple-edit-actions.ts";
import { isFurnitureTransformValid } from "../src/lib/3d/furniture.ts";

test("nudgePosition déplace uniquement dans le plan (x/y), jamais verticalement, selon la direction demandée", () => {
  const start = { x: 1, y: 1 };
  assert.deepEqual(nudgePosition(start, "up"), { x: 1, y: 1 - NUDGE_STEP });
  assert.deepEqual(nudgePosition(start, "down"), { x: 1, y: 1 + NUDGE_STEP });
  assert.deepEqual(nudgePosition(start, "left"), { x: 1 - NUDGE_STEP, y: 1 });
  assert.deepEqual(nudgePosition(start, "right"), { x: 1 + NUDGE_STEP, y: 1 });
});

test("nudgePosition accepte un pas personnalisé et ne mute jamais la position d'origine", () => {
  const start = { x: 0, y: 0 };
  const moved = nudgePosition(start, "right", 1.5);
  assert.deepEqual(moved, { x: 1.5, y: 0 });
  assert.deepEqual(start, { x: 0, y: 0 });
});

test("rotateBy applique un incrément par défaut de 15°, converti en radians", () => {
  const result = rotateBy(0);
  assert.ok(Math.abs(result - (ROTATE_STEP_DEGREES * Math.PI) / 180) < 1e-9);
});

test("rotateBy accepte un delta négatif (rotation dans l'autre sens) et est cumulable", () => {
  const afterRight = rotateBy(0, 15);
  const backToZero = rotateBy(afterRight, -15);
  assert.ok(Math.abs(backToZero) < 1e-9);
});

test("growScale/shrinkScale conservent le ratio x/y/z déjà en place (une échelle non uniforme n'est pas aplatie)", () => {
  const scale = { x: 1, y: 2, z: 0.5 };
  const grown = growScale(scale);
  assert.ok(Math.abs(grown.y / grown.x - 2) < 1e-9);
  assert.ok(Math.abs(grown.z / grown.x - 0.5) < 1e-9);
});

test("growScale et shrinkScale sont inverses l'un de l'autre (aux imprécisions flottantes près)", () => {
  const scale = { x: 1, y: 1, z: 1 };
  const roundTrip = shrinkScale(growScale(scale));
  assert.ok(Math.abs(roundTrip.x - 1) < 1e-9);
  assert.ok(Math.abs(roundTrip.y - 1) < 1e-9);
  assert.ok(Math.abs(roundTrip.z - 1) < 1e-9);
});

test("des rétrécissements répétés ne produisent jamais une échelle nulle ou négative (reste une transformation valide)", () => {
  let scale = { x: 1, y: 1, z: 1 };
  for (let i = 0; i < 50; i += 1) scale = shrinkScale(scale);
  assert.ok(scale.x > 0 && scale.y > 0 && scale.z > 0);
  assert.equal(isFurnitureTransformValid({ position: { x: 0, y: 0 }, elevationZ: 0, rotationZ: 0, scale }), true);
});
