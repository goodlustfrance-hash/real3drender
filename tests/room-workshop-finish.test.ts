import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolveFurniturePlacement, snapAgainstWall, REST_CLEARANCE_M } from "../src/lib/3d/furniture-placement.ts";
import { contextView, isolateRoomView, isVoidRoom, roomBoundary, voidRoomsAbove } from "../src/lib/3d/room-view.ts";
import { roomCamera } from "../src/lib/3d/room-camera.ts";
import { insideRoom } from "../src/lib/3d/furnishing-zones.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { LevelView } from "../src/lib/3d/types.ts";
import type { Level, ProjectPlan, Room, Wall } from "../src/types/index.ts";

let sequence = 0;
const wall = (ax: number, ay: number, bx: number, by: number, thickness = 0.2, levelId = "level-0"): Wall => ({
  id: `w${sequence += 1}`, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness, thicknessStatus: "known", height: 2.7, baseElevationZ: 0, levelId, confidence: 1,
});
// Une pièce de 5 × 4 m, murs de 20 cm sur les axes : faces intérieures à x = 0,1 / 4,9 et y = 0,1 / 3,9.
const box = () => [wall(0, 0, 5, 0), wall(5, 0, 5, 4), wall(5, 4, 0, 4), wall(0, 4, 0, 0)];
const sofa = { name: "Canapé", nominalDimensions: { width: 2, depth: 0.9, height: 0.8 } };
const at = (x: number, y: number, rotationZ = 0) => ({ position: { x, y }, elevationZ: 0, rotationZ, scale: { x: 1, y: 1, z: 1 } });

test("aimantation : la face arrière du canapé vient contre la face finie du mur, pas son centre", () => {
  // Face arrière à y = 0,25 : 15 cm devant la face intérieure du mur sud (y = 0,1).
  const snapped = snapAgainstWall({ transform: at(2.5, 0.7), asset: sofa, walls: box(), unit: "m" });
  assert.ok(snapped, "à 15 cm, le canapé s'aimante");
  const back = snapped!.transform.position.y - 0.45;
  assert.ok(Math.abs(back - (0.1 + REST_CLEARANCE_M)) < 1e-6, `face arrière à ${back}`);
  assert.equal(snapped!.transform.rotationZ, 0);
  assert.ok(resolveFurniturePlacement({ transform: snapped!.transform, asset: sofa, walls: box(), unit: "m", correct: false }).ok, "jamais dans le mur");
});

test("aimantation : presque parallèle, il est remis d'équerre ; à 45°, seul son coin vient au contact", () => {
  const five = snapAgainstWall({ transform: at(2.5, 0.75, (5 * Math.PI) / 180), asset: sofa, walls: box(), unit: "m" });
  assert.ok(five);
  assert.ok(Math.abs(five!.transform.rotationZ) < 1e-9, "remis d'équerre");
  const diagonal = snapAgainstWall({ transform: at(2.5, 1.3, Math.PI / 4), asset: sofa, walls: box(), unit: "m" });
  assert.ok(diagonal, "à 45°, il s'aimante aussi");
  assert.equal(diagonal!.transform.rotationZ, Math.PI / 4, "sa rotation reste celle choisie");
  const reach = (2 * Math.abs(Math.sin(Math.PI / 4)) + 0.9 * Math.abs(Math.cos(Math.PI / 4))) / 2;
  assert.ok(Math.abs(diagonal!.transform.position.y - reach - (0.1 + REST_CLEARANCE_M)) < 1e-6, "le coin le plus proche touche la face");
  assert.ok(resolveFurniturePlacement({ transform: diagonal!.transform, asset: sofa, walls: box(), unit: "m", correct: false }).ok);
});

test("aimantation : trop loin, déjà au contact, mural ou coincé dans un angle, rien ne bouge", () => {
  assert.equal(snapAgainstWall({ transform: at(2.5, 1.2), asset: sofa, walls: box(), unit: "m" }), null, "à 65 cm : pas d'aimantation");
  assert.equal(snapAgainstWall({ transform: at(2.5, 0.1 + 0.45 + REST_CLEARANCE_M), asset: sofa, walls: box(), unit: "m" }), null, "déjà contre le mur");
  assert.equal(snapAgainstWall({ transform: at(2.5, 0.7), asset: { ...sofa, mount: "wall" }, walls: box(), unit: "m" }), null, "un objet mural a sa propre pose");
  // Dans l'angle : plaqué au mur sud, il resterait hors du mur ouest — l'aimantation ne le fait jamais entrer.
  const corner = snapAgainstWall({ transform: at(1.12, 0.7), asset: sofa, walls: box(), unit: "m" });
  assert.ok(!corner || resolveFurniturePlacement({ transform: corner.transform, asset: sofa, walls: box(), unit: "m", correct: false }).ok);
});

const room = (id: string, polygon: Array<[number, number]>, extra: Partial<Room> = {}): Room => ({
  id, name: id, levelId: "level-0", position: { x: polygon[0][0], y: polygon[0][1] }, polygon: polygon.map(([x, y]) => ({ x, y })), confidence: 1, ...extra,
} as unknown as Room);

