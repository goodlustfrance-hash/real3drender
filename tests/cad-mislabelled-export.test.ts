// Un export DWG réel qui « n'a pas pu être lu » : quatre défauts indépendants, un test chacun.
//
// Le fichier d'origine (un restaurant exporté d'ArchiCAD, neuf plans sur une planche) n'est pas
// dans le dépôt : c'est un document client. Chaque défaut est reproduit ici sur une donnée
// synthétique minimale. Aucun réseau, aucun moteur externe, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { repairDxfPairs } from "../src/lib/cad/dxf-repair.ts";
import { readDxfDocument } from "../src/lib/cad/adapters/dxf-native.ts";
import { classifyLayerName, layerFilterFor } from "../src/lib/cad/cad-layers.ts";
import { plainCadText, roleFromTitle } from "../src/lib/cad/cad-views.ts";
import { contradictedCadUnit, createCanonicalDocument } from "../src/lib/cad/canonical-cad.ts";

const pairs = (...rows: Array<[number | string, string]>) => rows.map(([code, value]) => `${String(code).padStart(3)}\n${value}`).join("\n");

/** Un DXF minimal : deux murs, et un texte entre les deux. */
const dxf = (label: string) => `${pairs(
  [0, "SECTION"], [2, "ENTITIES"],
  [0, "LINE"], [8, "A-Murs"], [10, "0"], [20, "0"], [11, "500"], [21, "0"],
  [0, "TEXT"], [8, "Textes"], [10, "10"], [20, "10"], [40, "20"], [1, label],
  [0, "LINE"], [8, "A-Murs"], [10, "500"], [20, "0"], [11, "500"], [21, "400"],
  [0, "ENDSEC"], [0, "EOF"],
)}\n`;

test("un DXF sain est renvoyé strictement inchangé", () => {
  const text = dxf("Cuisine");
  const repair = repairDxfPairs(text);
  assert.equal(repair.repairedLines, 0);
  assert.equal(repair.text, text);
});

test("un retour à la ligne dans un texte ne décale plus les paires suivantes", () => {
  const broken = dxf("Acces Discotheque ^JNiv. - 1e  \net cuisine ");
  const repair = repairDxfPairs(broken);
  assert.equal(repair.repairedLines, 1);
  assert.match(repair.text, /Acces Discotheque \^JNiv\. - 1e\s+et cuisine/);
  // Les deux murs sont lus, y compris celui qui SUIT le texte cassé.
  const document = readDxfDocument(broken, "plan.dxf");
  assert.equal(document.lines.length, 2);
  assert.deepEqual(document.lines[1].end, { x: 500, y: 400 });
  assert.ok(document.warnings.some((warning) => /retour à la ligne/.test(warning)));
});

test("les fins de ligne Windows restent lisibles après réparation", () => {
  const repair = repairDxfPairs(dxf("Salle\r\nprincipale").replace(/\n/g, "\r\n").replace("Salle\r\r\n", "Salle\r\n"));
  assert.equal(repair.repairedLines, 1);
  assert.equal(readDxfDocument(repair.text, "plan.dxf").lines.length, 2);
});

test("les calques standard d'ArchiCAD sont des murs", () => {
  assert.equal(classifyLayerName("New_Structural - Bearing_Pen_No__27"), "wall");
  assert.equal(classifyLayerName("Structural - Bearing"), "wall");
  assert.equal(classifyLayerName("Interior - Partition"), "wall");
  assert.equal(classifyLayerName("New_Archicad Doors_Pen_No__41"), "opening");
});

test("des calques de portes seuls ne font pas écarter les calques non reconnus", () => {
  const openingsOnly = layerFilterFor(["Portes", "Gros oeuvre", "Cotations"]);
  assert.equal(openingsOnly.prefersNamedLayers, false);
  assert.equal(openingsOnly.keeps("Gros oeuvre"), true);
  assert.equal(openingsOnly.keeps("Cotations"), false);
  // Dès qu'un calque de MURS est nommé, il reste privilégié, comme avant.
  const walls = layerFilterFor(["Portes", "Murs", "Gros oeuvre"]);
  assert.equal(walls.prefersNamedLayers, true);
  assert.equal(walls.keeps("Gros oeuvre"), false);
});

test("un titre souligné, une mezzanine et une longue note sont lus pour ce qu'ils sont", () => {
  assert.equal(plainCadText("{\\C30;\\LRDC}{\\H0.9x;\\l\\PPLAN GENERAL}"), "RDC PLAN GENERAL");
  assert.deepEqual(roleFromTitle("{\\C30;\\LRDC}{\\H0.9x;\\l\\PPLAN GENERAL}"), { role: "floor_plan", level: 0, confidence: 0.9 });
  assert.equal(roleFromTitle("RDC PLAN MEZZANINE")?.level, 1);
  assert.equal(roleFromTitle("SOUS SOL / CLUB PLAN GENERAL")?.level, -1);
  assert.equal(roleFromTitle("- CALCUL OBLIGATOIRE PAR BUREAU D'ETUDE. - PREVOIR EMPLACEMENT DES UNITES DANS LA CAVE COTE GARAGE. - COMMANDER UN COMPTEUR."), null);
});

const drawing = (units: "mm" | "cm", textHeight: number, measurement: number, count = 12) => createCanonicalDocument({
  sourceFormat: "dxf", producedBy: "test", units,
  texts: Array.from({ length: count }, (_, index) => ({ id: `t${index}`, layer: "T", position: { x: 0, y: 0 }, value: "Salle", height: textHeight })),
  dimensions: Array.from({ length: count }, (_, index) => ({ id: `d${index}`, layer: "D", measurement })),
});

test("une unité déclarée que textes ET cotes contredisent est corrigée, dans le même système", () => {
  // Déclaré en millimètres : textes de 15 unités (1,5 cm ?) et cotes de 150 unités (15 cm ?).
  assert.equal(contradictedCadUnit(drawing("mm", 15, 150)), "cm");
  // Un vrai dessin en millimètres n'est pas touché.
  assert.equal(contradictedCadUnit(drawing("mm", 250, 3200)), null);
  // Un seul indice ne suffit pas : petits textes, mais cotes plausibles.
  assert.equal(contradictedCadUnit(drawing("mm", 15, 3200)), null);
  // Trop peu de mesures : la déclaration est conservée.
  assert.equal(contradictedCadUnit(drawing("mm", 15, 150, 4)), null);
});

// --- Murs d'un export qui ne met sur son calque de murs que la maçonnerie porteuse ---------------
import { extractCadWalls } from "../src/lib/cad/cad-walls.ts";
import { layerFilterOf } from "../src/lib/cad/cad-layers.ts";

let nextLine = 0;
const rectangle = (layer: string, x0: number, y0: number, x1: number, y1: number) => [
  [x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0],
].map(([ax, ay, bx, by]) => ({ id: `l${nextLine++}`, layer, start: { x: ax, y: ay }, end: { x: bx, y: by } }));
const stroke = (layer: string, ax: number, ay: number, bx: number, by: number) => ({ id: `l${nextLine++}`, layer, start: { x: ax, y: ay }, end: { x: bx, y: by } });

test("deux poteaux alignés et éloignés restent deux poteaux, pas un mur percé", () => {
  // Deux massifs de 1,40 × 0,50 m sur le calque de murs, séparés de 6 m, rien entre eux.
  const document = createCanonicalDocument({ sourceFormat: "dxf", producedBy: "test", units: "m", lines: [...rectangle("Murs", 0, 0, 1.4, 0.5), ...rectangle("Murs", 7.4, 0, 8.8, 0.5)] });
  const { walls } = extractCadWalls(document, layerFilterOf(document));
  const along = walls.filter((wall) => Math.abs(wall.end.y - wall.start.y) < 0.01);
  assert.equal(along.length, 2);
  for (const wall of along) assert.ok(Math.abs(wall.end.x - wall.start.x) < 1.5, "aucun mur ne traverse l'intervalle entre les poteaux");
});

test("une façade en double trait hors calque de murs est reprise, un meuble ne l'est pas", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "m",
    lines: [
      // Mur porteur de 6 m × 0,30 m sur le calque de murs.
      ...rectangle("Murs", 0, 0, 0.3, 6),
      // Façade vitrée : deux traits parallèles de 8 m, à 10 cm, partant du mur — calque de dessin.
      stroke("Dessin general", 0.3, 0, 8.3, 0), stroke("Dessin general", 0.3, 0.1, 8.3, 0.1),
      // Un meuble de 1,8 m en double trait, isolé au milieu de la salle : trop court, non raccordé.
      stroke("Dessin general", 3, 3, 4.8, 3), stroke("Dessin general", 3, 3.1, 4.8, 3.1),
    ],
  });
  const { walls } = extractCadWalls(document, layerFilterOf(document));
  const glazed = walls.filter((wall) => wall.glazed);
  assert.equal(glazed.length, 1);
  assert.ok(Math.abs(Math.abs(glazed[0].end.x - glazed[0].start.x) - 8) < 0.05);
  assert.ok(Math.abs(glazed[0].start.y - 0.05) < 0.01, "la paroi est posée entre ses deux traits");
});

import { isSheetFrame } from "../src/lib/cad/cad-site.ts";

test("le cadre de planche au format papier n'est jamais pris pour la parcelle", () => {
  const rect = (w: number, h: number) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  assert.equal(isSheetFrame(rect(63, 44.55)), true);
  assert.equal(isSheetFrame([...rect(42, 29.7), { x: 0, y: 0 }]), true);
  // Un terrain rectangulaire quelconque, ou un terrain à cinq côtés, reste un terrain.
  assert.equal(isSheetFrame(rect(40, 25)), false);
  assert.equal(isSheetFrame([{ x: 0, y: 0 }, { x: 63, y: 0 }, { x: 63, y: 44.55 }, { x: 30, y: 50 }, { x: 0, y: 44.55 }]), false);
});

import { documentSetReadiness, orderedFloorDocuments, type ProjectDocument } from "../src/lib/projects/project-document.ts";

