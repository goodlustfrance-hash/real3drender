// UNE VILLA À TOITS PLATS LUE SUR SON DWG (ticket « LE RENDU DE LA VILLA EST INCORRECT »).
//
// Le dossier d'origine — un export ArchiCAD, trois plans sur une planche — n'est pas dans le dépôt :
// c'est un document client. Il sortait sous un toit de tuiles à quatre pans, ses jardinières reliées
// en longs murs dans la piscine, ses patios couverts, ses pièces nommées « Chambre 3 / Alg 00 », et
// sa maquette tenait dans un tiers de l'écran. Chaque défaut est reproduit ici sur une donnée
// synthétique minimale : aucun réseau, aucun moteur externe, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { plainCadText } from "../src/lib/cad/cad-views.ts";
import { extractCadWalls } from "../src/lib/cad/cad-walls.ts";
import { layerFilterOf } from "../src/lib/cad/cad-layers.ts";
import { createCanonicalDocument } from "../src/lib/cad/canonical-cad.ts";
import { cadRoofCandidates, overlapShare, placeCadRoofs, slopeArrowInk } from "../src/lib/cad/cad-roofs.ts";
import { withoutWallsInWater } from "../src/lib/cad/cad-building.ts";
import { withFullHeightGlazing, withWrittenJoinery, writtenCeilingHeight, writtenJoineryMarks } from "../src/lib/cad/cad-written-marks.ts";
import { isDrawnRoomName } from "../src/lib/building/reconstruct.ts";
import { framingPoints, planFraming } from "../src/lib/3d/geometry.ts";
import { findCameraPresetTemplate, fitCameraPreset, isOverviewTemplate, resolveCameraPreset } from "../src/lib/3d/camera-catalog.ts";
import { readCadSite } from "../src/lib/cad/cad-site.ts";
import { cadDoorSymbols } from "../src/lib/cad/cad-opening-symbols.ts";
import { registerLevel } from "../src/lib/projects/level-registration.ts";
import { sectionLinesOf } from "../src/lib/projects/multi-level-plan.ts";
import type { Coordinate, ProjectPlan, Wall } from "../src/types/index.ts";

const seg = (x1: number, y1: number, x2: number, y2: number) => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } });
const rect = (x: number, y: number, w: number, h: number) => [seg(x, y, x + w, y), seg(x + w, y, x + w, y + h), seg(x + w, y + h, x, y + h), seg(x, y + h, x, y)];
const box = (x: number, y: number, w: number, h: number): Coordinate[] => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

// --- 1. LE TEXTE ------------------------------------------------------------------------------------

test("un code de police au milieu d'un mot ne le coupe pas : « C UISINE » est « CUISINE », « H 3 , 20 » est « H 3,20 »", () => {
  assert.equal(plainCadText("\\A1;{\\pqc;\\fTrebuchet MS|b1|i0|c0|p34;C\\fTrebuchet MS|b1|i0|c0|p34;UISINE}"), "CUISINE");
  assert.equal(plainCadText("\\A1;{\\pql;\\fTrebuchet MS|b1|i0|c0|p34;H 3\\fTrebuchet MS|b1|i0|c0|p34;,\\fTrebuchet MS|b1|i0|c0|p34;20}"), "H 3,20");
  assert.equal(plainCadText("\\A1;{\\pql;\\fT|b1;Alg 1\\fT|b1;1\\fT|b1;0}"), "Alg 110");
  // Le saut de paragraphe, lui, sépare bien deux mots.
  assert.equal(plainCadText("\\A1;{\\pqc;\\fT|b1;HSP\\P\\pqc;\\fT|b1;2,\\fT|b1;8\\fT|b1;0}"), "HSP 2,80");
  assert.equal(plainCadText("{\\C30;\\LRDC}{\\H0.9x;\\l\\PPLAN GENERAL}"), "RDC PLAN GENERAL");
});

test("une cote ou une note de dessin n'est pas un nom de pièce ; « Chambre 2 » et « WC 1 » le restent", () => {
  for (const mark of ["Alg 00", "Alg 110", "Alg 0,45", "H 3,20", "L 5,00", "HSP 4,20", "Niv +3.45", "Pente", "GARDE CORPS A PREVOIR", "POTEAUX APPARENTS", "MEUBLE ASSISE", "baignoire", "H à definir"]) assert.equal(isDrawnRoomName(mark), false, mark);
  for (const name of ["CHAMBRE 2", "WC 1", "CUISINE", "Salle de Jeux", "SDB", "DRESS", "Hall", "Local technique"]) assert.equal(isDrawnRoomName(name), true, name);
  // Un plan qui écrit tous ses noms en minuscules garde ses noms ; ses cotes restent des cotes.
  assert.equal(isDrawnRoomName("cuisine", true), true);
  assert.equal(isDrawnRoomName("alg 00", true), false);
});

test("la hauteur sous plafond écrite sur le plan est celle du niveau : la plus fréquente, à égalité la plus basse", () => {
  assert.deepEqual(writtenCeilingHeight(["HSP 4,20", "CUISINE", "HSP 4,20", "HSP 3,20", "H 3,20", "HSP 2,80", "HSP 4,20"]), { height: 4.2, marks: 3 });
  assert.deepEqual(writtenCeilingHeight(["H.S.P. 2.70", "HSP 3,10"]), { height: 2.7, marks: 1 });
  assert.equal(writtenCeilingHeight(["SALON", "H 2,20", "HSP 12,00", "HSP 0,90"]), null, "ni une hauteur de menuiserie, ni une valeur hors d'un étage");
});

// --- 2. LES MURS ------------------------------------------------------------------------------------

