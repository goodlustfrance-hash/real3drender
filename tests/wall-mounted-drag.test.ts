import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { alongWallRail, moveWallMounted, mountOnNearestWall, placeOnWallRail, resolveFurniturePlacement, wallMountRail } from "../src/lib/3d/furniture-placement.ts";
import { pointOnHorizontalPlane, pointOnVerticalPlane, pointerNdc, wallDragPlane } from "../src/lib/3d/pointer-drag.ts";
import { Raycaster } from "three";
import { nudgeOnScreen } from "../src/lib/3d/simple-edit-actions.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { createEditsDocument, loadEditsDocument, serializeEditsDocument } from "../src/lib/3d/edit-persistence.ts";
import type { Opening, Wall } from "../src/types";

// Un séjour de 5 × 4 m (x 0→5, y 0→4), cloisons de 10 cm, et une chambre voisine derrière le mur
// ouest (x −4→0). Le miroir (80 × 4 × 120 cm) est accroché au mur OUEST du séjour, face au séjour.
const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, levelId: "rdc", start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.1 } as Wall);
const walls: Wall[] = [wall("ouest", 0, 0, 0, 4), wall("nord", 0, 0, 5, 0), wall("est", 5, 0, 5, 4), wall("sud", 0, 4, 5, 4), wall("ch-nord", -4, 0, 0, 0), wall("ch-ouest", -4, 0, -4, 4), wall("ch-sud", -4, 4, 0, 4)];
const room = { name: "Séjour", polygon: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }] };
const dimensions = { width: 0.8, depth: 0.04, height: 1.2 };
const scale = { x: 1, y: 1, z: 1 };
const base = { dimensions, scale, walls, levelId: "rdc", unit: "m" as const };
const FACE_X = 0.05 + 0.02 + 0.005; // demi-cloison + demi-profondeur + jeu
const start = { x: FACE_X, y: 2 };
const inLivingRoom = (point: { x: number; y: number }) => point.x > 0 && point.x < 5 && point.y > 0 && point.y < 4;

test("le rail est le mur qui porte le miroir, sur la face du séjour", () => {
  const rail = wallMountRail({ ...base, position: start });
  assert.ok(rail);
  assert.equal(rail.wallId, "ouest");
  assert.ok(Math.abs(rail.along - 2) < 1e-9);
  // La normale de la face occupée regarde le séjour (+x).
  assert.ok(rail.normal.x > 0.99);
  // Bornes utiles : la face des murs nord et sud (5 cm) + demi-largeur (40 cm) + jeu (5 mm).
  assert.deepEqual([rail.minAlong, rail.maxAlong].map((value) => Number(value.toFixed(3))), [0.455, 3.545]);
});

test("REPRODUCTION : la flèche « gauche » qui pointe à travers la cloison envoyait le miroir sur la face arrière", () => {
  // Caméra dans le séjour regardant vers le nord : « gauche » à l'écran = −x = à travers le mur ouest.
  const requested = nudgeOnScreen(start, "left", { x: 0, y: -1 });
  assert.ok(requested.x < -0.1, "le pas de 20 cm traverse la cloison de 10 cm");
  const before = mountOnNearestWall({ ...base, near: requested });
  assert.ok(before && before.position.x < 0, "ancien comportement : accroché côté chambre, invisible depuis le séjour");
  const after = moveWallMounted({ ...base, current: start, requested, room });
  assert.ok(after);
  assert.equal(after.wallId, "ouest");
  assert.ok(Math.abs(after.position.x - FACE_X) < 1e-9 && Math.abs(after.position.y - 2) < 1e-9, "il reste sur sa face, à sa place");
});

test("flèches gauche et droite le long du mur : il glisse de 20 cm, sur le même mur, dans la pièce", () => {
  // Caméra regardant le mur ouest (vers −x) : « gauche » à l'écran = +y, « droite » = −y.
  for (const [direction, expectedY] of [["left", 2.2], ["right", 1.8]] as const) {
    const moved = moveWallMounted({ ...base, current: start, requested: nudgeOnScreen(start, direction, { x: -1, y: 0 }), room });
    assert.ok(moved);
    assert.equal(moved.wallId, "ouest");
    assert.ok(Math.abs(moved.position.y - expectedY) < 1e-9 && Math.abs(moved.position.x - FACE_X) < 1e-9);
  }
});