const viewDocument = (id: string, source: string, name: string, level: number, order: number): ProjectDocument => ({
  id, projectId: "p1", filename: `planche.dwg — ${name}`, mimeType: "image/vnd.dwg", byteSize: 7564351, type: "floor_plan", level,
  confirmedByUser: true, confidence: 0.9, source: "ai", order, analysisStatus: "pending", createdAt: "2026-11-25T00:00:00.000Z",
  sourceDocumentId: source, viewId: `view-${name}`, viewName: name,
} as ProjectDocument);

test("la même planche déposée deux fois ne bloque pas le dossier sur « même niveau »", () => {
  const once = [viewDocument("a1", "s1", "RDC", 0, 1), viewDocument("a2", "s1", "SOUS SOL", -1, 2)];
  const twice = [...once, viewDocument("b1", "s2", "RDC", 0, 3), viewDocument("b2", "s2", "SOUS SOL", -1, 4)];
  assert.deepEqual(orderedFloorDocuments(twice).map((entry) => entry.id), ["a2", "a1"]);
  assert.equal(documentSetReadiness(twice).ready, true);
  // Deux plans DIFFÉRENTS sur le même niveau restent un vrai conflit à trancher.
  const conflict = [...once, { ...viewDocument("c1", "s3", "RDC variante", 0, 5), byteSize: 123456 }];
  assert.equal(documentSetReadiness(conflict).ready, false);
});

import { ALL_LEVELS, initialLevelVisibility } from "../src/lib/3d/level-visibility.ts";
import type { Level } from "../src/types";

test("un bâtiment avec sous-sol s'ouvre sur son rez-de-chaussée, une maison sans sous-sol s'ouvre entière", () => {
  const level = (id: string, elevationZ: number, role?: Level["role"]) => ({ id, name: id, index: 0, elevationZ, height: 2.5, unit: "m", ...(role ? { role } : {}) }) as Level;
  assert.equal(initialLevelVisibility([level("sous-sol", -2.75), level("rdc", 0), level("etage", 2.75)]), "rdc");
  assert.equal(initialLevelVisibility([level("rdc", 0), level("etage", 2.75)]), ALL_LEVELS);
  assert.equal(initialLevelVisibility([level("rdc", 0)]), ALL_LEVELS);
  // Un sous-sol seul sous une toiture n'a pas de rez-de-chaussée à préférer.
  assert.equal(initialLevelVisibility([level("sous-sol", -2.75), level("toit", 0, "roof")]), ALL_LEVELS);
});

import { canonicalToProjectPlan } from "../src/lib/cad/canonical-to-plan.ts";

test("une paroi reprise qui déborde du cadre des murs ne fait pas retomber le plan en traits sans épaisseur", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "m",
    lines: [
      // Deux murs porteurs en équerre, calés sur l'origine.
      ...rectangle("Murs", 0, 0, 0.3, 6), ...rectangle("Murs", 0.3, 5.7, 6, 6), ...rectangle("Murs", 5.7, 0, 6, 5.7),
      // Une façade vitrée en double trait qui part du mur vers les X NÉGATIFS, hors calque de murs.
      stroke("Dessin general", -8, 0, 0, 0), stroke("Dessin general", -8, 0.1, 0, 0.1),
    ],
  });
  const { plan, warnings } = canonicalToProjectPlan(document, { filename: "plan.dxf", mimeType: "application/dxf" });
  assert.ok(!warnings.some((warning) => /repli sur la conversion trait par trait/.test(warning)), warnings.join(" | "));
  assert.ok(plan.walls.every((wall) => wall.provenance?.provider === "cad-walls"));
  assert.ok(plan.walls.every((wall) => wall.start.x >= 0 && wall.start.y >= 0 && wall.end.x >= 0 && wall.end.y >= 0));
  // La façade de 8 m est bien là, et rien n'a été redimensionné.
  assert.ok(plan.walls.some((wall) => Math.abs(Math.abs(wall.end.x - wall.start.x) - 8) < 0.05));
});

import { cadDoorSymbols } from "../src/lib/cad/cad-opening-symbols.ts";

test("une porte dont l'arc est une polyligne brisée est reconnue par son vantail", () => {
  // Relevé sur le fichier réel : sept points en zigzag de l'extrémité du vantail ouvert au jambage.
  const swing = [[0, 0], [-0.18, -0.23], [-0.29, -0.5], [0.79, 0.33], [0.83, 0.04], [0.94, -0.23], [1.12, 1.12]].map(([x, y]) => ({ x, y }));
  const door = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "m",
    polylines: [{ id: "arc", layer: "Portes", points: swing, closed: false }],
    // Le vantail : un rectangle fin de 1,12 m, de l'extrémité ouverte à la charnière.
    lines: [stroke("Portes", 0, 0, 1.12, 0), stroke("Portes", 0, 0.04, 1.12, 0.04), stroke("Portes", 0, 0, 0, 0.04)],
  });
  const symbols = cadDoorSymbols(door, 1);
  assert.equal(symbols.length, 1);
  assert.ok(Math.abs(symbols[0].radius - 1.12) < 0.01);
  assert.ok(Math.abs(symbols[0].hinge.x - 1.12) < 0.05 && Math.abs(symbols[0].hinge.y) < 0.05);
  assert.deepEqual(symbols[0].closed, { x: 1.12, y: 1.12 });
  // Sans vantail dessiné, la même polyligne ne prouve rien.
  assert.equal(cadDoorSymbols({ ...door, lines: [] }, 1).length, 0);
});

// --- Hachures : le mur poché ------------------------------------------------------------------
import { readDxfHatches } from "../src/lib/cad/dxf-hatch.ts";

const hatchByEdges = (layer: string, x0: number, y0: number, x1: number, y1: number): Array<[number | string, string]> => [
  [0, "HATCH"], [8, layer], [2, "SOLID"], [70, "1"], [91, "1"], [92, "1"], [93, "4"],
  [72, "1"], [10, String(x0)], [20, String(y0)], [11, String(x1)], [21, String(y0)],
  [72, "1"], [10, String(x1)], [20, String(y0)], [11, String(x1)], [21, String(y1)],
  [72, "1"], [10, String(x1)], [20, String(y1)], [11, String(x0)], [21, String(y1)],
  [72, "1"], [10, String(x0)], [20, String(y1)], [11, String(x0)], [21, String(y0)],
  [97, "0"], [75, "0"], [76, "1"], [98, "0"],
];

test("les contours d'une hachure sont lus, par bords comme par polyligne, dans le dessin et dans un bloc", () => {
  const text = `${pairs(
    [0, "SECTION"], [2, "BLOCKS"], [0, "BLOCK"], [2, "MUR_1"], [10, "0"], [20, "0"],
    ...hatchByEdges("Murs", 0, 0, 3, 0.2),
    [0, "ENDBLK"], [0, "ENDSEC"],
    [0, "SECTION"], [2, "ENTITIES"],
    ...hatchByEdges("Murs", 0, 0, 0.3, 6),
    // Contour POLYLIGNE : 92 = 3 (externe + polyligne), sans arrondi, fermé, trois sommets.
    [0, "HATCH"], [8, "Sols"], [2, "ANSI31"], [70, "0"], [91, "1"], [92, "3"], [72, "0"], [73, "1"], [93, "3"], [10, "0"], [20, "0"], [10, "4"], [20, "0"], [10, "4"], [20, "3"], [97, "0"],
    [0, "ENDSEC"], [0, "EOF"],
  )}\n`;
  const hatches = readDxfHatches(text);
  assert.equal(hatches.entities.length, 2);
  assert.deepEqual(hatches.entities[0].loops[0], [{ x: 0, y: 0 }, { x: 0.3, y: 0 }, { x: 0.3, y: 6 }, { x: 0, y: 6 }]);
  assert.equal(hatches.entities[0].solid, true);
  assert.equal(hatches.entities[1].solid, false);
  assert.equal(hatches.entities[1].loops[0].length, 3);
  assert.equal(hatches.blocks.get("MUR_1")?.[0].loops[0].length, 4);
  // Lues, elles ne sont plus comptées comme « non interprétées ».
  const document = readDxfDocument(text, "poche.dxf");
  assert.equal((document.fills ?? []).filter((fill) => fill.sourceEntityType === "HATCH").length, 2);
  assert.ok(!document.warnings.some((warning) => /HATCH=/.test(warning)));
});

test("un mur dessiné seulement en aplat est reconstruit, sur son calque ou en bande mince ailleurs", () => {
  const fill = (id: string, layer: string, x0: number, y0: number, x1: number, y1: number) => ({ id, layer, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], sourceEntityType: "HATCH" as const, solid: true });
  const document = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "m",
    // Un seul trait sur le calque de murs pour que le fichier « nomme » ses murs : tout le reste est aplat.
    lines: [stroke("Murs", 20, 20, 21, 20)],
    fills: [
      fill("porteur", "Murs", 0, 0, 0.3, 6),            // mur porteur poché
      fill("cloison", "Couleurs", 0.3, 5.9, 5, 6),       // paroi à construire : bande mince hors calque
      fill("couloir", "Couleurs", 6, 0, 9, 6),           // surface de couloir : jamais un mur
      fill("motif", "Murs", 10, 0, 10.3, 6),             // même forme, mais hachure NON pleine ci-dessous
    ].map((entry) => (entry.id === "motif" ? { ...entry, solid: false } : entry)),
  });
  const { walls } = extractCadWalls(document, layerFilterOf(document));
  const spans = walls.map((wall) => ({ dx: Math.abs(wall.end.x - wall.start.x), dy: Math.abs(wall.end.y - wall.start.y), x: (wall.start.x + wall.end.x) / 2 }));
  assert.ok(spans.some((span) => span.dy > 5.9 && Math.abs(span.x - 0.15) < 0.01), "le mur porteur poché est un mur");
  assert.ok(spans.some((span) => Math.abs(span.dx - 4.7) < 0.05), "la bande mince est une paroi");
  assert.ok(!spans.some((span) => span.x > 6), "ni la surface de couloir ni le motif hachuré ne deviennent des murs");
});

import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";

