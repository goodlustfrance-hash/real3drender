import test from "node:test";
import assert from "node:assert/strict";
import type { Opening, Wall } from "../src/types/index.ts";
import type { ExteriorObject, RoofDefinition, SceneEditContext, SceneEditOperation } from "../src/lib/3d/types.ts";
import { applyOpeningEdits, applyWallEdits, createSceneEdits, applySceneEditOperation, hasSceneEdits, isSceneEdits, mergeWallTransform, parseSceneEdits, serializeSceneEdits, validateWallCreation, validateOpeningCreation, wallLength, MIN_WALL_LENGTH } from "../src/lib/3d/scene-edits.ts";
import { loadEditsDocument, createEditsDocument, serializeEditsDocument, EDITS_DOCUMENT_VERSION } from "../src/lib/3d/edit-persistence.ts";
import { roofFootprintFromWalls, roofBaseElevationFromWalls, roofGeometry, defaultRoofForLevel, describeRoofProblem } from "../src/lib/3d/roof.ts";
import { createExteriorObject, describeExteriorProblem, findExteriorKind, EXTERIOR_KINDS } from "../src/lib/3d/exterior-catalog.ts";
import { demoProjectPlan } from "../src/lib/3d/fixture.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";

// Étape "AUTHORING 3D + BIBLIOTHÈQUE PRO" : outils d'architecture (murs, ouvertures), toit V1 et
// objets extérieurs. Ces tests exercent le MOTEUR réel (scene-edits.ts + roof.ts +
// exterior-catalog.ts), jamais une copie simplifiée de ses règles.

const level0Walls = demoProjectPlan.walls.filter((wall) => wall.levelId === "level-0");
const level0Openings = [...demoProjectPlan.doors, ...demoProjectPlan.windows].filter((opening) => opening.levelId === "level-0");

function context(overrides: Partial<SceneEditContext> = {}): SceneEditContext {
  return {
    placements: [], levelIds: ["level-0", "level-1"], catalog: demoFurnitureCatalog,
    walls: level0Walls, openings: level0Openings, rooms: demoProjectPlan.rooms, unit: "m",
    ...overrides,
  };
}

function apply(operations: SceneEditOperation[], ctx: SceneEditContext = context()) {
  let edits = createSceneEdits();
  for (const operation of operations) {
    const result = applySceneEditOperation(edits, operation, ctx);
    assert.equal(result.ok, true, `opération refusée : ${result.ok ? "" : result.reason}`);
    if (result.ok) edits = result.edits;
  }
  return edits;
}

const newWall = (over: Partial<Wall> = {}): Wall => ({ id: "wall-new", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.6, baseElevationZ: 0, levelId: "level-0", confidence: 1, ...over });
const newDoor = (over: Partial<Opening> = {}): Opening => ({ id: "door-new", type: "door", hostWallId: "wall-south", levelId: "level-0", position: { x: 2, y: 0 }, positionOnWall: 0.2, width: 0.9, height: 2.1, elevationZ: 0, confidence: 1, ...over });

// --- Murs : ajout / suppression -------------------------------------------------------------

test("ajoute un mur réel, visible dans la scène après application des éditions", () => {
  const edits = apply([{ kind: "wall-add", wall: newWall() }]);
  assert.equal(edits.addedWalls.length, 1);
  assert.ok(hasSceneEdits(edits));
  const walls = applyWallEdits(level0Walls, edits);
  assert.equal(walls.length, level0Walls.length + 1);
  assert.ok(walls.some((wall) => wall.id === "wall-new"));
});

