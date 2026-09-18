import assert from "node:assert/strict";
import test from "node:test";
import { narrowWidthOf, roomCellsFromWalls } from "../src/lib/building/room-cells.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { ProjectPlan, Wall } from "../src/types/index.ts";

let sequence = 0;
const wall = (ax: number, ay: number, bx: number, by: number, thickness = .2): Wall => ({
  id: `w${sequence += 1}`, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness, thicknessStatus: "known",
  height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1,
});

/** Un rectangle de murs, coupé par une porte de `gap` mètres au milieu du mur sud — exactement ce
 *  qu'une planche de maçonnerie dessine, et ce qui empêchait le parcours de faces de fermer. */
function room(x: number, y: number, width: number, height: number, gap = 0): Wall[] {
  const south = gap > 0
    ? [wall(x, y, x + (width - gap) / 2, y), wall(x + (width + gap) / 2, y, x + width, y)]
    : [wall(x, y, x + width, y)];
  return [...south, wall(x + width, y, x + width, y + height), wall(x + width, y + height, x, y + height), wall(x, y + height, x, y)];
}

const plan = (walls: Wall[], extra: Partial<ProjectPlan> = {}): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down" },
  levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.7, unit: "m" }],
  rooms: [], walls, doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1, ...extra,
} as unknown as ProjectPlan);

test("une pièce fermée est trouvée, avec sa surface", () => {
  const cells = roomCellsFromWalls(room(0, 0, 5, 4), "level-0", "m");
  assert.equal(cells.length, 1);
  assert.ok(Math.abs((cells[0].estimatedArea ?? 0) - 20) < 2, `surface ${cells[0].estimatedArea}`);
  assert.equal(cells[0].id, "level-0:room-1");
});

test("une pièce dont un mur est interrompu par une porte est trouvée quand même", () => {
  // C'est LE cas du dossier réel : le parcours de faces exact n'y referme rien, et il était
  // pourtant préféré dès qu'il rendait une seule face ailleurs sur le niveau.
  const cells = roomCellsFromWalls(room(0, 0, 5, 4, .9), "level-0", "m");
  assert.equal(cells.length, 1);
  assert.ok((cells[0].estimatedArea ?? 0) > 15, `surface ${cells[0].estimatedArea}`);
});

test("une bande d'épaisseur de mur n'est pas une pièce", () => {
  // Deux faces parallèles distantes de 10 cm sur 9 m : 0,9 m² de surface, aucune largeur.
  const sliver = [wall(0, 0, 9, 0, .05), wall(9, 0, 9, .1, .05), wall(9, .1, 0, .1, .05), wall(0, .1, 0, 0, .05)];
  assert.equal(roomCellsFromWalls(sliver, "level-0", "m").length, 0);
  assert.ok(narrowWidthOf([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: .1 }, { x: 0, y: .1 }]) < .6);
});

test("un petit espace sans nom est conservé, mais À CONFIRMER", () => {
  const cells = roomCellsFromWalls(room(0, 0, 1.4, 1.4), "level-0", "m");
  assert.equal(cells.length, 1);
  assert.equal(cells[0].reconstructionStatus, "needs_confirmation");
});

test("le nom écrit sur le plan devient le nom de la pièce, et la marque documentée", () => {
  const cells = roomCellsFromWalls(room(0, 0, 5, 4), "level-0", "m", [{ text: "Cuisine", point: { x: 2.5, y: 2 } }]);
  assert.equal(cells[0].name, "Cuisine");
  assert.equal(cells[0].reconstructionStatus, "documented");
  assert.equal(cells[0].provenance?.provider, "room-cells");
});

test("une baie de façade documentée referme la pièce que les murs laissent ouverte", () => {
  // Un séjour ouvert sur sa terrasse par un châssis de 5 m : aucun mur de ce côté.
  const open = [wall(0, 0, 5, 0), wall(5, 0, 5, 4), wall(0, 4, 0, 0)];
  assert.equal(roomCellsFromWalls(open, "level-0", "m").length, 0);
  const closed = roomCellsFromWalls(open, "level-0", "m", [], [{ start: { x: 5, y: 4 }, end: { x: 0, y: 4 }, thickness: .09 }]);
  assert.equal(closed.length, 1);
  assert.ok((closed[0].estimatedArea ?? 0) > 15);
});