test("poussé cent fois vers chaque extrémité : il s'arrête au bout du mur, jamais hors pièce ni dans l'angle", () => {
  for (const [direction, limit] of [["left", 3.545], ["right", 0.455]] as const) {
    let position = start;
    for (let step = 0; step < 100; step += 1) {
      const moved = moveWallMounted({ ...base, current: position, requested: nudgeOnScreen(position, direction, { x: -1, y: 0 }), room });
      assert.ok(moved, `pas ${step}`);
      assert.equal(moved.wallId, "ouest");
      assert.ok(inLivingRoom(moved.position));
      position = moved.position;
    }
    assert.ok(Math.abs(position.y - limit) < 1e-6, `arrêt à ${limit} m, obtenu ${position.y}`);
    const placed = resolveFurniturePlacement({ transform: { position, elevationZ: 1.1, rotationZ: -Math.PI / 2, scale }, asset: { nominalDimensions: dimensions, mount: "wall" } as never, walls, levelId: "rdc", unit: "m", correct: false, room });
    assert.equal(placed.ok, true);
  }
});

test("devant une porte le miroir garde sa dernière position valide", () => {
  const door = { id: "porte", hostWallId: "ouest", position: { x: 0, y: 3.2 }, width: 0.9 } as Opening;
  const rail = wallMountRail({ ...base, position: start, openings: [door] });
  assert.ok(rail);
  // Porte de 2,75 à 3,65 m : le miroir (±40 cm) s'arrête contre le tableau, à 2,33 m…
  const stopped = placeOnWallRail(rail, 3.0);
  assert.ok(stopped && Math.abs(stopped.along - 2.33) < 1e-9, JSON.stringify(stopped));
  assert.ok(placeOnWallRail(rail, 2.3));
  // … et au-delà de la porte il n'y a plus la place (3,65 + 0,42 > 3,545) : jamais devant la porte.
  const beyond = placeOnWallRail(rail, 3.5);
  assert.ok(beyond && Math.abs(beyond.along - 2.33) < 1e-9);
  const moved = moveWallMounted({ ...base, openings: [door], current: { x: FACE_X, y: 2.3 }, requested: { x: FACE_X, y: 2.9 }, room });
  assert.ok(moved && Math.abs(moved.position.y - 2.33) < 1e-9);
  // Porte au milieu d'un long mur : il passe de l'autre côté quand le doigt franchit le milieu.
  const longWalls = walls.map((item) => item.id === "ouest" ? wall("ouest", 0, -6, 0, 4) : item.id === "nord" ? wall("nord", 0, -6, 5, -6) : item);
  const middle = { id: "baie", hostWallId: "ouest", position: { x: 0, y: -1 }, width: 2 } as Opening;
  const longRail = wallMountRail({ ...base, walls: longWalls, position: start, openings: [middle] });
  assert.ok(longRail);
  const near = placeOnWallRail(longRail, 6.2), far = placeOnWallRail(longRail, 4.2);
  assert.ok(near && Math.abs(near.along - 6.42) < 1e-9, JSON.stringify(near));
  assert.ok(far && Math.abs(far.along - 3.58) < 1e-9, JSON.stringify(far));
});

test("un point franchement ailleurs le raccroche — seulement sur une face qui regarde la pièce ouverte", () => {
  const toEast = moveWallMounted({ ...base, current: start, requested: { x: 4.8, y: 2 }, room });
  assert.ok(toEast);
  assert.equal(toEast.wallId, "est");
  assert.ok(toEast.position.x < 5 && inLivingRoom(toEast.position));
  // Lâché au fond de la chambre voisine : aucune face de ce mur ne regarde le séjour → il revient
  // sur un mur du séjour, jamais dans la chambre.
  const beyond = moveWallMounted({ ...base, current: start, requested: { x: -3.9, y: 2 }, room });
  assert.ok(beyond === null || inLivingRoom(beyond.position));
});

function camera(position: [number, number, number], lookAt: [number, number, number]): PerspectiveCamera {
  const view = new PerspectiveCamera(60, 390 / 700, 0.05, 200);
  view.position.set(...position);
  view.lookAt(new Vector3(...lookAt));
  view.updateMatrixWorld(true);
  view.updateProjectionMatrix();
  return view;
}
const rect = { left: 0, top: 0, width: 390, height: 700 };
function screenOf(view: PerspectiveCamera, point: Vector3): { x: number; y: number } {
  const ndc = point.clone().project(view);
  return { x: ((ndc.x + 1) / 2) * rect.width, y: ((1 - ndc.y) / 2) * rect.height };
}