test("une pièce d'un plan CAD prend le nom écrit dans son contour, jamais une note ni une surface", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "m",
    // Deux pièces fermées de 3 × 3 m côte à côte, murs de 20 cm dessinés par leurs deux faces.
    lines: [
      ...rectangle("Murs", 0, 0, 6.6, 0.2), ...rectangle("Murs", 0, 3.2, 6.6, 3.4),
      ...rectangle("Murs", 0, 0.2, 0.2, 3.2), ...rectangle("Murs", 3.2, 0.2, 3.4, 3.2), ...rectangle("Murs", 6.4, 0.2, 6.6, 3.2),
    ],
    texts: [
      { id: "t1", layer: "Textes", position: { x: 1.5, y: 1.7 }, value: "{\\C30;\\LWC HOMMES}", height: 0.2 },
      { id: "t2", layer: "Textes", position: { x: 1.5, y: 1.2 }, value: "11m2", height: 0.2 },
      { id: "t3", layer: "Textes", position: { x: 4.8, y: 1.7 }, value: "!!! CALCUL OBLIGATOIRE PAR BUREAU D'ETUDE !!!", height: 0.2 },
    ],
  });
  const { plan } = canonicalToProjectPlan(document, { filename: "plan.dxf", mimeType: "application/dxf" });
  const rooms = reconstructBuilding(plan).rooms;
  assert.equal(rooms.length, 2);
  assert.deepEqual(rooms.map((room) => room.name).sort(), ["Pièce 2", "WC Hommes"].sort());
  assert.equal(rooms.find((room) => room.name === "WC Hommes")?.reconstructionStatus, "documented");
});

import { labelledZones } from "../src/lib/building/labelled-zones.ts";
import { createGrid, stampPolygon as stampGridPolygon } from "../src/lib/building/grid.ts";

test("deux espaces ouverts nommés se partagent l'emprise, séparés exactement par le mur qui les sépare", () => {
  // Une emprise de 12 × 6 m ; un mur plein en x = 6 de y = 0 à 4,5 (passage libre au-dessus).
  const grid = createGrid({ minX: 0, minY: 0, maxX: 12, maxY: 6 }, 0.1, 1);
  const footprint = new Uint8Array(grid.cols * grid.rows);
  stampGridPolygon(grid, footprint, [[{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 6 }, { x: 0, y: 6 }]]);
  const wall = { id: "w", start: { x: 6, y: 0 }, end: { x: 6, y: 4.5 }, thickness: 0.2 } as never;
  const zones = labelledZones({ grid, footprint, walls: [wall], rooms: [], levelId: "level-0", metre: 1, labels: [{ text: "Restaurant", point: { x: 3, y: 2 } }, { text: "Cuisine", point: { x: 9, y: 2 } }] });
  assert.deepEqual(zones.map((zone) => zone.name).sort(), ["Cuisine", "Restaurant"]);
  for (const zone of zones) {
    assert.ok(Math.abs((zone.estimatedArea ?? 0) - 36) < 3, `${zone.name} : ${zone.estimatedArea} m²`);
    assert.equal(zone.reconstructionStatus, "needs_confirmation");
  }
  // Aucun nom, aucun espace : rien n'est inventé.
  assert.equal(labelledZones({ grid, footprint, walls: [wall], rooms: [], levelId: "level-0", metre: 1, labels: [] }).length, 0);
});

test("un nom écrit dans un encadré hors du plan désigne l'espace que pointe son trait de rappel", () => {
  const grid = createGrid({ minX: 0, minY: 0, maxX: 12, maxY: 6 }, 0.1, 6);
  const footprint = new Uint8Array(grid.cols * grid.rows);
  stampGridPolygon(grid, footprint, [[{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 6 }, { x: 0, y: 6 }]]);
  const wall = { id: "w", start: { x: 6, y: 0 }, end: { x: 6, y: 6 }, thickness: 0.2 } as never;
  const labels = [{ text: "Restaurant", point: { x: 3, y: 2 } }, { text: "Cuisine", point: { x: 9, y: 9 } }];
  // Sans trait de rappel, le nom écrit hors du bâtiment ne désigne rien.
  assert.deepEqual(labelledZones({ grid, footprint, walls: [wall], rooms: [], levelId: "level-0", metre: 1, labels }).map((zone) => zone.name), ["Restaurant"]);
  // Avec son encadré et sa flèche qui pointe dans la pièce de droite, il la nomme.
  const paths = [
    [{ x: 8, y: 8.5 }, { x: 10, y: 8.5 }, { x: 10, y: 9.5 }, { x: 8, y: 9.5 }, { x: 8, y: 8.5 }],
    [{ x: 8.2, y: 8.5 }, { x: 9, y: 3 }],
  ];
  const zones = labelledZones({ grid, footprint, walls: [wall], rooms: [], levelId: "level-0", metre: 1, labels, paths });
  assert.deepEqual(zones.map((zone) => zone.name).sort(), ["Cuisine", "Restaurant"]);
  assert.ok(Math.abs((zones.find((zone) => zone.name === "Cuisine")?.estimatedArea ?? 0) - 36) < 3);
});

// --- Escaliers d'un dessin CAD ----------------------------------------------------------------
import { cadStairs } from "../src/lib/cad/cad-stairs.ts";

test("une volée droite dessinée sans le mot « Escalier » est reconnue à ses nez de marche", () => {
  // Neuf nez de marche de 1,20 m, giron 30 cm, entre deux limons.
  const nosings = Array.from({ length: 9 }, (_, index) => ({ ax: 0, ay: index * 0.3, bx: 1.2, by: index * 0.3 }));
  const stringers = [{ ax: 0, ay: 0, bx: 0, by: 2.4 }, { ax: 1.2, ay: 0, bx: 1.2, by: 2.4 }];
  const stairs = cadStairs([...nosings, ...stringers], "level-0");
  assert.equal(stairs.length, 1);
  assert.equal(stairs[0].stepCount, 8);
  assert.ok(Math.abs((stairs[0].tread ?? 0) - 0.3) < 0.005 && Math.abs((stairs[0].width ?? 0) - 1.2) < 0.01);
  assert.ok(stairs[0].warnings?.some((warning) => /à confirmer/.test(warning)));
  // Trois traits parallèles ne sont pas un escalier.
  assert.equal(cadStairs(nosings.slice(0, 3), "level-0").length, 0);
});

test("un escalier tournant est reconnu à ses marches en éventail, pas un faisceau quelconque", () => {
  const radial = (angle: number, inner = 0.5, outer = 1.7) => ({ ax: 5 + inner * Math.cos(angle), ay: 5 + inner * Math.sin(angle), bx: 5 + outer * Math.cos(angle), by: 5 + outer * Math.sin(angle) });
  // Treize rayons tous les 12° : douze marches de 1,20 m d'emmarchement.
  const fan = Array.from({ length: 13 }, (_, index) => radial((index * 12 * Math.PI) / 180));
  const stairs = cadStairs(fan, "level-0");
  assert.equal(stairs.length, 1);
  assert.equal(stairs[0].name, "Escalier tournant");
  assert.equal(stairs[0].stepCount, 12);
  assert.ok(Math.abs((stairs[0].width ?? 0) - 1.2) < 0.01);
  assert.ok(stairs[0].steps?.every((step) => step.kind === "winder" && step.polygon.length === 4));
  // Quatre rayons seulement, ou des rayons de longueurs disparates : rien n'est affirmé.
  assert.equal(cadStairs(fan.slice(0, 4), "level-0").length, 0);
  assert.equal(cadStairs(Array.from({ length: 13 }, (_, index) => radial((index * 12 * Math.PI) / 180, 0.5, 1.2 + (index % 4) * 0.35)), "level-0").length, 0);
});

// --- Mobilier dessiné sur un plan CAD ---------------------------------------------------------
import { cadFurniture, furnitureKindOfBlock } from "../src/lib/cad/cad-furniture.ts";
import { drawnFurniturePlacements } from "../src/lib/3d/drawn-furniture.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";

const circle = (id: string, layer: string, cx: number, cy: number, radius: number) => ({ id, layer, closed: true, points: Array.from({ length: 16 }, (_, index) => ({ x: cx + radius * Math.cos((index * Math.PI) / 8), y: cy + radius * Math.sin((index * Math.PI) / 8) })) });
/** Les traits d'un bloc développé : même identifiant d'insertion, nom du bloc porté par chaque trait. */
const blockRect = (insert: string, block: string, layer: string, x0: number, y0: number, x1: number, y1: number) =>
  [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]].map(([ax, ay, bx, by], index) => ({ id: `${insert}/0.0.${index}`, layer, block, start: { x: ax, y: ay }, end: { x: bx, y: by } }));

test("le nom d'un bloc dit le meuble, dans plusieurs langues, sans confondre les faux amis", () => {
  assert.equal(furnitureKindOfBlock("FAUTEAUL EXT"), "armchair");
  assert.equal(furnitureKindOfBlock("Chaise_bistrot"), "chair");
  assert.equal(furnitureKindOfBlock("CANAPE 3P"), "sofa");
  assert.equal(furnitureKindOfBlock("Dining Table 180"), "table");
  assert.equal(furnitureKindOfBlock("LIT 160"), "bed");
  assert.equal(furnitureKindOfBlock("silla comedor"), "chair");
  // Ni une table de chevet, ni un évier, ni un WC, ni un mur ne sont des meubles à poser ici.
  for (const name of ["Table de chevet", "EVIER DEBOUATTAGE", "WC suspendu", "Wall_67", "Group-251", "Tablette"]) assert.equal(furnitureKindOfBlock(name), null, name);
});