test("vue de pièce : un mur qui la longe en partie la borde, avec le bon côté ; un doublage voisin non", () => {
  const salon = room("salon", [[0.1, 0.1], [4.9, 0.1], [4.9, 3.9], [0.1, 3.9]]);
  const facade = wall(-6, 0, 5, 0, 0.3);                // 11 m, dont 5 le long du séjour : milieu HORS de la pièce
  const neighbour = wall(0, -0.6, 5, -0.6, 0.1);        // doublage de la pièce voisine, à 60 cm
  const boundary = roomBoundary(facade, salon, "m");
  assert.ok(boundary, "le mur de façade borde le séjour");
  assert.equal(boundary!.side, "front", "segment ouest → est : sa normale gauche pointe vers +y, où est le séjour");
  assert.equal(roomBoundary(neighbour, salon, "m"), null, "le doublage voisin n'entre pas dans la vue");
  const view = { level: { id: "level-0" }, walls: [{ wall: facade, openings: [] }, { wall: neighbour, openings: [] }], rooms: [salon], furniture: [], facadeSpans: [], stairs: [] } as unknown as LevelView;
  const isolated = isolateRoomView(view, salon, "m");
  assert.deepEqual(isolated.walls.map(({ wall: kept }) => kept.id), [facade.id]);
  assert.deepEqual(contextView(view, isolated, salon).walls.map(({ wall: other }) => other.id), [neighbour.id], "le reste du niveau est ce qu'on aperçoit autour");
});

test("double hauteur : le vide de l'étage au-dessus d'un séjour est trouvé ; un vide n'est jamais une pièce", () => {
  const levels = [{ id: "level-0", elevationZ: 0, unit: "m" }, { id: "level-1", elevationZ: 4.45, unit: "m" }] as unknown as Level[];
  const salon = room("salon", [[0, 0], [8, 0], [8, 6], [0, 6]]);
  const vide = room("vide", [[-0.2, -0.2], [8.2, -0.2], [8.2, 6.2], [-0.2, 6.2]], { levelId: "level-1", name: "Vide sur RDC", reconstructionStatus: "documented" });
  const chambre = room("chambre", [[9, 0], [12, 0], [12, 4], [9, 4]], { levelId: "level-1", name: "Chambre", reconstructionStatus: "documented" });
  assert.ok(isVoidRoom(vide) && !isVoidRoom(chambre));
  assert.deepEqual(voidRoomsAbove(salon, [salon, vide, chambre], levels).map((r) => r.id), ["vide"]);
  assert.deepEqual(voidRoomsAbove(room("cuisine", [[9, 0], [12, 0], [12, 4], [9, 4]]), [vide, chambre], levels), [], "sous une chambre : un plafond, pas un vide");
});

test("caméra intérieure : debout, jamais collée à un mur ni dans un meuble, et la pièce presque entière dans le champ", () => {
  const polygon = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4.5 }, { x: 0, y: 4.5 }];
  const sofaFootprint = [{ x: 2, y: 1.5 }, { x: 4, y: 1.5 }, { x: 4, y: 2.4 }, { x: 2, y: 2.4 }];
  const view = roomCamera(polygon, 0, 2.7, 1.6, true, false, [sofaFootprint]);
  const eye = { x: view.position.x, y: view.position.z };
  assert.ok(insideRoom(eye, polygon));
  assert.ok(Math.abs(view.position.y - 1.6) < 1e-9, "à hauteur d'homme");
  const clearance = Math.min(eye.x, 6 - eye.x, eye.y, 4.5 - eye.y);
  assert.ok(clearance >= 0.6, `à ${clearance.toFixed(2)} m du mur le plus proche`);
  assert.ok(!insideRoom(eye, sofaFootprint), "pas dans le canapé");
  // Part de la pièce dans le champ horizontal : la vue d'agence en montre l'essentiel.
  const dx = view.target.x - view.position.x, dy = view.target.z - view.position.z, heading = Math.atan2(dy, dx);
  const half = Math.atan(Math.tan((70 * Math.PI) / 360) * 1.6);
  let inView = 0, total = 0;
  for (let x = 0.25; x < 6; x += 0.5) for (let y = 0.25; y < 4.5; y += 0.5) { total += 1; const a = Math.atan2(y - eye.y, x - eye.x); if (Math.abs(Math.atan2(Math.sin(a - heading), Math.cos(a - heading))) < half) inView += 1; }
  assert.ok(inView / total >= 0.75, `${Math.round((inView / total) * 100)} % de la pièce dans le champ`);
});

const mimoun = JSON.parse(readFileSync(new URL("./fixtures/mimoun-pieces.json", import.meta.url), "utf8"));

test("Mimoun : la suite parentale et son dressing sont sous la toiture — la baie B-2 ferme l'emprise de l'étage", () => {
  const plan = {
    schemaVersion: "1.0", unit: mimoun.unit, coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down" },
    levels: mimoun.levels, rooms: [], walls: mimoun.walls, doors: mimoun.doors, windows: [], openings: [], stairs: mimoun.stairs, facadeSpans: mimoun.facadeSpans, detectedElements: [], confidence: 1,
    sanitaryFixtures: mimoun.sanitaryFixtures,
    documentedSpaces: mimoun.documentedSpaces.map((space: { label: string; point: { x: number; y: number }; levelId: string }) => ({ ...space, spaceId: null, represented: false, sharedWith: [], reason: null })),
  } as unknown as ProjectPlan;
  const rebuilt = reconstructBuilding(plan);
  const covers = rebuilt.building!.covers.filter((cover) => cover.levelId === "level-1");
  for (const name of ["Suite parentale", "Dress", "Salle de bain"]) {
    const target = rebuilt.rooms.find((r) => r.levelId === "level-1" && r.name === name)!;
    const xs = target.polygon!.map((p) => p.x), ys = target.polygon!.map((p) => p.y);
    const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    assert.ok(covers.some((cover) => insideRoom(centre, cover.outer)), `${name} : sous la toiture`);
  }
});