let nextId = 0;
const line = (layer: string, weight: number, x1: number, y1: number, x2: number, y2: number) => ({ id: `l${nextId += 1}`, layer, weight, start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
/** Un mur dessiné par ses deux faces, de `weight` mm d'épaisseur de trait, avec ses deux abouts. */
const wallStrokes = (weight: number, x1: number, y1: number, x2: number, y2: number, thickness = 0.2) => {
  const horizontal = y1 === y2, half = thickness / 2;
  return horizontal
    ? [line("Murs", weight, x1, y1 - half, x2, y1 - half), line("Murs", weight, x1, y1 + half, x2, y1 + half), line("Murs", weight, x1, y1 - half, x1, y1 + half), line("Murs", weight, x2, y1 - half, x2, y1 + half)]
    : [line("Murs", weight, x1 - half, y1, x1 - half, y2), line("Murs", weight, x1 + half, y1, x1 + half, y2), line("Murs", weight, x1 - half, y1, x1 + half, y1), line("Murs", weight, x1 - half, y2, x1 + half, y2)];
};
const poche = (layer: string, x1: number, y1: number, x2: number, y2: number, thickness = 0.2) => {
  const horizontal = y1 === y2, half = thickness / 2;
  const points = horizontal ? [{ x: x1, y: y1 - half }, { x: x2, y: y1 - half }, { x: x2, y: y1 + half }, { x: x1, y: y1 + half }] : [{ x: x1 - half, y: y1 }, { x: x1 + half, y: y1 }, { x: x1 + half, y: y2 }, { x: x1 - half, y: y2 }];
  return { id: `f${nextId += 1}`, layer, points, sourceEntityType: "HATCH" as const, solid: true };
};
/** Un bac carré de `side` m : quatre murets pochés, tracés en trait fin. */
const planter = (x: number, y: number, side = 4) => {
  const sides: Array<[number, number, number, number]> = [[x, y + 0.1, x + side, y + 0.1], [x, y + side - 0.1, x + side, y + side - 0.1], [x + 0.1, y, x + 0.1, y + side], [x + side - 0.1, y, x + side - 0.1, y + side]];
  return { lines: sides.flatMap((side4) => wallStrokes(0.13, ...side4)), fills: sides.map((side4) => poche("Murs", ...side4)) };
};
/** Une maison de 10 × 8 m en trait coupé (0,30 mm), murs pochés. */
const house = () => {
  const sides: Array<[number, number, number, number]> = [[0, 0, 10, 0], [0, 8, 10, 8], [0, 0, 0, 8], [10, 0, 10, 8]];
  return { lines: sides.flatMap((side4) => wallStrokes(0.3, ...side4)), fills: sides.map((side4) => poche("Murs", ...side4)) };
};
const lengthOf = (wall: { start: Coordinate; end: Coordinate }) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);

test("quatre jardinières alignées, pochées et tracées en trait fin, ne deviennent ni des murs ni un long mur percé de baies", () => {
  const home = house();
  const planters = [20, 30, 40, 50].map((x) => planter(x, 20));
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: [...home.lines, ...planters.flatMap((entry) => entry.lines)], fills: [...home.fills, ...planters.flatMap((entry) => entry.fills)] });
  const { walls, openings, seenInk } = extractCadWalls(document, layerFilterOf(document));
  assert.equal(walls.filter((wall) => wall.start.x > 15 || wall.end.x > 15).length, 0, "aucun mur dans les jardinières");
  assert.equal(openings.length, 0, "aucune « baie » de 6 m entre deux bacs");
  assert.equal(walls.length, 4, "la maison garde ses quatre murs coupés");
  assert.ok(walls.every((wall) => !wall.low), "des murs de pleine hauteur");
  assert.ok(seenInk.length >= 16, "les bacs restent des éléments vus, jamais jetés");
});

test("un mur poché en trait fin RACCORDÉ à la maison est un muret ; le même, sans traits fins, reste un mur coupé", () => {
  const home = house();
  // Un muret de cour part du pignon est (x = 10,1) vers l'est : traits fins, aplat de mur.
  const low = { lines: [line("Murs", 0.13, 10.1, 3.9, 16, 3.9), line("Murs", 0.13, 10.1, 4.1, 16, 4.1), line("Murs", 0.13, 16, 3.9, 16, 4.1)], fills: [poche("Murs", 10.1, 4, 16, 4)] };
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: [...home.lines, ...low.lines], fills: [...home.fills, ...low.fills] });
  const read = extractCadWalls(document, layerFilterOf(document));
  const court = read.walls.find((wall) => Math.abs(lengthOf(wall) - 5.9) < 0.1);
  assert.ok(court, "le muret de cour est un ouvrage du bâtiment");
  assert.equal(court.low, true, "tracé en trait fin : il passe sous le plan de coupe");
  assert.equal(read.walls.filter((wall) => !wall.low).length, 4);
  // Sans aucun trait (mur dessiné par son seul aplat), rien ne dit qu'il est vu : mur coupé, comme avant.
  const bare = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: home.lines, fills: [...home.fills, poche("Murs", 10.1, 4, 16, 4)] });
  const plain = extractCadWalls(bare, layerFilterOf(bare)).walls.find((wall) => Math.abs(lengthOf(wall) - 5.9) < 0.1);
  assert.ok(plain && !plain.low);
});

