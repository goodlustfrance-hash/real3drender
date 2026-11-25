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