test("refuse un mur dont l'identifiant existe déjà, quelle que soit son origine", () => {
  const duplicateOfPlan = applySceneEditOperation(createSceneEdits(), { kind: "wall-add", wall: newWall({ id: "wall-south" }) }, context());
  assert.equal(duplicateOfPlan.ok, false);
  if (!duplicateOfPlan.ok) assert.equal(duplicateOfPlan.reason, "identifiant déjà utilisé");
  // Un mur ajouté doit lui aussi bloquer un second ajout du même identifiant : le contexte reçoit
  // l'état combiné, exactement comme le fait Real3DScene.
  const first = apply([{ kind: "wall-add", wall: newWall() }]);
  const combined = context({ walls: applyWallEdits(level0Walls, first) });
  const again = applySceneEditOperation(first, { kind: "wall-add", wall: newWall() }, combined);
  assert.equal(again.ok, false);
});

test("refuse un mur trop court ou de géométrie invalide", () => {
  for (const wall of [newWall({ end: { x: 0.05, y: 0 } }), newWall({ end: { x: Number.NaN, y: 0 } }), newWall({ height: 0 }), newWall({ levelId: "level-inconnu" })]) {
    const result = applySceneEditOperation(createSceneEdits(), { kind: "wall-add", wall }, context());
    assert.equal(result.ok, false);
  }
  const tooShort = validateWallCreation(context(), newWall({ end: { x: 0.1, y: 0 } }));
  assert.equal(tooShort.ok, false);
  if (!tooShort.ok) assert.match(tooShort.reason, new RegExp(String(MIN_WALL_LENGTH)));
});

test("supprime un mur du plan importé et masque les ouvertures qu'il hébergeait", () => {
  const edits = apply([{ kind: "wall-delete", entityId: "wall-south" }]);
  const walls = applyWallEdits(level0Walls, edits);
  assert.equal(walls.some((wall) => wall.id === "wall-south"), false);
  // door-south-main est hébergée par wall-south : elle ne peut plus exister géométriquement.
  const openings = applyOpeningEdits(level0Openings, edits);
  assert.equal(openings.some((opening) => opening.id === "door-south-main"), false);
  assert.ok(openings.some((opening) => opening.id === "window-east"), "les ouvertures des autres murs restent");
});

test("supprimer deux fois le même mur est sans effet et ne duplique jamais l'entrée", () => {
  const once = apply([{ kind: "wall-delete", entityId: "wall-east" }]);
  const twice = applySceneEditOperation(once, { kind: "wall-delete", entityId: "wall-east" }, context());
  assert.equal(twice.ok, true);
  if (twice.ok) assert.equal(twice.edits.deletedWalls.length, 1);
});

test("supprimer un mur ajouté par l'utilisateur suit exactement la même mécanique", () => {
  const added = apply([{ kind: "wall-add", wall: newWall() }]);
  const combined = context({ walls: applyWallEdits(level0Walls, added) });
  const result = applySceneEditOperation(added, { kind: "wall-delete", entityId: "wall-new" }, combined);
  assert.equal(result.ok, true);
  if (result.ok) {
    // L'entrée reste dans addedWalls (annuler la suppression redonne le même état, sans cas particulier).
    assert.equal(result.edits.addedWalls.length, 1);
    assert.deepEqual(result.edits.deletedWalls, ["wall-new"]);
    assert.equal(applyWallEdits(level0Walls, result.edits).some((wall) => wall.id === "wall-new"), false);
  }
});

// --- Murs : déplacement d'extrémité / longueur -----------------------------------------------

test("déplace une extrémité de mur et recalcule réellement la longueur", () => {
  const before = level0Walls.find((wall) => wall.id === "wall-south");
  assert.ok(before);
  assert.equal(wallLength(before), 10);
  const edits = apply([{ kind: "wall-transform", entityId: "wall-south", patch: { end: { x: 6, y: 0 } } }]);
  const after = applyWallEdits(level0Walls, edits).find((wall) => wall.id === "wall-south");
  assert.ok(after);
  assert.equal(wallLength(after), 6);
  assert.deepEqual(after.start, before.start, "l'autre extrémité n'est jamais touchée");
});

