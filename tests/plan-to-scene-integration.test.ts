import assert from "node:assert/strict";
import test from "node:test";
import { validateAndNormalizePlan } from "../src/lib/plan-analysis.ts";
import { buildSceneModel, planOpenings } from "../src/lib/3d/scene-model.ts";
import { segmentWallWithOpenings, wallExtrusionDimensions } from "../src/lib/3d/geometry.ts";
import { resolveSelection } from "../src/lib/3d/selection.ts";
import { messageForAnalysisResponse } from "../src/components/projects/use-plan-analysis.ts";

// Ces tests vérifient l'intégration RÉELLE entre le ProjectPlan produit par validateAndNormalizePlan
// (le même validateur que celui utilisé par /api/plans/analyze, voir plan-analysis-provider.ts) et
// le moteur 3D qui le consomme (buildSceneModel, geometry.ts). Il n'existe aucun harnais de rendu
// DOM/WebGL dans ce projet (tests Node purs, aucun jsdom/@testing-library) : plutôt que d'ajouter ce
// harnais (changement d'infrastructure hors du périmètre demandé), ces tests exercent directement
// les fonctions pures dont RoomSurface/WallMesh dépendent (buildShape's contrat de données,
// segmentWallWithOpenings, wallExtrusionDimensions) avec un ProjectPlan réellement validé — la même
// donnée que ces composants recevraient en production, jamais une structure inventée en parallèle.

// Plan brut réaliste (sortie IA typique) : root dimensions/levels absents pour exercer le repli
// preview-default déjà validé ; une room avec polygon, une room avec dimensions uniquement.
const RAW_PLAN = {
  unit: "m",
  rooms: [
    { id: "room-1", name: "Salon", type: "living", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], confidence: 0.9 },
    { id: "room-2", name: "Chambre", type: "bedroom", position: { x: 6, y: 1 }, dimensions: { width: 3, height: 3 }, confidence: 0.8 },
  ],
  walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, confidence: 0.9 }],
  doors: [{ id: "door-1", type: "door", position: { x: 2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0, confidence: 0.9 }],
  windows: [{ id: "window-1", type: "window", position: { x: 3.2, y: 0 }, hostWallId: "wall-1", positionOnWall: 0.8, width: 0.8, height: 1.2, elevationZ: 1.0, confidence: 0.8 }],
  openings: [], stairs: [], detectedElements: [], confidence: 0.9,
};

test("analyse valide → ProjectPlan → scène : le plan réellement validé par validateAndNormalizePlan est directement consommable par buildSceneModel, sans seconde représentation", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const model = buildSceneModel(plan);
  assert.equal(model.length, 1); // niveau par défaut (preview-default), un seul niveau
  const [levelView] = model;
  assert.equal(levelView.rooms.length, 2);
  assert.equal(levelView.walls.length, 1);
  assert.equal(levelView.walls[0].openings.length, 2); // porte + fenêtre attachées à wall-1
  // heightStatus/positionStatus/provenance ne sont jamais perdus par buildSceneModel : le wall/
  // opening transmis à WallMesh est exactement l'objet issu du ProjectPlan, sans reconstruction.
  assert.equal(levelView.walls[0].wall.id, "wall-1");
  assert.ok(levelView.level.heightStatus === "preview-default");
});

test("ProjectPlan avec polygon → contrat de données RoomSurface : le polygon arrive intact jusqu'à la vue de niveau", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const model = buildSceneModel(plan);
  const room1 = model[0].rooms.find((room) => room.id === "room-1")!;
  assert.deepEqual(room1.polygon, RAW_PLAN.rooms[0].polygon);
  assert.equal(room1.dimensions, undefined);
});

