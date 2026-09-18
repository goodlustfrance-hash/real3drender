import assert from "node:assert/strict";
import test from "node:test";
import { mountOnNearestWall, resolveFurniturePlacement } from "../src/lib/3d/furniture-placement.ts";
import { applySceneEditOperation, createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { FurnitureAssetRef, FurniturePlacement, FurnitureTransform, SceneEditContext } from "../src/lib/3d/types.ts";
import type { Level, Opening, Wall } from "../src/types/index.ts";

// Une pièce de 5 × 4 m, murs de 20 cm d'axe en axe : faces intérieures à x = 0,1 et 4,9, y = 0,1 et 3,9.
const wall = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({ id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.2, thicknessStatus: "known", height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1 });
const walls = [wall("north", 0, 0, 5, 0), wall("east", 5, 0, 5, 4), wall("south", 5, 4, 0, 4), wall("west", 0, 4, 0, 0)];
const levels: Level[] = [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.7, unit: "m" } as Level];
const sofa: FurnitureAssetRef = { id: "sofa", kind: "placeholder", name: "Canapé", modelRef: "placeholder:sofa", nominalDimensions: { width: 2, depth: 0.9, height: 0.8 } };
const mirror: FurnitureAssetRef = { id: "mirror", kind: "placeholder", name: "Miroir mural", modelRef: "placeholder:mirror", mount: "wall", mountHeight: 1.1, nominalDimensions: { width: 0.5, depth: 0.03, height: 0.75 } };
const at = (x: number, y: number, rotationZ = 0, extra: Partial<FurnitureTransform> = {}): FurnitureTransform => ({ position: { x, y }, elevationZ: 0, rotationZ, scale: { x: 1, y: 1, z: 1 }, ...extra });

test("un canapé posé contre la face d'un mur est accepté tel quel", () => {
  // Dos contre la face nord (y = 0,1) : centre à 0,1 + 0,45.
  const result = resolveFurniturePlacement({ transform: at(2.5, 0.55), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: false });
  assert.ok(result.ok);
  assert.equal(result.ok && result.corrected, false);
});

test("un canapé qui entre dans un mur est ramené contre sa face, par le plus court chemin", () => {
  // Centre à 0,3 : 25 cm du canapé sont dans le mur nord.
  const result = resolveFurniturePlacement({ transform: at(2.5, 0.3), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: true });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.corrected, true);
  assert.ok(Math.abs(result.transform.position.y - 0.555) < 0.01, `y = ${result.transform.position.y}`);
  assert.equal(result.transform.position.x, 2.5, "le glissement le long du mur n'est pas touché");
});

test("la PROFONDEUR compte : le magnétisme qui posait le centre à 3 cm de la face est refusé", () => {
  // L'ancien magnétisme plaçait le CENTRE à épaisseur/2 + 3 cm de l'axe : 0,13 m.
  const result = resolveFurniturePlacement({ transform: at(2.5, 0.13), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: false });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /dépasserait de 0,42 m la face d'un mur/);
});

test("la ROTATION compte : un canapé tourné de 90° contre le mur ouest y entre, et en est ramené", () => {
  // Tourné de 90°, sa profondeur (0,9 m) est le long de X : centre à 0,4 → 0,4 - 0,45 < face 0,1.
  const rotated = at(0.4, 2, Math.PI / 2);
  assert.equal(resolveFurniturePlacement({ transform: rotated, asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: false }).ok, false);
  const fixed = resolveFurniturePlacement({ transform: rotated, asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: true });
  assert.ok(fixed.ok && Math.abs(fixed.transform.position.x - 0.555) < 0.01);
});

test("un angle de pièce demande deux corrections, et les obtient", () => {
  const result = resolveFurniturePlacement({ transform: at(0.8, 0.3), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: true });
  assert.ok(result.ok && result.transform.position.x >= 1.1 - 0.01 && result.transform.position.y >= 0.55 - 0.01, JSON.stringify(result));
});

