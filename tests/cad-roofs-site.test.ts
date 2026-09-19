// TOIT, PISCINE ET SITE LUS SUR UNE PLANCHE CAD (ticket « DERET COMPLET + MATÉRIAUX + TACTILE »).
//
// Le correctif précédent avait cessé d'extruder en murs les traits fins des calques de murs ; il
// les jetait. Ces tests interdisent les deux erreurs à la fois : un toit dessiné n'est JAMAIS un mur,
// et il n'est JAMAIS supprimé ; la vraie piscine est gardée, ses détails techniques écartés ; le
// jardin reste une surface, sans extrusion ; et un modèle sans toit ou sans piscine alors que le
// dessin les montre échoue la validation.
import assert from "node:assert/strict";
import test from "node:test";
import { cadRoofCandidates, placeCadRoofs, withCoverageFidelity, keptRoofs, CAD_ROOF } from "../src/lib/cad/cad-roofs.ts";
import { readCadSite, labelledPolygons } from "../src/lib/cad/cad-site.ts";
import { pitchedRoofGeometry, roofRidgeHeight } from "../src/lib/3d/cad-roof-geometry.ts";
import { createCanonicalDocument, type CanonicalCADDocument } from "../src/lib/cad/canonical-cad.ts";
import type { Coordinate, ProjectPlan } from "../src/types/index.ts";

const seg = (x1: number, y1: number, x2: number, y2: number) => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const rect = (x: number, y: number, w: number, h: number) => [seg(x, y, x + w, y), seg(x + w, y, x + w, y + h), seg(x + w, y + h, x, y + h), seg(x, y + h, x, y)];
/** Un toit à quatre pans dessiné en plan : rectangle 10 × 6 m, arêtiers à 45°, faîtage de 4 m. */
const hipRoof = (x: number, y: number) => [...rect(x, y, 10, 6), seg(x, y, x + 3, y + 3), seg(x, y + 6, x + 3, y + 3), seg(x + 10, y, x + 7, y + 3), seg(x + 10, y + 6, x + 7, y + 3), seg(x + 3, y + 3, x + 7, y + 3)];

test("un rectangle à arêtiers en trait vu devient UN toit à pans — quatre pans, jamais un mur de 2,5 m", () => {
  const roofs = cadRoofCandidates({ seenInk: hipRoof(20, 10), labels: [], labelledPolygons: [] });
  assert.equal(roofs.length, 1);
  const [roof] = roofs;
  assert.equal(roof.kind, "pitched");
  assert.equal(roof.status, "kept");
  assert.equal(roof.panes?.length, 4, "deux longs pans et deux croupes");
  assert.ok(Math.abs(roof.areaM2 - 60) < 4, `emprise ${roof.areaM2} m² pour 60 m² dessinés`);
  assert.equal(roof.pitchStatus, "assumed", "la pente n'est pas cotée : elle est annoncée supposée");
  // Le faîtage monte de tan(30°) × 3 m ≈ 1,7 m : c'est une couverture, pas une extrusion d'étage.
  const ridge = roofRidgeHeight(roof, "m");
  assert.ok(ridge > 1.2 && ridge < 2.2, `faîtage à ${ridge.toFixed(2)} m`);
  const geometry = pitchedRoofGeometry({ ...roof, elevationZ: 2.75 }, "m");
  const heights = geometry.positions.filter((_, index) => index % 3 === 1);
  assert.ok(Math.min(...heights) >= 2.75 + roof.thickness - 0.01 && Math.max(...heights) < 2.75 + roof.thickness + 2.2);
  assert.ok(geometry.indices.length >= 12, "des faces triangulées, pas un contour vide");
});

test("sans arêtier le toit est plat ; ce qui est écrit dedans décide : « NON ACCESSIBLE » toit plat, « TERRASSE » terrasse", () => {
  const plain = cadRoofCandidates({ seenInk: rect(0, 0, 8, 5), labels: [], labelledPolygons: [] });
  assert.deepEqual(plain.map((roof) => roof.kind), ["flat"]);
  const written = cadRoofCandidates({ seenInk: [...rect(0, 0, 8, 5), ...hipRoof(20, 0)], labels: [{ text: "TERRASSE NON ACCESSIBLE", position: { x: 4, y: 2.5 } }, { text: "TERRASSE", position: { x: 25, y: 3 } }], labelledPolygons: [] });
  assert.deepEqual(written.map((roof) => `${roof.kind}:${roof.label}`).sort(), ["flat:TERRASSE NON ACCESSIBLE", "terrace:TERRASSE"], "le mot écrit l'emporte sur les arêtiers");
});