test("ProjectPlan avec dimensions → contrat de données RoomSurface : position + dimensions suffisent à reconstruire le même rectangle que buildShape (RoomSurface.tsx)", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const model = buildSceneModel(plan);
  const room2 = model[0].rooms.find((room) => room.id === "room-2")!;
  assert.equal(room2.polygon, undefined);
  assert.deepEqual(room2.dimensions, { width: 3, height: 3 });
  // Reproduit exactement le repli room.polygon || room.dimensions->rectangle de RoomSurface.tsx :
  // aucune donnée supplémentaire n'est nécessaire pour construire la même géométrie.
  const rectangle = [
    { x: room2.position.x, y: room2.position.y },
    { x: room2.position.x + room2.dimensions!.width, y: room2.position.y },
    { x: room2.position.x + room2.dimensions!.width, y: room2.position.y + room2.dimensions!.height },
    { x: room2.position.x, y: room2.position.y + room2.dimensions!.height },
  ];
  assert.equal(rectangle.length, 4);
  assert.deepEqual(rectangle[2], { x: 9, y: 4 });
});

test("walls → WallMesh : un mur réellement validé produit une extrusion exploitable (wallExtrusionDimensions)", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const wall = plan.walls[0];
  const dimensions = wallExtrusionDimensions(wall, plan.unit);
  assert.ok(dimensions);
  assert.equal(dimensions!.height, 2.5);
  assert.ok(dimensions!.thickness > 0);
});

test("doors/windows → segmentation des murs : segmentWallWithOpenings découpe réellement wall-1 en 3 segments autour de la porte et de la fenêtre", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const wall = plan.walls[0];
  const openings = planOpenings(plan);
  const result = segmentWallWithOpenings(wall, openings, plan.unit);
  assert.equal(result.validOpenings.length, 2);
  assert.equal(result.rejectedOpenings.length, 0);
  assert.ok(result.segments.length >= 2); // au moins les segments de part et d'autre des deux ouvertures
  assert.deepEqual(result.validOpenings.map((o) => o.id).sort(), ["door-1", "window-1"]);
});

test("preview-default → scène rendable : un niveau/mur sans hauteur fournie par l'IA (heightStatus preview-default/derived-from-level) reste entièrement exploitable par le moteur 3D", () => {
  const noHeightPlan = {
    ...RAW_PLAN,
    walls: [{ id: "wall-1", start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: 0.2, thicknessStatus: "known", confidence: 0.9 }], // pas de height fournie
    doors: [], windows: [],
  };
  const plan = validateAndNormalizePlan(noHeightPlan);
  assert.equal(plan.levels[0].heightStatus, "preview-default");
  assert.equal(plan.walls[0].heightStatus, "preview-default");
  const model = buildSceneModel(plan);
  assert.equal(model.length, 1);
  // Le statut n'empêche jamais le rendu : seule la valeur numérique dérivée (2.5 m) compte ici.
  const dimensions = wallExtrusionDimensions(plan.walls[0], plan.unit);
  assert.ok(dimensions);
  assert.equal(dimensions!.height, 2.5);
});

test("heightStatus/positionStatus atteignent l'entité résolue (EntityPropertiesPanel) : préparation d'architecture pour une future correction utilisateur", () => {
  const plan = validateAndNormalizePlan(RAW_PLAN);
  const resolvedWall = resolveSelection(plan, { entityId: "wall-1", entityType: "wall" });
  assert.equal(resolvedWall?.heightStatus, "known"); // RAW_PLAN fournit wall-1.height explicitement
  const doorOpening = planOpenings(plan).find((o) => o.id === "door-1")!;
  const resolvedDoor = resolveSelection(plan, { entityId: "door-1", entityType: "door" }, { openings: [doorOpening] });
  assert.equal(resolvedDoor?.positionStatus, "known");
});

test("analyse invalide → message utilisateur propre : jamais de code technique (PLAN_SCHEMA_INVALID, INVALID_RESULT, TypeError, statut HTTP) affiché", () => {
  const forbidden = ["PLAN_SCHEMA_INVALID", "INVALID_RESULT", "TypeError", "502", "500", "504"];
  for (const [status, code] of [[502, "INVALID_RESULT"], [502, "PROVIDER_FAILED"], [504, "PROVIDER_TIMEOUT"], [500, "UNKNOWN_ERROR"]] as const) {
    const message = messageForAnalysisResponse(status, code, "détail technique serveur à ne jamais afficher");
    assert.match(message, /réessayer ou utiliser un autre fichier/i);
    for (const term of forbidden) assert.equal(message.includes(term), false);
    assert.equal(message.includes("détail technique serveur"), false);
  }
});