test("les pièces sans nom sont numérotées dans l'ordre où elles s'affichent", () => {
  const cells = roomCellsFromWalls([...room(0, 0, 6, 5), ...room(8, 0, 4, 3)], "level-0", "m");
  assert.deepEqual(cells.map((cell) => cell.name), ["Pièce 1", "Pièce 2"]);
  assert.ok((cells[0].estimatedArea ?? 0) > (cells[1].estimatedArea ?? 0));
});

test("la reconstruction redéduit les pièces d'un moteur antérieur, et garde celles de l'utilisateur", () => {
  const stale = { id: "level-0:room-1", name: "Pièce 1", type: "unknown", levelId: "level-0", confidence: .5, position: { x: 0, y: 0 }, polygon: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: .1 }, { x: 0, y: .1 }], estimatedArea: .9, provenance: { source: "computed" as const }, reconstructionStatus: "inferred" as const };
  const mine = { ...stale, id: "room-mine", name: "Ma pièce", provenance: { source: "user" as const, provider: "room-dimensions" }, reconstructionStatus: "documented" as const };

  const rebuilt = reconstructBuilding(plan(room(0, 0, 5, 4), { rooms: [stale] }));
  assert.ok(!rebuilt.rooms.some((r) => (r.estimatedArea ?? 0) < 1), "la bande héritée doit disparaître");
  assert.equal(rebuilt.rooms.length, 1);

  const kept = reconstructBuilding(plan(room(0, 0, 5, 4), { rooms: [mine] }));
  assert.deepEqual(kept.rooms.map((r) => r.id), ["room-mine"]);
});

test("un nom écrit dans le plan nomme la pièce à la reconstruction, et sa fiche dit qu'elle existe", () => {
  const rebuilt = reconstructBuilding(plan(room(0, 0, 5, 4), {
    documentedSpaces: [{ label: "Salon", point: { x: 2.5, y: 2 }, levelId: "level-0", spaceId: null, represented: false, sharedWith: [], reason: null }],
  }));
  assert.equal(rebuilt.rooms[0].name, "Salon");
  assert.equal(rebuilt.documentedSpaces?.[0].represented, true);
  assert.equal(rebuilt.documentedSpaces?.[0].spaceId, rebuilt.rooms[0].id);
});

test("un nom que la géométrie ne referme pas reste dit, sans pièce inventée", () => {
  const open = [wall(0, 0, 5, 0), wall(5, 0, 5, 4), wall(0, 4, 0, 0)];
  const rebuilt = reconstructBuilding(plan(open, {
    documentedSpaces: [{ label: "Séjour", point: { x: 2.5, y: 2 }, levelId: "level-0", spaceId: null, represented: false, sharedWith: [], reason: null }],
  }));
  assert.equal(rebuilt.rooms.length, 0);
  assert.equal(rebuilt.documentedSpaces?.[0].represented, false);
  assert.equal(rebuilt.documentedSpaces?.[0].label, "Séjour");
});

test("une pièce sans provenance venue d'une analyse n'est JAMAIS redéduite", () => {
  // L'empreinte d'un ancien détecteur est précise (note et statut exacts) : une pièce « Salon »
  // rendue par une analyse, sans provenance, doit traverser la reconstruction intacte — même sans
  // aucun mur pour en redéduire une autre.
  const analysed = { id: "r1", name: "Salon", type: "living", confidence: .9, position: { x: 0, y: 0 } };
  const rebuilt = reconstructBuilding(plan([], { rooms: [analysed] }));
  assert.deepEqual(rebuilt.rooms.map((room) => room.name), ["Salon"]);
});

test("les pièces de l'ancienne inondation, sans provenance, sont reconnues à leur empreinte et redéduites", () => {
  const legacy = { id: "level-0:room-1", name: "Pièce 1", type: "unknown", levelId: "level-0", confidence: .75, position: { x: 0, y: 0 }, polygon: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: .1 }, { x: 0, y: .1 }], estimatedArea: .9, reconstructionStatus: "inferred" as const, reconstructionNote: "pièce déduite des murs qui la ferment" };
  const rebuilt = reconstructBuilding(plan(room(0, 0, 5, 4), { rooms: [legacy] }));
  assert.equal(rebuilt.rooms.length, 1);
  assert.ok((rebuilt.rooms[0].estimatedArea ?? 0) > 15);
  assert.equal(rebuilt.rooms[0].provenance?.provider, "room-cells");
});