test("tables rondes et meubles nommés sont lus sur le plan ; symboles et sanitaires ne le sont pas", () => {
  const document = createCanonicalDocument({
    sourceFormat: "dxf", producedBy: "test", units: "cm",
    polylines: [
      circle("t1", "Dessin", 300, 300, 40),                                  // table ronde Ø 80
      circle("s1", "Dessin", 900, 300, 40), circle("s2", "Dessin", 900, 300, 28), circle("s3", "Dessin", 900, 300, 15), // bouche de soufflage
      circle("p1", "Dessin", 1500, 300, 8),                                  // siphon Ø 16
    ],
    lines: [
      stroke("Murs", 0, 0, 2000, 0),
      ...blockRect("block-7", "FAUTEUIL EXT", "Dessin", 270, 200, 330, 260),  // fauteuil 60 × 60, sous la table
      ...blockRect("block-8", "CANAPE 3P", "Dessin", 500, 500, 720, 590),     // canapé 220 × 90
      ...blockRect("block-9", "CHAISE", "Dessin", 1200, 1200, 2400, 2400),    // bloc « chaise » de 12 m : mal nommé, écarté
      // Une cuvette de WC sur un calque « mobilier », sans nom de bloc : de la taille d'une chaise.
      stroke("Mobilier", 1700, 800, 1740, 800), stroke("Mobilier", 1740, 800, 1740, 860), stroke("Mobilier", 1740, 860, 1700, 860), stroke("Mobilier", 1700, 860, 1700, 800),
    ],
  });
  const furniture = cadFurniture(document, layerFilterOf(document), 0.01);
  assert.deepEqual(furniture.map((item) => item.kind).sort(), ["armchair", "round-table", "sofa"]);
  const table = furniture.find((item) => item.kind === "round-table")!;
  assert.deepEqual(table.position, { x: 3, y: 3 });
  assert.ok(Math.abs(table.width - 0.8) < 0.01);
  const sofa = furniture.find((item) => item.kind === "sofa")!;
  assert.ok(Math.abs(sofa.width - 2.2) < 0.01 && Math.abs(sofa.depth - 0.9) < 0.01);
  // Le fauteuil regarde la table : son avant (axe local +Y) pointe vers elle.
  const armchair = furniture.find((item) => item.kind === "armchair")!;
  const front = { x: -Math.sin(armchair.rotationZ), y: Math.cos(armchair.rotationZ) };
  assert.ok(front.y > 0.99 && Math.abs(front.x) < 0.05);
});

test("le mobilier lu devient des meubles du catalogue, aux dimensions mesurées", () => {
  const placements = drawnFurniturePlacements({ drawnFurniture: [
    { id: "a", kind: "round-table", position: { x: 3, y: 3 }, rotationZ: 0, width: 0.8, depth: 0.8, levelId: "level-1" },
    { id: "b", kind: "sofa", position: { x: 6, y: 5 }, rotationZ: 0, width: 2.2, depth: 0.9 },
    { id: "c", kind: "chair", position: { x: 3, y: 2 }, rotationZ: 0, width: 0.45, depth: 0.5 },
  ] }, demoFurnitureCatalog);
  assert.equal(placements.length, 3);
  const byId = new Map(demoFurnitureCatalog.map((asset) => [asset.id, asset] as const));
  const [table, sofa] = placements;
  assert.equal(table.levelId, "level-1");
  // La table basse du catalogue est mise au diamètre mesuré et à hauteur de table de repas.
  const nominal = byId.get(table.assetId)!.nominalDimensions!;
  assert.ok(Math.abs(nominal.width * table.transform.scale.x - 0.8) < 0.01);
  assert.ok(Math.abs(nominal.height * table.transform.scale.z - 0.75) < 0.01);
  assert.ok(Math.abs(byId.get(sofa.assetId)!.nominalDimensions!.width * sofa.transform.scale.x - 2.2) < 0.01);
  // Sans mobilier dessiné, ou sans modèle au catalogue, rien n'est posé.
  assert.equal(drawnFurniturePlacements({}, demoFurnitureCatalog).length, 0);
  assert.equal(drawnFurniturePlacements({ drawnFurniture: [{ id: "a", kind: "sofa", position: { x: 1, y: 1 }, rotationZ: 0, width: 2, depth: 0.9 }] }, []).length, 0);
});

// --- Image de plan sans cotes : échelle estimée sur l'épaisseur des murs --------------------------
import { ASSUMED_WALL_THICKNESS_M, dominantStrokePixels, estimateScaleFromWallThickness } from "../src/lib/plan-import/raster-scale-estimate.ts";
import { unresolvedScaleFindings } from "../src/lib/projects/plan-plausibility.ts";
import { repairOcrRoomName } from "../src/lib/plan-import/ocr-room-names.ts";
import { looksLikeSpaceLabel } from "../src/lib/plan-import/partition-recovery.ts";

/** Une image RGBA blanche sur laquelle on peint des rectangles noirs. */
function canvas(width: number, height: number) {
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const fill = (x0: number, y0: number, x1: number, y1: number, value = 0) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const k = (y * width + x) * 4; pixels[k] = pixels[k + 1] = pixels[k + 2] = value; } };
  return { pixels, fill };
}

test("l'échelle d'une image sans cotes est estimée sur l'épaisseur de ses murs pleins", () => {
  // Un carré de murs de 10 px d'épaisseur, 400 px de côté, avec quelques traits fins de mobilier.
  const { pixels, fill } = canvas(600, 600);
  fill(100, 100, 500, 110); fill(100, 490, 500, 500); fill(100, 100, 110, 500); fill(490, 100, 500, 500); fill(300, 110, 310, 490);
  fill(150, 200, 250, 201); fill(150, 200, 151, 300); fill(350, 350, 450, 352);
  const estimate = estimateScaleFromWallThickness(pixels, 600, 600);
  assert.ok(estimate);
  assert.equal(estimate.wallPixels, 10);
  assert.ok(Math.abs(estimate.metresPerPixel - ASSUMED_WALL_THICKNESS_M / 10) < 1e-9);
});

test("un plan au trait : l'échelle est estimée sur l'écart de ses murs en double trait", () => {
  // Des murs dessinés par leurs deux faces, d'un pixel, à 12 px l'une de l'autre : 13 px hors tout.
  const outlined = canvas(600, 600);
  for (const offset of [0, 12]) { outlined.fill(100 + offset, 100 + offset, 500 - offset, 101 + offset); outlined.fill(100 + offset, 499 - offset, 500 - offset, 500 - offset); outlined.fill(100 + offset, 100 + offset, 101 + offset, 500 - offset); outlined.fill(499 - offset, 100 + offset, 500 - offset, 500 - offset); }
  // Du mobilier au trait simple et une cloison fine (5 px) n'y changent rien.
  outlined.fill(200, 250, 300, 251); outlined.fill(200, 250, 201, 330); outlined.fill(300, 113, 301, 487); outlined.fill(304, 113, 305, 487);
  const estimate = estimateScaleFromWallThickness(outlined.pixels, 600, 600);
  assert.ok(estimate);
  assert.equal(estimate.wallPixels, 13);
  assert.ok(Math.abs(estimate.metresPerPixel - ASSUMED_WALL_THICKNESS_M / 13) < 1e-9);
});

test("sans mur plein ni double trait isolé, aucune échelle n'est estimée", () => {
  // Un croquis au trait SIMPLE : chaque mur est un seul trait, rien ne dit son épaisseur.
  const single = canvas(600, 600);
  single.fill(100, 100, 500, 101); single.fill(100, 499, 500, 500); single.fill(100, 100, 101, 500); single.fill(499, 100, 500, 500); single.fill(300, 100, 301, 500);
  assert.equal(estimateScaleFromWallThickness(single.pixels, 600, 600), null);
  // Une HACHURE répète son écart : ce n'est pas l'épaisseur d'un mur.
  const hatched = canvas(600, 600);
  for (let x = 100; x < 500; x += 8) hatched.fill(x, 100, x + 1, 500);
  assert.equal(estimateScaleFromWallThickness(hatched.pixels, 600, 600), null);
  // Une image vide, ou un aplat coloré qui n'est pas du noir.
  assert.equal(estimateScaleFromWallThickness(canvas(300, 300).pixels, 300, 300), null);
  const grey = canvas(600, 600); grey.fill(100, 100, 500, 500, 190);
  assert.equal(estimateScaleFromWallThickness(grey.pixels, 600, 600), null);
});

test("un nom de pièce abîmé par l'OCR est réparé, un mot inconnu est laissé tel quel", () => {
  // Les trois lectures relevées sur des plans réels.
  assert.equal(repairOcrRoomName("DISCC HEQUE"), "DISCOTHÈQUE");
  assert.equal(repairOcrRoomName("ORCULATION SOUS"), "CIRCULATION SOUS");
  assert.equal(repairOcrRoomName("t CUISI"), "CUISINE");
  assert.equal(repairOcrRoomName("Chambrc 2"), "Chambre 2");
  // Un nom correct, un nom que le module ne connaît pas, un nom propre : inchangés.
  for (const name of ["SEJOUR", "Salle de bains", "Chambre 1", "Showroom", "Espace détente", "WC", "Bureaux", "GRAND SALON"]) assert.equal(repairOcrRoomName(name), name);
  // Un mot de plan qui RESSEMBLE à un nom d'espace n'en est pas la forme abîmée.
  for (const name of ["PILIER", "BOUCHE VMC", "Entre axes", "POTEAU"]) assert.equal(repairOcrRoomName(name), name);
});

test("un morceau de note n'est pas un nom de pièce", () => {
  // Relevé sur un plan : « !! CUISINE A DETERMINER PAR UN CUISINISTE !! », dont l'OCR n'a gardé que deux mots.
  for (const fragment of ["PAR UN", "A DETERMINER", "DE LA", "Salle de", "ET CUISINE", "Pour le"]) assert.ok(!looksLikeSpaceLabel(fragment), fragment);
  for (const name of ["Salle de bains", "Le Bar", "La Terrasse", "Chambre 1", "Hall d'entrée", "Séjour et cuisine", "En suite", "WC Hommes"]) assert.ok(looksLikeSpaceLabel(name), name);
});

test("une échelle estimée est annoncée comme telle, avec la dimension qui permet de la corriger", () => {
  const findings = unresolvedScaleFindings([{ id: "s", type: "other", name: "Échelle estimée", position: { x: 1, y: 1 }, confidence: 1, metadata: { status: "requires_user_resolution", kind: "page-scale", page: 1, estimated: 1, statedDenominator: 63, minimumDenominator: 1, estimatedExtentM: 18.45, documentId: "doc-1" } }]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /estimée/);
  assert.match(findings[0].measured ?? "", /18\.45 m/);
  assert.ok(!/undefined/.test(`${findings[0].message} ${findings[0].measured}`));
  assert.deepEqual(findings[0].resolution, { kind: "page-scale", documentId: "doc-1", page: 1, statedDenominator: 63, minimumDenominator: 1, estimatedExtentM: 18.45 });
});

