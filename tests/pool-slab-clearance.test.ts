import assert from "node:assert/strict";
import test from "node:test";
import type { ProjectPlan, Wall } from "../src/types/index.ts";
import { buildSlabs, levelFootprints } from "../src/lib/building/surfaces.ts";
import { pointInRing } from "../src/lib/building/grid.ts";

const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
  id, levelId: "rdc", start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.2,
  height: 3, baseElevationZ: 0, thicknessStatus: "known", confidence: 1, provenance: { source: "imported" },
});
const courtyard = [wall("north", 0, 0, 12, 0), wall("east", 12, 0, 12, 8), wall("south", 12, 8, 0, 8), wall("room", 8, 0, 8, 8)];
const pool = [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 6 }, { x: 2, y: 6 }];
function plan(walls = courtyard, water = true): ProjectPlan {
  return {
    schemaVersion: "1.0", unit: "m", confidence: 1,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "rdc", name: "RDC", index: 0, elevationZ: 0, height: 3, unit: "m" }],
    walls, rooms: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
    ...(water ? { site: {
      documentId: "source", documentName: "Plan du RDC", page: 1, metresPerPoint: 1, scaleMatches: 0, nominalMetresPerPoint: null, nominalDeviation: null,
      registration: { offset: { x: 0, y: 0 }, matchRatio: 1, margin: 0, drawn: { width: 12, height: 8 }, built: { width: 12, height: 8 } }, datumOffset: 0,
      pools: [{ id: "pool", polygon: pool, length: 4, width: 4, depth: null, depthStatus: "undocumented", depthMarks: [], waterElevationZ: 0, label: "Piscine", confidence: 0.9 }],
      surfaces: [], landscape: [], pergolas: [], refused: [],
    } } : {}),
  };
}
const covers = (p: ProjectPlan, point: { x: number; y: number }) => buildSlabs(p, levelFootprints(p)).some(s => pointInRing(point, s.outer) && !s.holes.some(h => pointInRing(point, h)));

test("une piscine dans une cour ouverte n'est pas recouverte par la dalle proposée", () => {
  assert.equal(covers(plan(courtyard, false), { x: 4, y: 4 }), true, "reproduit la dalle proposée sur la cour");
  const input = plan();
  const original = JSON.stringify(input);
  for (const x of [2.2, 4, 5.8]) for (const y of [2.2, 4, 5.8]) assert.equal(covers(input, { x, y }), false);
  assert.equal(covers(input, { x: 10, y: 4 }), true, "la pièce fermée garde son plancher");
  assert.equal(JSON.stringify(input), original, "ni le bassin ni les murs ne sont déplacés");
});

test("le repli sur l'enveloppe convexe n'efface pas la contrainte du bassin", () => {
  const sparse = [wall("a", 0, 0, 1, 0), wall("b", 12, 0, 12, 1), wall("c", 12, 8, 11, 8), wall("d", 0, 8, 0, 7)];
  assert.equal(levelFootprints(plan(sparse, false))!.byLevel.get("rdc")!.closed, false);
  assert.equal(covers(plan(sparse, false), { x: 4, y: 4 }), true);
  assert.equal(covers(plan(sparse), { x: 4, y: 4 }), false);
});

test("un local fermé n'est pas supprimé par le masque d'une piscine", () => {
  const enclosed = [...courtyard, wall("west", 0, 8, 0, 0)];
  const without = levelFootprints(plan(enclosed, false))!;
  const withPool = levelFootprints(plan(enclosed))!;
  assert.deepEqual(withPool.byLevel.get("rdc")!.core, without.byLevel.get("rdc")!.core);
});
