// MOTEUR GÉNÉRAL PLAN → ARCHITECTURE → 3D (ticket « OBJECTIF PRODUIT — ARRÊTER LES CORRECTIFS CAS
// PAR CAS »).
//
// Ces tests ne connaissent AUCUN fichier du corpus : ils décrivent des catégories de plans — murs
// arrêtés aux faces, murs obliques, plusieurs niveaux avec terrasse, dessins mélangés, ouvertures
// sans hauteur, toiture cotée ou absente, DWG à blocs, planche à plusieurs dessins et copies — et
// vérifient ce que le moteur en fait, géométrie comprise. Aucun appel réseau, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Level, Opening, ProjectPlan, Wall } from "../src/types/index.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import { buildingSnapshots } from "../src/lib/building/snapshot-svg.ts";
import { countCutOpenings } from "../src/lib/3d/opening-cut-count.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { readDxfDocument } from "../src/lib/cad/adapters/dxf-native.ts";
import { createCanonicalDocument, type CADLine, type CADText } from "../src/lib/cad/canonical-cad.ts";
import { layerFilterOf, keepBuildingGeometry } from "../src/lib/cad/cad-layers.ts";
import { extractCadWalls } from "../src/lib/cad/cad-walls.ts";
import { buildingFromCadDocument, decideRegions, RegionConfirmationRequired } from "../src/lib/cad/cad-building.ts";

const level = (id: string, index: number, elevationZ: number, height: number, name = id): Level => ({ id, name, index, elevationZ, height, heightStatus: "known", unit: "m" });

const wall = (id: string, ax: number, ay: number, bx: number, by: number, levelId = "level-0", height = 2.7): Wall => ({
  id, start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness: 0.2, thicknessStatus: "known", height, heightStatus: "known", baseElevationZ: 0, levelId, confidence: 1, provenance: { source: "imported" },
});

const planOf = (walls: Wall[], openings: Opening[] = [], levels: Level[] = [level("level-0", 0, 0, 2.7)], extra: Partial<ProjectPlan> = {}): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m",
  coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
  levels, rooms: [], walls, doors: [], windows: [], openings, stairs: [], detectedElements: [], confidence: 1, ...extra,
});

/** Un rectangle dont chaque mur s'arrête à 10 cm de l'angle — comme un mur mesuré sur l'encre, qui
 *  s'arrête à la face du mur qu'il rejoint. Tourné de `angle` degrés autour de l'origine. */
function houseWalls(prefix: string, width: number, depth: number, levelId = "level-0", angle = 0, offset = { x: 0, y: 0 }, height = 2.7): Wall[] {
  const r = (angle * Math.PI) / 180;
  const p = (x: number, y: number) => ({ x: offset.x + x * Math.cos(r) - y * Math.sin(r), y: offset.y + x * Math.sin(r) + y * Math.cos(r) });
  const make = (id: string, a: { x: number; y: number }, b: { x: number; y: number }) => wall(`${prefix}-${id}`, a.x, a.y, b.x, b.y, levelId, height);
  return [
    make("south", p(0.1, 0), p(width - 0.1, 0)),
    make("east", p(width, 0.1), p(width, depth - 0.1)),
    make("north", p(width - 0.1, depth), p(0.1, depth)),
    make("west", p(0, depth - 0.1), p(0, 0.1)),
  ];
}

const opening = (id: string, hostWallId: string, positionOnWall: number, width: number, extra: Partial<Opening> = {}): Opening => ({
  id, type: "opening", hostWallId, levelId: "level-0", position: { x: 0, y: 0 }, positionOnWall, width, confidence: 1, provenance: { source: "imported" }, ...extra,
});