test("une bande mince hors calque de murs n'est une paroi que si elle rejoint un mur lu", () => {
  const home = house();
  const strip = (id: string, x1: number, y1: number, x2: number, y2: number) => ({ ...poche("Couleurs", x1, y1, x2, y2, 0.1), id });
  const document = createCanonicalDocument({
    sourceFormat: "dwg", producedBy: "test", units: "m", lines: home.lines,
    fills: [...home.fills, strip("cloison", 0.1, 4, 6, 4), strip("retour", 6, 4, 6, 7.9), strip("platelage", 30, 30, 36, 30)],
  });
  const { walls } = extractCadWalls(document, layerFilterOf(document));
  assert.ok(walls.some((wall) => Math.abs(lengthOf(wall) - 5.9) < 0.1 && Math.abs(wall.start.y - 4) < 0.01), "la cloison appuyée sur le mur est une paroi");
  assert.ok(walls.some((wall) => Math.abs(wall.start.x - 6) < 0.01 && Math.abs(lengthOf(wall) - 3.9) < 0.1), "son retour, rattaché par elle, aussi");
  assert.ok(!walls.some((wall) => wall.start.x > 20), "le platelage isolé au fond du jardin n'est pas un mur");
});

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 0.9 });
const planWith = (walls: Wall[], pool: Coordinate[]): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m", levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5 }], walls, rooms: [], doors: [], windows: [],
  openings: [{ id: "o1", type: "opening", hostWallId: "passerelle", position: { x: 22, y: 10 }, positionStatus: "known", width: 1, confidence: 0.5 }],
  stairs: [], detectedElements: [],
  site: { documentId: "d", documentName: "d", page: 1, metresPerPoint: 1, scaleMatches: 0, nominalMetresPerPoint: null, nominalDeviation: null, registration: { offset: { x: 0, y: 0 }, matchRatio: 1, margin: 1, drawn: { width: 0, height: 0 }, built: { width: 0, height: 0 } }, datumOffset: 0, pools: [{ id: "p", polygon: pool, length: 20, width: 6, depth: null, depthStatus: "undocumented", depthMarks: [], waterElevationZ: 0, label: "Bassin", confidence: 0.8 }], surfaces: [], landscape: [], pergolas: [], refused: [] },
} as unknown as ProjectPlan);

