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
  // L'identifiant est tiré de la géométrie de la pièce (barycentre au pas de 5 cm), pas de son rang.
  assert.equal(cells[0].id, "level-0:room-50-40");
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

// --- Villa Mimoun : les vraies pièces du dossier, depuis ses murs, ses baies et ses noms écrits ---

import { readFileSync } from "node:fs";
import { stableRoomId } from "../src/lib/building/room-cells.ts";
import { spaceLabelsFromPage } from "../src/lib/plan-import/space-label-reader.ts";
import { furnitureInRoom, remapRoomReferences } from "../src/lib/3d/workshop-room.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { Room } from "../src/types/index.ts";

const mimoun = JSON.parse(readFileSync(new URL("./fixtures/mimoun-pieces.json", import.meta.url), "utf8"));
const mimounPlan = () => ({
  schemaVersion: "1.0", unit: mimoun.unit, coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down" },
  levels: mimoun.levels, rooms: [], walls: mimoun.walls, doors: [], windows: [], openings: [], stairs: mimoun.stairs, facadeSpans: mimoun.facadeSpans, detectedElements: [], confidence: 1,
  documentedSpaces: mimoun.documentedSpaces.map((space: { label: string; point: { x: number; y: number }; levelId: string }) => ({ ...space, spaceId: null, represented: false, sharedWith: [], reason: null })),
} as unknown as ProjectPlan);
const insidePolygon = (point: { x: number; y: number }, polygon: Array<{ x: number; y: number }>) => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) { const a = polygon[i], b = polygon[j]; if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside; }
  return inside;
};
const rebuiltMimoun = reconstructBuilding(mimounPlan());
const roomNamed = (name: string, levelId: string) => rebuiltMimoun.rooms.find((room) => room.name === name && room.levelId === levelId);

test("Mimoun : la Suite parentale est la chambre de l'étage, fermée par sa baie B-2, avec son nom", () => {
  const suite = roomNamed("Suite parentale", "level-1");
  assert.ok(suite, "la Suite parentale doit exister à l'étage");
  assert.ok((suite!.estimatedArea ?? 0) > 21 && (suite!.estimatedArea ?? 0) < 25, `surface ${suite!.estimatedArea}`);
  const label = mimoun.documentedSpaces.find((space: { label: string }) => space.label === "Suite parentale");
  assert.ok(insidePolygon(label.point, suite!.polygon!), "le nom écrit est dans la pièce qui le porte");
  // La baie B-2 (y = 21,39) ferme la chambre au sud : sans elle, la pièce ne se refermait pas.
  const south = Math.max(...suite!.polygon!.map((p) => p.y));
  assert.ok(Math.abs(south - 21.39) < 0.2, `limite sud ${south}`);
  assert.equal(suite!.reconstructionStatus, "documented");
});

test("Mimoun : Salon, Cuisine, Chambres, Buanderie et Dress portent le nom écrit sur la planche", () => {
  for (const [name, levelId, min, max] of [["Salon", "level-0", 75, 90], ["Cuisine", "level-0", 20, 25], ["Chambre 1", "level-0", 17, 23], ["Chambre 2", "level-0", 17, 23], ["Chambre 3", "level-0", 17, 23], ["Buanderie", "level-0", 4, 9], ["Dress", "level-1", 14, 20]] as const) {
    const room = roomNamed(name, levelId);
    assert.ok(room, `${name} introuvable`);
    assert.ok((room!.estimatedArea ?? 0) >= min && (room!.estimatedArea ?? 0) <= max, `${name} : ${room!.estimatedArea} m²`);
  }
  // Aucune bande d'épaisseur de mur ne subsiste.
  assert.ok(rebuiltMimoun.rooms.every((room) => (room.estimatedArea ?? 0) >= 1), "résidu sous 1 m²");
  // « Escalier » écrit contre l'escalier ne rebaptise pas le Salon.
  assert.ok(!rebuiltMimoun.rooms.some((room) => /Escalier/.test(room.name)));
});

test("Mimoun : les identifiants de pièce ne dépendent pas des autres pièces", () => {
  const suite = roomNamed("Suite parentale", "level-1")!;
  assert.equal(suite.id, stableRoomId("level-1", suite.polygon!));
  // Retirer un mur du rez-de-chaussée change les pièces du rez-de-chaussée, pas celles de l'étage.
  const fewer = { ...mimounPlan(), walls: mimoun.walls.filter((wall: { id: string }) => wall.id !== mimoun.walls.find((w: { levelId: string }) => w.levelId === "level-0").id) };
  const again = reconstructBuilding(fewer as ProjectPlan);
  assert.equal(again.rooms.find((room) => room.name === "Suite parentale")?.id, suite.id);
  assert.equal(reconstructBuilding(mimounPlan()).rooms.find((room) => room.name === "Suite parentale")?.id, suite.id, "deux reconstructions, même identifiant");
});

