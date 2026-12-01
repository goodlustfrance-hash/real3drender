import test from "node:test";
import assert from "node:assert/strict";
import { SEASON_PRESETS, findSeasonPreset } from "../src/lib/3d/season-catalog.ts";
import { EXTERIOR_KINDS, createExteriorObject, findExteriorKind, vegetationPalette, VEGETATION_COLORS } from "../src/lib/3d/exterior-catalog.ts";
import { isGrassMaterial, materialCatalog, outdoorGroundMaterials } from "../src/lib/3d/material-catalog.ts";
import { AMBIANCE_PRESETS } from "../src/lib/3d/ambiance-presets.ts";
import { findEnvironmentPreset } from "../src/lib/3d/environment-catalog.ts";
import { findLightingPreset } from "../src/lib/3d/lighting-catalog.ts";
import { CAMERA_PRESET_TEMPLATES, availableCameraTemplates, exteriorFocusPoint, resolveCameraPreset, resolveActiveCameraPreset } from "../src/lib/3d/camera-catalog.ts";
import { applySceneEditOperation, createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { buildRenderInstruction } from "../src/lib/render/render-instruction.ts";
import { buildVideoInstruction } from "../src/lib/video/video-instruction.ts";
import { VIDEO_MOTION_PRESETS, findVideoMotionPreset } from "../src/lib/video/motion-catalog.ts";
import type { ExteriorObject, RenderSnapshot, SceneEditContext, SceneFraming } from "../src/lib/3d/types.ts";

const EMPTY_CONTEXT: SceneEditContext = { placements: [], levelIds: [], catalog: [], walls: [], openings: [], rooms: [], unit: "m" };

// --- Saisons -----------------------------------------------------------------------------------

test("les 4 saisons existent, chacune avec une palette complète et une ambiance réellement présente dans les catalogues", () => {
  assert.deepEqual(SEASON_PRESETS.map((season) => season.id), ["spring", "summer", "autumn", "winter"]);
  for (const season of SEASON_PRESETS) {
    for (const key of ["foliage", "shrub", "plant", "trunk"] as const) {
      assert.match(season[key], /^#[0-9a-f]{6}$/i, `${season.id}.${key} doit être une couleur hexadécimale`);
    }
    assert.ok(findEnvironmentPreset(season.defaultEnvironmentId), `environnement manquant pour ${season.id}`);
    assert.ok(findLightingPreset(season.defaultLightingId), `lumière manquante pour ${season.id}`);
  }
});

test("sans saison, la palette de végétation est EXACTEMENT celle d'avant les saisons (aucune régression visuelle)", () => {
  assert.equal(vegetationPalette(null), VEGETATION_COLORS);
  assert.equal(vegetationPalette(undefined), VEGETATION_COLORS);
});

test("une saison remplace le feuillage mais jamais la couleur des pots (qui n'est pas végétale)", () => {
  const autumn = findSeasonPreset("autumn");
  assert.ok(autumn);
  const palette = vegetationPalette(autumn);
  assert.equal(palette.foliage, autumn.foliage);
  assert.notEqual(palette.foliage, VEGETATION_COLORS.foliage);
  assert.equal(palette.pot, VEGETATION_COLORS.pot);
});

test("season-set accepte une saison réelle, la retire avec null, et refuse un identifiant inconnu", () => {
  const applied = applySceneEditOperation(createSceneEdits(), { kind: "season-set", seasonId: "winter" }, EMPTY_CONTEXT);
  assert.equal(applied.ok, true);
  assert.equal(applied.ok && applied.edits.seasonId, "winter");
  const cleared = applySceneEditOperation(applied.ok ? applied.edits : createSceneEdits(), { kind: "season-set", seasonId: null }, EMPTY_CONTEXT);
  assert.equal(cleared.ok && cleared.edits.seasonId, null);
  const refused = applySceneEditOperation(createSceneEdits(), { kind: "season-set", seasonId: "mousson" }, EMPTY_CONTEXT);
  assert.equal(refused.ok, false);
});

// Non-régression d'un bug RÉEL observé en navigateur : la saison était committée par une première
// opération, puis son ambiance par une seconde — toutes deux calculées depuis le même historique,
// si bien que la seconde écrasait la première et `seasonId` repartait à null. Une seule opération
// doit donc porter les deux.
test("choisir une saison applique la saison ET son ambiance en UNE seule opération", () => {
  const applied = applySceneEditOperation(createSceneEdits(), { kind: "season-set", seasonId: "autumn" }, EMPTY_CONTEXT);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  assert.equal(applied.edits.seasonId, "autumn");
  assert.equal(applied.edits.environmentId, "env-golden-hour");
  assert.equal(applied.edits.lightingId, "light-golden-hour");
});

test("retirer la saison ne réinitialise jamais l'ambiance choisie entre-temps", () => {
  const withSeason = applySceneEditOperation(createSceneEdits(), { kind: "season-set", seasonId: "summer" }, EMPTY_CONTEXT);
  assert.equal(withSeason.ok, true);
  if (!withSeason.ok) return;
  const withAmbiance = applySceneEditOperation(withSeason.edits, { kind: "ambiance-set", environmentId: "env-night-soft", lightingId: "light-night-soft" }, EMPTY_CONTEXT);
  assert.equal(withAmbiance.ok, true);
  if (!withAmbiance.ok) return;
  // Changer d'ambiance ne perd pas la saison…
  assert.equal(withAmbiance.edits.seasonId, "summer");
  const cleared = applySceneEditOperation(withAmbiance.edits, { kind: "season-set", seasonId: null }, EMPTY_CONTEXT);
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  // … et retirer la saison ne perd pas l'ambiance.
  assert.equal(cleared.edits.seasonId, null);
  assert.equal(cleared.edits.environmentId, "env-night-soft");
});

// --- Revêtements extérieurs ---------------------------------------------------------------------

test("les revêtements de sol extérieur existent, sont tous texturés et pointent vers des fichiers locaux", () => {
  const grounds = outdoorGroundMaterials();
  // Étendus à l'étape "FINAL PRODUCT PASS" (point 13) : prairie, pavés et travertin extérieur.
  assert.deepEqual(grounds.map((material) => material.id), [
    "outdoor-grass-natural", "outdoor-grass-dense", "outdoor-grass-dry", "outdoor-meadow",
    "outdoor-gravel", "outdoor-soil", "outdoor-stone", "outdoor-deck-wood", "outdoor-concrete",
    "outdoor-paving", "outdoor-cobblestone", "outdoor-travertine",
    // Ajoutés pour les sols posés au clic : la route (enrobé) et le sable.
    "outdoor-asphalt", "outdoor-sand",
  ]);
  for (const material of grounds) {
    assert.equal(material.category, "Extérieur");
    assert.match(material.baseColor, /^#[0-9a-f]{6}$/i);
    assert.ok(material.textures?.colorMapRef?.startsWith("/assets/textures/"), `${material.id} doit référencer une texture locale`);
  }
});

test("seuls les gazons suivent la saison : un dallage ou un gravier n'est jamais teinté", () => {
  assert.equal(isGrassMaterial("outdoor-grass-dense"), true);
  assert.equal(isGrassMaterial("outdoor-gravel"), false);
  assert.equal(isGrassMaterial("outdoor-paving"), false);
  assert.equal(isGrassMaterial(null), false);
  assert.equal(isGrassMaterial(undefined), false);
});

test("les identifiants du catalogue matériaux restent uniques après l'ajout des revêtements extérieurs", () => {
  const ids = materialCatalog.map((material) => material.id);
  assert.equal(new Set(ids).size, ids.length);
});

// --- Bibliothèque extérieure ---------------------------------------------------------------------

test("les natures d'extérieur demandées (haie, rocher, pot, pergola, allée) existent et sont créables", () => {
  for (const kind of ["hedge", "rock", "pot", "pergola", "path"] as const) {
    const definition = findExteriorKind(kind);
    assert.ok(definition, `nature manquante : ${kind}`);
    const created = createExteriorObject(kind, `ext-${kind}`, { x: 1, y: 2 });
    assert.ok(created, `création impossible : ${kind}`);
    assert.equal(created.kind, kind);
    assert.equal(created.name, definition.label);
  }
});

test("chaque nature d'extérieur a des dimensions par défaut RÉELLEMENT comprises dans ses propres bornes", () => {
  for (const definition of EXTERIOR_KINDS) {
    for (const axis of ["width", "depth", "height"] as const) {
      const value = definition.defaultDimensions[axis];
      const [min, max] = definition.limits[axis];
      assert.ok(value >= min && value <= max, `${definition.kind}.${axis} = ${value} hors de [${min}, ${max}]`);
    }
    if (definition.defaultMaterialId !== null) {
      assert.ok(materialCatalog.some((material) => material.id === definition.defaultMaterialId), `matériau par défaut inconnu pour ${definition.kind}`);
    }
  }
});

// --- Ambiances extérieures ------------------------------------------------------------------------

test("les 4 ambiances extérieures demandées existent et pointent vers des presets réels", () => {
  const outdoor = AMBIANCE_PRESETS.filter((choice) => choice.group === "Extérieur");
  assert.deepEqual(outdoor.map((choice) => choice.id), ["clear-day", "golden-hour", "sunset", "night-soft"]);
  for (const choice of outdoor) {
    assert.ok(findEnvironmentPreset(choice.environmentId));
    assert.ok(findLightingPreset(choice.lightingId));
  }
});

// --- Vues caméra ----------------------------------------------------------------------------------

const FRAMING: SceneFraming = { target: { x: 0, y: 1.5, z: 0 }, position: { x: 10, y: 8, z: 10 }, radius: 6 };

test("les vues demandées existent toutes : perspective/dessus/axo, 4 façades, intérieure, jardin, piscine", () => {
  const ids = CAMERA_PRESET_TEMPLATES.map((template) => template.id);
  for (const expected of ["top", "axonometric", "facade-front", "facade-back", "facade-left", "facade-right", "interior-eye", "garden", "pool"]) {
    assert.ok(ids.includes(expected), `vue manquante : ${expected}`);
  }
});

test("chaque façade regarde bien depuis son propre axe : avant depuis +Z, arrière depuis -Z, droite depuis +X, gauche depuis -X", () => {
  const axisOf = (id: string) => {
    const template = CAMERA_PRESET_TEMPLATES.find((item) => item.id === id)!;
    const preset = resolveCameraPreset(template, FRAMING, 45);
    return { x: Number(preset.position.x.toFixed(3)), z: Number(preset.position.z.toFixed(3)) };
  };
  const front = axisOf("facade-front");
  assert.ok(front.z > 0 && Math.abs(front.x) < 0.001, `façade avant attendue depuis +Z, obtenu ${JSON.stringify(front)}`);
  const back = axisOf("facade-back");
  assert.ok(back.z < 0 && Math.abs(back.x) < 0.001);
  const right = axisOf("facade-right");
  assert.ok(right.x > 0 && Math.abs(right.z) < 0.001);
  const left = axisOf("facade-left");
  assert.ok(left.x < 0 && Math.abs(left.z) < 0.001);
});

test("la vue intérieure place la caméra à hauteur d'œil réelle (1,60 m), quelle que soit la taille du bâtiment", () => {
  const template = CAMERA_PRESET_TEMPLATES.find((item) => item.id === "interior-eye")!;
  const small = resolveCameraPreset(template, FRAMING, 45);
  const huge = resolveCameraPreset(template, { ...FRAMING, radius: 60 }, 45);
  assert.equal(small.position.y, 1.6);
  assert.equal(huge.position.y, 1.6);
  // Elle regarde DEVANT elle, pas vers le sol du centre du plan.
  assert.equal(small.target.y, 1.6);
});

test("les vues piscine/jardin n'existent que si la scène contient réellement ces éléments", () => {
  const pool = createExteriorObject("pool", "ext-pool", { x: 12, y: 4 })!;
  const tree = createExteriorObject("tree", "ext-tree", { x: -4, y: 2 })!;
  const withNothing = availableCameraTemplates([]).map((template) => template.id);
  assert.equal(withNothing.includes("pool"), false);
  assert.equal(withNothing.includes("garden"), false);
  const withPool = availableCameraTemplates([pool]).map((template) => template.id);
  assert.equal(withPool.includes("pool"), true);
  assert.equal(withPool.includes("garden"), false);
  const withTree = availableCameraTemplates([tree]).map((template) => template.id);
  assert.equal(withTree.includes("garden"), true);
});

test("la vue piscine vise réellement le bassin, pas le centre du plan", () => {
  const pool = createExteriorObject("pool", "ext-pool", { x: 20, y: 6 })!;
  const focus = exteriorFocusPoint([pool], "pool", (value) => value);
  assert.deepEqual(focus, { x: 20, z: 6 });
  const template = CAMERA_PRESET_TEMPLATES.find((item) => item.id === "pool")!;
  const preset = resolveCameraPreset(template, FRAMING, 45, focus);
  assert.equal(preset.target.x, 20);
  assert.equal(preset.target.z, 6);
  assert.notEqual(preset.target.x, FRAMING.target.x);
});

test("exteriorFocusPoint convertit bien l'unité du plan en mètres (un plan en centimètres reste cadré correctement)", () => {
  const pool: ExteriorObject = { ...createExteriorObject("pool", "ext-pool", { x: 500, y: 200 })! };
  const focus = exteriorFocusPoint([pool], "pool", (value) => value * 0.01);
  assert.deepEqual(focus, { x: 5, z: 2 });
});

test("resolveActiveCameraPreset retombe sur null pour une vue inconnue, jamais une exception", () => {
  const edits = { activeCameraViewId: "vue-inexistante", cameraViews: [], exterior: [] };
  assert.equal(resolveActiveCameraPreset(edits, FRAMING, 45), null);
});

// --- Instruction de rendu -------------------------------------------------------------------------

const BASE_SNAPSHOT: RenderSnapshot = {
  projectId: "project-1",
  camera: { id: "pool", name: "Vue piscine / terrasse", position: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 }, fov: 50 },
  environment: null, lighting: null, season: null,
  visibleWalls: ["wall-1"], materials: {}, roomMaterials: {}, furnitureAssets: [], roof: null, exterior: [], levels: [],
};

test("les inventaires manuels vides ne nient pas la toiture et le site visibles dans la capture", () => {
  const instruction = buildRenderInstruction(BASE_SNAPSHOT);
  assert.match(instruction, /Aucune toiture ajoutée manuellement.*capture RGB reste prioritaire/);
  assert.match(instruction, /liste des objets ajoutés manuellement est vide.*Conserve tous les éléments extérieurs/);
});

test("l'instruction de rendu décrit RÉELLEMENT la toiture, l'extérieur, la saison et le point de vue", () => {
  const pool = createExteriorObject("pool", "ext-pool", { x: 2, y: 2 })!;
  const tree = createExteriorObject("tree", "ext-tree", { x: 5, y: 5 })!;
  const instruction = buildRenderInstruction({
    ...BASE_SNAPSHOT,
    season: findSeasonPreset("autumn") ?? null,
    roof: { kind: "gable", levelId: "level-0", footprint: { minX: 0, minY: 0, maxX: 8, maxY: 5 }, baseElevationZ: 2.5, ridgeHeight: 1.6, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: "tile-ceramic-grey" },
    exterior: [pool, tree],
  });
  assert.match(instruction, /toiture à deux pans/);
  assert.match(instruction, /faîtage 1\.60|hauteur de faîtage 1\.60/);
  assert.match(instruction, /tile-ceramic-grey/);
  assert.match(instruction, /1 × pool/);
  assert.match(instruction, /1 × tree/);
  assert.match(instruction, /Automne/);
  assert.match(instruction, /Vue piscine \/ terrasse/);
});

// --- Mouvements vidéo -----------------------------------------------------------------------------

test("les 6 mouvements vidéo demandés existent et portent chacun une instruction non vide", () => {
  assert.deepEqual(VIDEO_MOTION_PRESETS.map((preset) => preset.id), ["orbit-slow", "dolly-in", "dolly-side", "soft-zoom", "interior-walk", "exterior-cinematic"]);
  for (const preset of VIDEO_MOTION_PRESETS) {
    assert.ok(preset.instruction.length > 40, `instruction trop courte pour ${preset.id}`);
    assert.ok(preset.hint.length > 10);
  }
  assert.equal(findVideoMotionPreset("inconnu"), undefined);
});

test("l'instruction vidéo intègre le mouvement choisi ET le nom de la vue, sans mouvement imposé par défaut", () => {
  const withoutMotion = buildVideoInstruction("produit", "cinematique", "");
  assert.doesNotMatch(withoutMotion, /orbite lente/);
  const withMotion = buildVideoInstruction("produit", "cinematique", "", { motionId: "orbit-slow", viewName: "Façade avant" });
  assert.match(withMotion, /orbite lente/);
  assert.match(withMotion, /Façade avant/);
});

test("un identifiant de mouvement inconnu n'ajoute rien à l'instruction, jamais une exception", () => {
  const instruction = buildVideoInstruction("produit", "produit", "", { motionId: "teleportation" });
  assert.equal(instruction.includes("teleportation"), false);
  assert.ok(instruction.length > 0);
});