test("une bande étroite entre deux traits vus (acrotère, rive) est refusée AVEC sa raison, jamais supprimée", () => {
  const roofs = cadRoofCandidates({ seenInk: rect(0, 0, 30, 0.6), labels: [], labelledPolygons: [] });
  assert.equal(roofs.length, 1);
  assert.equal(roofs[0].status, "refused");
  assert.match(roofs[0].reason, /Bande de/);
  assert.ok(CAD_ROOF.minMeanWidthM >= 0.8);
});

test("un toit couvre le niveau SOUS celui qui le dessine ; hors du bâtiment (pergola du jardin) il est refusé", () => {
  const wallsOf = (x: number, y: number, w: number, h: number) => rect(x, y, w, h).map((s) => ({ start: s.a, end: s.b }));
  const levels = [
    { id: "level-0", elevationZ: 0, walls: wallsOf(0, 0, 30, 12), rooms: [] as Coordinate[][] },
    { id: "level-1", elevationZ: 2.75, walls: wallsOf(12, 0, 10, 12), rooms: [[{ x: 12, y: 0 }, { x: 22, y: 0 }, { x: 22, y: 12 }, { x: 12, y: 12 }]] },
  ];
  const [overWing, pergola] = cadRoofCandidates({ seenInk: [...hipRoof(0.5, 3), ...rect(60, 40, 6, 4)], labels: [], labelledPolygons: [] });
  const placed = placeCadRoofs([{ ...overWing, drawnOnLevelId: "level-1" }, { ...pergola, drawnOnLevelId: "level-1" }, { ...overWing, id: "ground", drawnOnLevelId: "level-0" }], levels);
  assert.deepEqual(placed.map((roof) => roof.status), ["kept", "refused", "refused"]);
  assert.equal(placed[0].levelId, "level-0", "le toit dessiné sur l'étage couvre le rez-de-chaussée");
  assert.equal(placed[0].elevationZ, 2.75, "posé sur le haut du niveau couvert, pas au sol");
  assert.match(placed[1].reason, /Hors de l'emprise/);
  assert.match(placed[2].reason, /niveau le plus bas/);
  assert.equal(keptRoofs(placed).length, 1);
});

/** Un jardin dessiné sur des calques qui ne disent rien (comme sur le dossier réel) : le bassin et sa
 *  margelle, une terrasse, un jardin, un local technique, et un DÉTAIL de piscine à part. */
function garden(): CanonicalCADDocument {
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "dwg-local", units: "mm" });
  let counter = 0;
  const closed = (layer: string, x: number, y: number, w: number, h: number) => document.polylines.push({ id: `p${counter += 1}`, layer, closed: true, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] });
  const text = (value: string, x: number, y: number) => document.texts.push({ id: `t${counter += 1}`, layer: "TXT", position: { x, y }, value, height: 300 });
  closed("Arbre-2", 10000, 30000, 12000, 25000);      // le bassin : 12 × 25 m
  closed("P1TXT3", 9000, 29000, 14000, 27000);         // sa margelle
  closed("Arbre-2", 11000, 45000, 5000, 8000);         // la zone profonde, DANS le bassin
  text("PISCINE", 16000, 32000); text("PISCINE", 13000, 50000); text("-1,60", 13500, 47000);
  closed("Arbre-2", 0, 0, 9000, 6000); text("TERRASSE", 4000, 3000);
  closed("Arbre-2", 30000, 0, 20000, 15000); text("JARDIN", 40000, 7000);
  text("L/T piscine sous sol", 60000, 2000);           // local technique : pas un bassin
  text("PLAGE DE PISCINE", 80000, 80000);              // écrit hors de tout contour
  closed("DETAIL", 100000, 0, 4000, 4000); text("PISCINE", 102000, 2000);  // le détail 4 × 4 m d'un autre dessin
  return document;
}
const toPlan = (point: { x: number; y: number }) => ({ x: point.x / 1000, y: point.y / 1000 });