test("deux volées côte à côte, séparées par leur jour, ne sont pas une volée deux fois trop large", () => {
  // Sept nez de marche de 2,10 m (deux volées de 1 m et un jour), giron 30 cm, et le trait du jour.
  const nosings = Array.from({ length: 7 }, (_, index) => ({ ax: 0, ay: index * 0.3, bx: 2.1, by: index * 0.3 }));
  const frame = [{ ax: 0, ay: 0, bx: 0, by: 1.8 }, { ax: 2.1, ay: 0, bx: 2.1, by: 1.8 }];
  const well = { ax: 1.05, ay: 0, bx: 1.05, by: 1.8 };
  const [single] = cadStairs([...nosings, ...frame], "level-0");
  assert.equal(single.name, "Escalier");
  assert.equal(single.stepCount, 6);
  const [double] = cadStairs([...nosings, ...frame, well], "level-0");
  assert.equal(double.name, "Escalier à deux volées");
  assert.equal(double.stepCount, 12);
  // Quatorze contremarches : six par volée, plus celle du palier et celle de l'arrivée.
  assert.equal(double.riserCount, 14);
  assert.ok(Math.abs((double.width ?? 0) - 1.05) < 0.01);
  // La seconde volée reprend au-dessus du palier : aucun indice de marche n'est partagé, et le
  // palier (indice 7) n'est pas une marche.
  const indices = double.steps!.map((step) => step.index);
  assert.deepEqual(indices, [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]);
  // Chaque marche tient dans SA moitié de l'emmarchement.
  assert.ok(double.steps!.slice(0, 6).every((step) => Math.max(...step.polygon.map((point) => point.x)) <= 1.051));
  assert.ok(double.steps!.slice(6).every((step) => Math.min(...step.polygon.map((point) => point.x)) >= 1.049));
});

// --- Images : textes pris pour des murs, traits obliques, escaliers tournants ---------------------
import { readWallMass } from "../src/lib/plan-import/raster-wall-mass.ts";
import { obliqueStrokes } from "../src/lib/plan-import/raster-oblique-strokes.ts";

/** Une pièce de 8 m (murs pleins de 20 cm) à 2 cm par pixel, où poser du texte ou des trumeaux. */
const WRITTEN_MPP = 0.02;
function writtenRoom() {
  const drawing = canvas(600, 600);
  drawing.fill(100, 100, 500, 110); drawing.fill(100, 490, 500, 500); drawing.fill(100, 100, 110, 500); drawing.fill(490, 100, 500, 500);
  /** Un « mot » : des lettres de 3 px séparées de 2 px, hautes de 6 px (12 cm). Rend sa boîte. */
  const word = (x: number, y: number, letters: number) => { for (let index = 0; index < letters; index += 1) drawing.fill(x + index * 5, y, x + index * 5 + 3, y + 6); return { x0: x, y0: y, x1: x + letters * 5 - 2, y1: y + 6 }; };
  return { ...drawing, word };
}
/** Les murs lus À L'INTÉRIEUR de la pièce (ses quatre murs ne comptent pas). */
const wallsInside = (reading: { walls: Array<{ start: { x: number; y: number }; end: { x: number; y: number } }> }) =>
  reading.walls.filter((wall) => [wall.start, wall.end].every((point) => point.x > 2.4 && point.x < 9.6 && point.y > 2.4 && point.y < 9.6));

test("une ligne de texte que l'OCR n'a pas lue n'est pas un mur ; une file de trumeaux pleins en reste un", () => {
  // Cinq mots alignés, flottant dans la pièce : après fermeture, cinq bandes de l'épaisseur d'une cloison.
  const text = writtenRoom();
  for (let index = 0; index < 5; index += 1) text.word(160 + index * 35, 150, 5);
  assert.equal(wallsInside(readWallMass(text.pixels, 600, 600, WRITTEN_MPP)).length, 0);
  // Les mêmes emplacements en matière PLEINE : c'est un mur percé, il est lu.
  const piers = writtenRoom();
  for (let index = 0; index < 5; index += 1) piers.fill(160 + index * 35, 150, 160 + index * 35 + 23, 156);
  const read = wallsInside(readWallMass(piers.pixels, 600, 600, WRITTEN_MPP));
  assert.equal(read.length, 1);
  assert.ok(Math.abs(read[0].end.x - read[0].start.x) > 3);
});

test("un mot LU par l'OCR emporte sa ligne : la bande qu'il forme et sa voisine ne sont pas des murs", () => {
  const drawing = writtenRoom();
  const first = drawing.word(160, 150, 8);
  drawing.word(210, 150, 8);
  // Deux mots seulement : sans preuve, la lecture garde un mur de 1,80 m…
  assert.equal(wallsInside(readWallMass(drawing.pixels, 600, 600, WRITTEN_MPP)).length, 1);
  // … avec la boîte d'UN mot lu, les deux bandes de la ligne sont du texte.
  assert.equal(wallsInside(readWallMass(drawing.pixels, 600, 600, WRITTEN_MPP, { wordBoxes: [first] })).length, 0);
  // Un mot lu ailleurs sur la feuille ne change rien à un vrai mur.
  const walled = writtenRoom();
  walled.fill(110, 300, 300, 310);
  const label = walled.word(350, 200, 8);
  assert.equal(wallsInside(readWallMass(walled.pixels, 600, 600, WRITTEN_MPP, { wordBoxes: [label] })).length, wallsInside(readWallMass(walled.pixels, 600, 600, WRITTEN_MPP)).length);
});

/** Un masque d'encre où tracer des traits de 2 px. */
function inkSheet(width: number, height: number) {
  const ink = new Uint8Array(width * height);
  const dot = (x: number, y: number) => { for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) { const px = Math.round(x) + dx, py = Math.round(y) + dy; if (px >= 0 && py >= 0 && px < width && py < height) ink[py * width + px] = 1; } };
  const line = (x0: number, y0: number, x1: number, y1: number) => { const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2); for (let step = 0; step <= steps; step += 1) dot(x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps); };
  return { ink, line, dot };
}

test("les traits fins obliques d'une image sont suivis ; horizontaux, verticaux et arcs ne sont pas rendus", () => {
  const sheet = inkSheet(400, 300);
  sheet.line(50, 40, 250, 140);   // oblique, 224 px
  sheet.line(60, 250, 300, 250);  // horizontal
  sheet.line(350, 30, 350, 270);  // vertical
  for (let degrees = 0; degrees <= 90; degrees += 0.2) sheet.dot(120 + 60 * Math.cos((degrees * Math.PI) / 180), 160 + 60 * Math.sin((degrees * Math.PI) / 180)); // quart de cercle
  const strokes = obliqueStrokes(sheet.ink, 400, 300, { maxThickness: 4, minLength: 60 });
  assert.equal(strokes.length, 1);
  const [stroke] = strokes;
  assert.ok(Math.abs(Math.hypot(stroke.bx - stroke.ax, stroke.by - stroke.ay) - 224) < 6);
  assert.ok(Math.abs((stroke.by - stroke.ay) / (stroke.bx - stroke.ax) - 0.5) < 0.02);
});

test("une marche dessinée par deux traits qui se rejoignent est UN trait, sur toute sa longueur", () => {
  // Nez et contremarche : écartés de 6 px au départ, confondus à mi-longueur, puis un seul trait.
  const sheet = inkSheet(300, 300);
  sheet.line(60, 37, 130, 100); sheet.line(60, 43, 130, 100); sheet.line(130, 100, 230, 186);
  const strokes = obliqueStrokes(sheet.ink, 300, 300, { maxThickness: 4, minLength: 80 });
  assert.equal(strokes.length, 1);
  assert.ok(Math.hypot(strokes[0].bx - strokes[0].ax, strokes[0].by - strokes[0].ay) > 185);
});

test("un escalier tournant dessiné sur une image est lu à ses marches rayonnantes", () => {
  // Dix-sept marches tous les 10°, entre deux limons de 70 px et 190 px de rayon, à 1 cm par pixel.
  const sheet = inkSheet(700, 500);
  const centre = { x: 350, y: 60 };
  for (let index = 0; index <= 16; index += 1) { const angle = ((10 + index * 10) * Math.PI) / 180; sheet.line(centre.x + 70 * Math.cos(angle), centre.y + 70 * Math.sin(angle), centre.x + 190 * Math.cos(angle), centre.y + 190 * Math.sin(angle)); }
  for (let degrees = 8; degrees <= 172; degrees += 0.2) for (const radius of [70, 190]) sheet.dot(centre.x + radius * Math.cos((degrees * Math.PI) / 180), centre.y + radius * Math.sin((degrees * Math.PI) / 180));
  const strokes = obliqueStrokes(sheet.ink, 700, 500, { maxThickness: 4, minLength: 50 });
  // La marche verticale n'est pas un trait oblique : seize rayons sur dix-sept, et l'escalier la restitue.
  assert.equal(strokes.length, 16);
  const [stair] = cadStairs(strokes.map((stroke) => ({ ax: stroke.ax * 0.01, ay: stroke.ay * 0.01, bx: stroke.bx * 0.01, by: stroke.by * 0.01 })), "level-0");
  assert.equal(stair.name, "Escalier tournant");
  assert.equal(stair.stepCount, 16);
  assert.ok(Math.abs((stair.width ?? 0) - 1.2) < 0.06);
});

/** Les marches d'un éventail en mètres : `count` rayons tous les `step` degrés, de `inner(i)` à `outer(i)`. */
const fanTreads = (count: number, step: number, inner: (index: number) => number, outer: (index: number) => number, skip: number[] = []) =>
  Array.from({ length: count }, (_, index) => index).filter((index) => !skip.includes(index)).map((index) => {
    const angle = ((15 + index * step) * Math.PI) / 180;
    return { ax: 5 + inner(index) * Math.cos(angle), ay: 5 + inner(index) * Math.sin(angle), bx: 5 + outer(index) * Math.cos(angle), by: 5 + outer(index) * Math.sin(angle) };
  });

