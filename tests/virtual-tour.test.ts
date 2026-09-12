import assert from "node:assert/strict";
import test from "node:test";
import {
  clampPitch, describeTourPointProblem, moveTourPoint, normalizeYaw, renumberTourPoints,
  TOUR_LIMITS, tourHotspotsFrom, tourPointWorldPosition, visitableTourPoints, type TourPoint,
} from "../src/lib/3d/tour.ts";
import { applySceneEditOperation, createSceneEdits, isSceneEdits, SCENE_EDITS_VERSION } from "../src/lib/3d/scene-edits.ts";
import { createEditsDocument, loadEditsDocument, serializeEditsDocument, EDITS_DOCUMENT_VERSION } from "../src/lib/3d/edit-persistence.ts";
import type { SceneEditContext, SceneEdits } from "../src/lib/3d/types.ts";
import { TOOL_CATALOG } from "../src/lib/workspace/tool-catalog.ts";

const LEVELS = ["level-0", "level-1", "level-roof"];
const context = { placements: [], levelIds: LEVELS, catalog: [], walls: [], openings: [], rooms: [], unit: "m" } as unknown as SceneEditContext;

const point = (id: string, name: string, levelId: string, x: number, z: number, eyeHeight = 1.6): TourPoint =>
  ({ id, name, levelId, position: { x, z }, eyeHeight, yaw: 0, pitch: 0, order: 0 });

function apply(edits: SceneEdits, operations: Parameters<typeof applySceneEditOperation>[1][]): SceneEdits {
  return operations.reduce((current, operation) => {
    const result = applySceneEditOperation(current, operation, context);
    assert.equal(result.ok, true, result.ok ? "" : result.reason);
    return result.ok ? result.edits : current;
  }, edits);
}

test("un point est refusé tant qu'il n'est pas réellement exploitable", () => {
  assert.equal(describeTourPointProblem(point("p1", "Salon", "level-0", 2, 3)), null);
  assert.match(describeTourPointProblem({ ...point("p1", "  ", "level-0", 0, 0) })!, /nom/i);
  assert.match(describeTourPointProblem({ ...point("p1", "Salon", "level-0", 0, 0), eyeHeight: 12 })!, /hauteur/i);
  assert.match(describeTourPointProblem({ ...point("p1", "Salon", "level-0", 0, 0), eyeHeight: 0 })!, /hauteur/i);
  assert.match(describeTourPointProblem({ ...point("p1", "Salon", "", 0, 0) })!, /niveau/i);
  assert.match(describeTourPointProblem({ ...point("p1", "Salon", "level-0", Number.NaN, 0) })!, /[Pp]osition/);
  // Angles : un lacet quelconque revient dans [0,360), un tangage extrême est borné — jamais une
  // visite qui démarre tête en bas.
  assert.equal(normalizeYaw(-90), 270);
  assert.equal(normalizeYaw(450), 90);
  assert.equal(clampPitch(-180), TOUR_LIMITS.pitch.min);
});

test("le moteur d'édition refuse un point sur un niveau inexistant et respecte le plafond", () => {
  const base = createSceneEdits();
  const rejected = applySceneEditOperation(base, { kind: "tour-point-add", point: point("p1", "Salon", "level-inconnu", 0, 0) }, context);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.ok === false && /niveau/i.test(rejected.reason), true);

  let edits = base;
  for (let index = 0; index < TOUR_LIMITS.points.max; index += 1) {
    edits = apply(edits, [{ kind: "tour-point-add", point: point(`p${index}`, `Point ${index}`, "level-0", index, 0) }]);
  }
  const full = applySceneEditOperation(edits, { kind: "tour-point-add", point: point("trop", "De trop", "level-0", 99, 0) }, context);
  assert.equal(full.ok, false);
  // Les ordres restent denses et uniques : c'est ce qui garantit un parcours stable.
  assert.deepEqual(edits.tour.map((entry) => entry.order), edits.tour.map((_, index) => index));
});