test("refuse un déplacement d'extrémité qui rendrait le mur trop court", () => {
  const result = applySceneEditOperation(createSceneEdits(), { kind: "wall-transform", entityId: "wall-south", patch: { end: { x: 0.1, y: 0 } } }, context());
  assert.equal(result.ok, false);
});

test("refuse un déplacement d'extrémité qui ne laisserait plus tenir une ouverture hébergée", () => {
  // wall-east (4 m) héberge window-east : 1,4 m de large, centrée. Ramener le mur à 1 m ne laisse
  // plus la place à cette fenêtre — la segmentation réelle le détecte, l'édition est refusée.
  const result = applySceneEditOperation(createSceneEdits(), { kind: "wall-transform", entityId: "wall-east", patch: { end: { x: 10, y: 1 } } }, context());
  assert.equal(result.ok, false);
  // Le même raccourcissement sur un mur SANS ouverture hébergée reste évidemment accepté.
  const freeWall = applySceneEditOperation(createSceneEdits(), { kind: "wall-transform", entityId: "wall-west", patch: { start: { x: 0, y: 2 } } }, context());
  assert.equal(freeWall.ok, true);
});

test("saisir une hauteur ou une épaisseur fait passer le statut à « connu »", () => {
  const wall = { ...newWall(), thicknessStatus: "unknown" as const, heightStatus: "preview-default" as const };
  assert.equal(mergeWallTransform(wall, { thickness: 0.3 }).thicknessStatus, "known");
  assert.equal(mergeWallTransform(wall, { height: 2.9 }).heightStatus, "known");
  assert.equal(mergeWallTransform(wall, { baseElevationZ: 1 }).thicknessStatus, "unknown", "une élévation ne dit rien de l'épaisseur");
});

// --- Ouvertures : ajout / suppression ---------------------------------------------------------

test("ajoute une porte sur un mur existant et la rend visible", () => {
  const edits = apply([{ kind: "opening-add", opening: newDoor() }]);
  const openings = applyOpeningEdits(level0Openings, edits);
  assert.ok(openings.some((opening) => opening.id === "door-new"));
});

test("ajoute une fenêtre avec allège et la valide contre la segmentation réelle", () => {
  // wall-north (10 m) héberge déjà window-north (à 3 m) et door-north-service (à 7 m) : une fenêtre
  // posée à 1 m ne chevauche ni l'une ni l'autre et doit donc être acceptée.
  const window = newDoor({ id: "window-new", type: "window", hostWallId: "wall-north", positionOnWall: 0.1, width: 1.2, height: 1.1, elevationZ: 0.9 });
  const edits = apply([{ kind: "opening-add", opening: window }]);
  assert.ok(applyOpeningEdits(level0Openings, edits).some((opening) => opening.id === "window-new"));
});

test("refuse une ouverture sans mur hôte, hors bornes, ou qui chevaucherait une voisine", () => {
  const cases: Array<[string, Opening]> = [
    ["mur hôte introuvable", newDoor({ hostWallId: "wall-inexistant" })],
    ["position hors bornes", newDoor({ positionOnWall: 1.4 })],
    ["largeur nulle", newDoor({ width: 0 })],
    // window-east est à positionOnWall .5 sur wall-east : une porte de 3 m au même endroit chevauche.
    ["chevauchement", newDoor({ hostWallId: "wall-east", positionOnWall: 0.5, width: 3 })],
  ];
  for (const [label, opening] of cases) {
    const result = applySceneEditOperation(createSceneEdits(), { kind: "opening-add", opening }, context());
    assert.equal(result.ok, false, `attendu refusé : ${label}`);
  }
});