test("rien n'est extrudé dans l'eau : la passerelle que le contour du bassin contourne n'est pas un mur, le mur qui longe le bassin en reste un", () => {
  // Un bassin de 20 × 6 m, échancré autour d'une passerelle de 1 m de large qui y entre depuis la berge.
  const pool: Coordinate[] = [{ x: 20, y: 7 }, { x: 40, y: 7 }, { x: 40, y: 13 }, { x: 20, y: 13 }, { x: 20, y: 10.5 }, { x: 27, y: 10.5 }, { x: 27, y: 9.5 }, { x: 20, y: 9.5 }];
  const warnings: string[] = [];
  const cleaned = withoutWallsInWater(planWith([wall("passerelle", 18, 10, 26.8, 10), wall("façade", 15, 6.8, 45, 6.8), wall("pignon", 19.8, 0, 19.8, 6.8)], pool), warnings);
  assert.deepEqual(cleaned.walls.map((entry) => entry.id), ["façade", "pignon"]);
  assert.equal(cleaned.openings.length, 0, "ses baies partent avec lui");
  assert.ok(cleaned.detectedElements.some((element) => /bassin/i.test(element.name)), "gardé comme élément vu, à interpréter");
  assert.match(warnings.join(" "), /dans l'eau/);
  // Sans bassin, rien n'est touché.
  const dry = planWith([wall("passerelle", 18, 10, 26.8, 10)], pool);
  assert.equal(withoutWallsInWater({ ...dry, site: { ...dry.site!, pools: [] } }).walls.length, 1);
});

test("« Alg 00 / H 3,20 / L 6,00 » écrit près d'une baie lui donne son allège et sa hauteur ; une baie sans repère garde ses valeurs d'aperçu", () => {
  const at = (text: string, x: number, y: number) => ({ text, position: { x, y } });
  const labels = [at("Alg 00", 5, 1), at("H 3,20", 5, 1.3), at("L 6,00", 5, 1.6), at("Alg 110", 14, 1), at("H 2,50", 14, 1.3), at("L 1,00", 14, 1.6), at("Alg 60", 30, 30), at("CHAMBRE 1", 6, 4)];
  assert.deepEqual(writtenJoineryMarks(labels).map((mark) => [mark.sill, mark.height, mark.width]), [[0, 3.2, 6], [1.1, 2.5, 1]], "un entier est en centimètres, un décimal en mètres ; une allège sans hauteur n'est pas un repère");
  const base = planWith([wall("façade", 0, 0, 20, 0)], box(100, 100, 5, 5));
  const bay = (id: string, type: "window" | "opening", x: number, width: number) => ({ id, type, hostWallId: "façade", position: { x, y: 0 }, positionStatus: "known" as const, positionOnWall: x / 20, width, confidence: 0.8, reconstructionNote: "interruption ; hauteur et allège absentes du plan horizontal" });
  const plan: ProjectPlan = { ...base, windows: [bay("haute", "window", 14, 1)], openings: [bay("baie", "opening", 5, 6), bay("sans-repère", "opening", 18.5, 1.2)], doors: [], sourceDrawings: [{ levelId: "level-0", paths: [], labels: labels.map((label) => ({ ...label, height: 0.15 })), unitStatus: "declared", metresPerSourceUnit: 1, unitLabel: "m" }] } as ProjectPlan;
  const warnings: string[] = [];
  const read = withWrittenJoinery(plan, warnings);
  const big = read.windows.find((opening) => opening.id === "baie");
  assert.ok(big, "une baie au type inconnu qui porte un repère de menuiserie est une menuiserie");
  assert.deepEqual([big.elevationZ, big.height, big.heightStatus], [0, 3.2, "known"], "baie toute hauteur, pas une fenêtre de 1,20 m à 90 cm du sol");
  assert.match(big.reconstructionNote ?? "", /écrites sur le plan/);
  const high = read.windows.find((opening) => opening.id === "haute")!;
  assert.deepEqual([high.elevationZ, high.height], [1.1, 2.5]);
  assert.deepEqual(read.openings.map((opening) => [opening.id, opening.height]), [["sans-repère", undefined]], "rien n'est inventé là où rien n'est écrit");
  assert.match(warnings.join(" "), /2 baie\(s\) cotée\(s\)/);
});

test("un mur vitré est vitré sur toute sa hauteur ; une baie cotée ou percée dans la maçonnerie n'est pas touchée", () => {
  const base = planWith([{ ...wall("vitrage", 0, 0, 6, 0), height: 4.2, reconstructionNote: "mur vitré : menuiserie dessinée sans maçonnerie" }, { ...wall("maçonnerie", 0, 5, 6, 5), height: 4.2 }], box(100, 100, 5, 5));
  const bay = (id: string, hostWallId: string, extra: object = {}) => ({ id, type: "window" as const, hostWallId, position: { x: 3, y: 0 }, positionStatus: "known" as const, positionOnWall: 0.5, width: 5.8, confidence: 0.8, ...extra });
  const read = withFullHeightGlazing({ ...base, windows: [bay("façade", "vitrage"), bay("cotée", "vitrage", { elevationZ: 1.1, height: 1.5, heightStatus: "known" }), bay("fenêtre", "maçonnerie")] } as ProjectPlan);
  assert.deepEqual(read.windows.map((opening) => [opening.id, opening.elevationZ, opening.height, opening.heightStatus]), [["façade", 0, 4, "preview-default"], ["cotée", 1.1, 1.5, "known"], ["fenêtre", undefined, undefined, undefined]]);
});

/** Un quart de cercle en polyligne de 13 points, de (cx + r, cy) à (cx, cy + r), ou son miroir. */
const swing = (id: string, cx: number, cy: number, radius: number, mirror = false) => ({ id, layer: "Portes", closed: false, points: Array.from({ length: 13 }, (_, index) => { const angle = (index * Math.PI) / 24; return { x: cx + (mirror ? -1 : 1) * radius * Math.cos(angle), y: cy + radius * Math.sin(angle) }; }) });

test("un vantail dessiné avec son épaisseur est un vantail : par ses deux faces, ou en rectangle plus court que le rayon", () => {
  // Deux faces à 5 cm de part et d'autre du rayon (vantail de 10 cm), ouvert à 90°.
  const thick = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", polylines: [swing("arc", 0, 0, 1)], lines: [line("Portes", 0.13, -0.05, 0, -0.05, 1), line("Portes", 0.13, 0.05, 0, 0.05, 1), line("Portes", 0.13, -0.05, 1, 0.05, 1)] });
  const [byFaces, ...extra] = cadDoorSymbols(thick, 1);
  assert.equal(extra.length, 0);
  assert.deepEqual([byFaces.hinge.x, byFaces.hinge.y].map((value) => Math.round(value * 100) / 100), [0, 0]);
  assert.ok(Math.abs(byFaces.closed.x - 1) < 1e-6 && Math.abs(byFaces.closed.y) < 1e-6, "fermé sur l'autre bout de l'arc");
  // Un rectangle fermé de 84 cm sur un rayon de 94 : il démarre après la paumelle, s'arrête avant le bout.
  const short = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", polylines: [swing("arc", 0, 0, 0.944), { id: "vantail", layer: "Portes", closed: true, points: [{ x: 0, y: 0.05 }, { x: 0, y: 0.894 }, { x: 0.02, y: 0.894 }, { x: 0.02, y: 0.05 }] }] });
  assert.equal(cadDoorSymbols(short, 1).length, 1);
  // Un trait qui ne longe pas le rayon — une marche, un seuil en biais — n'est pas un vantail.
  const stray = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", polylines: [swing("arc", 0, 0, 1)], lines: [line("Portes", 0.13, 0.3, 0, 0.3, 1), line("Portes", 0.13, 0, 0.2, 0.6, 0.9)] });
  assert.equal(cadDoorSymbols(stray, 1).length, 0);
});

test("deux vantaux sur un même pivot font une seule porte, d'un jambage à l'autre", () => {
  // Une entrée de 2,92 m dans une façade : pivot à x = 5, grand vantail de 1,92 m vers l'est, petit de 1,00 m vers l'ouest.
  const walls = [...wallStrokes(0.3, 0, 0, 4, 0), ...wallStrokes(0.3, 6.92, 0, 12, 0)];
  const leaf = (x: number, y: number) => [line("Portes", 0.13, x - 0.03, 0, x - 0.03, y), line("Portes", 0.13, x + 0.03, 0, x + 0.03, y)];
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: [...walls, ...leaf(5, 1.92), ...leaf(5, 1)], polylines: [swing("grand", 5, 0, 1.92), swing("petit", 5, 0, 1, true)] });
  assert.equal(cadDoorSymbols(document, 1).length, 2, "deux vantaux reconnus, charnières sur le même pivot");
  const { openings, walls: read } = extractCadWalls(document, layerFilterOf(document));
  const doors = openings.filter((opening) => opening.kind === "door");
  assert.equal(doors.length, 1, "une seule porte");
  assert.ok(Math.abs(doors[0].width - 2.92) < 0.05, `baie de ${doors[0].width.toFixed(2)} m pour 2,92 m entre jambages`);
  assert.ok(Math.abs(doors[0].position.x - 5.46) < 0.05, "centrée entre les deux jambages");
  assert.equal(read.length, 1, "le mur est continu, percé de sa porte");
});