test("un objet plus large que la pièce est refusé AVEC sa raison, jamais tassé en silence", () => {
  const result = resolveFurniturePlacement({ transform: at(2.5, 2, 0, { scale: { x: 3, y: 1, z: 1 } }), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: true });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /ne tient pas/);
});

test("Position X = 999 est refusée : hors du bâtiment", () => {
  const result = resolveFurniturePlacement({ transform: at(999, 2), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: false });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /hors du bâtiment/);
});

test("un objet ne passe ni sous le sol, ni au-dessus du plafond", () => {
  assert.equal(resolveFurniturePlacement({ transform: at(2.5, 2, 0, { elevationZ: -0.2 }), asset: sofa, walls, levels, levelId: "level-0", unit: "m", correct: false }).ok, false);
  const tooHigh = resolveFurniturePlacement({ transform: at(2.5, 0.12, 0, { elevationZ: 2.2 }), asset: mirror, walls, levels, levelId: "level-0", unit: "m", correct: false });
  assert.equal(tooHigh.ok, false);
  assert.match(!tooHigh.ok ? tooHigh.reason : "", /plafond/);
});

test("un objet mural se pose sur la face du mur le plus proche, tourné vers la pièce", () => {
  const mounted = mountOnNearestWall({ near: { x: 2.5, y: 1 }, dimensions: mirror.nominalDimensions!, scale: { x: 1, y: 1, z: 1 }, walls, levelId: "level-0", unit: "m" });
  assert.ok(mounted);
  assert.equal(mounted!.wallId, "north");
  // Dos sur la face (y = 0,1), centre à 0,1 + 0,015 + jeu.
  assert.ok(Math.abs(mounted!.position.y - 0.12) < 0.01, `y = ${mounted!.position.y}`);
  // Face vers la pièce (+Y) : rotation nulle.
  assert.ok(Math.abs(mounted!.rotationZ) < 1e-9);
  const west = mountOnNearestWall({ near: { x: 0.5, y: 2 }, dimensions: mirror.nominalDimensions!, scale: { x: 1, y: 1, z: 1 }, walls, levelId: "level-0", unit: "m" });
  assert.equal(west!.wallId, "west");
  // Avant de l'objet = (-sin r, cos r) = (+1, 0) : vers l'intérieur de la pièce.
  assert.ok(Math.abs(-Math.sin(west!.rotationZ) - 1) < 1e-9 && Math.abs(Math.cos(west!.rotationZ)) < 1e-9);
});

test("un objet mural ne se pose pas devant une fenêtre", () => {
  const window: Opening = { id: "w1", type: "window", hostWallId: "north", position: { x: 2.5, y: 0 }, width: 1.2, confidence: 1 };
  const mounted = mountOnNearestWall({ near: { x: 2.5, y: 1 }, dimensions: mirror.nominalDimensions!, scale: { x: 1, y: 1, z: 1 }, walls, openings: [window], levelId: "level-0", unit: "m" });
  assert.ok(mounted);
  const along = mounted!.position.x;
  assert.ok(along + 0.25 <= 1.9 || along - 0.25 >= 3.1, `x = ${along}`);
});

// --- Le contrat appliqué par le moteur d'édition : la saisie numérique ---

const placement: FurniturePlacement = { entityId: "f1", entityType: "furniture", levelId: "level-0", assetId: "sofa", transform: at(2.5, 2) };
const context: SceneEditContext = { placements: [placement], levelIds: ["level-0"], levels, catalog: [sofa, mirror], walls, openings: [], rooms: [], unit: "m" };

test("saisie numérique : une valeur qui ferait entrer l'objet dans un mur est refusée et non appliquée", () => {
  const edits = createSceneEdits();
  const result = applySceneEditOperation(edits, { kind: "furniture-transform", entityId: "f1", patch: { position: { x: 2.5, y: 0.2 } } }, context);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /mur/);
});

test("saisie numérique : Position X = 999 est refusée avec un message clair", () => {
  const result = applySceneEditOperation(createSceneEdits(), { kind: "furniture-transform", entityId: "f1", patch: { position: { x: 999, y: 2 } } }, context);
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /hors du bâtiment/);
});