test("refuse d'ajouter une ouverture générique : seules les portes et fenêtres sont créables", () => {
  const result = validateOpeningCreation(context(), newDoor({ id: "generic", type: "opening" }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "seules les portes et fenêtres peuvent être ajoutées");
});

test("supprime une ouverture du plan importé", () => {
  const edits = apply([{ kind: "opening-delete", entityId: "window-east" }]);
  assert.equal(applyOpeningEdits(level0Openings, edits).some((opening) => opening.id === "window-east"), false);
});

// --- Toit -------------------------------------------------------------------------------------

test("calcule l'emprise et l'élévation de base d'un toit depuis les murs réels du niveau", () => {
  const footprint = roofFootprintFromWalls(demoProjectPlan.walls, "level-0");
  assert.deepEqual(footprint, { minX: 0, minY: 0, maxX: 10, maxY: 4 });
  assert.equal(roofBaseElevationFromWalls(demoProjectPlan.walls, "level-0"), 2.8);
  assert.equal(roofFootprintFromWalls([], "level-0"), null, "aucun mur : aucune emprise inventée");
});

test("propose un toit par défaut appuyé sur les murs, faîtage le long du côté le plus long", () => {
  const roof = defaultRoofForLevel(demoProjectPlan.walls, "level-0");
  assert.ok(roof);
  assert.equal(roof.kind, "gable");
  assert.equal(roof.ridgeAxis, "x", "l'emprise fait 10 m en X contre 4 m en Y");
  assert.equal(roof.baseElevationZ, 2.8);
  assert.equal(describeRoofProblem(roof), null);
  assert.equal(defaultRoofForLevel([], "level-0"), null);
});

test("géométrie d'un toit plat : une dalle unique, posée sur les murs, élargie par le débord", () => {
  const roof: RoofDefinition = { kind: "flat", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 10, maxY: 4 }, baseElevationZ: 2.8, ridgeHeight: 0, ridgeAxis: "x", overhang: 0.5, thickness: 0.2, materialId: null };
  const geometry = roofGeometry(roof, "m");
  assert.equal(geometry.panels.length, 1);
  assert.equal(geometry.pitchDegrees, 0);
  const [slab] = geometry.panels;
  assert.equal(slab.size.x, 11, "10 m + 0,5 m de débord de chaque côté");
  assert.equal(slab.size.z, 5);
  assert.equal(slab.center.y, 2.9, "la dalle repose sur les murs, son centre est à mi-épaisseur");
  assert.deepEqual(slab.rotation, { x: 0, y: 0, z: 0 });
});

test("géométrie d'un toit 2 pans : deux pans inclinés en sens opposé, faîtage à la bonne hauteur", () => {
  const roof: RoofDefinition = { kind: "gable", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 10, maxY: 4 }, baseElevationZ: 2.8, ridgeHeight: 2, ridgeAxis: "x", overhang: 0, thickness: 0.2, materialId: null };
  const geometry = roofGeometry(roof, "m");
  assert.equal(geometry.panels.length, 2);
  assert.equal(geometry.ridgeElevationZ, 4.8);
  assert.equal(geometry.eaveElevationZ, 2.8);
  // Portée de 2 m (moitié de 4 m) pour 2 m de hauteur : pente de 45°.
  assert.equal(Math.round(geometry.pitchDegrees), 45);
  const [negative, positive] = geometry.panels;
  assert.equal(negative.rotation.x, -positive.rotation.x, "les deux pans sont inclinés en sens opposé");
  assert.ok(positive.rotation.x > 0, "le pan +Z descend vers +Z");
  assert.equal(negative.center.z, 1, "centre du pan à mi-portée");
  assert.equal(positive.center.z, 3);
  assert.equal(negative.size.x, 10, "chaque pan court sur toute la longueur du faîtage");
});

test("un débord adoucit la pente sans jamais élever le faîtage", () => {
  const base: RoofDefinition = { kind: "gable", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 10, maxY: 4 }, baseElevationZ: 2.8, ridgeHeight: 2, ridgeAxis: "x", overhang: 0, thickness: 0.2, materialId: null };
  const withOverhang = roofGeometry({ ...base, overhang: 1 }, "m");
  const without = roofGeometry(base, "m");
  assert.ok(withOverhang.pitchDegrees < without.pitchDegrees);
  assert.equal(withOverhang.ridgeElevationZ, without.ridgeElevationZ);
});

