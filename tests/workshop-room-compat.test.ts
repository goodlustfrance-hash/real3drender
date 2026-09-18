import assert from "node:assert/strict";
import test from "node:test";
import { furnishableRooms, furnitureInRoom, resolveWorkshopRoom, roomAnchor, workshopRefFor } from "../src/lib/3d/workshop-room.ts";
import { applySceneEditOperation, createSceneEdits, hasSceneEdits, isSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { isolateRoomView } from "../src/lib/3d/room-view.ts";
import type { Room } from "../src/types/index.ts";
import type { FurniturePlacement, SceneEditContext, LevelView } from "../src/lib/3d/types.ts";

// Pièce rectangulaire 5 × 4 au coin (10, 20), identifiants POSITIONNELS comme ceux que produit
// reconstructBuilding (`${level.id}:room-${index + 1}`).
function rectangle(id: string, x: number, y: number, width = 5, height = 4, levelId = "level-0"): Room {
  return {
    id, name: id, levelId, type: "other", confidence: 1,
    // `position` reproduit exactement le défaut des plans analysés (Villa Mimoun) : le coin de
    // l'englobant, pas le centre.
    position: { x, y },
    dimensions: { width, height },
    polygon: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }],
    estimatedArea: width * height,
  };
}

const context = (): SceneEditContext => ({ placements: [], levelIds: ["level-0"], catalog: [], walls: [], openings: [], rooms: [], unit: "m" });

test("roomAnchor rend un point INTÉRIEUR, y compris quand room.position est un sommet du polygone", () => {
  const room = rectangle("level-0:room-1", 10, 20);
  const anchor = roomAnchor(room);
  assert.equal(anchor.x, 12.5);
  assert.equal(anchor.y, 22);
  // Le point d'origine, lui, est sur la frontière : c'est bien ce qui collait les meubles au mur.
  assert.deepEqual(room.position, { x: 10, y: 20 });
});

test("roomAnchor reste dans un L, là où le centroïde tomberait dehors", () => {
  const l: Room = {
    id: "level-0:room-L", name: "L", levelId: "level-0", type: "other", confidence: 1,
    position: { x: 0, y: 0 }, estimatedArea: 12,
    polygon: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 6 }, { x: 0, y: 6 }],
  };
  const anchor = roomAnchor(l);
  const inside = (p: { x: number; y: number }) => {
    let value = false;
    const polygon = l.polygon!;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) value = !value;
    }
    return value;
  };
  assert.equal(inside(anchor), true);
});

test("une pièce RENUMÉROTÉE est retrouvée par sa géométrie, pas par son rang", () => {
  const before = [rectangle("level-0:room-1", 0, 0), rectangle("level-0:room-2", 10, 20)];
  const reference = workshopRefFor(before[1]);
  // Une cloison confirmée fait apparaître une pièce AVANT : tous les rangs suivants se décalent.
  const after = [rectangle("level-0:room-1", 0, 0), rectangle("level-0:room-2", 30, 0), rectangle("level-0:room-3", 10, 20)];
  const resolved = resolveWorkshopRoom(after, reference);
  assert.equal(resolved?.id, "level-0:room-3");
  assert.deepEqual(resolved?.position, { x: 10, y: 20 });
});

test("une pièce dont seule la géométrie a bougé reste retrouvée par son identifiant", () => {
  const reference = workshopRefFor(rectangle("level-0:room-2", 10, 20));
  const after = [rectangle("level-0:room-1", 0, 0), rectangle("level-0:room-2", 40, 40)];
  assert.equal(resolveWorkshopRoom(after, reference)?.id, "level-0:room-2");
});

test("une pièce disparue ne se remplace pas par une pièce voisine", () => {
  const reference = workshopRefFor(rectangle("level-0:room-2", 10, 20));
  assert.equal(resolveWorkshopRoom([rectangle("level-0:room-1", 0, 0)], reference), null);
  assert.equal(resolveWorkshopRoom([rectangle("level-0:room-1", 0, 0)], null), null);
});