test("un grand escalier tournant dont les limons ne sont pas centrés sur ses marches reste un escalier", () => {
  // Rayon extérieur de 2 m qui dérive de 20 cm d'un bout à l'autre : relevé sur un plan réel.
  const [stair] = cadStairs(fanTreads(18, 9, (index) => 0.9 - index * 0.012, (index) => 2.05 - index * 0.012), "level-0");
  assert.equal(stair?.name, "Escalier tournant");
  assert.equal(stair.stepCount, 17);
  // Des rayons de longueurs toutes différentes (de 1 m à 2 m, sans ordre) ne sont pas des marches.
  assert.equal(cadStairs(fanTreads(18, 9, () => 0.3, (index) => 1 + ((index * 7) % 10) * 0.12), "level-0").length, 0);
});

test("une marche masquée est restituée, deux de suite coupent l'escalier", () => {
  const whole = cadStairs(fanTreads(20, 9, () => 0.8, () => 2), "level-0")[0];
  assert.equal(whole.stepCount, 19);
  // La huitième marche est cachée par une flèche de montée : l'escalier garde ses dix-neuf marches.
  const hidden = cadStairs(fanTreads(20, 9, () => 0.8, () => 2, [7]), "level-0")[0];
  assert.equal(hidden.stepCount, 19);
  // Deux marches manquantes de suite ne sont pas inventées : seule la plus longue suite est rendue.
  const broken = cadStairs(fanTreads(20, 9, () => 0.8, () => 2, [7, 8]), "level-0")[0];
  assert.equal(broken.stepCount, 10);
});

// --- Images sans cotes : échelle calée sur les portes, niveaux accordés entre eux -----------------
import { ASSUMED_DOOR_LEAF_M, doorCalibration, scaledStair } from "../src/lib/plan-import/pdf-vector-plan.ts";
import { harmonisedScaleFactors, sharedStairRatio, type EstimatedLevelScale } from "../src/lib/projects/image-scale-harmony.ts";

test("l'échelle estimée d'une image se cale sur ses portes dès qu'elle en montre trois nettes", () => {
  const opening = (width: number, evidence: "swing" | "gap" | "glazing" | "swing-ambiguous" | "double-swing") => ({ hostIndex: 0, position: { x: 0, y: 0 }, width, evidence });
  // Des portes de 60 cm à l'échelle des murs : le mur courant ne fait pas 20 cm, tout est 1,4 fois plus grand.
  const calibration = doorCalibration({ openings: [opening(0.58, "swing"), opening(0.6, "swing"), opening(0.63, "swing"), opening(2.4, "glazing"), opening(1.4, "double-swing")] });
  assert.ok(calibration);
  assert.equal(calibration.count, 3);
  assert.ok(Math.abs(calibration.factor - ASSUMED_DOOR_LEAF_M / 0.6) < 1e-9);
  // Deux portes ne suffisent pas ; un passage nu, un battant douteux ou un vitrage ne sont pas des portes nettes.
  assert.equal(doorCalibration({ openings: [opening(0.6, "swing"), opening(0.6, "swing"), opening(0.6, "gap"), opening(0.6, "swing-ambiguous")] }), null);
  // Des « portes » de 20 cm ou de 2 m ne calent rien : la lecture s'est trompée, pas l'échelle.
  assert.equal(doorCalibration({ openings: [opening(0.2, "swing"), opening(0.2, "swing"), opening(0.2, "swing")] }), null);
  assert.equal(doorCalibration({ openings: [opening(2, "swing"), opening(2, "swing"), opening(2, "swing")] }), null);
});

test("un escalier remis à l'échelle garde ses hauteurs, et son avertissement suit son giron", () => {
  const [stair] = cadStairs(fanTreads(20, 9, () => 0.8, () => 2), "level-0");
  const scaled = scaledStair({ ...stair, riserHeight: 0.17, totalRise: 3.4 }, 1.5);
  assert.ok(Math.abs((scaled.width ?? 0) - (stair.width ?? 0) * 1.5) < 0.002);
  assert.ok(Math.abs((scaled.tread ?? 0) - (stair.tread ?? 0) * 1.5) < 0.002);
  assert.ok(Math.abs(scaled.position.x - stair.position.x * 1.5) < 0.002);
  assert.ok(Math.abs(scaled.steps![3].polygon[1].y - stair.steps![3].polygon[1].y * 1.5) < 0.002);
  assert.equal(scaled.stepCount, stair.stepCount);
  assert.equal(scaled.riserHeight, 0.17);
  assert.equal(scaled.totalRise, 3.4);
  const giron = (text: string) => Number(/giron (\d+) cm/.exec(text)![1]);
  assert.ok(Math.abs(giron(scaled.warnings![0]) - Math.round(giron(stair.warnings![0]) * 1.5)) <= 1);
});

// Les trois niveaux d'un dossier réel, tels que lus : le rez-de-chaussée calé sur neuf portes (×1,51),
// le sous-sol et la mezzanine restés à l'estimation sur les murs.
const HARMONY_GROUND: EstimatedLevelScale = { key: "rdc", level: 0, name: "RDC", basis: "doors", factor: 1.51, doorCount: 9, stairs: [
  { kind: "straight", stepCount: 14, tread: 0.339, width: 1.349, boxWidth: 2.384, boxHeight: 3.049 },
  { kind: "fan", stepCount: 17, tread: 0.316, width: 1.649, boxWidth: 5.605, boxHeight: 2.635 },
] };
const HARMONY_BASEMENT: EstimatedLevelScale = { key: "ss", level: -1, name: "Sous-sol 1", basis: "walls", factor: 1, doorCount: 0, stairs: [{ kind: "straight", stepCount: 10, tread: 0.22, width: 0.905, boxWidth: 1.082, boxHeight: 1.909 }] };
const HARMONY_MEZZANINE: EstimatedLevelScale = { key: "mezz", level: 1, name: "Étage 1", basis: "walls", factor: 1, doorCount: 0, stairs: [{ kind: "fan", stepCount: 18, tread: 0.2, width: 0.921, boxWidth: 3.437, boxHeight: 1.582 }] };

test("les niveaux d'un bâtiment s'accordent sur l'escalier qui les relie", () => {
  const factors = harmonisedScaleFactors([HARMONY_MEZZANINE, HARMONY_GROUND, HARMONY_BASEMENT]);
  // La référence — le niveau calé sur ses portes — ne change pas.
  assert.equal(factors.has("rdc"), false);
  // Le sous-sol : même escalier droit, même giron et même emmarchement à 3 % près → ×1,51 environ.
  const basement = factors.get("ss")!;
  assert.ok(Math.abs(basement.factor - 1.53) < 0.04, `sous-sol ×${basement.factor}`);
  assert.match(basement.note, /escalier commun avec RDC/);
  // La mezzanine : son escalier tournant y est dessiné 10 % plus petit → ×1,66 environ.
  const mezzanine = factors.get("mezz")!;
  assert.ok(Math.abs(mezzanine.factor - 1.66) < 0.06, `mezzanine ×${mezzanine.factor}`);
  // Après accord, le même escalier a les mêmes dimensions sur les deux niveaux.
  assert.ok(Math.abs((0.22 * basement.factor) / 0.339 - 1) < 0.05);
  // L'emprise n'entre pas dans le calcul : un sous-sol partiel ne fausse rien.
  assert.ok(Math.abs(sharedStairRatio(HARMONY_GROUND, HARMONY_BASEMENT)! - 1.01) < 0.03);
});

test("sans escalier commun, le calage sur les portes d'un niveau vaut pour tout le bâtiment", () => {
  const bare = (level: EstimatedLevelScale): EstimatedLevelScale => ({ ...level, stairs: [] });
  const factors = harmonisedScaleFactors([HARMONY_GROUND, bare(HARMONY_BASEMENT), bare(HARMONY_MEZZANINE)]);
  assert.equal(factors.get("ss")!.factor, 1.51);
  assert.equal(factors.get("mezz")!.factor, 1.51);
  assert.match(factors.get("ss")!.note, /même bâtiment que RDC/);
  // Un niveau calé sur SES propres portes, sans escalier commun, garde son calage.
  const own: EstimatedLevelScale = { ...bare(HARMONY_MEZZANINE), basis: "doors", factor: 1.4, doorCount: 4 };
  assert.equal(harmonisedScaleFactors([HARMONY_GROUND, own]).has("mezz"), false);
  // Aucune porte nulle part et aucun escalier : rien à accorder.
  assert.equal(harmonisedScaleFactors([{ ...bare(HARMONY_GROUND), basis: "walls", factor: 1, doorCount: 0 }, bare(HARMONY_BASEMENT)]).size, 0);
  // Un seul niveau : rien à accorder non plus.
  assert.equal(harmonisedScaleFactors([HARMONY_GROUND]).size, 0);
});

test("deux mesures contradictoires du même escalier ne prouvent rien", () => {
  // Giron et emmarchement en désaccord de 60 % : ce n'est pas le même escalier, ou il est mal lu.
  const odd: EstimatedLevelScale = { ...HARMONY_BASEMENT, stairs: [{ kind: "straight", stepCount: 10, tread: 0.22, width: 0.5 }] };
  assert.equal(sharedStairRatio(HARMONY_GROUND, odd), null);
  // Un escalier droit et un escalier tournant ne se comparent pas ; trois marches non plus.
  assert.equal(sharedStairRatio(HARMONY_BASEMENT, HARMONY_MEZZANINE), null);
  assert.equal(sharedStairRatio(HARMONY_GROUND, { ...HARMONY_BASEMENT, stairs: [{ kind: "straight", stepCount: 3, tread: 0.22, width: 0.9 }] }), null);
});

