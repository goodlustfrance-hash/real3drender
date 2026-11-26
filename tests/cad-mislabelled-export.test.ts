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
