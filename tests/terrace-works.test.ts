// CE QU'UN PLAN D'ÉTAGE DESSINE ET QUI N'EST PAS UN MUR. Plans synthétiques : aucun fichier client.
import test from "node:test";
import assert from "node:assert/strict";
import { nameRoomsFromLabels, readPergolaBeams, readTubs, terraceEdges, voidLabels, withoutVoidOutlines } from "../src/lib/plan-import/terrace-works.ts";
import { elementsFromPlanWorks } from "../src/lib/architecture/plan-works-elements.ts";
import { validFacadeElement } from "../src/lib/architecture/documented-presentation.ts";
import type { Level } from "../src/types/index.ts";

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const room = (id: string, x0: number, y0: number, x1: number, y1: number, name = id) => ({ id, name, polygon: rect(x0, y0, x1, y1) });
const wall = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.2 });
const label = (text: string, x: number, y: number) => ({ text, point: { x, y } });
const stroke = (ax: number, ay: number, bx: number, by: number) => ({ ax, ay, bx, by });

test("une pièce porte le nom écrit dedans ; deux noms différents n'en nomment aucune ; un vide l'emporte", () => {
  const rooms = nameRoomsFromLabels([room("a", 0, 0, 5, 5, "Pièce 1"), room("b", 5, 0, 10, 5, "Pièce 2"), room("c", 10, 0, 15, 5, "Pièce 3"), room("d", 15, 0, 20, 5, "Pièce 4")],
    [label("Chambre 1", 2, 2), label("Cuisine", 6, 2), label("Salon", 8, 3), label("Terrasse", 11, 1), label("Terrasse", 13, 4), label("Vide sur RDC", 16, 2), label("Escalier léger", 18, 3)]);
  assert.deepEqual(rooms.map((entry) => entry.name), ["Chambre 1", "Pièce 2", "Terrasse", "Vide sur RDC"]);
  assert.equal((rooms[3] as { reconstructionStatus?: string }).reconstructionStatus, "documented");
});

// Étage : une chambre (0..5), une terrasse (5..10) et un vide (10..16) alignés, hauts de 5 m.
const upper = () => ({
  rooms: [room("chambre", 0, 0, 5, 5, "Suite parentale"), room("terrasse", 5, 0, 10, 5, "Terrasse"), room("vide", 10, 0, 16, 5, "Vide sur RDC")],
  walls: [wall("facade", 0, 0, 5, 0), wall("baie", 5, 0, 5, 5), wall("rive-nord", 5, 0, 10, 0), wall("rive-sud", 5, 5, 10, 5), wall("tremie", 10, 0, 10, 5), wall("canape", 12, 2, 14, 2), wall("table", 13, 3, 13, 4)],
});

test("sur un étage, la rive d'une terrasse est un garde-corps ; le mur entre chambre et terrasse reste un mur", () => {
  const { rooms, walls } = upper();
  const edges = terraceEdges(walls, rooms);
  assert.equal(edges.guardrails.length, 2);
  assert.deepEqual(edges.walls.map((entry) => entry.id), ["facade", "baie", "tremie"]);
});

test("ce qui est dessiné dans un vide est le niveau du dessous vu à travers ; sans terrasse ni vide nommés, rien ne change", () => {
  const { rooms, walls } = upper();
  assert.equal(terraceEdges(walls, rooms).seenThroughVoid, 2);
  const unnamed = rooms.map((entry, index) => ({ ...entry, name: `Pièce ${index + 1}` }));
  assert.equal(terraceEdges(walls, unnamed).walls.length, walls.length);
});

test("plan de toiture : le contour d'une terrasse du dessous (« Vide sur terrasse ») n'est pas un acrotère", () => {
  const rooms = [room("toit", 0, 0, 10, 6, "Pièce 1"), room("dessous", 10, 0, 16, 6, "Vide sur Terrasse")];
  const walls = [wall("acrotere-nord", 0, 0, 10, 0), wall("acrotere-est", 10, 0, 10, 6), wall("contour-nord", 10, 0, 16, 0), wall("contour-est", 16, 0, 16, 6)];
  assert.deepEqual(withoutVoidOutlines(walls, rooms).map((entry) => entry.id), ["acrotere-nord", "acrotere-est"]);
  assert.deepEqual(voidLabels([{ text: "Vide sur", x: 12, y: 2, width: 1.2, height: 0.25 }, { text: "Terrasse", x: 12.1, y: 2.35, width: 1.1, height: 0.25 }]).map((entry) => entry.text), ["Vide sur Terrasse"]);
});