test("REPRODUCTION : au téléphone, le plan horizontal à hauteur d'œil projetait le doigt à des mètres du mur", () => {
  // Vue intérieure : œil à 1,60 m au milieu du séjour, miroir à 1,45 m (centre) sur le mur ouest.
  const view = camera([2.5, 1.6, 2], [0, 1.45, 2]);
  const mirror = new Vector3(FACE_X, 1.45, 2);
  const finger = screenOf(view, mirror);
  // Le doigt glisse de 120 px vers la gauche et dérive de 12 px vers le haut.
  const flat = pointOnHorizontalPlane(view, rect, finger.x - 120, finger.y - 12, 1.45);
  assert.ok(flat === null || flat.x < 0, "ancien plan : le point tombe DERRIÈRE le mur, dans la chambre voisine (ou n'existe plus)");
  if (flat) {
    const before = mountOnNearestWall({ ...base, near: { x: flat.x, y: flat.z } });
    assert.ok(before && !inLivingRoom(before.position), "ancien relâchement : le miroir quitte le séjour — il « disparaît »");
  }
  const onWall = pointOnVerticalPlane(view, rect, finger.x - 120, finger.y - 12, mirror, { x: 1, z: 0 });
  assert.ok(onWall);
  assert.ok(Math.abs(onWall.x - FACE_X) < 1e-6, "nouveau plan : le point reste sur le mur");
  assert.ok(Math.abs(onWall.z - 2) < 2 && Math.abs(onWall.y - 1.45) < 0.5);
});

test("pointeur tactile, trois caméras : le miroir suit le doigt sur son mur et s'arrête aux extrémités", () => {
  const rail = wallMountRail({ ...base, position: start });
  assert.ok(rail);
  for (const view of [camera([2.5, 1.6, 2], [0, 1.45, 2]), camera([3.5, 1.6, 3.2], [0, 1.2, 1.5]), camera([2.5, 6, 2.01], [0.5, 0, 2])]) {
    const mirror = new Vector3(FACE_X, 1.45, 2);
    const finger = screenOf(view, mirror);
    const grab = pointOnVerticalPlane(view, rect, finger.x, finger.y, mirror, { x: 1, z: 0 });
    assert.ok(grab);
    const offset = rail.along - alongWallRail(rail, { x: grab.x, y: grab.z });
    let last = placeOnWallRail(rail, rail.along);
    // Un long balayage dans chaque sens, bien au-delà du mur : 40 événements pointermove de 15 px.
    for (const sign of [-1, 1]) {
      for (let step = 1; step <= 40; step += 1) {
        const hit = pointOnVerticalPlane(view, rect, finger.x + sign * step * 15, finger.y, mirror, { x: 1, z: 0 });
        const placed = hit ? placeOnWallRail(rail, alongWallRail(rail, { x: hit.x, y: hit.z }) + offset) : null;
        if (placed) last = placed;
        assert.ok(last && last.along >= rail.minAlong - 1e-9 && last.along <= rail.maxAlong + 1e-9);
        assert.ok(last && Math.abs(last.position.x - FACE_X) < 1e-9 && inLivingRoom(last.position), "toujours sur sa face, dans le séjour");
      }
      assert.ok(last && (Math.abs(last.along - rail.minAlong) < 1e-6 || Math.abs(last.along - rail.maxAlong) < 1e-6), "le balayage long finit à une extrémité du mur");
    }
  }
});

test("sauvegarde et rechargement : la position glissée est celle qui est relue", () => {
  const moved = moveWallMounted({ ...base, current: start, requested: nudgeOnScreen(start, "left", { x: -1, y: 0 }), room });
  assert.ok(moved);
  const entityId = "furniture-miroir";
  // Le même aller-retour que l'enregistrement du Studio : document d'éditions sérialisé, puis relu.
  const edits = { ...createSceneEdits(), furniture: { [entityId]: { position: moved.position, rotationZ: moved.rotationZ, elevationZ: 1.3 } } };
  const result = loadEditsDocument(serializeEditsDocument(createEditsDocument(edits)));
  assert.equal(result.ok, true);
  const reloaded = result.ok ? result.document.edits : edits;
  assert.deepEqual(reloaded.furniture[entityId].position, moved.position);
  assert.equal(reloaded.furniture[entityId].elevationZ, 1.3);
  assert.ok(inLivingRoom(reloaded.furniture[entityId].position));
});