test("le faîtage suit l'axe demandé : pans inclinés autour de Z quand ridgeAxis vaut « y »", () => {
  const roof: RoofDefinition = { kind: "gable", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 4, maxY: 10 }, baseElevationZ: 2.5, ridgeHeight: 1.5, ridgeAxis: "y", overhang: 0, thickness: 0.2, materialId: null };
  const geometry = roofGeometry(roof, "m");
  const [negative, positive] = geometry.panels;
  assert.equal(negative.rotation.x, 0);
  assert.ok(negative.rotation.z > 0 && positive.rotation.z < 0, "le pan +X descend vers +X");
  assert.equal(negative.center.x, 1);
  assert.equal(positive.center.x, 3);
});

test("refuse un toit invalide plutôt que de le corriger en silence", () => {
  const valid = defaultRoofForLevel(demoProjectPlan.walls, "level-0");
  assert.ok(valid);
  const invalids: Array<[string, RoofDefinition]> = [
    ["faîtage nul sur un 2 pans", { ...valid, ridgeHeight: 0 }],
    ["faîtage démesuré", { ...valid, ridgeHeight: 40 }],
    ["débord négatif", { ...valid, overhang: -1 }],
    ["épaisseur nulle", { ...valid, thickness: 0 }],
    ["emprise vide", { ...valid, footprint: { minX: 3, minY: 0, maxX: 3, maxY: 4 } }],
  ];
  for (const [label, roof] of invalids) assert.ok(describeRoofProblem(roof) !== null, `attendu refusé : ${label}`);
  const unknownLevel = applySceneEditOperation(createSceneEdits(), { kind: "roof-set", roof: { ...valid, levelId: "level-inconnu" } }, context());
  assert.equal(unknownLevel.ok, false);
});

test("poser un toit sur un projet qui en a déjà un le remplace, et null le retire", () => {
  const roof = defaultRoofForLevel(demoProjectPlan.walls, "level-0");
  assert.ok(roof);
  const first = apply([{ kind: "roof-set", roof }]);
  assert.equal(first.roof?.kind, "gable");
  const replaced = apply([{ kind: "roof-set", roof }, { kind: "roof-set", roof: { ...roof, kind: "flat", ridgeHeight: 0 } }]);
  assert.equal(replaced.roof?.kind, "flat");
  const removed = applySceneEditOperation(replaced, { kind: "roof-set", roof: null }, context());
  assert.equal(removed.ok, true);
  if (removed.ok) assert.equal(removed.edits.roof, null);
});

// --- Extérieur --------------------------------------------------------------------------------

test("chaque nature d'extérieur a un gabarit par défaut réellement valide", () => {
  for (const definition of EXTERIOR_KINDS) {
    const object = createExteriorObject(definition.kind, `ext-${definition.kind}`, { x: 1, y: 1 });
    assert.ok(object, `${definition.kind} doit produire un objet`);
    assert.equal(describeExteriorProblem(object), null, `${definition.kind} : ${describeExteriorProblem(object)}`);
  }
  assert.equal(createExteriorObject("licorne" as never, "x", { x: 0, y: 0 }), null);
});

test("ajoute une piscine avec largeur, longueur et profondeur réelles", () => {
  const pool = createExteriorObject("pool", "ext-pool", { x: 5, y: 12 });
  assert.ok(pool);
  const edits = apply([{ kind: "exterior-add", object: pool }]);
  assert.equal(edits.exterior.length, 1);
  assert.equal(edits.exterior[0].kind, "pool");
  assert.equal(edits.exterior[0].dimensions.height, 1.5, "la 3e dimension d'une piscine est sa profondeur");
  assert.equal(findExteriorKind("pool")?.heightLabel, "Profondeur");
  assert.equal(edits.exterior[0].elevationZ, 0, "une piscine est creusée, jamais surélevée");
});