test("les 5 points du parcours survivent à l'enregistrement puis au rechargement", () => {
  const edits = apply(createSceneEdits(), [
    { kind: "tour-point-add", point: point("p-salon", "Salon RDC", "level-0", 1, 2) },
    { kind: "tour-point-add", point: point("p-cuisine", "Cuisine RDC", "level-0", 5, 2) },
    { kind: "tour-point-add", point: { ...point("p-etage", "Étage 1", "level-1", 3, 2), yaw: 90 } },
    { kind: "tour-point-add", point: point("p-toit", "Terrasse toiture", "level-roof", 3, 2) },
    { kind: "tour-point-add", point: point("p-jardin", "Jardin / Piscine", "level-0", 12, 9) },
  ]);
  assert.equal(edits.tour.length, 5);
  assert.equal(edits.version, SCENE_EDITS_VERSION);

  const reloaded = loadEditsDocument(serializeEditsDocument(createEditsDocument(edits)));
  assert.equal(reloaded.ok, true, reloaded.ok ? "" : reloaded.reason);
  if (!reloaded.ok) return;
  assert.deepEqual(reloaded.document.edits.tour, edits.tour, "les points doivent revenir à l'identique");
  assert.equal(isSceneEdits(reloaded.document.edits), true);
  assert.equal(reloaded.document.edits.tour[2].yaw, 90, "l'orientation initiale est conservée");

  // Un document v8 (avant la visite) se migre sans rien casser : simplement aucune visite.
  const legacy = JSON.stringify({ format: "real3drender.scene-edits", version: 8, planSchemaVersion: "1.0", edits: { ...createSceneEdits(), version: "8", tour: undefined } });
  const migrated = loadEditsDocument(legacy);
  assert.equal(migrated.ok, true, migrated.ok ? "" : migrated.reason);
  if (!migrated.ok) return;
  assert.equal(migrated.migratedFrom, 8);
  assert.equal(EDITS_DOCUMENT_VERSION, 9);
  assert.deepEqual(migrated.document.edits.tour, []);
});

test("déplacer, renommer et supprimer un point agissent réellement sur le parcours", () => {
  let edits = apply(createSceneEdits(), [
    { kind: "tour-point-add", point: point("a", "Salon", "level-0", 0, 0) },
    { kind: "tour-point-add", point: point("b", "Cuisine", "level-0", 1, 0) },
    { kind: "tour-point-add", point: point("c", "Étage", "level-1", 2, 0) },
  ]);
  edits = apply(edits, [{ kind: "tour-point-move", pointId: "c", direction: -1 }]);
  assert.deepEqual(edits.tour.map((entry) => entry.id), ["a", "c", "b"]);
  // Un mouvement impossible ne réordonne rien en silence.
  edits = apply(edits, [{ kind: "tour-point-move", pointId: "a", direction: -1 }]);
  assert.deepEqual(edits.tour.map((entry) => entry.id), ["a", "c", "b"]);

  edits = apply(edits, [{ kind: "tour-point-update", pointId: "b", patch: { name: "  Cuisine ouverte  ", eyeHeight: 1.75, levelId: "level-1" } }]);
  const updated = edits.tour.find((entry) => entry.id === "b")!;
  assert.equal(updated.name, "Cuisine ouverte");
  assert.equal(updated.eyeHeight, 1.75);
  assert.equal(updated.levelId, "level-1");
  // `order` n'est jamais modifiable par un patch : seul un déplacement explicite le change.
  const before = edits.tour.map((entry) => entry.id);
  edits = apply(edits, [{ kind: "tour-point-update", pointId: "b", patch: { order: 0 } as never }]);
  assert.deepEqual(edits.tour.map((entry) => entry.id), before);

  edits = apply(edits, [{ kind: "tour-point-delete", pointId: "c" }]);
  assert.deepEqual(edits.tour.map((entry) => entry.id), ["a", "b"]);
  assert.deepEqual(renumberTourPoints(edits.tour).map((entry) => entry.order), [0, 1]);
  assert.equal(applySceneEditOperation(edits, { kind: "tour-point-delete", pointId: "c" }, context).ok, false);
  assert.deepEqual(moveTourPoint(edits.tour, "inconnu", 1).map((entry) => entry.id), ["a", "b"]);
});

