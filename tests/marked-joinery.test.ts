// UNE MENUISERIE REPÉRÉE ET DÉCRITE EXISTE, MÊME SI SON TROU N'A PAS ÉTÉ MESURÉ. Plans synthétiques.
import test from "node:test";
import assert from "node:assert/strict";
import { placeMarkedJoinery, MARKED_WARNING } from "../src/lib/architecture/marked-joinery.ts";
import type { JoineryItem } from "../src/lib/architecture/menuiserie-schedule.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const item = (reference: string, kind: JoineryItem["kind"], width: number, height: number, sill: number | null = 0): JoineryItem =>
  ({ reference, kind, level: "1", structure: null, width, height, sill, lintel: null, material: "Aluminium", operation: null, leaves: null, composed: false, stacked: false, parts: [], page: 9, confidence: 0.95, issues: [] } as unknown as JoineryItem);
const plan = (extra: Partial<ProjectPlan> = {}): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", levels: [], rooms: [], openings: [], stairs: [], detectedElements: [], confidence: 1, coordinateSystem: {}, doors: [], windows: [],
  walls: [{ id: "nord", levelId: "level-1", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, thickness: 0.2 }, { id: "court", levelId: "level-1", start: { x: 20, y: 0 }, end: { x: 21, y: 0 }, thickness: 0.2 }, { id: "rdc", levelId: "level-0", start: { x: 0, y: 0.4 }, end: { x: 10, y: 0.4 }, thickness: 0.2 }],
  ...extra,
} as unknown as ProjectPlan);
const place = (source: ProjectPlan, marks: Array<[string, number, number]>, items: JoineryItem[]) =>
  placeMarkedJoinery(source, { levelId: "level-1", marks: marks.map(([reference, x, y]) => ({ reference, position: { x, y } })), items, documentId: "plan", page: 4 });

test("fenêtre et porte posées dans le mur le plus proche de leur repère, aux dimensions de leur fiche, position à confirmer", () => {
  const { plan: result, placed } = place(plan(), [["F-1", 3, 0.5], ["P-1", 7, -0.4]], [item("F-1", "fenetre", 0.8, 1.5, 0.9), item("P-1", "porte", 0.95, 2.25)]);
  assert.deepEqual(placed, ["F-1", "P-1"]);
  const window = result.windows[0]!, door = result.doors[0]!;
  assert.deepEqual([window.hostWallId, window.position, window.width, window.height, window.elevationZ], ["nord", { x: 3, y: 0 }, 0.8, 1.5, 0.9]);
  assert.deepEqual([door.hostWallId, door.position.x, door.width, door.height, door.elevationZ], ["nord", 7, 0.95, 2.25, 0]);
  assert.equal(window.joinery!.reference, "F-1");
  assert.deepEqual(window.joinery!.warnings, [MARKED_WARNING]);
  assert.ok(window.confidence < 0.8, "une position approchée ne se dit pas certaine");
});

test("près d'un bout de mur, la menuiserie reste dans son mur", () => {
  const { plan: result } = place(plan(), [["B-1", 0.3, 0.2]], [item("B-1", "baie", 2.4, 2.6)]);
  assert.ok(Math.abs(result.windows[0]!.position.x - 1.25) < 0.01);
});

test("rien n'est posé sans certitude : repère en double, mur trop loin ou trop court, fiche déjà rattachée, place déjà prise", () => {
  assert.deepEqual(place(plan(), [["P-1", 2, 0.2], ["P-1", 8, 0.2]], [item("P-1", "porte", 0.95, 2.25)]).placed, []);
  assert.deepEqual(place(plan(), [["P-1", 5, 3]], [item("P-1", "porte", 0.95, 2.25)]).placed, []);
  assert.deepEqual(place(plan(), [["B-2", 20.5, 0.2]], [item("B-2", "baie", 4.8, 2.6)]).placed, []);
  const carried = plan({ doors: [{ id: "d", levelId: "level-1", hostWallId: "nord", position: { x: 5, y: 0 }, width: 0.95, joinery: { reference: "P-1" } }] } as unknown as Partial<ProjectPlan>);
  assert.deepEqual(place(carried, [["P-1", 2, 0.2]], [item("P-1", "porte", 0.95, 2.25)]).placed, []);
  assert.deepEqual(place(carried, [["F-1", 5.2, 0.2]], [item("F-1", "fenetre", 0.8, 1.5, 0.9)]).placed, [], "une porte occupe déjà cet endroit du mur");
});