test("un miroir déjà perdu côté chambre revient sur un mur du séjour au premier déplacement", () => {
  const lost = { x: -FACE_X, y: 2 };
  const back = moveWallMounted({ ...base, current: lost, requested: nudgeOnScreen(lost, "right", { x: 0, y: -1 }), room });
  assert.ok(back);
  assert.ok(inLivingRoom(back.position), JSON.stringify(back.position));
  assert.equal(back.wallId, "ouest");
});

test("contour de pièce en retrait de 8 cm (cas réel Villa Mimoun) : la bonne face est acceptée, la face arrière refusée", () => {
  const inset = { name: "Séjour", polygon: [{ x: 0.13, y: 0.13 }, { x: 4.87, y: 0.13 }, { x: 4.87, y: 3.87 }, { x: 0.13, y: 3.87 }] };
  const slid = moveWallMounted({ ...base, current: start, requested: { x: start.x, y: 2.6 }, room: inset });
  assert.ok(slid && slid.wallId === "ouest" && Math.abs(slid.position.x - FACE_X) < 1e-9 && Math.abs(slid.position.y - 2.6) < 1e-9);
  const hung = mountOnNearestWall({ ...base, near: { x: -0.2, y: 2 }, room: inset });
  assert.ok(hung && hung.position.x > 0, "lâché côté chambre : accroché côté séjour");
  const lost = moveWallMounted({ ...base, current: { x: -FACE_X, y: 2 }, requested: { x: -FACE_X, y: 2.2 }, room: inset });
  assert.ok(lost && lost.position.x > 0, "miroir perdu côté chambre : ramené côté séjour");
});

test("mur dessiné en deux segments alignés : le miroir passe d'un segment au suivant, toujours face au séjour", () => {
  const split: Wall[] = [wall("ouest-a", 0, 0, 0, 2), wall("ouest-b", 0, 2, 0, 4), ...walls.filter((item) => item.id !== "ouest")];
  let position = { x: FACE_X, y: 1 };
  const seen = new Set<string>();
  for (let step = 0; step < 40; step += 1) {
    const moved = moveWallMounted({ ...base, walls: split, current: position, requested: { x: position.x, y: position.y + 0.2 }, room });
    if (!moved) continue;
    assert.ok(inLivingRoom(moved.position) && Math.abs(moved.position.x - FACE_X) < 1e-9, JSON.stringify(moved));
    seen.add(moved.wallId);
    position = moved.position;
  }
  assert.deepEqual([...seen], ["ouest-a", "ouest-b"]);
  assert.ok(Math.abs(position.y - 3.545) < 1e-6, `arrêt au bout du second segment, obtenu ${position.y}`);
});

test("le plan de glissement suit le regard, et le miroir reste SOUS LE DOIGT dans les deux vues", () => {
  const rail = wallMountRail({ ...base, position: start });
  assert.ok(rail);
  const cases = [
    { name: "intérieur", view: camera([2.5, 1.6, 2], [0, 1.45, 2]), expected: "wall" as const },
    { name: "dessus", view: camera([1.2, 9, 2.01], [1.2, 0, 2]), expected: "floor" as const },
  ];
  for (const { name, view, expected } of cases) {
    const mirror = new Vector3(FACE_X, 1.45, 2);
    const finger = screenOf(view, mirror);
    const raycaster = new Raycaster();
    raycaster.setFromCamera(pointerNdc(rect, finger.x, finger.y), view);
    assert.equal(wallDragPlane(raycaster.ray.direction, { x: 1, z: 0 }), expected, name);
    const hitAt = (x: number, y: number) => expected === "wall" ? pointOnVerticalPlane(view, rect, x, y, mirror, { x: 1, z: 0 }) : pointOnHorizontalPlane(view, rect, x, y, mirror.y);
    const grab = hitAt(finger.x, finger.y);
    assert.ok(grab);
    const offset = rail.along - alongWallRail(rail, { x: grab.x, y: grab.z });
    // Le doigt va se poser sur l'image d'un point du mur 80 cm plus loin : le miroir doit y être à 2 cm près.
    const goal = screenOf(view, new Vector3(FACE_X, 1.45, 2.8));
    const hit = hitAt(goal.x, goal.y);
    assert.ok(hit);
    const placed = placeOnWallRail(rail, alongWallRail(rail, { x: hit.x, y: hit.z }) + offset);
    assert.ok(placed && Math.abs(placed.along - 2.8) < 0.02, `${name} : attendu 2,80 m, obtenu ${placed?.along}`);
  }
});
