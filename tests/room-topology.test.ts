import assert from "node:assert/strict";
import test from "node:test";
import { recomputeRoomTopology, readRooms } from "../src/lib/architecture/room-topology.ts";
import { addUserWall } from "../src/lib/architecture/assisted-review.ts";
import type { ProjectPlan, Room, Wall } from "../src/types/index.ts";

let serial = 0;
const wall = (x1: number, y1: number, x2: number, y2: number, thickness = 0.2): Wall => {
  serial += 1;
  return { id: `w${serial}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 };
};
/** Enveloppe fermée de 10 × 8 m. */
const envelope = (): Wall[] => [wall(0, 0, 10, 0), wall(10, 0, 10, 8), wall(10, 8, 0, 8), wall(0, 8, 0, 0)];

function plan(walls: Wall[], rooms: Room[] = []): ProjectPlan {
  return {
    schemaVersion: "1.0",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    unit: "m", levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms, walls, doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1,
  } as unknown as ProjectPlan;
}

// --- LE BLOCAGE : AJOUTER UN MUR DOIT VRAIMENT SÉPARER ---------------------------------------------

test("le moteur de pièces d'un plan RÉEL n'est pas le parcours de faces : il retombe sur l'inondation", () => {
  // Un plan d'architecte porte ses portes comme des interruptions : le graphe ne se ferme pas, et le
  // parcours de faces exact ne trouve RIEN. C'est exactement ce qui ramenait 0 pièce sur Nighty Nine.
  const walls = [...envelope(), wall(5, 0, 5, 3.2), wall(5, 4.4, 5, 8)];   // cloison percée d'une porte
  const rooms = readRooms(walls, "level-0");
  assert.ok(rooms.length >= 2, `une porte ne doit pas faire disparaître les pièces (obtenu ${rooms.length})`);
});

test("AJOUTER UN MUR SÉPARE RÉELLEMENT : une pièce devient deux", () => {
  const before = plan(envelope());
  const start = recomputeRoomTopology(before);
  assert.equal(start.rooms.length, 1, "l'enveloppe seule fait une pièce");

  const after = recomputeRoomTopology(plan(addUserWall(before, { x: 5, y: 0 }, { x: 5, y: 8 }, "moi", "2026-01-01T00:00:00Z").walls, start.rooms));
  assert.equal(after.rooms.length, 2, "le mur ajouté doit créer une seconde pièce");
  assert.equal(after.split, 1, "l'ancienne pièce est scindée, pas perdue");
  assert.equal(after.lost, 0, "AUCUNE pièce existante ne disparaît");
});

test("RETIRER le mur refusionne les deux pièces — la topologie revient à son état d'avant", () => {
  const divided = plan([...envelope(), wall(5, 0, 5, 8)]);
  const two = recomputeRoomTopology(divided);
  assert.equal(two.rooms.length, 2);
  const merged = recomputeRoomTopology(plan(envelope(), two.rooms));
  assert.equal(merged.rooms.length, 1, "sans le mur, les deux pièces n'en font plus qu'une");
});

// --- §6 : NE RIEN PERDRE ------------------------------------------------------------------------

test("une pièce NOMMÉE garde son nom, son type et sa provenance après recalcul", () => {
  const walls = [...envelope(), wall(5, 0, 5, 8)];
  const computed = recomputeRoomTopology(plan(walls));
  const named: Room[] = computed.rooms.map((room, index) => ({
    ...room, name: index === 0 ? "Cuisine" : "Séjour", type: "kitchen",
    provenance: { source: "imported" as const }, ceilingHeight: 2.7,
  }));
  const again = recomputeRoomTopology(plan(walls, named));
  assert.equal(again.lost, 0);
  assert.equal(again.kept, 2, "les deux pièces sont retrouvées, aucune n'est recréée");
  assert.deepEqual(again.rooms.map((room) => room.name).sort(), ["Cuisine", "Séjour"]);
  for (const room of again.rooms) {
    assert.equal(room.type, "kitchen");
    assert.equal(room.provenance?.source, "imported");
    assert.equal(room.ceilingHeight, 2.7, "la hauteur sous plafond documentée survit au recalcul");
  }
});

test("la pièce SCINDÉE garde son identité du côté le plus grand, l'autre naît sans la voler", () => {
  const before = plan(envelope());
  const start = recomputeRoomTopology(before);
  const named = start.rooms.map((room) => ({ ...room, name: "Pièce à vivre", id: "room-vivre", provenance: { source: "imported" as const } }));
  // Coupe décentrée : la grande part doit garder l'identité.
  const after = recomputeRoomTopology(plan([...envelope(), wall(7, 0, 7, 8)], named));
  assert.equal(after.rooms.length, 2);
  assert.equal(after.split, 1);
  assert.equal(after.lost, 0);
  const heir = after.rooms.find((room) => room.id === "room-vivre");
  assert.ok(heir, "l'ancienne pièce doit survivre quelque part");
  assert.equal(heir!.name, "Pièce à vivre");
  const other = after.rooms.find((room) => room.id !== "room-vivre")!;
  assert.notEqual(other.name, "Pièce à vivre", "deux pièces ne portent jamais le même nom");
  assert.equal(other.provenance?.source, "computed", "une pièce née d'un recalcul ne se dit pas documentée");
  assert.ok((heir!.estimatedArea ?? 0) > (other.estimatedArea ?? 0), "la plus grande part hérite");
});

test("aucun identifiant en double après un recalcul qui crée une pièce", () => {
  const start = recomputeRoomTopology(plan(envelope()));
  const after = recomputeRoomTopology(plan([...envelope(), wall(5, 0, 5, 8)], start.rooms));
  assert.equal(new Set(after.rooms.map((room) => room.id)).size, after.rooms.length);
  assert.equal(new Set(after.rooms.map((room) => room.name)).size, after.rooms.length);
});

test("un recalcul qui ne trouve RIEN rend les pièces existantes intactes, et le dit", () => {
  const existing = [{ id: "r1", name: "Salon", type: "living", position: { x: 0, y: 0 }, polygon: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], confidence: 0.5 }] as Room[];
  const topology = recomputeRoomTopology(plan([wall(0, 0, 1, 0)], existing));
  assert.deepEqual(topology.rooms, existing, "on ne remplace jamais des pièces par du vide");
  assert.equal(topology.lost, 1, "et l'appelant est prévenu que ce recalcul perdrait tout");
});

// --- LES OUVERTURES NE SONT PAS DES PIÈCES --------------------------------------------------------

test("les ouvertures traversent le recalcul sans être touchées", () => {
  const source = plan([...envelope(), wall(5, 0, 5, 8)]);
  const withOpenings = { ...source, openings: [{ id: "o1", type: "door" as const, position: { x: 5, y: 4 }, width: 0.9, confidence: 1 }] } as unknown as ProjectPlan;
  const topology = recomputeRoomTopology(withOpenings);
  assert.equal(topology.rooms.length, 2);
  assert.equal(withOpenings.openings.length, 1, "le recalcul des pièces ne consomme aucune ouverture");
});

// --- ANNULER UN MUR AJOUTÉ -----------------------------------------------------------------------

test("ANNULER un mur ajouté retire le mur ET refusionne les pièces", async () => {
  const { addUserWall, undoLastAssistedDecision, storedDecisions } = await import("../src/lib/architecture/assisted-review.ts");
  const before = plan(envelope());
  const start = recomputeRoomTopology(before);
  const divided = addUserWall({ ...before, rooms: start.rooms }, { x: 5, y: 0 }, { x: 5, y: 8 }, "moi", "2026-01-01T00:00:00Z");
  assert.equal(storedDecisions(divided).length, 1, "un mur posé s'empile comme une décision, sinon rien ne peut l'annuler");
  const after = recomputeRoomTopology(divided);
  assert.equal(after.rooms.length, 2);

  const undone = undoLastAssistedDecision({ ...divided, rooms: after.rooms });
  assert.equal(undone.walls.length, before.walls.length, "le mur ajouté est retiré");
  assert.equal(storedDecisions(undone).length, 0);
  assert.equal(recomputeRoomTopology(undone).rooms.length, 1, "les deux pièces n'en font plus qu'une");
});

test("une pièce ABSORBÉE par sa voisine n'est pas une pièce PERDUE", () => {
  // Retirer le mur fusionne les deux pièces : la seconde est absorbée, son espace existe toujours.
  const divided = plan([...envelope(), wall(5, 0, 5, 8)]);
  const two = recomputeRoomTopology(divided);
  const merged = recomputeRoomTopology(plan(envelope(), two.rooms));
  assert.equal(merged.rooms.length, 1);
  assert.equal(merged.merged, 1, "absorbée");
  assert.equal(merged.lost, 0, "et surtout PAS perdue : sinon l'appelant refuserait la fusion");
});

test("une pièce dont l'espace n'existe plus nulle part est bien PERDUE", () => {
  const ailleurs = [{ id: "loin", name: "Cabanon", type: "unknown", position: { x: 100, y: 100 },
    polygon: [{ x: 100, y: 100 }, { x: 102, y: 100 }, { x: 102, y: 102 }, { x: 100, y: 102 }], confidence: 0.5 }] as Room[];
  const topology = recomputeRoomTopology(plan(envelope(), ailleurs));
  assert.equal(topology.lost, 1, "l'espace du cabanon n'est recouvert par aucune face");
  assert.equal(topology.merged, 0, "il n'a été absorbé par personne : il a bel et bien disparu");
  // Le moteur RAPPORTE la perte ; c'est la route qui refuse alors d'écrire (voir
  // assisted-review/route.ts). Séparer les deux responsabilités permet de tester chacune.
  assert.equal(topology.rooms.length, 1, "le moteur rend quand même ce qu'il a lu");
});