test("déplace, pivote et redimensionne un objet extérieur", () => {
  const tree = createExteriorObject("tree", "ext-tree", { x: 0, y: 0 });
  assert.ok(tree);
  const edits = apply([
    { kind: "exterior-add", object: tree },
    { kind: "exterior-transform", entityId: "ext-tree", patch: { position: { x: 3, y: 4 }, rotationZ: 1, dimensions: { width: 5, depth: 5, height: 8 } } },
  ]);
  const [stored] = edits.exterior;
  assert.equal(stored.position.x, 3);
  assert.equal(stored.position.y, 4);
  assert.equal(stored.rotationZ, 1);
  assert.equal(stored.dimensions.height, 8);
});

test("refuse une dimension hors des bornes réelles de la nature", () => {
  const pool = createExteriorObject("pool", "ext-pool", { x: 0, y: 0 });
  assert.ok(pool);
  const edits = apply([{ kind: "exterior-add", object: pool }]);
  const tooDeep = applySceneEditOperation(edits, { kind: "exterior-transform", entityId: "ext-pool", patch: { dimensions: { width: 8, depth: 4, height: 400 } } }, context());
  assert.equal(tooDeep.ok, false);
  if (!tooDeep.ok) assert.match(tooDeep.reason, /profondeur/);
  // L'objet d'origine reste intact après un refus.
  assert.equal(edits.exterior[0].dimensions.height, 1.5);
});

test("supprime un objet extérieur, et refuse d'en modifier un inconnu", () => {
  const shrub = createExteriorObject("shrub", "ext-shrub", { x: 2, y: 2 });
  assert.ok(shrub);
  const edits = apply([{ kind: "exterior-add", object: shrub }, { kind: "exterior-delete", entityId: "ext-shrub" }]);
  assert.equal(edits.exterior.length, 0);
  const unknown = applySceneEditOperation(createSceneEdits(), { kind: "exterior-transform", entityId: "ext-absent", patch: { rotationZ: 1 } }, context());
  assert.equal(unknown.ok, false);
});

// --- Persistance ------------------------------------------------------------------------------

test("sérialise et relit toute la structure ajoutée, le toit et l'extérieur", () => {
  const roof = defaultRoofForLevel(demoProjectPlan.walls, "level-0");
  const pool = createExteriorObject("pool", "ext-pool", { x: 4, y: 9 });
  assert.ok(roof && pool);
  const edits = apply([
    { kind: "wall-add", wall: newWall() },
    { kind: "wall-delete", entityId: "wall-north" },
    { kind: "opening-add", opening: newDoor() },
    { kind: "roof-set", roof },
    { kind: "exterior-add", object: pool },
  ]);
  const restored = parseSceneEdits(serializeSceneEdits(edits));
  assert.deepEqual(restored, edits);
  assert.equal(restored?.version, "9");
});

test("un document v5 se migre en v6 sans toit ni extérieur, et reste lisible", () => {
  const legacy = { format: "real3drender.scene-edits", version: 5, planSchemaVersion: "1.0", edits: { version: "5", furniture: {}, walls: {}, openings: {}, addedFurniture: [], deletedFurniture: [], wallMaterials: { "wall-south": "paint-sand" }, roomMaterials: {}, furnitureVariants: {}, furnitureAssets: {}, environmentId: null, lightingId: null, cameraViews: [], activeCameraViewId: null } };
  const result = loadEditsDocument(JSON.stringify(legacy));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.migratedFrom, 5);
  assert.equal(result.document.version, EDITS_DOCUMENT_VERSION);
  assert.deepEqual(result.document.edits.addedWalls, []);
  assert.deepEqual(result.document.edits.deletedWalls, []);
  assert.deepEqual(result.document.edits.exterior, []);
  assert.equal(result.document.edits.roof, null);
  assert.deepEqual(result.document.edits.wallMaterials, { "wall-south": "paint-sand" }, "les données existantes traversent la migration intactes");
});

