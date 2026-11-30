// L'IA QUALIFIE, ELLE NE MESURE PAS. Plans synthétiques et modèle simulé : aucun appel réel.
import test from "node:test";
import assert from "node:assert/strict";
import { applyEnrichment, enrichMeasuredPlan, enrichmentQuestions, isUnnamedRoom, proxyPlan } from "../src/lib/projects/measured-plan-enrichment.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const plan = (): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", confidence: 1, levels: [{ id: "level-0" }], stairs: [], detectedElements: [],
  coordinateSystem: { unit: "m", positiveY: "down" },
  walls: [{ id: "w1", levelId: "level-0", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, thickness: 0.2 }, { id: "w2", levelId: "level-0", start: { x: 0, y: 0 }, end: { x: 0, y: 6 }, thickness: 0.2 }],
  rooms: [
    { id: "room-a", levelId: "level-0", name: "Cuisine", type: "kitchen", position: { x: 2, y: 3 }, polygon: rect(0, 0, 4, 6), confidence: 1 },
    { id: "room-b", levelId: "level-0", name: "Pièce 2", type: "unknown", position: { x: 7, y: 3 }, polygon: rect(4, 0, 10, 6), confidence: 1 },
    { id: "room-c", levelId: "level-1", name: "Pièce 3", type: "unknown", position: { x: 7, y: 3 }, polygon: rect(4, 0, 10, 6), confidence: 1 },
  ],
  doors: [{ id: "door-known", type: "door", levelId: "level-0", hostWallId: "w1", position: { x: 1, y: 0 }, width: 0.9, joinery: { reference: "P-1" } }],
  windows: [],
  openings: [
    { id: "gap-1", type: "opening", levelId: "level-0", hostWallId: "w1", position: { x: 6, y: 0 }, width: 0.9, height: 2.1, positionOnWall: 0.6 },
    { id: "gap-2", type: "opening", levelId: "level-0", hostWallId: "w2", position: { x: 0, y: 3 }, width: 1.2, height: 1.4, positionOnWall: 0.5 },
    { id: "gap-3", type: "opening", levelId: "level-0", hostWallId: "w1", position: { x: 8, y: 0 }, width: 2, positionOnWall: 0.8 },
  ],
} as unknown as ProjectPlan);
const image = { png: new Uint8Array([1]), width: 1000, height: 600, toPixel: (point: { x: number; y: number }) => ({ x: point.x * 100, y: point.y * 100 }) };

test("seul ce que le dossier ne dit pas est demandé : pièces sans nom, ouvertures sans nature", () => {
  assert.equal(isUnnamedRoom({ name: "Pièce 12", type: "unknown" }), true);
  assert.equal(isUnnamedRoom({ name: "Chambre 2", type: "bedroom" }), false);
  const asked = enrichmentQuestions(plan(), "level-0");
  assert.deepEqual(asked.rooms.map((room) => room.id), ["room-b"], "la cuisine est déjà nommée ; l'autre niveau n'est pas concerné");
  assert.deepEqual(asked.openings.map((opening) => opening.id), ["gap-1", "gap-2", "gap-3"]);
  assert.deepEqual(asked.markers.map((marker) => marker.alias), ["R1", "O1", "O2", "O3"]);
});

test("le modèle ne voit ni mur ni identifiant interne : des repères, dans le repère de l'image", () => {
  const { proxy } = proxyPlan(plan(), image, "level-0");
  assert.deepEqual([proxy.walls.length, proxy.doors.length, proxy.windows.length], [0, 0, 0]);
  assert.deepEqual(proxy.rooms.map((room) => [room.id, room.position]), [["R1", { x: 700, y: 300 }]]);
  assert.deepEqual(proxy.openings.map((opening) => opening.id), ["O1", "O2", "O3"]);
  assert.deepEqual(proxy.coordinateSystem.sourceDimensions, { width: 1000, height: 600 });
});

test("les réponses nomment et classent ; aucune coordonnée, aucun mur, aucune dimension ne change", async () => {
  const source = plan();
  let sent: ProjectPlan | null = null;
  const result = await enrichMeasuredPlan({
    plan: source, image, levelId: "level-0", annotate: async () => new Uint8Array([2]),
    enrich: async ({ png, plan: proxy }) => {
      assert.deepEqual([...png], [2], "c'est l'image repérée qui part");
      sent = proxy;
      // Le modèle répond par repère ; il tente aussi de déplacer une ouverture et d'en inventer une.
      return { ...proxy, rooms: [{ ...proxy.rooms[0]!, name: "Salle de bain", type: "bathroom", position: { x: 1, y: 1 } }],
        doors: [{ ...proxy.openings[0]!, type: "door", width: 5, position: { x: 0, y: 0 } }, { id: "O99", type: "door" }], windows: [{ ...proxy.openings[1]!, type: "window" }], openings: [proxy.openings[2]!] } as unknown as ProjectPlan;
    },
  });
  assert.ok(sent);
  assert.deepEqual([result.asked, result.named, result.classified], [4, 1, 2]);
  const room = result.plan.rooms.find((entry) => entry.id === "room-b")!;
  assert.deepEqual([room.name, room.type, room.position, room.polygon], ["Salle de bain", "bathroom", { x: 7, y: 3 }, rect(4, 0, 10, 6)]);
  const door = result.plan.doors.find((entry) => entry.id === "gap-1")!;
  assert.deepEqual([door.width, door.position, door.hostWallId], [0.9, { x: 6, y: 0 }, "w1"], "la largeur et la position restent mesurées");
  assert.deepEqual(result.plan.doors.map((entry) => entry.id), ["door-known", "gap-1"], "une porte inventée n'entre pas");
  assert.deepEqual(result.plan.windows.map((entry) => entry.id), ["gap-2"]);
  assert.deepEqual(result.plan.openings.map((entry) => entry.id), ["gap-3"], "ce qui n'est pas classé reste une ouverture");
  assert.deepEqual(result.plan.walls, source.walls);
  assert.equal(result.plan.rooms.find((entry) => entry.id === "room-a")!.name, "Cuisine");
});

test("rien à demander : aucun appel ; réponse vide : le plan revient tel quel", async () => {
  const named = plan(); named.rooms = named.rooms.filter((room) => room.id === "room-a"); named.openings = [];
  let calls = 0;
  const none = await enrichMeasuredPlan({ plan: named, image, annotate: async () => new Uint8Array(), enrich: async ({ plan: proxy }) => { calls += 1; return proxy; } });
  assert.deepEqual([calls, none.asked, none.plan === named], [0, 0, true]);
  const source = plan();
  const { rooms, openings, proxy } = proxyPlan(source, image, "level-0");
  assert.equal(applyEnrichment(source, { rooms, openings }, proxy).plan, source, "un modèle qui ne sait pas ne change rien");
});