test("la VRAIE piscine est gardée — le contour qui porte tous ses repères —, ses détails 4 × 4 m et le local technique écartés", () => {
  const read = readCadSite({ document: garden(), toPlan, source: { filename: "villa.dwg" }, exclude: [{ minX: 99000, minY: -1000, maxX: 105000, maxY: 5000 }], buildingHint: { x: 20, y: 10 } });
  assert.ok(read.site);
  assert.equal(read.site.pools.length, 1);
  const [pool] = read.site.pools;
  assert.deepEqual([pool.length, pool.width], [25, 12], "le bassin, pas sa zone profonde (5 × 8 m) ni sa margelle");
  assert.equal(pool.depth, 1.6, "la profondeur écrite dans le bassin");
  assert.equal(pool.label, "Piscine");
  const deck = read.site.surfaces.find((surface) => surface.kind === "pool_deck");
  assert.ok(deck && deck.holes?.length === 1, "la margelle entoure le bassin, percée par lui");
  assert.deepEqual(read.site.surfaces.filter((surface) => surface.kind !== "pool_deck").map((surface) => surface.kind).sort(), ["lawn", "terrace"]);
  assert.ok(read.refused.some((entry) => /PLAGE DE PISCINE/.test(entry.label)), "un mot sans contour est dit, pas inventé");
  assert.ok(read.refused.some((entry) => entry.label === "Parcelle"), "aucune parcelle fabriquée autour du bâtiment");
  assert.equal(read.site.parcel, undefined);
});

test("le jardin et la terrasse sont des SURFACES : aucun mur, aucune hauteur, un polygone au sol", () => {
  const read = readCadSite({ document: garden(), toPlan, source: { filename: "villa.dwg" } });
  for (const surface of read.site!.surfaces) { assert.equal(surface.elevationZ, 0); assert.ok(surface.polygon.length >= 4); assert.ok(!("height" in surface)); }
  assert.equal(labelledPolygons({ document: garden(), toPlan, source: { filename: "villa.dwg" } }, /^jardin$/i).length, 1);
});

const judged = (overrides: Partial<ProjectPlan>): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
  levels: [], rooms: [], walls: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.8,
  sourceFidelity: { status: "faithful", message: "fidèle", reasons: [], summary: "murs 100 % posés", metrics: { wallPrecision: 1, wallRecall: 1, footprintIoU: 1, largestDiscrepancyM2: 0, facadeOpenings: { evidence: 0, matched: 0, recall: null }, distributionDistance: null, areaRatio: 1 }, registration: { mode: "identity", scale: 1, offset: { x: 0, y: 0 } } },
  ...overrides,
} as ProjectPlan);

test("la validation juge SÉPARÉMENT structure, toiture et site — et échoue quand le dessin montre un toit ou une piscine que le modèle n'a pas", () => {
  const [roof] = cadRoofCandidates({ seenInk: hipRoof(0, 0), labels: [], labelledPolygons: [] });
  const complete = withCoverageFidelity(judged({ cadRoofs: [{ ...roof, levelId: "level-0" }], site: readCadSite({ document: garden(), toPlan, source: { filename: "villa.dwg" } }).site! }));
  assert.equal(complete.sourceFidelity?.status, "faithful");
  assert.deepEqual(complete.sourceFidelity?.parts?.map((part) => `${part.name}:${part.status}`), ["structure:faithful", "roof:faithful", "site:faithful"]);

  const roofless = withCoverageFidelity(judged({ cadRoofs: [{ ...roof, status: "refused", reason: "hors emprise" }] }));
  assert.equal(roofless.sourceFidelity?.status, "mismatch");
  assert.match(roofless.sourceFidelity!.reasons.join(" "), /toiture/);

  const site = readCadSite({ document: garden(), toPlan, source: { filename: "villa.dwg" } }).site!;
  const poolless = withCoverageFidelity(judged({ cadRoofs: [], site: { ...site, pools: [], refused: [{ label: "PISCINE", reason: "aucun contour" }] } }));
  assert.equal(poolless.sourceFidelity?.status, "mismatch");
  assert.match(poolless.sourceFidelity!.reasons.join(" "), /piscine/);

  // Un plan qui ne vient pas d'une planche CAD n'est pas concerné : rien ne change pour lui.
  assert.equal(withCoverageFidelity(judged({})).sourceFidelity?.parts, undefined);
});