/** Recale la position d'une ouverture sur son mur hôte, comme le fait un lecteur de plan. */
function placed(plan: ProjectPlan): ProjectPlan {
  const byId = new Map(plan.walls.map((item) => [item.id, item] as const));
  const place = (item: Opening) => {
    const host = byId.get(item.hostWallId as string) as Wall;
    const t = item.positionOnWall as number;
    return { ...item, position: { x: host.start.x + (host.end.x - host.start.x) * t, y: host.start.y + (host.end.y - host.start.y) * t } };
  };
  return { ...plan, openings: plan.openings.map(place) };
}

const geometryOf = (plan: ProjectPlan) => JSON.stringify({ walls: plan.walls, doors: plan.doors, windows: plan.windows, openings: plan.openings, rooms: plan.rooms, levels: plan.levels, slabs: plan.building?.slabs, covers: plan.building?.covers });

test("des murs arrêtés aux faces deviennent un bâtiment fermé, posé sur sa dalle et couvert", () => {
  const walls = houseWalls("h", 10, 8);
  const plan = reconstructBuilding(placed(planOf(walls, [
    opening("door", "h-south", 0.3, 0.9, { elevationZ: 0 }),
    opening("window", "h-north", 0.5, 1.2),
  ])));
  const building = plan.building!;
  assert.equal(building.validation.ok, true, JSON.stringify(building.validation.checks.filter((check) => check.status !== "pass")));
  // Les quatre angles sont REFERMÉS : chaque extrémité rejoint l'axe du mur voisin.
  const corners = plan.walls.flatMap((item) => [item.start, item.end]).map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`).sort();
  assert.deepEqual([...new Set(corners)], ["0.000,0.000", "0.000,8.000", "10.000,0.000", "10.000,8.000"]);
  assert.equal(building.stages.find((stage) => stage.stage === "topology")!.data.dangling, 0);
  // Une dalle sous l'emprise (≈ 10,2 × 8,2 m aux faces extérieures), une couverture au-dessus.
  assert.equal(building.slabs.length, 1);
  assert.ok(building.slabs[0].area > 80 && building.slabs[0].area < 88, `dalle de ${building.slabs[0].area} m²`);
  assert.equal(building.roof[0].kind, "inferred-cover");
  assert.equal(building.covers[0].baseElevationZ, 2.7, "la couverture repose sur le haut des murs");
  assert.equal(building.covers[0].status, "inferred");
  // Les deux ouvertures sans hauteur sont PERCÉES : leur nature et leur hauteur sont déduites et marquées.
  assert.equal(building.openings.retained, 2);
  assert.equal(countCutOpenings(plan), 2);
  const door = plan.doors.find((item) => item.id === "door");
  const window = plan.windows.find((item) => item.id === "window");
  assert.ok(door && window, "une baie au seuil est une porte, une baie de façade sans allège est une fenêtre");
  assert.equal(door.reconstructionStatus, "inferred");
  assert.ok((window.elevationZ ?? 0) > 0.5 && (window.height ?? 0) > 0.5);
  assert.ok(plan.rooms.length >= 1, "la pièce fermée est reconstruite");
});

test("un bâtiment oblique suit les mêmes règles, sans jamais redresser ni tordre ses murs", () => {
  const walls = houseWalls("o", 9, 7, "level-0", 33);
  const plan = reconstructBuilding(placed(planOf(walls, [opening("door", "o-south", 0.5, 0.9, { elevationZ: 0 })])));
  assert.equal(plan.building!.validation.ok, true);
  for (const item of plan.walls) {
    const angle = (Math.atan2(item.end.y - item.start.y, item.end.x - item.start.x) * 180) / Math.PI;
    const normalized = ((angle % 90) + 90) % 90;
    assert.ok(Math.abs(normalized - 33) < 1e-6, `mur ${item.id} à ${angle}°`);
  }
  assert.equal(plan.building!.stages.find((stage) => stage.stage === "topology")!.data.dangling, 0);
  assert.equal(countCutOpenings(plan), 1);
  assert.ok(plan.building!.slabs[0].area > 62 && plan.building!.slabs[0].area < 71, `dalle de ${plan.building!.slabs[0].area} m²`);
});

test("plusieurs niveaux : une dalle par plancher, la terrasse couvre ce qu'elle surmonte, le reste reçoit une couverture", () => {
  const levels = [level("level-0", 0, 0, 2.7, "RDC"), level("level-1", 1, 2.95, 2.7, "Étage 1"), { ...level("level-2", 2, 5.9, 2.7, "Terrasse toiture"), heightStatus: "preview-default" as const }];
  const walls = [
    ...houseWalls("rdc", 14, 10, "level-0"),
    ...houseWalls("r1", 8, 10, "level-1"),
    ...houseWalls("t", 8, 10, "level-2", 0, { x: 0, y: 0 }, 2.7).map((item) => ({ ...item, heightStatus: "preview-default" as const })),
  ];
  const plan = reconstructBuilding(planOf(walls, [], levels));
  const building = plan.building!;
  assert.equal(building.validation.ok, true, JSON.stringify(building.validation.checks.filter((check) => check.status !== "pass")));
  assert.deepEqual([...new Set(building.slabs.map((slab) => slab.levelId))].sort(), ["level-0", "level-1", "level-2"]);
  assert.ok(building.roof.some((entry) => entry.kind === "open-terrace" && entry.connected));
  // Le rez-de-chaussée dépasse de l'étage : seule cette partie est couverte, à la hauteur de ses murs.
  const cover = building.covers.find((item) => item.levelId === "level-0");
  assert.ok(cover, "la partie du RDC non surmontée est couverte");
  // 6 × 10,2 m découverts, plus le débord de la couverture.
  assert.ok(cover.area > 55 && cover.area < 78, `couverture de ${cover.area} m²`);
  assert.equal(building.covers.some((item) => item.levelId === "level-1"), false, "l'étage est couvert par la dalle de terrasse, pas par une couverture en plus");
  // Les murs du pourtour de la terrasse sont des garde-corps, jamais des murs d'étage.
  assert.ok(plan.walls.filter((item) => item.levelId === "level-2").every((item) => item.height <= 1.1 + 1e-9));
});

test("des dessins mélangés à des dizaines de mètres ne sont jamais présentés comme un bâtiment réussi", () => {
  const plan = reconstructBuilding(planOf([...houseWalls("a", 10, 8), ...houseWalls("b", 10, 8, "level-0", 0, { x: 180, y: 40 })]));
  const building = plan.building!;
  assert.equal(building.validation.ok, false);
  assert.equal(building.validation.checks.find((check) => check.id === "groups")!.status, "fail");
  assert.ok(building.unresolved.some((entry) => entry.kind === "group"), "le groupe éloigné est signalé à l'utilisateur, jamais masqué ni rapproché");
  // Rien n'a été déplacé pour faire passer le contrôle.
  assert.ok(plan.walls.some((item) => item.start.x > 170));
});

test("une ouverture impossible n'est jamais comptée : elle est signalée avec sa raison", () => {
  const walls = houseWalls("h", 6, 5);
  const plan = reconstructBuilding(placed(planOf(walls, [
    opening("too-wide", "h-south", 0.5, 7.5, { elevationZ: 0 }),
    opening("ok", "h-east", 0.5, 0.9, { elevationZ: 0 }),
  ])));
  const building = plan.building!;
  assert.equal(building.openings.retained, 1);
  assert.equal(countCutOpenings(plan), 1);
  const refused = building.unresolved.find((entry) => entry.id === "too-wide");
  assert.ok(refused && /plus large/.test(refused.reason));
  assert.equal(building.validation.checks.find((check) => check.id === "openings-cut")!.status, "pass");
  assert.equal(building.validation.checks.find((check) => check.id === "openings-resolved")!.status, "warn");
});

test("une baie qui ne dépasse son trumeau que de quelques centimètres est ramenée à sa longueur, et percée", () => {
  const walls = [...houseWalls("h", 6, 5), wall("pier", 2, 2.5, 2.8, 2.5)];
  const plan = reconstructBuilding(placed(planOf(walls, [opening("slightly-wide", "pier", 0.5, 0.82, { elevationZ: 0 })])));
  const fitted = [...plan.doors, ...plan.windows, ...plan.openings].find((item) => item.id === "slightly-wide");
  assert.ok(fitted && (fitted.width ?? 0) < 0.8, `largeur ${fitted?.width}`);
  assert.equal(fitted.reconstructionStatus, "inferred");
  assert.match(fitted.reconstructionNote ?? "", /ramenée à la longueur de son mur/);
  assert.equal(countCutOpenings(plan), 1);
});

test("la toiture cotée repose sur les murs : ils montent jusqu'à la sablière, aucune couverture n'est ajoutée", () => {
  const walls = houseWalls("h", 12, 8).map((item) => ({ ...item, height: 2.5 }));
  const plan = reconstructBuilding(planOf(walls, [], [level("level-0", 0, 0, 2.5)], { documentedRoof: { eavesZ: 2.8, ridgeZ: 4.4 } }));
  assert.ok(plan.walls.every((item) => Math.abs(item.height - 2.8) < 1e-9), "le haut des murs rejoint la sablière cotée");
  assert.equal(plan.building!.roof[0].kind, "documented");
  assert.equal(plan.building!.covers.length, 0);
  assert.equal(plan.building!.validation.ok, true);
});

test("reconstruire est idempotent, et enregistrer puis recharger conserve exactement la reconstruction", async () => {
  const source = placed(planOf(houseWalls("h", 11, 9, "level-0", 12), [opening("door", "h-south", 0.4, 0.9, { elevationZ: 0 })]));
  const once = reconstructBuilding(source);
  const twice = reconstructBuilding(once);
  assert.equal(geometryOf(twice), geometryOf(once));

  const store = createFileProjectStore(await mkdtemp(join(tmpdir(), "r3d-building-")));
  const project = await store.create({ userId: "u1", name: "Maison", sourceType: "plan-analysis" });
  // Le store RECONSTRUIT tout plan qu'il enregistre, quelle que soit sa source.
  const saved = await store.savePlanIfOwned(project.id, "u1", source);
  assert.equal(saved.plan?.building?.version, once.building?.version);
  const reloaded = await store.getForUser(project.id, "u1");
  assert.equal(JSON.stringify(reloaded?.plan), JSON.stringify(saved.plan));
  const resaved = await store.savePlanIfOwned(project.id, "u1", reloaded!.plan!);
  assert.equal(geometryOf(resaved.plan!), geometryOf(saved.plan!));
});

test("les vues de contrôle dessinent le bâtiment réellement découpé", () => {
  const plan = reconstructBuilding(placed(planOf(houseWalls("h", 10, 8), [opening("door", "h-south", 0.3, 0.9, { elevationZ: 0 })])));
  const views = buildingSnapshots(plan, "Maison");
  for (const markup of Object.values(views)) assert.match(markup, /<svg xmlns/);
  // La porte est dessinée en perspective (sa menuiserie), et la couverture n'apparaît qu'avec la toiture.
  assert.ok(views.perspective.includes("#c0392b"));
  assert.ok(!views.perspective.includes("#7b5e4a") && views.perspectiveWithRoof.includes("#7b5e4a"));
});

// --- CAD -------------------------------------------------------------------------------------------

const DXF_WITH_BLOCK = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "6", "0", "ENDSEC",
  "0", "SECTION", "2", "BLOCKS",
  "0", "BLOCK", "8", "0", "2", "PORTE90", "70", "0", "10", "0.0", "20", "0.0", "30", "0.0", "3", "PORTE90", "1", "",
  "0", "LINE", "8", "0", "10", "0.0", "20", "0.0", "30", "0.0", "11", "1.0", "21", "0.0", "31", "0.0",
  "0", "ENDBLK", "8", "0",
  "0", "ENDSEC",
  "0", "SECTION", "2", "ENTITIES",
  "0", "INSERT", "8", "PUERTAS", "2", "PORTE90", "10", "10.0", "20", "5.0", "30", "0.0", "41", "2.0", "42", "2.0", "50", "90.0",
  "0", "ARC", "8", "MUROS", "10", "0.0", "20", "0.0", "30", "0.0", "40", "1.0", "50", "0.0", "51", "90.0",
  "0", "ENDSEC", "0", "EOF"].join("\n");

test("un DWG/DXF à blocs : chaque insertion est développée avec sa rotation, son échelle et son calque", () => {
  const document = readDxfDocument(DXF_WITH_BLOCK, "blocs.dxf");
  assert.equal(document.units, "m");
  const expanded = document.lines.find((line) => line.block === "PORTE90");
  assert.ok(expanded, "la géométrie du bloc est matérialisée par l'insertion");
  assert.equal(expanded.layer, "PUERTAS", "le calque « 0 » d'un bloc prend le calque de l'insertion");
  assert.ok(Math.abs(expanded.start.x - 10) < 1e-9 && Math.abs(expanded.start.y - 5) < 1e-9);
  assert.ok(Math.abs(expanded.end.x - 10) < 1e-9 && Math.abs(expanded.end.y - 7) < 1e-9, "rotation 90° et échelle 2 appliquées");
  assert.equal(document.lines.filter((line) => line.block === "PORTE90").length, 1, "la définition seule n'est jamais dessinée");
  // Les angles d'arc du document canonique sont en DEGRÉS.
  assert.equal(document.arcs[0].endAngle, 90);
});

/** Un mur dessiné par ses deux faces, sur un calque de murs. */
function doubleWall(prefix: string, ax: number, ay: number, bx: number, by: number, thickness: number, layer = "MUROS"): CADLine[] {
  const length = Math.hypot(bx - ax, by - ay);
  const nx = (-(by - ay) / length) * (thickness / 2), ny = ((bx - ax) / length) * (thickness / 2);
  return [
    { id: `${prefix}-a`, layer, start: { x: ax + nx, y: ay + ny }, end: { x: bx + nx, y: by + ny } },
    { id: `${prefix}-b`, layer, start: { x: ax - nx, y: ay - ny }, end: { x: bx - nx, y: by - ny } },
  ];
}

/** Un plan d'étage CAD : quatre murs doubles, une porte prouvée par son battant, un meuble. */
function cadFloor(prefix: string, ox: number, oy: number, width = 10, depth = 8): CADLine[] {
  const t = 0.15;
  return [
    ...doubleWall(`${prefix}-s1`, ox, oy, ox + 4, oy, t),
    ...doubleWall(`${prefix}-s2`, ox + 4.9, oy, ox + width, oy, t),
    ...doubleWall(`${prefix}-e`, ox + width, oy, ox + width, oy + depth, t),
    ...doubleWall(`${prefix}-n`, ox + width, oy + depth, ox, oy + depth, t),
    ...doubleWall(`${prefix}-w`, ox, oy + depth, ox, oy, t),
    { id: `${prefix}-leaf`, layer: "PUERTAS", start: { x: ox + 4, y: oy }, end: { x: ox + 4, y: oy + 0.9 } },
    { id: `${prefix}-sofa`, layer: "MUEBLES", start: { x: ox + 2, y: oy + 3 }, end: { x: ox + 4, y: oy + 3 } },
  ];
}

test("les murs CAD sont les paires de faces de maçonnerie, et une porte perce le mur là où le dessin la prouve", () => {
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: cadFloor("f", 0, 0) });
  const kept = keepBuildingGeometry(document).document;
  const extraction = extractCadWalls(kept, layerFilterOf(kept));
  assert.equal(extraction.walls.length, 4, "le mur sud interrompu par la porte est UN mur percé, pas deux");
  assert.ok(extraction.walls.every((item) => Math.abs(item.thickness - 0.15) < 1e-6), "l'épaisseur est mesurée entre les faces");
  assert.equal(extraction.openings.length, 1);
  assert.equal(extraction.openings[0].kind, "door");
  assert.ok(Math.abs(extraction.openings[0].width - 0.9) < 1e-6);
  // Aucun trait de mobilier ne devient un mur.
  assert.ok(!extraction.walls.some((item) => item.layers.includes("MUEBLES")));
});

const title = (id: string, value: string, x: number, y: number): CADText => ({ id, layer: "TEXTO", position: { x, y }, value, height: 0.5 });

test("une planche à plusieurs dessins et copies donne UN bâtiment, sans jamais extruder façades ni copies", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dwg", producedBy: "test", units: "m",
    lines: [
      ...cadFloor("rdc", 0, 0),
      ...cadFloor("etage", 20, 0),
      ...cadFloor("copie", 40, 0),
      // Une façade, sur un calque de façade : un dessin, jamais un mur en plan.
      { id: "fa-1", layer: "FACHADAS", start: { x: 0, y: 30 }, end: { x: 10, y: 30 } }, { id: "fa-2", layer: "FACHADAS", start: { x: 10, y: 30 }, end: { x: 10, y: 36 } },
      { id: "fa-3", layer: "FACHADAS", start: { x: 10, y: 36 }, end: { x: 0, y: 36 } }, { id: "fa-4", layer: "FACHADAS", start: { x: 0, y: 36 }, end: { x: 0, y: 30 } },
      { id: "fa-5", layer: "FACHADAS", start: { x: 0, y: 32.7 }, end: { x: 10, y: 32.7 } }, { id: "fa-6", layer: "FACHADAS", start: { x: 3, y: 30 }, end: { x: 3, y: 32 } },
    ],
    texts: [title("t1", "PLANTA BAJA", 5, -1.5), title("t2", "PLANTA ALTA", 25, -1.5), title("t3", "PLANTA BAJA", 45, -1.5), title("t4", "FACHADA PRINCIPAL", 5, 28.5)],
  });
  const decision = decideRegions(document);
  assert.equal(decision.confident, true, decision.ambiguities.join(" "));
  assert.deepEqual(decision.chosen.map((entry) => entry.level), [0, 1]);
  assert.ok(decision.proposals.some((proposal) => proposal.decision === "duplicate"), "la copie du RDC est reconnue");
  assert.ok(decision.proposals.some((proposal) => proposal.role === "elevation" && proposal.decision === "not-extruded"));

  const { plan } = buildingFromCadDocument(document, { filename: "planche.dwg", mimeType: "application/acad" });
  assert.equal(plan.levels.length, 2);
  const building = reconstructBuilding(plan).building!;
  assert.equal(building.validation.ok, true, JSON.stringify(building.validation.checks.filter((check) => check.status !== "pass")));
  assert.equal(building.groups.filter((group) => !group.main).length, 0, "aucun îlot : copies et façade ne sont pas extrudées");
  assert.equal(building.openings.cut, 2, "une porte par niveau, réellement percée");
});

test("une planche dont un plan de la taille d'un niveau n'a pas de titre demande confirmation au lieu de deviner", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dwg", producedBy: "test", units: "m",
    lines: [...cadFloor("rdc", 0, 0), ...cadFloor("mystere", 20, 0, 9, 7.5)],
    texts: [title("t1", "PLANTA BAJA", 5, -1.5)],
  });
  assert.throws(
    () => buildingFromCadDocument(document, { filename: "planche.dwg", mimeType: "application/acad" }),
    (error: unknown) => error instanceof RegionConfirmationRequired && error.decision.ambiguities.length > 0 && /Confirmez leur rôle/.test(error.message),
  );
});