test("une porte au bout d'un dégagement, sans mur dans son axe, porte son propre support et ferme la pièce", () => {
  // Deux murs parallèles à 90 cm l'un de l'autre ; la porte ferme le passage, de l'un à l'autre.
  const walls = [...wallStrokes(0.3, 0, 0, 10, 0), ...wallStrokes(0.3, 0, 1.1, 10, 1.1)];
  const leaf = [line("Portes", 0.13, 5, 0.12, 5.9, 0.12), line("Portes", 0.13, 5, 0.16, 5.9, 0.16)];
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "m", lines: [...walls, ...leaf], polylines: [swing("arc", 5, 0.1, 0.9)] });
  const { walls: read, openings, unresolvedSymbols } = extractCadWalls(document, layerFilterOf(document));
  assert.equal(unresolvedSymbols.length, 0, "la porte n'est plus un symbole sans rattachement");
  const doors = openings.filter((opening) => opening.kind === "door");
  assert.equal(doors.length, 1);
  const support = read.find((entry) => entry.id === doors[0].hostWallId)!;
  assert.ok(Math.abs(support.start.x - 5) < 0.01 && Math.abs(support.end.x - 5) < 0.01, "son support est dans son axe, d'un mur à l'autre");
  assert.ok(Math.abs(lengthOf(support) - 0.9) < 0.01 && doors[0].width <= lengthOf(support), "il tient exactement entre les deux murs");
  assert.match(doors[0].evidence, /entre deux jambages/);
  assert.equal(read.filter((entry) => lengthOf(entry) > 9).length, 2, "les deux murs du dégagement restent entiers");
});

// --- 3. LES TOITS -----------------------------------------------------------------------------------

/** Une flèche de pente : un fût et, à sa pointe, une barbe refermée sur lui. */
const arrow = (x1: number, y1: number, x2: number, y2: number) => {
  const length = Math.hypot(x2 - x1, y2 - y1), ux = (x1 - x2) / length, uy = (y1 - y2) / length;
  const barb = { x: x2 + ux * 1.3 - uy * 0.25, y: y2 + uy * 1.3 + ux * 0.25 };
  const foot = { x: x2 + ux * 1.25, y: y2 + uy * 1.25 };
  return [seg(x1, y1, x2, y2), seg(x2, y2, barb.x, barb.y), seg(barb.x, barb.y, foot.x, foot.y)];
};
const hipRoof = (x: number, y: number) => [...rect(x, y, 10, 6), seg(x, y, x + 3, y + 3), seg(x, y + 6, x + 3, y + 3), seg(x + 10, y, x + 7, y + 3), seg(x + 10, y + 6, x + 7, y + 3), seg(x + 3, y + 3, x + 7, y + 3)];

test("des flèches de pente en diagonale ne font pas d'une toiture-terrasse un toit de tuiles", () => {
  // Deux flèches de 10 m partent du milieu du toit vers ses angles bas : 20 m d'« obliques intérieurs ».
  const ink = [...rect(0, 0, 16, 10), ...arrow(7.8, 1, 0.6, 9.2), ...arrow(8.2, 1, 15.4, 9.2)];
  assert.equal(slopeArrowInk(ink).size, 6, "fûts, barbes et petits traits de fermeture");
  const [roof, ...others] = cadRoofCandidates({ seenInk: ink, labels: [], labelledPolygons: [] });
  assert.equal(others.length, 0);
  assert.equal(roof.kind, "flat");
  assert.equal(roof.pitchStatus, "flat");
  assert.match(roof.reason, /flèches de pente/);
  // Un vrai toit à pans garde ses arêtiers : ils finissent sur les angles, entre deux égouts longs.
  assert.equal(slopeArrowInk(hipRoof(0, 0)).size, 0);
  assert.equal(cadRoofCandidates({ seenInk: hipRoof(0, 0), labels: [], labelledPolygons: [] })[0].kind, "pitched");
});

test("un toit à pans se dessine par ses pans : des obliques qui ne séparent rien laissent le toit plat", () => {
  // Deux longs traits obliques flottants, sans pointe : repères ou calepinage, pas des arêtiers.
  const roof = cadRoofCandidates({ seenInk: [...rect(0, 0, 16, 10), seg(3, 2, 7, 6), seg(9, 2, 13, 6)], labels: [], labelledPolygons: [] })[0];
  assert.equal(roof.kind, "flat");
});

test("« VIDE SUR PATIO » reste à ciel ouvert : ni toit ni terrasse, et le toit qui l'entoure est percé", () => {
  // Un toit de 20 × 12 m ; au milieu, le rectangle d'un patio bordé de son acrotère (double trait).
  const ink = [...rect(0, 0, 20, 12), ...rect(7, 4, 6, 4), ...rect(6.8, 3.8, 6.4, 4.4)];
  const roofs = cadRoofCandidates({ seenInk: ink, labels: [{ text: "VIDE /PATIO", position: { x: 10, y: 6 } }, { text: "TERRASSE NON ACCESSIBLE", position: { x: 3, y: 2 } }], labelledPolygons: [] });
  const open = roofs.find((roof) => roof.open);
  assert.ok(open, "le vide est dit, jamais supprimé en silence");
  assert.equal(open.status, "refused");
  assert.equal(open.label, "VIDE /PATIO");
  assert.ok(Math.abs(open.areaM2 - 24) < 3, `vide de ${open.areaM2} m² pour 24 dessinés`);
  const flat = roofs.find((roof) => roof.status === "kept");
  assert.ok(flat && flat.kind === "flat" && flat.label === "TERRASSE NON ACCESSIBLE");
  assert.ok(flat.areaM2 < 20 * 12 - 20, `le toit (${flat.areaM2} m²) ne recouvre pas le patio`);
  assert.equal(flat.holes?.length, 1, "percé par le patio");
  // Posé : le vide garde le niveau qu'il laisse ouvert, pour que rien ne vienne le couvrir.
  const levels = [{ id: "rdc", elevationZ: 0, wallTopZ: 3, walls: rect(0, 0, 20, 12).map((side) => ({ start: side.a, end: side.b })), rooms: [] as Coordinate[][] }, { id: "etage", elevationZ: 3.25, walls: [], rooms: [] as Coordinate[][] }];
  const placed = placeCadRoofs(roofs.map((roof) => ({ ...roof, drawnOnLevelId: "etage" })), levels);
  assert.equal(placed.find((roof) => roof.open)?.levelId, "rdc");
  assert.equal(placed.find((roof) => roof.status === "kept")?.elevationZ, 3, "posé sur le haut des murs couverts, pas vingt centimètres plus haut");
});