test("saisie numérique : une largeur qui ne tient plus est refusée ; une valeur valide passe", () => {
  assert.equal(applySceneEditOperation(createSceneEdits(), { kind: "furniture-transform", entityId: "f1", patch: { scale: { x: 3, y: 1, z: 1 } } }, context).ok, false);
  assert.equal(applySceneEditOperation(createSceneEdits(), { kind: "furniture-transform", entityId: "f1", patch: { position: { x: 3, y: 2.5 } } }, context).ok, true);
});

// --- La limite de la pièce ouverte dans l'atelier ---

// Deux pièces côte à côte : le salon (0-5) et la chambre (5-9), séparées par le mur « east ».
const bedroomWalls = [...walls, wall("b-north", 5, 0, 9, 0), wall("b-east", 9, 0, 9, 4), wall("b-south", 9, 4, 5, 4)];
const salon = { name: "Salon", polygon: [{ x: 0.1, y: 0.1 }, { x: 4.9, y: 0.1 }, { x: 4.9, y: 3.9 }, { x: 0.1, y: 3.9 }] };

test("dans l'atelier, un glisser qui traverse le mur vers la pièce voisine est ramené contre la face, dans la pièce", () => {
  const result = resolveFurniturePlacement({ transform: at(7, 2, Math.PI / 2), asset: sofa, walls: bedroomWalls, levels, levelId: "level-0", unit: "m", correct: true, room: salon });
  assert.ok(result.ok);
  if (!result.ok) return;
  // Tourné de 90° : sa profondeur (0,9 m) est le long de X ; dos contre la face est du salon (4,9).
  assert.ok(Math.abs(result.transform.position.x - (4.9 - 0.45 - 0.005)) < 0.01, `x = ${result.transform.position.x}`);
});

test("dans l'atelier, une valeur saisie qui sortirait l'objet de la pièce est refusée avec le nom de la pièce", () => {
  const result = resolveFurniturePlacement({ transform: at(7, 2), asset: sofa, walls: bedroomWalls, levels, levelId: "level-0", unit: "m", correct: false, room: salon });
  assert.equal(result.ok, false);
  assert.match(!result.ok ? result.reason : "", /sortirait de la pièce « Salon »/);
});

test("un objet mural posé sur la face, centre juste au-delà du contour de la pièce, reste accepté", () => {
  const result = resolveFurniturePlacement({ transform: at(2.5, 0.12, 0, { elevationZ: 1.1 }), asset: mirror, walls, levels, levelId: "level-0", unit: "m", correct: false, room: { name: "Salon", polygon: [{ x: 0.17, y: 0.17 }, { x: 4.83, y: 0.17 }, { x: 4.83, y: 3.83 }, { x: 0.17, y: 3.83 }] } });
  assert.ok(result.ok, !result.ok ? result.reason : "");
});

test("le moteur d'édition applique la limite de la pièce ouverte dans l'atelier (saisie numérique)", () => {
  const rooms = [{ id: "salon", name: "Salon", type: "living", levelId: "level-0", confidence: 1, position: { x: 0.1, y: 0.1 }, polygon: salon.polygon }];
  const withRoom: SceneEditContext = { ...context, walls: bedroomWalls, rooms };
  const edits = { ...createSceneEdits(), workshop: { roomId: "salon", levelId: "level-0", anchor: { x: 2.5, y: 2 } } };
  const out = applySceneEditOperation(edits, { kind: "furniture-transform", entityId: "f1", patch: { position: { x: 7, y: 2 } } }, withRoom);
  assert.equal(out.ok, false);
  assert.match(!out.ok ? out.reason : "", /Salon/);
  // Hors de l'atelier (toute la maison), le même déplacement est permis : il ne traverse aucun mur.
  assert.equal(applySceneEditOperation(createSceneEdits(), { kind: "furniture-transform", entityId: "f1", patch: { position: { x: 7, y: 2 } } }, withRoom).ok, true);
});