test("les hotspots sont de vrais points, à leur altitude réelle, et traversent les étages", () => {
  const elevations = [
    { id: "level-0", name: "RDC", elevationMeters: 0 },
    { id: "level-1", name: "Étage 1", elevationMeters: 3 },
    { id: "level-roof", name: "Terrasse toiture", elevationMeters: 6 },
  ];
  const points = [
    { ...point("salon", "Salon", "level-0", 0, 0), order: 0 },
    { ...point("cuisine", "Cuisine", "level-0", 4, 0), order: 1 },
    { ...point("etage", "Étage 1", "level-1", 1, 0), order: 2 },
    { ...point("toit", "Terrasse toiture", "level-roof", 1, 0), order: 3 },
    { ...point("orphelin", "Ancien niveau", "level-supprime", 9, 9), order: 4 },
  ];
  // L'altitude d'un point = plancher de SON niveau + hauteur d'œil : c'est ce qui empile
  // réellement la visite sur un bâtiment à étages.
  assert.deepEqual(tourPointWorldPosition(points[2], elevations), { x: 1, y: 4.6, z: 0 });
  assert.deepEqual(tourPointWorldPosition(points[3], elevations), { x: 1, y: 7.6, z: 0 });

  // Un point rattaché à un niveau disparu n'est pas visitable : jamais un hotspot vers le vide.
  assert.deepEqual(visitableTourPoints(points, elevations).map((entry) => entry.id), ["salon", "cuisine", "etage", "toit"]);

  const hotspots = tourHotspotsFrom(points[0], points, elevations);
  assert.deepEqual(hotspots.map((hotspot) => hotspot.point.id), ["etage", "cuisine", "toit"], "triés par distance réelle");
  assert.equal(hotspots.some((hotspot) => hotspot.point.id === "salon"), false, "aucun hotspot vers soi-même");
  const upstairs = hotspots.find((hotspot) => hotspot.point.id === "etage")!;
  assert.equal(upstairs.isOtherLevel, true);
  assert.equal(upstairs.levelName, "Étage 1");
  assert.ok(Math.abs(upstairs.distanceMeters - Math.hypot(1, 3)) < 1e-9);
  // RDC -> Étage 1 -> Terrasse toiture : chaque saut d'étage est atteignable en un hotspot.
  assert.equal(tourHotspotsFrom(points[2], points, elevations).some((hotspot) => hotspot.point.id === "toit"), true);
});

test("deux points de vue au même endroit ne se posent pas de marqueur l'un sur l'autre", () => {
  // Mesuré dans le navigateur : deux points posés sans bouger la caméra donnaient un hotspot à
  // « 0,0 m », projeté sur l'origine de la caméra — donc un <button> cliquable à -47, -23 px, hors
  // du cadre. Un point confondu avec celui où l'on se tient n'a ni direction ni chemin : il n'est
  // pas une destination. Il reste atteignable par la liste de points, qui est la vraie navigation.
  const elevations = [{ id: "level-0", elevationMeters: 0, name: "RDC", visible: true }];
  const here = { ...point("a", "Séjour", "level-0", 3, 2), yaw: 318 };
  const same = { ...point("b", "Cuisine", "level-0", 3, 2), order: 1 };
  assert.deepEqual(tourHotspotsFrom(here, [here, same], elevations), [], "aucun marqueur vers un point confondu");
  // À trente centimètres on n'a pas bougé ; au-delà, la direction existe et le marqueur revient.
  assert.deepEqual(tourHotspotsFrom(here, [here, { ...same, position: { x: 3.3, z: 2 } }], elevations), []);
  assert.deepEqual(
    tourHotspotsFrom(here, [here, { ...same, position: { x: 5, z: 2 } }], elevations).map((hotspot) => hotspot.point.id),
    ["b"],
  );
});

test("la visite virtuelle est un outil distinct de la vidéo « Visite intérieure »", () => {
  const tour = TOOL_CATALOG.find((entry) => entry.id === "virtual-tour");
  const video = TOOL_CATALOG.find((entry) => entry.id === "video-interior");
  assert.ok(tour && video);
  assert.notEqual(tour.label, video.label);
  assert.notEqual(tour.family, video.family, "la visite interactive n'est pas de la famille Vidéo");
  assert.equal(tour.action, "tour", "la carte ouvre le panneau Visite du Studio");
  assert.equal(video.videoPreview !== undefined, true, "la vidéo garde son aperçu vidéo");
  assert.equal(tour.videoPreview, undefined, "la visite interactive n'est pas illustrée par une vidéo");
});

test("a stored panorama survives save/reload, but moving its viewpoint invalidates it", () => {
  const panoramaUrl = "/api/projects/project/panoramas/00000000-0000-0000-0000-000000000001.jpg";
  const edits = apply(createSceneEdits(), [{ kind: "tour-point-add", point: { ...point("a", "Salon", "level-0", 0, 0), panoramaUrl } }]);
  const serialized = serializeEditsDocument(createEditsDocument(edits));
  const loaded = loadEditsDocument(serialized); assert.equal(loaded.ok, true);
  if (loaded.ok) assert.equal(loaded.document.edits.tour[0].panoramaUrl, panoramaUrl);
  const rotated = apply(edits, [{ kind: "tour-point-update", pointId: "a", patch: { yaw: 90 } }]);
  assert.equal(rotated.tour[0].panoramaUrl, panoramaUrl);
  const moved = apply(edits, [{ kind: "tour-point-update", pointId: "a", patch: { eyeHeight: 2 } }]);
  assert.equal(moved.tour[0].panoramaUrl, undefined);
});
