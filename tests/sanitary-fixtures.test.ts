import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { classifySanitaryShape, sanitaryFixturesFromShapes, type CurvedShape } from "../src/lib/plan-import/sanitary-fixtures.ts";
import { CORRIDOR_NAME_NOTE, FIXTURE_NAME_NOTE, nameDrawnRooms, roomCellsFromWalls } from "../src/lib/building/room-cells.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { ProjectPlan, Room, Wall } from "../src/types/index.ts";

// Planche au 1/100 : 1 point PDF = 0,0352778 m.
const MPP = 0.0352778;
const shape = (widthM: number, lengthM: number, curves: number, lines = 0, x = 100, y = 100): CurvedShape =>
  ({ minX: x, minY: y, maxX: x + widthM / MPP, maxY: y + lengthM / MPP, curves, lines });

test("une cuvette ou une vasque dessinée en ovale est un appareil sanitaire", () => {
  assert.equal(classifySanitaryShape(shape(0.39, 0.52, 4), MPP), "bowl");
  assert.equal(classifySanitaryShape(shape(0.4, 0.59, 4), MPP), "bowl");
  assert.equal(classifySanitaryShape(shape(0.2, 0.4, 2), MPP), "basin");
});

test("un cercle, un coussin, un évier en trois courbes ou une forme mêlée de traits ne le sont pas", () => {
  assert.equal(classifySanitaryShape(shape(0.35, 0.35, 4), MPP), null, "tabouret / feu de cuisson : rond");
  assert.equal(classifySanitaryShape(shape(0.58, 0.58, 4), MPP), null, "table ronde");
  assert.equal(classifySanitaryShape(shape(0.1, 0.23, 2), MPP), null, "coussin de lit : trop petit");
  assert.equal(classifySanitaryShape(shape(0.25, 0.38, 3), MPP), null, "évier en trois courbes");
  assert.equal(classifySanitaryShape(shape(0.4, 0.55, 4, 6), MPP), null, "forme faite de traits");
  assert.equal(classifySanitaryShape(shape(0.9, 1.7, 4), MPP), null, "trop grand pour une cuvette");
});

test("les appareils sont replacés dans le repère du plan, hors cartouche, sans doublon", () => {
  const envelope = { minX: 0, maxX: 20, minY: 0, maxY: 20 };
  const bowl = shape(0.39, 0.52, 4, 0, 100, 100);
  const fixtures = sanitaryFixturesFromShapes([bowl, { ...bowl }, shape(0.39, 0.52, 4, 0, 5000, 5000)], { metresPerPoint: MPP, offset: { x: 1, y: 2 }, envelope, levelId: "level-0" });
  assert.equal(fixtures.length, 1, "le symbole peint deux fois compte une fois ; celui du cartouche est écarté");
  assert.ok(Math.abs(fixtures[0].point.x - (100 * MPP + 0.195 + 1)) < 0.01);
  assert.ok(Math.abs(fixtures[0].point.y - (100 * MPP + 0.26 + 2)) < 0.01);
  assert.equal(fixtures[0].levelId, "level-0");
});

let sequence = 0;
const wall = (ax: number, ay: number, bx: number, by: number, thickness = 0.2): Wall => ({
  id: `w${sequence += 1}`, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness, thicknessStatus: "known",
  height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1,
});
const box = (x: number, y: number, width: number, height: number): Wall[] => [wall(x, y, x + width, y), wall(x + width, y, x + width, y + height), wall(x + width, y + height, x, y + height), wall(x, y + height, x, y)];

test("une pièce sans nom écrit qui contient un appareil sanitaire devient « Salle de bain », à confirmer", () => {
  const rooms = roomCellsFromWalls(box(0, 0, 2.6, 2.4), "level-0", "m", [], [], { fixtures: [{ x: 0.6, y: 0.5 }] });
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].name, "Salle de bain");
  assert.equal(rooms[0].reconstructionStatus, "inferred");
  assert.equal(rooms[0].reconstructionNote, FIXTURE_NAME_NOTE);
});

test("une pièce d'eau minuscule est un WC ; un nom écrit l'emporte toujours sur le dessin", () => {
  const wc = roomCellsFromWalls(box(0, 0, 1.2, 1.9), "level-0", "m", [], [], { fixtures: [{ x: 0.6, y: 0.5 }] });
  assert.equal(wc[0].name, "WC");
  const written = roomCellsFromWalls(box(0, 0, 2.6, 2.4), "level-0", "m", [{ text: "Buanderie", point: { x: 1.3, y: 1.2 } }], [], { fixtures: [{ x: 0.6, y: 0.5 }] });
  assert.equal(written[0].name, "Buanderie");
  assert.equal(written[0].reconstructionStatus, "documented");
});