test("libellé en minuscules : « buanderie » est un nom de pièce ; un fragment de phrase ou une seconde ligne ne le sont pas", () => {
  const frame = { metresPerPoint: 0.01, offset: { x: 0, y: 0 }, envelope: { minX: -100, maxX: 100, minY: -100, maxY: 100 }, levelId: "level-0" };
  const texts = [
    { text: "Cuisine", x: 100, y: 100, width: 30, height: 10.7 },
    { text: "buanderie", x: 300, y: 100, width: 45, height: 10.7 },
    { text: "isolante", x: 500, y: 100, width: 40, height: 10.7 },
    { text: "Escalier", x: 700, y: 100, width: 40, height: 10.7 },
    { text: "léger", x: 705, y: 112, width: 25, height: 10.7 },
    { text: "salon", x: 900, y: 100, width: 25, height: 6 },
  ];
  const labels = spaceLabelsFromPage(texts, frame).map((space) => space.label);
  assert.ok(labels.includes("Buanderie"), labels.join(","));
  assert.ok(labels.includes("Escalier léger"));
  assert.ok(!labels.includes("Isolante"), "un mot hors du vocabulaire des espaces n'est pas repêché");
  assert.ok(!labels.includes("Léger"), "une seconde ligne ne devient pas une pièce");
  assert.ok(!labels.includes("Salon"), "un mot écrit à une autre taille que les noms de pièces n'est pas repêché");
});

test("un meuble appartient à la pièce où il est POSÉ, même si son roomId désigne une autre pièce", () => {
  const room = (id: string, x: number): Room => ({ id, name: id, type: "other", levelId: "level-0", confidence: 1, position: { x, y: 0 }, polygon: [{ x, y: 0 }, { x: x + 4, y: 0 }, { x: x + 4, y: 4 }, { x, y: 4 }] });
  const rooms = [room("salon", 0), room("chambre", 5)];
  const placement = { entityId: "f", entityType: "furniture" as const, levelId: "level-0", roomId: "salon", assetId: "a", transform: { position: { x: 7, y: 2 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };
  assert.equal(furnitureInRoom(placement, rooms[1], rooms), true);
  assert.equal(furnitureInRoom(placement, rooms[0], rooms), false);
  // Centre hors de toute pièce (dans un doublage) : son roomId décide.
  const inWall = { ...placement, transform: { ...placement.transform, position: { x: 4.5, y: 2 } } };
  assert.equal(furnitureInRoom(inWall, rooms[0], rooms), true);
});

test("après un changement de pièces, les références suivent la géométrie — jamais le numéro", () => {
  const square = (id: string, x: number, name = id): Room => ({ id, name, type: "other", levelId: "level-0", confidence: 1, position: { x, y: 0 }, polygon: [{ x, y: 0 }, { x: x + 4, y: 0 }, { x: x + 4, y: 4 }, { x, y: 4 }] });
  // Avant : rangs. Après : identifiants stables, ordre différent.
  const before = [square("level-0:room-1", 5, "Chambre 3"), square("level-0:room-2", 0, "Chambre 2")];
  const after = [square("level-0:room-a", 0, "Chambre 2"), square("level-0:room-b", 5, "Chambre 3")];
  const edits = createSceneEdits();
  const kitchen = { entityId: "k", entityType: "furniture" as const, levelId: "level-0", roomId: "level-0:room-1", assetId: "a", transform: { position: { x: 7, y: 1 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };
  const remapped = remapRoomReferences({ ...edits, addedFurniture: [kitchen], roomMaterials: { "level-0:room-2": "oak" }, workshop: { roomId: "level-0:room-1", levelId: "level-0", anchor: { x: 7, y: 2 } } }, before, after);
  assert.ok(remapped);
  assert.equal(remapped!.addedFurniture[0].roomId, "level-0:room-b", "le module posé dans la Chambre 3 reste dans la Chambre 3");
  assert.deepEqual(remapped!.roomMaterials, { "level-0:room-a": "oak" });
  assert.equal(remapped!.workshop?.roomId, "level-0:room-b");
  // Un projet déjà cohérent ne réécrit rien.
  assert.equal(remapRoomReferences(remapped!, after, after), null);
});