test("le toit du rez-de-chaussée bute contre les murs de l'étage : ils le ferment, et la pièce d'étage n'est pas un toit", () => {
  // Le toit vu : un U de traits fins ouvert vers l'étage. L'étage : une pièce de 8 × 8 m en murs coupés.
  const seen = [seg(8, 0, 20, 0), seg(20, 0, 20, 8), seg(20, 8, 8, 8)];
  const cut = rect(0, 0, 8, 8);
  const without = cadRoofCandidates({ seenInk: seen, labels: [], labelledPolygons: [] });
  assert.equal(without.length, 0, "sans les murs de l'étage, l'emprise reste ouverte");
  const roofs = cadRoofCandidates({ seenInk: seen, cutInk: cut, labels: [], labelledPolygons: [] });
  assert.equal(roofs.length, 1, "un seul toit : la pièce de l'étage, fermée par ses propres murs, n'en est pas un");
  assert.ok(Math.abs(roofs[0].areaM2 - 96) < 6, `toit de ${roofs[0].areaM2} m² pour 12 × 8 dessinés`);
  assert.ok(roofs[0].outline.every((point) => point.x > 7.5), "entièrement hors de la pièce d'étage");
});

test("une terrasse nommée dans un polygone fermé est découpée dans le toit qui l'entoure, et sa cote « +3.45 Brut » pose sa dalle", () => {
  const terrace = { label: "TERRASSE ACCESSIBLE", polygon: box(12, 0, 8, 10), areaM2: 80, layer: "Arbre-2", sourceId: "t" };
  const roofs = cadRoofCandidates({
    seenInk: rect(0, 0, 20, 10),
    labels: [{ text: "TERRASSE ACCESSIBLE", position: { x: 16, y: 5 } }, { text: "+3.45 Brut", position: { x: 16, y: 6 } }, { text: "TERRASSE NON ACCESSIBLE", position: { x: 5, y: 5 } }, { text: "+4.50 Brut", position: { x: 5, y: 6 } }],
    labelledPolygons: [terrace],
  });
  assert.deepEqual(roofs.map((roof) => `${roof.kind}:${roof.label}:${roof.levelMark}`).sort(), ["flat:TERRASSE NON ACCESSIBLE:4.5", "terrace:TERRASSE ACCESSIBLE:3.45"]);
  const flat = roofs.find((roof) => roof.kind === "flat")!;
  assert.ok(Math.abs(flat.areaM2 - 120) < 6, `le toit plat (${flat.areaM2} m²) s'arrête au bord de la terrasse`);
  assert.ok(overlapShare(flat.outline, terrace.polygon) < 0.05 && overlapShare(terrace.polygon, flat.outline) < 0.05, "deux dalles ne se superposent jamais");
  const levels = [{ id: "rdc", elevationZ: 0, wallTopZ: 4.2, walls: rect(0, 0, 20, 10).map((side) => ({ start: side.a, end: side.b })), rooms: [] as Coordinate[][] }, { id: "etage", elevationZ: 4.45, walls: [], rooms: [] as Coordinate[][] }];
  const placed = placeCadRoofs(roofs.map((roof) => ({ ...roof, drawnOnLevelId: "etage" })), levels);
  assert.deepEqual(placed.map((roof) => roof.status), ["kept", "kept"], "emboîtés, ils ne sont pas un doublon l'un de l'autre");
  assert.equal(placed.find((roof) => roof.kind === "terrace")?.elevationZ, 3.2, "dessus de dalle à +3,45 : les murs qui la dépassent sont ses acrotères");
  assert.equal(placed.find((roof) => roof.kind === "flat")?.elevationZ, 4.25);
});

test("un jardin dessiné sur le plan d'étage est une toiture plantée ; un vrai doublon reste refusé", () => {
  const [garden] = cadRoofCandidates({ seenInk: rect(0, 0, 12, 8), labels: [{ text: "JARDIN", position: { x: 6, y: 4 } }], labelledPolygons: [] });
  assert.equal(garden.kind, "terrace");
  assert.match(garden.reason, /toiture plantée/);
  const levels = [{ id: "rdc", elevationZ: 0, walls: rect(0, 0, 12, 8).map((side) => ({ start: side.a, end: side.b })), rooms: [] as Coordinate[][] }, { id: "etage", elevationZ: 2.75, walls: [], rooms: [] as Coordinate[][] }];
  const placed = placeCadRoofs([{ ...garden, drawnOnLevelId: "etage" }, { ...garden, id: "copie", drawnOnLevelId: "etage" }], levels);
  assert.deepEqual(placed.map((roof) => roof.status), ["kept", "refused"]);
  assert.match(placed[1].reason, /Doublon/);
});

// --- 4. LE SITE -------------------------------------------------------------------------------------