test("le bassin est l'emprise du dessin qui entoure « Jacuzzi » ; un mot sans dessin n'en crée pas", () => {
  const octagon = [stroke(20, 9, 22, 9), stroke(22, 9, 22, 11), stroke(22, 11, 20, 11), stroke(20, 11, 20, 9), stroke(20.3, 9.3, 21.7, 10.7)];
  const tubs = readTubs([{ text: "Jacuzzi", x: 20.6, y: 9.9, width: 0.8, height: 0.2 }], [...octagon, stroke(0, 0, 40, 0)]);
  assert.equal(tubs.length, 1);
  assert.deepEqual([tubs[0]!.minX, tubs[0]!.maxX, tubs[0]!.minY, tubs[0]!.maxY], [20, 22, 9, 11]);
  assert.deepEqual(readTubs([{ text: "Jacuzzi", x: 50, y: 50, width: 0.8, height: 0.2 }], octagon), []);
});

test("la pergola : la rangée de lames que désigne la flèche, jusqu'à la rive qui les porte", () => {
  // Six bouts de lames de 0,60 m tous les 0,69 m à y = 9,32 ; cadre de x = 15 à 19,17 jusqu'à y = 10,8.
  const ends = [0, 1, 2, 3, 4, 5].map((index) => stroke(15.03 + index * 0.69, 9.32, 15.63 + index * 0.69, 9.32));
  const frame = [stroke(15, 7.6, 15, 10.8), stroke(19.17, 7.6, 19.17, 10.8)];
  const texts = [{ text: "Pergola en", x: 12.87, y: 8.7, width: 1.36, height: 0.27 }, { text: "bois", x: 13.2, y: 9.02, width: 0.5, height: 0.27 }];
  const leader = [stroke(13.9, 8.82, 13.21, 8.82), stroke(15.32, 9.61, 13.9, 8.82)];
  // Des tirets de cote alignés, plus près de la flèche que les lames, ne sont pas des lames.
  const ticks = [0, 1, 2, 3, 4, 5, 6].map((index) => stroke(14 + index * 0.9, 9.8, 14.09 + index * 0.9, 9.8));
  const beams = readPergolaBeams(texts, [...ends, ...frame, ...leader, ...ticks], 0.0353);
  assert.equal(beams.length, 6);
  assert.ok(beams.every((beam) => Math.abs(beam.width - 0.6) < 0.01 && beam.start.y === 9.32 && beam.end.y === 10.8));
  assert.deepEqual(readPergolaBeams([{ text: "Terrasse", x: 12.87, y: 8.7, width: 1.36, height: 0.27 }], [...ends, ...frame, ...leader], 0.0353), []);
});

test("les ouvrages deviennent des volumes à l'altitude de leur niveau, sourcés, verre si le dossier l'écrit", () => {
  const level = { id: "level-1", name: "Étage", index: 1, elevationZ: 4.45, height: 3.2 } as unknown as Level;
  const source = { documentId: "plan", page: 4, label: "Plan étage", sha256: "b".repeat(64) };
  const works = { guardrails: [{ start: { x: 5, y: 0 }, end: { x: 10, y: 0 } }], beams: [{ start: { x: 15.33, y: 9.32 }, end: { x: 15.33, y: 10.8 }, width: 0.6 }], tubs: [{ label: "Jacuzzi", minX: 20, maxX: 22, minY: 9, maxY: 11 }] };
  const glass = elementsFromPlanWorks({ works, level, offset: { x: 1, y: 2 }, source, glassGuardrails: true });
  assert.ok(glass.elements.every(validFacadeElement));
  const rail = glass.elements.find((element) => element.id.includes("garde-corps"))!;
  assert.deepEqual([rail.kind, rail.start, rail.end, rail.bottomZ, rail.topZ], ["guardrail", { x: 6, y: 2 }, { x: 11, y: 2 }, 4.45, 5.45]);
  assert.equal(glass.elements.filter((element) => element.id.includes("bassin")).length, 5, "quatre margelles et un plan d'eau");
  assert.ok(glass.elements.find((element) => element.id.includes("pergola"))!.topZ < level.elevationZ, "les lames sont sous le plancher du niveau qui les dessine");
  assert.ok(glass.finishes.some((finish) => finish.type === "wood" && finish.targetSurface.id.includes("pergola")));
  assert.equal(elementsFromPlanWorks({ works, level, offset: { x: 0, y: 0 }, source, glassGuardrails: false }).elements.find((element) => element.id.includes("garde-corps"))!.kind, "parapet");
});