test("un passage étroit et allongé qui dessert deux portes est un couloir ; un placard n'en est pas un", () => {
  const doors = [{ x: 0.55, y: 0 }, { x: 0.55, y: 5 }];
  const corridor = roomCellsFromWalls(box(0, 0, 1.1, 5), "level-0", "m", [], [], { doors });
  assert.equal(corridor[0].name, "Couloir");
  assert.equal(corridor[0].reconstructionNote, CORRIDOR_NAME_NOTE);
  const closet = roomCellsFromWalls(box(0, 0, 1.1, 5), "level-0", "m", [], [], { doors: [doors[0]] });
  assert.match(closet[0].name, /^Pièce \d+$/, "une seule porte : rien n'est deviné");
  const square = roomCellsFromWalls(box(0, 0, 2.5, 2.5), "level-0", "m", [], [], { doors });
  assert.match(square[0].name, /^Pièce \d+$/, "ni étroite ni allongée : pas un couloir");
});

test("les pièces déjà déduites sont nommées sans toucher à leur géométrie ni à leur identifiant", () => {
  const polygon = [{ x: 0, y: 0 }, { x: 2.6, y: 0 }, { x: 2.6, y: 2.4 }, { x: 0, y: 2.4 }];
  const base = { levelId: "level-0", polygon, provenance: { source: "computed", provider: "room-cells" }, confidence: 1, position: { x: 0, y: 0 } };
  const rooms = [
    { ...base, id: "level-0:room-a", name: "Pièce 1", estimatedArea: 6.24, reconstructionStatus: "inferred" },
    { ...base, id: "level-0:room-b", name: "Pièce 2", estimatedArea: 3, polygon: polygon.map((p) => ({ x: p.x + 10, y: p.y })), reconstructionStatus: "inferred" },
    { ...base, id: "level-0:room-c", name: "Chambre", estimatedArea: 12, polygon: polygon.map((p) => ({ x: p.x + 20, y: p.y })), reconstructionStatus: "documented" },
  ] as unknown as Room[];
  const named = nameDrawnRooms(rooms, "level-0", { fixtures: [{ x: 1, y: 1 }, { x: 21, y: 1 }] });
  assert.equal(named[0].name, "Salle de bain");
  assert.deepEqual(named[0].polygon, rooms[0].polygon);
  assert.equal(named[0].id, "level-0:room-a");
  assert.equal(named[1].name, "Pièce 1", "la pièce sans preuve est renumérotée");
  assert.equal(named[2].name, "Chambre", "un nom écrit n'est jamais touché");
  assert.equal(nameDrawnRooms(rooms, "level-0", {}), rooms, "sans preuve, rien ne change");
});

const mimoun = JSON.parse(readFileSync(new URL("./fixtures/mimoun-pieces.json", import.meta.url), "utf8"));
const mimounPlan = (): ProjectPlan => ({
  schemaVersion: "1.0", unit: mimoun.unit, coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down" },
  levels: mimoun.levels, rooms: [], walls: mimoun.walls, doors: mimoun.doors, windows: [], openings: [], stairs: mimoun.stairs, facadeSpans: mimoun.facadeSpans, detectedElements: [], confidence: 1,
  sanitaryFixtures: mimoun.sanitaryFixtures,
  documentedSpaces: mimoun.documentedSpaces.map((space: { label: string; point: { x: number; y: number }; levelId: string }) => ({ ...space, spaceId: null, represented: false, sharedWith: [], reason: null })),
} as unknown as ProjectPlan);

test("Mimoun : les pièces d'eau que la planche dessine sans les écrire sont trouvées", () => {
  const rebuilt = reconstructBuilding(mimounPlan());
  const named = (name: string, levelId: string) => rebuilt.rooms.filter((room) => room.name === name && room.levelId === levelId);
  // Étage : la salle de bain de la suite (double vasque, WC, douche), jointe au Dress.
  const suiteBath = named("Salle de bain", "level-1");
  assert.equal(suiteBath.length, 1);
  assert.ok((suiteBath[0].estimatedArea ?? 0) > 10 && (suiteBath[0].estimatedArea ?? 0) < 13, `${suiteBath[0].estimatedArea} m²`);
  // RDC : les salles d'eau des trois chambres et du coin nord-est, deux WC, quatre couloirs.
  assert.equal(named("Salle de bain", "level-0").length, 4);
  assert.equal(named("WC", "level-0").length, 2);
  assert.equal(named("Couloir", "level-0").length, 4);
  // Aucune pièce écrite n'est rebaptisée, aucune pièce sèche ne devient une salle d'eau.
  for (const name of ["Salon", "Cuisine", "Coin feu", "Chambre 1", "Chambre 2", "Chambre 3", "Buanderie", "Personel"]) assert.equal(named(name, "level-0").length, 1, name);
  for (const name of ["Suite parentale", "Dress", "Vide sur RDC"]) assert.equal(named(name, "level-1").length, 1, name);
  assert.equal(named("Dressing", "level-0").length, 3);
});