test("les palmiers dessinés sont plantés là où leurs blocs sont insérés, avec leur bac — un arbre quelconque n'est pas rendu en palmier", () => {
  const document = createCanonicalDocument({ sourceFormat: "dwg", producedBy: "test", units: "mm" });
  let counter = 0;
  const closed = (layer: string, x: number, y: number, w: number, h: number) => document.polylines.push({ id: `p${counter += 1}`, layer, closed: true, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] });
  const insert = (name: string, x: number, y: number, radius: number) => {
    document.blocks.push({ id: `b${counter += 1}`, name, layer: "Agencement", position: { x, y }, rotation: 0, scale: { x: 1, y: 1 } });
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) document.lines.push({ id: `l${counter += 1}`, layer: "Agencement", block: name, start: { x, y }, end: { x: x + dx * radius, y: y + dy * radius } });
  };
  closed("Arbre-2", 0, 0, 12000, 30000);                       // la piscine
  document.texts.push({ id: "t", layer: "TXT", position: { x: 6000, y: 15000 }, value: "PISCINE", height: 300 });
  closed("Arbre-2", 4000, 4000, 3600, 3600);                   // un îlot planté dans la piscine
  insert("Modèle palmier 19_2", 5800, 5800, 1500);             // son palmier
  insert("Modèle palmier 19_2", 5800, 5800, 1500);             // le même, posé deux fois
  insert("Palm Tree 02", 40000, 10000, 3000);                  // un palmier de pleine terre, sans bac
  insert("Tree Plan 23", 50000, 10000, 4000);                  // un arbre quelconque
  const read = readCadSite({ document, toPlan: (point) => ({ x: point.x / 1000, y: point.y / 1000 }), source: { filename: "villa.dwg" } });
  const trees = read.site!.landscape.filter((zone) => zone.kind === "tree");
  assert.deepEqual(trees.map((zone) => [zone.position.x, zone.position.y, zone.spread]), [[5.8, 5.8, 3], [40, 10, 6]], "un sujet par insertion, à l'envergure de son symbole");
  const planters = read.site!.landscape.filter((zone) => zone.kind === "planting");
  assert.equal(planters.length, 1, "le plus petit contour fermé autour du sujet — jamais la piscine entière");
  assert.deepEqual(planters[0].polygon[0], { x: 4, y: 4 });
  assert.equal(read.site!.pools.length, 1);
});

// --- 5. L'EMPILEMENT DES NIVEAUX ---------------------------------------------------------------------

test("le trait de coupe « A–A », commun aux deux plans, fixe l'axe que trop peu de murs communs laissaient au hasard", () => {
  const labelled = (labels: Array<[string, number, number]>) => ({ plan: { unit: "m", sourceDrawings: [{ levelId: "l", paths: [], labels: labels.map(([text, x, y]) => ({ text, position: { x, y }, height: 0.5 })), unitStatus: "declared", metresPerSourceUnit: 1, unitLabel: "m" }] } as unknown as ProjectPlan });
  assert.deepEqual(sectionLinesOf(labelled([["A", 10, 0], ["\\A1;{\\fArial;A}", 10.1, 30], ["E", 0, 5], ["E'", 20, 5.1], ["B", 3, 3], ["C", 0, 0], ["C", 9, 9], ["SALON", 4, 4]])),
    [{ letter: "A", axis: "x", at: 10.05 }, { letter: "E", axis: "y", at: 5.05 }], "deux repères alignés : un trait ; un repère seul ou deux repères en biais : rien");
  // Un grand rez-de-chaussée de 40 × 20 m ; un étage de 8 × 6 m posé dessus, sans aucun mur commun.
  const ring = (x: number, y: number, w: number, h: number) => [wall("s", x, y, x + w, y), wall("e", x + w, y, x + w, y + h), wall("n", x + w, y + h, x, y + h), wall("w", x, y + h, x, y)];
  const ground = ring(0, 0, 40, 20), upper = ring(100, 50, 8, 6);
  const blind = registerLevel(ground, upper);
  assert.equal(blind.method, "bounds", "sans preuve, les centres d'emprise — annoncés comme tels");
  assert.deepEqual(blind.offset, { x: -84, y: -43 });
  // Le trait de coupe passe à x = 34 au rez-de-chaussée et à x = 104 sur le plan d'étage ; un
  // escalier commun donne y. L'étage tombe à sa place, 14 m plus à l'est que le centre.
  const anchored = registerLevel(ground, upper, { y: -44 }, { x: 34 - 104 });
  assert.equal(anchored.method, "markers");
  assert.deepEqual(anchored.offset, { x: -70, y: -44 });
  assert.match(anchored.reason ?? "", /trait de coupe/);
  // Sans rien pour l'autre axe, il reste sur les centres d'emprise, et c'est dit.
  const half = registerLevel(ground, upper, {}, { x: -70 });
  assert.deepEqual(half.offset, { x: -70, y: -43 });
  assert.match(half.reason ?? "", /centres d'emprise/);
});

// --- 6. LE CADRAGE ----------------------------------------------------------------------------------

test("le cadrage serre ce que le projet contient, au format de la vue — plus la sphère qui l'englobe", () => {
  // Une villa basse de 60 × 12 m et, au bout du jardin, une piscine : un L qui laisse deux coins vides.
  const walls = [wall("a", 0, 0, 60, 0), wall("b", 60, 0, 60, 12), wall("c", 60, 12, 0, 12), wall("d", 0, 12, 0, 0)];
  const levels = [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 3, unit: "m" as const }];
  const site = { minX: 0, maxX: 60, minZ: 0, maxZ: 60, top: 0, points: [{ x: 25, z: 30 }, { x: 35, z: 30 }, { x: 35, z: 60 }, { x: 25, z: 60 }] };
  const distance = (framing: NonNullable<ReturnType<typeof planFraming>>) => Math.hypot(framing.position.x - framing.target.x, framing.position.y - framing.target.y, framing.position.z - framing.target.z);
  const sphere = planFraming(walls, levels, "m", 45, undefined, site)!;
  const wide = planFraming(walls, levels, "m", 45, undefined, site, 1.7)!;
  const tall = planFraming(walls, levels, "m", 45, undefined, site, 0.6)!;
  assert.ok(distance(wide) < distance(sphere) * 0.8, `vue large : ${distance(wide).toFixed(0)} m contre ${distance(sphere).toFixed(0)} m`);
  assert.ok(distance(tall) > distance(wide), "une vue étroite recule davantage");
  assert.ok(distance(tall) > distance(sphere), "un téléphone tenu droit recule au-delà de la sphère : sinon le projet est coupé des deux côtés");
  assert.ok(distance(wide) > wide.radius, "la caméra reste hors du projet");
  assert.deepEqual(wide.target, sphere.target, "la cible ne bouge pas");
  // Chaque point du projet tient dans le champ : aucun coin du bâtiment ni de la piscine n'est coupé.
  const [dx, dy, dz] = [wide.position.x - wide.target.x, wide.position.y - wide.target.y, wide.position.z - wide.target.z].map((value) => value / distance(wide));
  const horizontal = Math.hypot(dx, dz), right = { x: dz / horizontal, z: -dx / horizontal };
  const tan = Math.tan((45 * Math.PI) / 360);
  for (const point of [{ x: 0, y: 0, z: 0 }, { x: 60, y: 3, z: 0 }, { x: 60, y: 0, z: 12 }, { x: 0, y: 3, z: 12 }, { x: 35, y: 0, z: 60 }, { x: 25, y: 0, z: 60 }]) {
    const v = { x: point.x - wide.position.x, y: point.y - wide.position.y, z: point.z - wide.position.z };
    const depth = -(v.x * dx + v.y * dy + v.z * dz);
    const across = Math.abs(v.x * right.x + v.z * right.z);
    assert.ok(depth > 0 && across <= depth * tan * 1.7 + 1e-6, `(${point.x}, ${point.z}) hors champ`);
  }
});

