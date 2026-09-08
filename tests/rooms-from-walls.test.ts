import test from "node:test";
import assert from "node:assert/strict";
import type { Wall } from "../src/types/index.ts";
import { roomsFromWalls } from "../src/lib/plan-import/rooms-from-walls.ts";
import { buildImportedPlan, segmentsToWalls } from "../src/lib/plan-import/geometry-to-plan.ts";

// Étape "AUTHORING 3D + BIBLIOTHÈQUE PRO" : un plan importé (DXF/SVG) produisait jusqu'ici
// `rooms: []`, donc aucune surface de sol — appliquer un matériau de sol y était structurellement
// impossible. Ces tests exercent la détection RÉELLE des boucles fermées de murs.

let counter = 0;
const wall = (x1: number, y1: number, x2: number, y2: number): Wall => ({
  id: `w${counter += 1}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 },
  thickness: 0.15, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 1,
});

const rectangle = (x0: number, y0: number, x1: number, y1: number): Wall[] => [
  wall(x0, y0, x1, y0), wall(x1, y0, x1, y1), wall(x1, y1, x0, y1), wall(x0, y1, x0, y0),
];

test("un rectangle fermé de 4 murs produit exactement UNE pièce, avec la bonne aire", () => {
  const rooms = roomsFromWalls(rectangle(0, 0, 6, 4));
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].estimatedArea, 24);
  assert.deepEqual(rooms[0].dimensions, { width: 6, height: 4 });
  assert.deepEqual(rooms[0].position, { x: 0, y: 0 });
  assert.equal(rooms[0].polygon?.length, 4);
  // Un plan importé ne dit rien de l'usage des pièces : jamais un "salon" inventé.
  assert.equal(rooms[0].type, "unknown");
  assert.equal(rooms[0].name, "Pièce 1");
  assert.equal(rooms[0].provenance?.source, "computed");
});

test("des murs ouverts (contour non fermé) ne produisent AUCUNE pièce", () => {
  const open = [wall(0, 0, 6, 0), wall(6, 0, 6, 4), wall(6, 4, 0, 4)];
  assert.deepEqual(roomsFromWalls(open), []);
  assert.deepEqual(roomsFromWalls([]), []);
  assert.deepEqual(roomsFromWalls([wall(0, 0, 5, 0)]), []);
});

test("un contour avec cloison intérieure produit DEUX pièces distinctes, jamais la façade entière", () => {
  const walls = [...rectangle(0, 0, 8, 4), wall(4, 0, 4, 4)];
  const rooms = roomsFromWalls(walls);
  assert.equal(rooms.length, 2);
  const areas = rooms.map((room) => room.estimatedArea).sort();
  assert.deepEqual(areas, [16, 16]);
  // La face extérieure (32 m², le tour du bâtiment) ne doit jamais devenir une pièce.
  assert.equal(rooms.some((room) => room.estimatedArea === 32), false);
});

test("tolère les micro-écarts entre extrémités, comme un vrai fichier CAO", () => {
  const walls = [
    wall(0, 0, 6, 0.005), wall(6.004, 0, 6, 4), wall(6, 4.003, 0, 4), wall(0.002, 4, 0, 0),
  ];
  const rooms = roomsFromWalls(walls);
  assert.equal(rooms.length, 1, "des extrémités distantes de quelques millimètres doivent se raccorder");
});

test("écarte les artefacts minuscules plutôt que de créer une pièce de quelques centimètres carrés", () => {
  const rooms = roomsFromWalls(rectangle(0, 0, 0.3, 0.3));
  assert.deepEqual(rooms, []);
});

test("un mur dégénéré ou non fini ne fait jamais planter la détection", () => {
  const walls = [...rectangle(0, 0, 5, 5), wall(2, 2, 2, 2), { ...wall(0, 0, 1, 1), start: { x: Number.NaN, y: 0 } }];
  const rooms = roomsFromWalls(walls);
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].estimatedArea, 25);
});

test("le niveau est propagé sur chaque pièce détectée", () => {
  const rooms = roomsFromWalls(rectangle(0, 0, 4, 3), "level-0");
  assert.equal(rooms[0].levelId, "level-0");
});

test("un plan importé porte désormais de vraies pièces, exploitables par le matériau de sol", () => {
  // Même chemin que l'import DXF/SVG réel : segments -> murs -> ProjectPlan.
  const segments = [
    { start: { x: 0, y: 0 }, end: { x: 6, y: 0 } },
    { start: { x: 6, y: 0 }, end: { x: 6, y: 4 } },
    { start: { x: 6, y: 4 }, end: { x: 0, y: 4 } },
    { start: { x: 0, y: 4 }, end: { x: 0, y: 0 } },
  ];
  const plan = buildImportedPlan(segmentsToWalls(segments, 1), { filename: "plan.dxf", mimeType: "application/dxf" });
  assert.equal(plan.walls.length, 4);
  assert.equal(plan.rooms.length, 1, "un contour fermé importé doit produire une pièce (donc un sol)");
  assert.ok((plan.rooms[0].estimatedArea ?? 0) > 20);
  // La pièce doit être exploitable telle quelle par l'opération room-material : identifiant stable
  // et polygone réel.
  assert.ok(plan.rooms[0].id.length > 0);
  assert.ok((plan.rooms[0].polygon?.length ?? 0) >= 4);
});