test("un meuble dont le roomId est ORPHELIN reste rattaché à la pièce qui le contient", () => {
  const room = rectangle("level-0:room-3", 10, 20);
  const rooms = [room];
  const placement = {
    entityId: "furniture-1", entityType: "furniture", levelId: "level-0",
    roomId: "level-0:room-7", assetId: "asset-sofa-leather-02",
    transform: { position: { x: 12, y: 22 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } },
  } as FurniturePlacement;
  assert.equal(furnitureInRoom(placement, room, rooms), true);
  assert.equal(furnitureInRoom({ ...placement, roomId: "level-0:room-3" }, room, rooms), true);
  // L'ENDROIT OÙ LE MEUBLE EST POSÉ fait foi, même si son roomId désigne une autre pièce existante :
  // c'est exactement ce qui listait des modules posés dans une chambre sous le nom du séjour, après
  // une renumérotation. Seul un meuble posé HORS de toute pièce est rattaché par son roomId.
  const other = rectangle("level-0:room-4", 100, 100);
  assert.equal(furnitureInRoom({ ...placement, roomId: "level-0:room-4" }, room, [room, other]), true);
  const outside = { ...placement, roomId: "level-0:room-4", transform: { ...placement.transform, position: { x: 50, y: 50 } } };
  assert.equal(furnitureInRoom(outside, room, [room, other]), false);
  assert.equal(furnitureInRoom(outside, other, [room, other]), true);
});

test("isolateRoomView garde un meuble au roomId orphelin posé dans la pièce", () => {
  const room = rectangle("level-0:room-3", 10, 20);
  const view = {
    level: { id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.7, unit: "m" },
    walls: [], rooms: [room], stairs: [], facadeSpans: [],
    furniture: [{
      entityId: "furniture-1", entityType: "furniture", levelId: "level-0", roomId: "level-0:room-9",
      assetId: "asset-sofa-leather-02",
      transform: { position: { x: 12, y: 22 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } },
    }],
  } as unknown as LevelView;
  assert.equal(isolateRoomView(view, room, "m").furniture.length, 1);
});

test("workshop-room s'enregistre, s'annule et refuse une référence incomplète", () => {
  const base = createSceneEdits();
  assert.equal(hasSceneEdits(base), false);
  const room = rectangle("level-0:room-1", 10, 20);
  const entered = applySceneEditOperation(base, { kind: "workshop-room", room: workshopRefFor(room) }, context());
  assert.equal(entered.ok, true);
  if (!entered.ok) return;
  assert.equal(entered.edits.workshop?.roomId, "level-0:room-1");
  assert.equal(hasSceneEdits(entered.edits), true);
  const left = applySceneEditOperation(entered.edits, { kind: "workshop-room", room: null }, context());
  assert.equal(left.ok, true);
  if (!left.ok) return;
  assert.equal(left.edits.workshop, null);

  const invalid = applySceneEditOperation(base, { kind: "workshop-room", room: { roomId: "", anchor: { x: 0, y: 0 } } }, context());
  assert.equal(invalid.ok, false);
  const noAnchor = applySceneEditOperation(base, { kind: "workshop-room", room: { roomId: "r", anchor: { x: Number.NaN, y: 0 } } }, context());
  assert.equal(noAnchor.ok, false);
});

test("un document d'édition SANS champ workshop reste valide (projets antérieurs)", () => {
  const legacy = { ...createSceneEdits() } as Record<string, unknown>;
  delete legacy.workshop;
  assert.equal(isSceneEdits(legacy), true);
  assert.equal(isSceneEdits({ ...createSceneEdits(), workshop: { roomId: "r", anchor: { x: 1, y: 2 } } }), true);
  assert.equal(isSceneEdits({ ...createSceneEdits(), workshop: { roomId: "r" } }), false);
  assert.equal(isSceneEdits({ ...createSceneEdits(), workshop: { anchor: { x: 1, y: 2 } } }), false);
});

test("furnishableRooms écarte les pièces sans polygone exploitable et filtre le niveau", () => {
  const rooms = [
    rectangle("level-0:room-1", 0, 0),
    { ...rectangle("level-0:room-2", 10, 0), polygon: undefined },
    rectangle("level-1:room-1", 0, 0, 8, 8, "level-1"),
  ];
  const plan = { rooms } as never;
  assert.deepEqual(furnishableRooms(plan, "level-0").map((room) => room.id), ["level-0:room-1"]);
  assert.deepEqual(furnishableRooms(plan, "level-1").map((room) => room.id), ["level-1:room-1"]);
  // Sans niveau imposé, les plus grandes pièces d'abord — un ordre stable, jamais aléatoire.
  assert.deepEqual(furnishableRooms(plan, null).map((room) => room.id), ["level-1:room-1", "level-0:room-1"]);
});