test("une vue prédéfinie avance jusqu'à serrer son sujet, au format de la vue, sans jamais reculer", () => {
  // La même villa longue et basse : 60 × 12 m, et sa piscine au bout du jardin.
  const walls = [wall("a", 0, 0, 60, 0), wall("b", 60, 0, 60, 12), wall("c", 60, 12, 0, 12), wall("d", 0, 12, 0, 0)];
  const levels = [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 3, unit: "m" as const }];
  const site = { minX: 0, maxX: 60, minZ: 0, maxZ: 60, top: 0, points: [{ x: 25, z: 30 }, { x: 35, z: 30 }, { x: 35, z: 60 }, { x: 25, z: 60 }] };
  const framing = planFraming(walls, levels, "m", 45, undefined, site)!;
  const scene = framingPoints(walls, levels, "m", site), building = framingPoints(walls, levels, "m");
  assert.equal(building.length, 16, "chaque extrémité de mur, au pied et en tête");
  assert.equal(scene.length, 20, "plus les points du site, au sol");
  const distance = (preset: { position: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } }) => Math.hypot(preset.position.x - preset.target.x, preset.position.y - preset.target.y, preset.position.z - preset.target.z);
  for (const [id, points] of [["top", scene], ["axonometric", scene], ["facade-front", building]] as const) {
    const preset = resolveCameraPreset(findCameraPresetTemplate(id)!, framing, 45);
    const fitted = fitCameraPreset(preset, points, 1.7);
    assert.ok(distance(fitted) < distance(preset) * 0.9, `${id} : ${distance(fitted).toFixed(0)} m contre ${distance(preset).toFixed(0)} m`);
    assert.deepEqual(fitted.target, preset.target);
    assert.equal(fitted.fov, preset.fov);
    // Même direction de visée : la caméra a seulement avancé.
    const scale = distance(fitted) / distance(preset);
    assert.ok(Math.abs((fitted.position.y - fitted.target.y) - (preset.position.y - preset.target.y) * scale) < 1e-6);
    // Et chaque point du sujet tient encore dans le champ.
    const d = distance(fitted), [ux, uy, uz] = [fitted.position.x - fitted.target.x, fitted.position.y - fitted.target.y, fitted.position.z - fitted.target.z].map((value) => value / d);
    const horizontal = Math.hypot(ux, uz), right = horizontal > 1e-9 ? { x: uz / horizontal, z: -ux / horizontal } : { x: 1, z: 0 };
    const tan = Math.tan((fitted.fov * Math.PI) / 360);
    for (const point of points) {
      const v = { x: point.x - fitted.position.x, y: point.y - fitted.position.y, z: point.z - fitted.position.z };
      const depth = -(v.x * ux + v.y * uy + v.z * uz);
      assert.ok(depth > 0 && Math.abs(v.x * right.x + v.z * right.z) <= depth * tan * 1.7 + 1e-6, `${id} : (${point.x}, ${point.z}) hors champ`);
    }
  }
  // Dans un cadre étroit, une vue d'ensemble RECULE pour tenir son sujet ; une vue rapprochée, jamais.
  const facade = resolveCameraPreset(findCameraPresetTemplate("facade-front")!, framing, 45);
  assert.equal(isOverviewTemplate(findCameraPresetTemplate("facade-front")!), true);
  assert.equal(isOverviewTemplate(findCameraPresetTemplate("close")!), false);
  assert.equal(isOverviewTemplate(findCameraPresetTemplate("interior-eye")!), false);
  assert.ok(distance(fitCameraPreset(facade, building, 0.46, true)) > distance(facade), "téléphone tenu droit : la façade tient en entier");
  assert.equal(distance(fitCameraPreset(facade, building, 0.46)), distance(facade), "sans y être invitée, la caméra ne recule pas");
  // Une vue déjà plus proche que son sujet — volontairement serrée — n'est pas reculée.
  const close = resolveCameraPreset(findCameraPresetTemplate("close")!, framing, 45);
  const kept = fitCameraPreset({ ...close, position: { x: close.target.x + 1, y: close.target.y + 1, z: close.target.z + 1 } }, building, 1.7);
  assert.deepEqual(kept.position, { x: close.target.x + 1, y: close.target.y + 1, z: close.target.z + 1 });
});