test("l'épaisseur du trait de dessin est la plus répandue des épaisseurs fines", () => {
  // Des murs de 12 px, et beaucoup de traits de 3 px (mobilier, cotes) : le trait fait 3 px.
  const mask = new Uint8Array(400 * 400);
  const fill = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) mask[y * 400 + x] = 1; };
  fill(50, 50, 350, 62); fill(50, 338, 350, 350); fill(50, 50, 62, 350); fill(338, 50, 350, 350);
  for (let index = 0; index < 8; index += 1) fill(90, 90 + index * 28, 310, 93 + index * 28);
  assert.equal(dominantStrokePixels(mask, 400, 400, 8), 3);
  // Sans trait fin (des murs seuls), ou sur une feuille vide : rien à dire.
  const walls = new Uint8Array(400 * 400);
  for (let y = 50; y < 62; y += 1) for (let x = 50; x < 350; x += 1) walls[y * 400 + x] = 1;
  assert.equal(dominantStrokePixels(walls, 400, 400, 8), null);
  assert.equal(dominantStrokePixels(new Uint8Array(400 * 400), 400, 400, 8), null);
});

test("un niveau dont l'échelle est confirmée devient la référence, et n'est jamais changé", () => {
  // L'utilisateur a confirmé le rez-de-chaussée : son échelle vaut 1,6 fois l'estimation sur les murs.
  const confirmed: EstimatedLevelScale = { ...HARMONY_GROUND, basis: "confirmed", factor: 1.6, doorCount: 0, stairs: HARMONY_GROUND.stairs.map((stair) => ({ ...stair, tread: stair.tread! * (1.6 / 1.51), width: stair.width! * (1.6 / 1.51), boxWidth: stair.boxWidth! * (1.6 / 1.51), boxHeight: stair.boxHeight! * (1.6 / 1.51) })) };
  const factors = harmonisedScaleFactors([HARMONY_BASEMENT, confirmed, HARMONY_MEZZANINE]);
  assert.equal(factors.has("rdc"), false);
  assert.ok(Math.abs(factors.get("ss")!.factor - 1.6 * 1.01) < 0.05);
  assert.ok(Math.abs(factors.get("mezz")!.factor - 1.6 * 1.1) < 0.06);
  // Sans escalier commun, les autres niveaux prennent son facteur ; un autre niveau confirmé garde le sien.
  const bare = (level: EstimatedLevelScale): EstimatedLevelScale => ({ ...level, stairs: [] });
  const alone = harmonisedScaleFactors([bare(HARMONY_BASEMENT), bare(confirmed), { ...bare(HARMONY_MEZZANINE), basis: "confirmed", factor: 1.2 }]);
  assert.equal(alone.get("ss")!.factor, 1.6);
  assert.match(alone.get("ss")!.note, /dont l'échelle est confirmée/);
  assert.equal(alone.has("mezz"), false);
  // Tous confirmés : rien à accorder.
  assert.equal(harmonisedScaleFactors([bare(confirmed), { ...bare(HARMONY_MEZZANINE), basis: "confirmed", factor: 1.2 }]).size, 0);
});

test("le constat d'échelle estimée dit sur quoi elle repose", () => {
  const finding = (metadata: Record<string, unknown>) => unresolvedScaleFindings([{ id: "s", type: "other", name: "Échelle estimée", position: { x: 1, y: 1 }, confidence: 1, metadata: { status: "requires_user_resolution", kind: "page-scale", page: 1, estimated: 1, statedDenominator: 95, minimumDenominator: 1, estimatedExtentM: 27.66, documentId: "doc-1", ...metadata } }])[0];
  assert.match(finding({ scaleBasis: "doors", doorLeafCount: 9 }).measured, /sur la largeur de ses portes \(9 portes\)/);
  assert.match(finding({ scaleBasis: "harmonised" }).measured, /en accord avec les autres niveaux du bâtiment/);
  assert.match(finding({}).measured, /sur l'épaisseur des murs/);
  // Une échelle CONFIRMÉE n'est pas un point à résoudre.
  assert.equal(unresolvedScaleFindings([{ id: "c", type: "other", name: "Échelle confirmée : 1/96.", position: { x: 1, y: 1 }, confidence: 1, metadata: { status: "confirmed", kind: "page-scale", page: 1, statedDenominator: 96, scaleBasis: "confirmed", scaleFactor: 1.5 } }]).length, 0);
});

// --- Images : tables rondes et sièges dessinés ----------------------------------------------------
import { enclosedShapes, imageFurniture } from "../src/lib/plan-import/raster-round-tables.ts";

test("une table ronde dessinée sur une image est lue à son plateau ; un débattement de porte ou un symbole ne l'est pas", () => {
  const sheet = inkSheet(600, 400);
  const circle = (cx: number, cy: number, radius: number, from = 0, to = 360) => { for (let degrees = from; degrees <= to; degrees += 0.25) sheet.dot(cx + radius * Math.cos((degrees * Math.PI) / 180), cy + radius * Math.sin((degrees * Math.PI) / 180)); };
  circle(100, 100, 40);                                   // une table simple
  circle(260, 100, 50); circle(260, 100, 16);             // plateau et pied : UNE table, au plateau
  circle(420, 100, 40); circle(420, 100, 26); circle(420, 100, 12); // trois cercles : un symbole
  // Le débattement d'une porte : deux côtés et un quart de cercle.
  sheet.line(60, 250, 140, 250); sheet.line(60, 250, 60, 330); circle(60, 250, 80, 0, 90);
  // Un ovale (une vasque), un carré (une trémie) : fermés, pas ronds.
  for (let degrees = 0; degrees <= 360; degrees += 0.25) sheet.dot(300 + 50 * Math.cos((degrees * Math.PI) / 180), 300 + 28 * Math.sin((degrees * Math.PI) / 180));
  sheet.line(400, 260, 480, 260); sheet.line(480, 260, 480, 340); sheet.line(480, 340, 400, 340); sheet.line(400, 340, 400, 260);
  const { tables } = enclosedShapes(sheet.ink, 600, 400, 40, 200);
  assert.equal(tables.length, 2);
  const plateau = tables.find((table) => table.x > 200)!, simple = tables.find((table) => table.x < 200)!;
  assert.ok(Math.abs(plateau.x - 260) < 2 && Math.abs(plateau.y - 100) < 2 && Math.abs(plateau.diameter - 100) < 4, JSON.stringify(plateau));
  assert.ok(Math.abs(simple.x - 100) < 2 && Math.abs(simple.diameter - 80) < 4, JSON.stringify(simple));
});

test("les assises posées contre une table sont ses sièges, tournés vers elle ; une assise isolée n'en est pas un", () => {
  // À l'échelle du plan : une table de 1,20 m, quatre assises de 40 cm autour, une cinquième à 3 m.
  const table = { position: { x: 5, y: 5 }, diameter: 1.2 };
  const around = [[5, 4.1], [5.9, 5], [5, 5.9], [4.1, 5]].map(([x, y]) => ({ position: { x, y }, size: 0.4 }));
  const furniture = imageFurniture([table, { position: { x: 12, y: 5 }, diameter: 0.3 }, { position: { x: 15, y: 5 }, diameter: 3 }], [...around, { position: { x: 8, y: 5 }, size: 0.4 }, { position: { x: 5.8, y: 5.8 }, size: 0.9 }]);
  // Une « table » de 30 cm ou de 3 m n'en est pas une ; l'assise isolée et la cellule de 90 cm non plus.
  assert.equal(furniture.filter((item) => item.kind === "round-table").length, 1);
  const chairs = furniture.filter((item) => item.kind === "chair");
  assert.equal(chairs.length, 4);
  assert.ok(chairs.every((chair) => Math.abs(chair.width - 0.5) < 1e-9));
  // Chaque siège regarde la table : même convention que pour un plan CAD.
  for (const chair of chairs) assert.ok(Math.abs(chair.rotationZ - (Math.atan2(5 - chair.position.y, 5 - chair.position.x) - Math.PI / 2)) < 1e-3);
});

test("sur une image, un siège dessiné contre une table ronde est rendu avec elle", () => {
  // Une table Ø 60 px et deux assises fermées de 20 px contre elle, une troisième au loin.
  const sheet = inkSheet(400, 300);
  for (let degrees = 0; degrees <= 360; degrees += 0.25) sheet.dot(150 + 30 * Math.cos((degrees * Math.PI) / 180), 150 + 30 * Math.sin((degrees * Math.PI) / 180));
  const box = (x: number, y: number, side: number) => { sheet.line(x, y, x + side, y); sheet.line(x + side, y, x + side, y + side); sheet.line(x + side, y + side, x, y + side); sheet.line(x, y + side, x, y); };
  box(186, 140, 20); box(94, 140, 20); box(320, 40, 20);
  const shapes = enclosedShapes(sheet.ink, 400, 300, 30, 200, { min: 10, max: 40 });
  assert.equal(shapes.tables.length, 1);
  assert.equal(shapes.seats.length, 3);
  // À 1 cm par pixel : table de 60 cm, assises de 20 cm (trop petites) → à 2 cm par pixel, tout y est.
  const metres = (value: number) => value * 0.02;
  const furniture = imageFurniture(shapes.tables.map((table) => ({ position: { x: metres(table.x), y: metres(table.y) }, diameter: metres(table.diameter) })), shapes.seats.map((seat) => ({ position: { x: metres(seat.x), y: metres(seat.y) }, size: metres(seat.size) })));
  assert.equal(furniture.filter((item) => item.kind === "round-table").length, 1);
  assert.equal(furniture.filter((item) => item.kind === "chair").length, 2);
});

// --- Plans d'annonce : surfaces écrites, dessin au bord de l'image ---------------------------------
import { lengthTexts, paleInkPromoted } from "../src/lib/plan-import/pdf-vector-plan.ts";
import { assessSourceFidelity, fidelityGrids } from "../src/lib/plan-import/source-fidelity.ts";

test("une surface écrite dans une pièce n'est pas une cote hors-tout", () => {
  const word = (text: string, x0: number, y0: number, width: number) => ({ text, bounds: { x0, y0, x1: x0 + width, y1: y0 + 10 } });
  const texts = [
    word("Séjour", 100, 100, 40), word("20,4", 100, 115, 22), word("m²", 125, 115, 12),      // surface, unité lue juste
    word("10,1", 300, 115, 22), word("m°", 325, 116, 12),                                     // unité mal lue par l'OCR
    word("14,2", 500, 115, 22), word("m2", 526, 114, 12),
    word("12,60", 100, 400, 28),                                                               // une vraie cote, seule
    word("8,35", 300, 400, 22), word("m²", 300, 430, 12),                                      // « m² » d'une AUTRE ligne : ne compte pas
    word("3,20", 500, 400, 22), word("m", 600, 400, 8),                                        // « m » loin sur la ligne : une longueur
  ];
  const kept = lengthTexts(texts);
  for (const area of ["20,4", "10,1", "14,2"]) assert.ok(!kept.includes(area), `${area} est une surface`);
  for (const length of ["12,60", "8,35", "3,20", "Séjour"]) assert.ok(kept.includes(length), `${length} doit rester`);
});

test("un dessin posé près du bord de l'image garde son emprise : elle ne déborde pas jusqu'au bord", () => {
  // Une pièce de 10,4 m dont les murs sont à 80 cm du bord de l'image — moins que la fermeture (1,30 m).
  const drawing = canvas(600, 600);
  drawing.fill(40, 40, 560, 50); drawing.fill(40, 550, 560, 560); drawing.fill(40, 40, 50, 560); drawing.fill(550, 40, 560, 560);
  const reading = readWallMass(drawing.pixels, 600, 600, WRITTEN_MPP);
  assert.equal(reading.walls.length, 4);
  const plan = { unit: "m", walls: reading.walls.map((wall, index) => ({ id: `w${index}`, ...wall })), doors: [], windows: [], openings: [], rooms: [] } as unknown as Parameters<typeof fidelityGrids>[0];
  const { cols, rows, cellM } = reading.evidence;
  const { drawnFootprint, modelFootprint } = fidelityGrids(plan, reading.evidence, { registration: "identity" });
  // Aucune cellule d'emprise hors des murs : ni dans la marge, ni au bord de la grille.
  const outside = (grid: Uint8Array) => { let count = 0; for (let row = 0; row < rows; row += 1) for (let col = 0; col < cols; col += 1) { const x = (col + 0.5) * cellM, y = (row + 0.5) * cellM; if (grid[row * cols + col] && (x < 0.7 || y < 0.7 || x > 11.3 || y > 11.3)) count += 1; } return count; };
  assert.equal(outside(drawnFootprint), 0);
  assert.equal(outside(modelFootprint), 0);
  // … et l'emprise est bien celle de la pièce : environ 10,4 m × 10,4 m.
  const area = drawnFootprint.reduce((total, cell) => total + cell, 0) * cellM * cellM;
  assert.ok(Math.abs(area - 10.4 * 10.4) < 3, `emprise ${area.toFixed(1)} m²`);
  assert.equal(assessSourceFidelity(plan, reading.evidence, { registration: "identity" }).status, "faithful");
});

test("des murs gris ou bleus donnent la même échelle que des murs noirs ; le liseré d'un trait noir n'est pas un mur", () => {
  // Le même carré de murs de 10 px, en noir, en gris soutenu, en bleu : même épaisseur lue.
  const drawn = (r: number, g: number, b: number) => {
    const pixels = new Uint8ClampedArray(600 * 600 * 4).fill(255);
    const fill = (x0: number, y0: number, x1: number, y1: number, colour = [r, g, b]) => { for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const k = (y * 600 + x) * 4; pixels[k] = colour[0]; pixels[k + 1] = colour[1]; pixels[k + 2] = colour[2]; } };
    fill(100, 100, 500, 110); fill(100, 490, 500, 500); fill(100, 100, 110, 500); fill(490, 100, 500, 500); fill(300, 110, 310, 490);
    // Du mobilier au trait noir fin, comme sur tout plan.
    fill(150, 200, 250, 201, [0, 0, 0]); fill(150, 200, 151, 300, [0, 0, 0]); fill(350, 350, 450, 352, [0, 0, 0]);
    return pixels;
  };
  for (const [r, g, b] of [[17, 17, 17], [140, 140, 140], [39, 73, 109]]) assert.equal(estimateScaleFromWallThickness(drawn(r, g, b), 600, 600)?.wallPixels, 10, `murs rgb(${r},${g},${b})`);
  // Un gris pâle (filigrane, trame de sol) n'est pas de l'encre : rien n'est estimé.
  assert.equal(estimateScaleFromWallThickness(drawn(205, 205, 205), 600, 600), null);
  // Des murs en DOUBLE TRAIT noir, bordés du liseré gris de l'anticrénelage : l'échelle reste celle de l'écart des traits.
  const outlined = canvas(600, 600);
  const stroke = (x0: number, y0: number, x1: number, y1: number) => { outlined.fill(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 150); outlined.fill(x0, y0, x1, y1, 0); };
  for (const offset of [0, 12]) { stroke(100 + offset, 100 + offset, 500 - offset, 101 + offset); stroke(100 + offset, 499 - offset, 500 - offset, 500 - offset); stroke(100 + offset, 100 + offset, 101 + offset, 500 - offset); stroke(499 - offset, 100 + offset, 500 - offset, 500 - offset); }
  assert.equal(estimateScaleFromWallThickness(outlined.pixels, 600, 600)?.wallPixels, 13);
});

test("des murs gris pâle, invisibles pour la lecture normale, sont lus une fois le clair tenu pour de l'encre", () => {
  // Une pièce aux murs gris clair (196) et son mobilier au trait noir.
  const pale = canvas(600, 600);
  pale.fill(100, 100, 500, 110, 196); pale.fill(100, 490, 500, 500, 196); pale.fill(100, 100, 110, 500, 196); pale.fill(490, 100, 500, 500, 196);
  pale.fill(200, 250, 300, 251); pale.fill(200, 250, 201, 330);
  assert.equal(readWallMass(pale.pixels, 600, 600, WRITTEN_MPP).walls.length, 0);
  assert.equal(estimateScaleFromWallThickness(pale.pixels, 600, 600), null);
  const promoted = paleInkPromoted(pale.pixels)!;
  assert.ok(promoted);
  assert.equal(estimateScaleFromWallThickness(promoted, 600, 600)?.wallPixels, 10);
  assert.equal(readWallMass(promoted, 600, 600, WRITTEN_MPP).walls.length, 4);
  // L'image d'origine n'est pas modifiée ; une image sans rien de pâle n'a pas de seconde lecture.
  assert.equal(pale.pixels[(105 * 600 + 300) * 4], 196);
  const plain = canvas(600, 600); plain.fill(100, 100, 500, 110);
  assert.equal(paleInkPromoted(plain.pixels), null);
});

test("un sol à lames (parquet) n'est pas un escalier ; une volée traversée par un trait d'axe en reste une", () => {
  const strokes = (count: number, spacing: number, width: number) => Array.from({ length: count }, (_, index) => ({ ax: 0, ay: index * spacing, bx: width, by: index * spacing }));
  const sides = (length: number, width: number) => [{ ax: 0, ay: 0, bx: 0, by: length }, { ax: width, ay: 0, bx: width, by: length }];
  // Des lames de parquet de 14 cm sur 1,30 m de large : une sur deux ferait un giron de 28 cm.
  assert.equal(cadStairs([...strokes(14, 0.14, 1.3), ...sides(1.82, 1.3)], "level-0").length, 0);
  // La même largeur avec de VRAIS nez de marche tous les 28 cm : un escalier.
  const flight = [...strokes(8, 0.28, 1.3), ...sides(1.96, 1.3)];
  assert.equal(cadStairs(flight, "level-0").length, 1);
  // … y compris quand deux traits d'axe tombent entre des marches.
  assert.equal(cadStairs([...flight, { ax: 0, ay: 0.42, bx: 1.3, by: 0.42 }, { ax: 0, ay: 1.26, bx: 1.3, by: 1.26 }], "level-0").length, 1);
});

test("un mur longé par un carrelage reste une preuve de mur : la pièce carrelée ne sort pas de l'emprise", () => {
  // Une pièce de 8 m ; sa moitié droite est carrelée, un trait tous les 40 cm, jusqu'au contact des murs.
  const drawing = canvas(600, 600);
  drawing.fill(100, 100, 500, 110); drawing.fill(100, 490, 500, 500); drawing.fill(100, 100, 110, 500); drawing.fill(490, 100, 500, 500);
  for (let x = 310; x < 490; x += 20) drawing.fill(x, 110, x + 1, 490, 120);
  for (let y = 130; y < 490; y += 20) drawing.fill(300, y, 490, y + 1, 120);
  const reading = readWallMass(drawing.pixels, 600, 600, WRITTEN_MPP);
  assert.equal(reading.walls.length, 4);
  // La preuve couvre le mur de droite sur toute sa hauteur, pas seulement ses deux bouts.
  const { cols, cellM, wall } = reading.evidence;
  const column = Math.floor((495 * WRITTEN_MPP) / cellM);
  let covered = 0, total = 0;
  for (let y = 2.4; y < 9.6; y += cellM) { total += 1; if (wall[Math.floor(y / cellM) * cols + column]) covered += 1; }
  assert.ok(covered / total > 0.9, `mur carrelé couvert à ${(covered / total * 100).toFixed(0)} %`);
  const plan = { unit: "m", walls: reading.walls.map((entry, index) => ({ id: `w${index}`, ...entry })), doors: [], windows: [], openings: [], rooms: [] } as unknown as Parameters<typeof fidelityGrids>[0];
  assert.equal(assessSourceFidelity(plan, reading.evidence, { registration: "identity" }).status, "faithful");
});

test("les surfaces d'un PDF vectoriel (coin, largeur, hauteur) ne sont pas des cotes non plus", () => {
  const item = (text: string, x: number, y: number, width: number) => ({ text, x, y, width, height: 9 });
  const kept = lengthTexts([item("20,4", 100, 200, 20), item("m²", 123, 200, 12), item("12,60", 300, 200, 26), item("7,45", 500, 200, 20), item("m²", 500, 240, 12)]);
  assert.ok(!kept.includes("20,4"));
  assert.ok(kept.includes("12,60") && kept.includes("7,45"));
});