test("un document v6 dont la géométrie ajoutée est corrompue est refusé, jamais chargé à moitié", () => {
  const base = createSceneEdits();
  const corrupted = [
    { ...base, addedWalls: [{ ...newWall(), height: Number.NaN }] },
    { ...base, addedWalls: [{ ...newWall(), start: { x: null, y: 0 } }] },
    { ...base, addedOpenings: [{ ...newDoor(), positionOnWall: 5 }] },
    { ...base, roof: { kind: "gable", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 10, maxY: 4 }, baseElevationZ: 2.8, ridgeHeight: 0, ridgeAxis: "x", overhang: 0, thickness: 0.2, materialId: null } },
    { ...base, exterior: [{ ...createExteriorObject("pool", "p", { x: 0, y: 0 }), dimensions: { width: 8, depth: 4, height: 900 } }] },
  ];
  for (const edits of corrupted) {
    assert.equal(isSceneEdits(edits), false);
    const document = serializeEditsDocument(createEditsDocument(edits as never));
    assert.equal(loadEditsDocument(document).ok, false);
  }
});

test("l'ajout de structure n'altère jamais le ProjectPlan d'origine", () => {
  const snapshot = JSON.stringify(demoProjectPlan);
  const edits = apply([{ kind: "wall-add", wall: newWall() }, { kind: "wall-delete", entityId: "wall-south" }, { kind: "opening-add", opening: newDoor({ hostWallId: "wall-east", positionOnWall: 0.1, width: 0.8 }) }]);
  applyWallEdits(demoProjectPlan.walls, edits);
  applyOpeningEdits(level0Openings, edits);
  assert.equal(JSON.stringify(demoProjectPlan), snapshot);
});

// Régression réelle constatée en navigateur (étape "AUTHORING 3D") : un plan importé (DXF/SVG) ne
// porte AUCUN levelId sur ses murs. Un filtrage strict par niveau ne trouvait donc aucun mur,
// defaultRoofForLevel renvoyait null, et le bouton « Toit 2 pans » ne faisait rien — sans le
// moindre message. Un mur sans niveau doit appartenir au niveau demandé, comme partout ailleurs
// (voir belongsToLevel dans scene-model.ts).
test("un toit peut s'appuyer sur des murs importés sans niveau", () => {
  const importedWalls: Wall[] = [
    { id: "wall-imported-0", start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, estimatedThickness: 0.15, thicknessStatus: "unknown", height: 2.5, heightStatus: "preview-default", baseElevationZ: 0, confidence: 0.5 },
    { id: "wall-imported-1", start: { x: 8, y: 0 }, end: { x: 8, y: 5 }, estimatedThickness: 0.15, thicknessStatus: "unknown", height: 2.5, heightStatus: "preview-default", baseElevationZ: 0, confidence: 0.5 },
    { id: "wall-imported-2", start: { x: 8, y: 5 }, end: { x: 0, y: 5 }, estimatedThickness: 0.15, thicknessStatus: "unknown", height: 2.5, heightStatus: "preview-default", baseElevationZ: 0, confidence: 0.5 },
    { id: "wall-imported-3", start: { x: 0, y: 5 }, end: { x: 0, y: 0 }, estimatedThickness: 0.15, thicknessStatus: "unknown", height: 2.5, heightStatus: "preview-default", baseElevationZ: 0, confidence: 0.5 },
  ];
  assert.deepEqual(roofFootprintFromWalls(importedWalls, "level-0"), { minX: 0, minY: 0, maxX: 8, maxY: 5 });
  assert.equal(roofBaseElevationFromWalls(importedWalls, "level-0"), 2.5);
  const roof = defaultRoofForLevel(importedWalls, "level-0");
  assert.ok(roof, "un plan importé doit pouvoir recevoir une toiture");
  assert.equal(describeRoofProblem(roof), null);
  assert.equal(roof.ridgeAxis, "x");
});
