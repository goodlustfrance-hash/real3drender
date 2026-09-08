import assert from "node:assert/strict";
import test from "node:test";
import { readRuledGrid, type GridTextItem } from "../src/lib/plan-import/pdf-ruled-grid.ts";
import { readMenuiserieSchedule, mergeSchedules } from "../src/lib/architecture/menuiserie-schedule.ts";
import { associateAltitudes, readAltitudeMarks, readCeilingHeights, elevationLevelsOf, DETERMINISTIC_CONFIDENCE } from "../src/lib/architecture/document-marks.ts";
import { crossCheckVerticalConstraints, EMPTY_CONSTRAINTS } from "../src/lib/architecture/vertical-constraints.ts";
import { readArchitectureAnalysis } from "../src/lib/architecture/architecture-analysis.ts";
import { matchJoinery, readPlanMarks } from "../src/lib/architecture/joinery-matching.ts";
import { applyJoinery, buildCeilingZones, checkBeforeExtrusion } from "../src/lib/architecture/plan-enrichment.ts";
import type { VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";
import type { Level, Opening, ProjectPlan } from "../src/types";

// Ticket « MENUISERIES + FAÇADES + COUPES + HSP → 3D FIDÈLE ».
//
// Aucun appel réseau, aucune IA : tout ce qui est vérifié ici est lu dans le TEXTE et les TRAITS du
// PDF. Les fixtures reproduisent la structure réelle des planches du dossier Villa Mimoun — tableau
// réglé à cellules fusionnées, cotes d'altitude sur ligne de rappel, « hsp 260 » posés sur un plan.

const seg = (ax: number, ay: number, bx: number, by: number): VectorSegment => ({ ax, ay, bx, by, width: 1, colour: "#000000", paint: 20 });
const txt = (text: string, x: number, y: number): GridTextItem => ({ text, x, y });

/** Un repérage menuiserie tel qu'il est RÉELLEMENT tracé : huit colonnes, une bande par ligne, les
 *  intitulés de section (« LES PORTES ») dans leur PROPRE bande, et une colonne « Niveau » FUSIONNÉE
 *  sur tout un groupe. `groups` décrit les blocs de lignes qui partagent un même libellé de niveau. */
function schedulePage(groups: Array<{ niveau: string; rows: Array<{ section?: string; cells?: string[]; strayRuleAbove?: boolean }> }>): { segments: VectorSegment[]; texts: GridTextItem[] } {
  const columns = [40, 90, 150, 210, 330, 390, 430, 470, 530];
  const top = 60, rowHeight = 40;
  const segments: VectorSegment[] = [];
  const texts: GridTextItem[] = [];
  const total = groups.reduce((count, group) => count + group.rows.length, 0);
  const bottom = top + total * rowHeight;
  // Les séparations de colonne descendent toutes au PIED du tableau : c'est ce pied commun qui
  // identifie le tableau (voir pdf-ruled-grid.ts).
  for (const x of columns) segments.push(seg(x, top, x, bottom));
  segments.push(seg(columns[0], top, columns[columns.length - 1], top));
  segments.push(seg(columns[0], bottom, columns[columns.length - 1], bottom));

  let index = 0;
  for (const group of groups) {
    const groupTop = top + index * rowHeight;
    for (const row of group.rows) {
      const y = top + index * rowHeight;
      // La ligne qui sépare deux menuiseries s'arrête au bord de la colonne « Niveau » : c'est
      // exactement ce qui rend cette cellule fusionnée.
      // `strayRuleAbove` reproduit un défaut du dossier réel : la réglure de la moitié voisine de la
      // planche déborde et traverse la colonne « Niveau », découpant la cellule fusionnée en
      // tranches dont une seule porte le libellé.
      if (index > 0) segments.push(seg(row.strayRuleAbove ? columns[0] : columns[1], y, columns[columns.length - 1], y));
      if (row.section) texts.push(txt(row.section, columns[3] + 4, y + rowHeight / 2));
      row.cells?.forEach((cell, column) => { if (cell !== "") texts.push(txt(cell, columns[column + 1] + 4, y + rowHeight / 2)); });
      index += 1;
    }
    // La FIN d'un groupe traverse aussi la colonne « Niveau » : c'est la seule coupure qu'elle porte.
    const groupBottom = top + index * rowHeight;
    if (groupBottom < bottom) segments.push(seg(columns[0], groupBottom, columns[columns.length - 1], groupBottom));
    texts.push(txt(group.niveau, columns[0] + 4, (groupTop + groupBottom) / 2));
  }
  return { segments, texts };
}

test("le repérage menuiserie est lu colonne par colonne, y compris une ligne composée", () => {
  const page = schedulePage([{
    niveau: "Plan RDC",
    rows: [
      { section: "LES PORTES" },
      { cells: ["P-1", "Bois", "", "280/160 280/60", "-", "280", "Porte pivot"] },
      { cells: ["P-2", "Bois", "", "245/85", "-", "245", "Porte battante simple"] },
      { section: "LES FENETRES" },
      { cells: ["F-1", "Aluminium", "", "180/80", "100", "280", "Ouverture à la française"] },
      { section: "LES BAIES" },
      { cells: ["B-4", "Aluminium", "", "300/810 400/810", "300", "700", "Coulisse 4 vantaux"] },
    ],
  }]);
  const reading = readMenuiserieSchedule({ ...page, documentId: "doc", documentName: "Repérage", page: 7 });
  assert.ok(reading, "le tableau réglé doit être reconnu");
  assert.equal(reading.unreadable.length, 0);
  const items = new Map(reading.items.map((item) => [item.reference, item]));
  assert.equal(items.size, 4);

  // Une porte simple : hauteur/largeur dans cet ordre, allège « - » lue comme « aucune ».
  const p2 = items.get("P-2")!;
  assert.equal(p2.kind, "porte");
  assert.deepEqual([p2.height, p2.width, p2.sill, p2.lintel], [2.45, 0.85, 0, 2.45]);
  assert.equal(p2.material, "Bois");
  assert.equal(p2.issues.length, 0);

  // Une fenêtre : allège + hauteur = linteau, le contrôle interne passe.
  const f1 = items.get("F-1")!;
  assert.deepEqual([f1.kind, f1.height, f1.width, f1.sill, f1.lintel], ["fenetre", 1.8, 0.8, 1, 2.8]);

  // COMPOSÉE À L'HORIZONTALE : deux vantaux de même hauteur -> les largeurs s'additionnent.
  const p1 = items.get("P-1")!;
  assert.equal(p1.composed, true);
  assert.equal(p1.stacked, false);
  assert.deepEqual([p1.height, p1.width], [2.8, 2.2]);

  // COMPOSÉE À LA VERTICALE : deux éléments de même largeur -> les hauteurs s'additionnent. Sans
  // cette distinction, la baie de 8,10 m deviendrait une baie de 16,20 m.
  const b4 = items.get("B-4")!;
  assert.equal(b4.stacked, true);
  assert.deepEqual([b4.height, b4.width], [7, 8.1]);
  // L'allège imprimée est celle d'un composant : celle de l'ensemble est déduite, et le dit.
  assert.equal(b4.sill, 0);
  assert.match(b4.issues.join(" "), /composant de l'ensemble/);
  assert.equal(b4.leaves, 4);
});

test("un ouvrage voisin nommé dans le même tableau n'enrichit jamais le bâtiment", () => {
  // La planche réelle porte l'étage de la villa ET la « Loge Gardien », avec des repères qui se
  // répètent des deux côtés. Un seul trait horizontal traverse la colonne « Niveau » : c'est lui,
  // et lui seul, qui sépare les deux ouvrages.
  const page = schedulePage([
    { niveau: "Plan Etage", rows: [
      { section: "LES PORTES" },
      { cells: ["P-1", "Bois", "", "225/95", "-", "225", "Porte battante simple"] },
      { strayRuleAbove: true, cells: ["P-3", "Bois", "", "225/110", "-", "225", "Porte Coulissant à galandage"] },
    ] },
    { niveau: "Loge Gardien", rows: [{ section: "LES PORTES" }, { cells: ["P-1", "Bois", "", "220/75", "-", "220", "Porte battante simple"] }] },
  ]);
  const reading = readMenuiserieSchedule({ ...page, documentId: "doc", documentName: "Repérage", page: 9 });
  assert.ok(reading);
  assert.equal(reading.items.length, 3);

  const villa = reading.items.find((item) => item.reference === "P-1" && item.structure === null)!;
  const loge = reading.items.find((item) => item.structure !== null)!;
  assert.equal(villa.level, "1");
  assert.equal(villa.height, 2.25);

  // La réglure débordante a coupé la cellule « Niveau » juste au-dessus de P-3 : sa propre tranche
  // est VIDE. Elle appartient pourtant au même groupe, et reprend donc son libellé — sans jamais
  // aller chercher celui de l'ouvrage voisin, qui est écrit dans SA cellule.
  const stray = reading.items.find((item) => item.reference === "P-3")!;
  assert.equal(stray.level, "1");
  assert.equal(stray.structure, null);
  assert.equal(loge.structure, "Loge gardien");
  assert.equal(loge.height, 2.2);

  // Deux fiches « P-1 » cohabitent sans se confondre, et la fusion ne les écrase pas l'une l'autre.
  const merged = mergeSchedules([reading]);
  assert.equal(merged.length, 3);
  assert.equal(merged.filter((item) => item.structure === null).length, 2);
  assert.equal(merged.filter((item) => item.reference === "P-1").length, 2, "les deux P-1 restent distincts");
});

test("chaque cote d'altitude est associée à son élément, et seules les dalles font des planchers", () => {
  // Une façade réelle : le libellé et sa cote sont aux deux extrémités de la MÊME ligne de rappel,
  // à plus de mille points l'un de l'autre.
  const texts: GridTextItem[] = [
    txt("+0.00m", 1117, 486), txt("+0.20m", 1121, 480),
    txt("Niveau dalle", 49, 354), txt("+4.65m", 1121, 354),
    txt("Garde corps en verre", 202, 318), txt("+5.65m", 138, 318),
    txt("Niveau dalle", 53, 258), txt("+8.10m", 1121, 258),
    txt("Lamelles de bois", 361, 240), txt("+8.50m", 234, 240),
  ];
  const marks = readAltitudeMarks({ texts, documentId: "fac", documentName: "Façade principale", page: 1 });
  assert.equal(marks.length, 6);
  assert.equal(marks.find((mark) => mark.altitude === 4.65)!.element, "slab");
  assert.equal(marks.find((mark) => mark.altitude === 5.65)!.element, "guardrail");
  assert.equal(marks.find((mark) => mark.altitude === 8.5)!.element, "cladding");

  const model = associateAltitudes(marks, ["0", "1"]);
  // Deux niveaux, deux planchers : +0.20 pour le rez-de-chaussée (rien ne le cote « dalle », il n'y
  // a rien en dessous), +4.65 pour l'étage. La dalle de couverture ferme le bâtiment.
  assert.deepEqual(model.floors.map((floor) => [floor.level, floor.elevation]), [["0", 0.2], ["1", 4.65]]);
  assert.equal(model.roofSlab, 8.1);
  assert.equal(model.acroterium, 0.4);
  // Le garde-corps et l'habillage NE créent aucun niveau : ils restent des éléments.
  assert.deepEqual(model.elements.map((element) => element.altitude).sort(), [5.65, 8.5]);

  // Hauteurs déduites : 4.65 - 0.20 - 0.25 = 4.20 pour le RDC (le croisement s'en charge) et
  // 8.10 - 4.65 - 0.25 = 3.20 pour l'étage, qui n'a pas de plancher au-dessus de lui.
  const levels = elevationLevelsOf(model, 0.25);
  assert.equal(levels[1].ceilingHeight, 3.2);
  assert.equal(levels[0].ceilingHeight, undefined);

  // SANS COTE « Niveau dalle », aucun plancher n'est attribué — plutôt que d'en placer un au juger.
  const coupe = readAltitudeMarks({ texts: [txt("+0.00m", 10, 400), txt("+0.20m", 10, 390), txt("+4.65m", 10, 300), txt("+8.10m", 10, 200), txt("+8.50m", 10, 100)], documentId: "cut", documentName: "Coupe A-A", page: 5 });
  const unlabelled = associateAltitudes(coupe, ["0", "1"]);
  assert.equal(unlabelled.floors.length, 0);
  assert.ok(unlabelled.unassigned.length > 0);

  // MAIS une altitude déjà nommée « Niveau dalle » par une façade du MÊME dossier reste une dalle
  // sur la coupe qui la reporte : sans ce report, la coupe repartait vers une lecture par vision —
  // un appel payant, plus lent et moins sûr, pour une information déjà lue.
  const carried = associateAltitudes(coupe, ["0", "1"], { knownSlabs: [4.65, 8.1] });
  assert.deepEqual(carried.floors.map((floor) => floor.elevation), [0.2, 4.65]);
  assert.equal(carried.roofSlab, 8.1);
  // Une altitude que RIEN n'a jamais qualifiée n'en profite pas.
  assert.equal(associateAltitudes(coupe, ["0", "1"], { knownSlabs: [3.33] }).floors.length, 0);

  // UNE COTE LUE PRIME SUR UNE COTE ESTIMÉE. Une coupe lue par vision peut annoncer 2,60 m avec une
  // confiance de 95 % pour un rez-de-chaussée que la façade cote à 4,20 m : arbitrer à la confiance
  // laissait gagner l'estimation et écrasait le bâtiment. La valeur retenue est la cote lue, et le
  // désaccord est signalé — jamais tranché en silence.
  const crossed = crossCheckVerticalConstraints({
    levels: [{ level: "0", name: "RDC", height: 2.7, heightKnown: false, habitable: true }],
    sections: [{ documentId: "coupe", documentName: "Coupe A-A", levels: [{ level: "0", ceilingHeight: 2.6 }], openings: [], confidence: 0.95 }],
    elevations: [{ documentId: "facade", documentName: "Façade principale", deterministic: true, orientation: "inconnue", levels: [{ level: "0", ceilingHeight: 4.2 }], openings: [], confidence: DETERMINISTIC_CONFIDENCE }],
  });
  assert.equal(crossed.levelHeights["0"].value, 4.2);
  assert.equal(crossed.levelHeights["0"].origin, "elevation");
  const clash = crossed.inconsistencies.find((entry) => entry.id.startsWith("height-sources:"));
  assert.ok(clash, "le désaccord entre deux documents doit être visible");
  assert.equal(clash.documentValue, 2.6);

  // UNE FAÇADE NE COTE PRESQUE JAMAIS UNE HAUTEUR : elle porte des repères d'ALTITUDE, et la hauteur
  // s'en déduit par soustraction (4.65 - 0.20 - 0.25 = 4.20). Cette déduction ne se faisait que si
  // rien d'autre n'avait été lu — une coupe estimée à 2,60 m suffisait donc à empêcher la valeur
  // juste d'être seulement calculée. Elle est désormais toujours calculée, et c'est l'arbitrage qui
  // tranche.
  const derived = crossCheckVerticalConstraints({
    levels: [{ level: "0", name: "RDC", height: 2.7, heightKnown: false, habitable: true }, { level: "1", name: "Étage 1", height: 2.7, heightKnown: false, habitable: true }],
    sections: [{ documentId: "coupe", documentName: "Coupe A-A", levels: [{ level: "0", ceilingHeight: 2.6 }], openings: [], confidence: 0.99 }],
    elevations: [{ documentId: "facade", documentName: "Façade principale", deterministic: true, orientation: "inconnue", levels: [{ level: "0", floorElevation: 0.2 }, { level: "1", floorElevation: 4.65 }], openings: [], confidence: DETERMINISTIC_CONFIDENCE }],
  });
  assert.equal(Number(derived.levelHeights["0"].value.toFixed(2)), 4.2);
});

test("le rapprochement suit le repère écrit et refuse d'arbitrer sur la seule largeur", () => {
  const items = readMenuiserieSchedule({
    ...schedulePage([{ niveau: "Plan RDC", rows: [
      { section: "LES PORTES" },
      { cells: ["P-1", "Bois", "", "245/95", "-", "245", "Porte battante simple"] },
      { cells: ["P-2", "Bois", "", "245/95", "-", "245", "Porte battante simple"] },
      { section: "LES FENETRES" },
      { cells: ["F-1", "Aluminium", "", "180/50", "100", "280", "Ouverture à la française"] },
    ] }]),
    documentId: "doc", documentName: "Repérage", page: 7,
  })!.items;

  const openings: Array<Pick<Opening, "id" | "position" | "width">> = [
    { id: "o1", position: { x: 2, y: 2 }, width: 0.95 },
    { id: "o2", position: { x: 9, y: 9 }, width: 0.95 },
    { id: "o3", position: { x: 5, y: 5 }, width: 0.5 },
  ];
  // Un repère est écrit à 0,4 m de son ouverture — comme sur le plan réel.
  const marks = readPlanMarks([txt("P-1", 100, 100), txt("F-1", 250, 250)], 0.02);
  const result = matchJoinery({ openings, marks, items, documentId: "plan", page: 3 });

  const byReference = new Map(result.matches.map((match) => [match.reference, match]));
  assert.equal(byReference.get("P-1")!.openingId, "o1");
  assert.equal(byReference.get("P-1")!.method, "reference-mark");
  assert.equal(byReference.get("F-1")!.openingId, "o3");

  // P-2 fait 0,95 m comme P-1, aucun repère ne la désigne, et une seule ouverture de 0,95 m reste
  // libre : le rapprochement est alors SANS ambiguïté, donc accepté — mais annoncé comme tel.
  assert.equal(byReference.get("P-2")!.method, "width-unique");
  assert.ok(byReference.get("P-2")!.confidence < byReference.get("P-1")!.confidence);

  // Avec DEUX candidates de même largeur et aucun repère, rien n'est tranché : c'est l'exigence
  // explicite du ticket.
  const ambiguous = matchJoinery({ openings, marks: [], items: items.filter((item) => item.reference === "P-1"), documentId: "plan", page: 3 });
  assert.equal(ambiguous.matches.length, 0);
  assert.match(ambiguous.unmatchedItems[0].reason, /2 ouvertures de 0.95 m/);

  // Un repère écrit sur le plan mais absent du tableau est DIT, jamais complété.
  const orphan = matchJoinery({ openings, marks: readPlanMarks([txt("B-9", 100, 100)], 0.02), items, documentId: "plan", page: 3 });
  assert.equal(orphan.unmatchedMarks[0].reference, "B-9");
});

test("la HSP est un plafond local : elle ne remplace jamais la hauteur du niveau", () => {
  const ceilings = readCeilingHeights({ texts: [txt("hsp 260", 10, 10), txt("hsp 2.70", 20, 20), txt("hsp 720", 30, 30), txt("hsp 40", 40, 40)], documentId: "fp", documentName: "Faux plafond", page: 2 });
  // Centimètres et mètres coexistent dans le dossier ; une valeur invraisemblable est écartée.
  assert.deepEqual(ceilings.map((mark) => mark.height), [2.6, 2.7, 7.2]);

  const levels: Level[] = [
    { id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 4.2, heightStatus: "known", unit: "m" },
    { id: "level-1", name: "Étage 1", index: 1, elevationZ: 4.45, height: 3.2, heightStatus: "known", unit: "m" },
  ];
  const built = buildCeilingZones(levels, [{ levelId: "level-0", items: [], matches: [], ceilings, voidDeclared: true }]);
  // 2,60 et 2,70 sont des faux plafonds ; 7,20 traverse le RDC et l'étage : c'est un VIDE, pas une
  // lecture ratée — et surtout pas la nouvelle hauteur du rez-de-chaussée.
  assert.deepEqual(built.zones.map((zone) => zone.kind), ["false-ceiling", "false-ceiling", "double-height"]);
  assert.equal(levels[0].height, 4.2, "la hauteur structurelle du niveau reste intacte");

  // Vue de l'étage, la même cote de 7,20 m dépasse tout ce que ce niveau peut contenir : elle est
  // écartée, avec la raison — jamais appliquée pour « faire tenir » le chiffre.
  const fromAbove = buildCeilingZones(levels, [{ levelId: "level-1", items: [], matches: [], ceilings, voidDeclared: true }]);
  assert.equal(fromAbove.zones.length, 2);
  assert.equal(fromAbove.rejected.length, 1);
  assert.match(fromAbove.rejected[0].reason, /cotée depuis un niveau inférieur/);
});

test("le contrôle avant extrusion nomme les deux sources d'un conflit et bloque une hauteur non établie", () => {
  const items = readMenuiserieSchedule({
    ...schedulePage([{ niveau: "Plan RDC", rows: [
      { section: "LES PORTES" },
      { cells: ["P-1", "Bois", "", "245/95", "-", "245", "Porte battante simple"] },
      { cells: ["P-4", "Bois", "", "245/85", "-", "245", "Porte battante simple"] },
    ] }]),
    documentId: "doc", documentName: "Repérage", page: 7,
  })!.items;
  const provenance = { source: "imported" as const, provider: "pdf-vector" };
  const plan: ProjectPlan = {
    schemaVersion: "1.0", unit: "m",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 4.2, heightStatus: "known", slabThickness: 0.25, unit: "m" }],
    rooms: [], doors: [], windows: [], stairs: [], detectedElements: [], confidence: 1, provenance,
    walls: [{ id: "w1", start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 4.2, baseElevationZ: 0, levelId: "level-0", confidence: 1, provenance }],
    openings: [
      { id: "o1", type: "opening", hostWallId: "w1", levelId: "level-0", position: { x: 1.5, y: 0 }, positionOnWall: 0.25, width: 1.4, confidence: 1, provenance },
      { id: "o2", type: "opening", hostWallId: "w1", levelId: "level-0", position: { x: 4, y: 0 }, positionOnWall: 0.66, width: 1.9, confidence: 1, provenance },
    ],
  };

  const match = matchJoinery({ openings: plan.openings, marks: readPlanMarks([txt("P-1", 75, 0)], 0.02), items, documentId: "plan", page: 3 });
  const enriched = applyJoinery(plan, [{ levelId: "level-0", items, matches: match.matches, ceilings: [], voidDeclared: false }]);

  // La fiche ENRICHIT l'ouverture : hauteur, allège, matériau et nature arrivent du tableau ; la
  // largeur et la position restent celles du plan, qui sont des mesures.
  const door = enriched.doors[0];
  assert.equal(door.joinery?.reference, "P-1");
  assert.equal(door.height, 2.45);
  assert.equal(door.width, 1.4, "la largeur mesurée n'est pas réécrite par le tableau");
  assert.equal(enriched.openings.length, 1, "l'ouverture non rapprochée reste générique");

  const report = checkBeforeExtrusion(enriched, { unmatched: [{ levelId: "level-0", reference: "B-2", reason: "aucune ouverture de 5.43 m" }] });
  assert.equal(report.ready, true);
  assert.equal(report.levels[0].qualifiedOpenings, 1);
  assert.equal(report.levels[0].openings, 2);

  // L'écart de largeur entre les deux sources est un CONSTAT nommé, avec les deux valeurs — jamais
  // un arbitrage silencieux.
  const conflict = report.issues.find((issue) => issue.code === "JOINERY_WIDTH_CONFLICT");
  assert.ok(conflict, "l'écart plan / repérage doit être signalé");
  assert.equal(conflict.sources.length, 2);
  assert.match(conflict.message, /Incohérence détectée/);
  assert.ok(report.issues.some((issue) => issue.code === "OPENING_UNQUALIFIED"));
  assert.ok(report.issues.some((issue) => issue.code === "SCHEDULE_UNMATCHED"));

  // Une hauteur de niveau non établie par le dossier BLOQUE : rien ne doit être extrudé sur une
  // valeur de prévisualisation présentée comme une mesure.
  const unknownHeight = checkBeforeExtrusion({ ...enriched, levels: [{ ...enriched.levels[0], heightStatus: "preview-default" }] });
  assert.equal(unknownHeight.ready, false);
  assert.equal(unknownHeight.issues.find((issue) => issue.code === "HEIGHT_UNKNOWN")?.severity, "blocking");

  // MAIS une terrasse de toiture n'a ni porte, ni fenêtre, ni hauteur cotée par une coupe : le lui
  // reprocher bloquerait l'extrusion d'un bâtiment parfaitement lisible.
  const terrace = checkBeforeExtrusion(
    { ...enriched, doors: [], windows: [], openings: [], levels: [{ ...enriched.levels[0], heightStatus: "preview-default" }] },
    { habitable: [] },
  );
  assert.equal(terrace.ready, true, "un niveau non habitable ne bloque pas l'extrusion");
  assert.equal(terrace.issues.some((issue) => issue.code === "NO_OPENING"), false);
  assert.equal(terrace.issues.find((issue) => issue.code === "HEIGHT_UNKNOWN")?.severity, "warning");

  // L'ENRICHISSEMENT DOIT SURVIVRE À LA RELECTURE DU PROJET. L'analyse est reconstruite champ par
  // champ à l'ouverture : un champ oublié disparaît en silence, et le dossier se rouvre vidé de ses
  // menuiseries et de son contrôle — sans la moindre erreur pour le signaler.
  const analysis = {
    generatedAt: "2026-09-06T00:00:00.000Z",
    sections: [], elevations: [], constraints: EMPTY_CONSTRAINTS, contributions: [],
    enrichment: { joinery: items, matches: match.matches.map((entry) => ({ ...entry, levelId: "level-0" })), unmatchedItems: [], unmatchedMarks: [], altitudes: [], ceilingZones: [], rejectedCeilings: [], extrusion: report },
  };
  const reloaded = readArchitectureAnalysis(JSON.parse(JSON.stringify(analysis)));
  assert.equal(reloaded?.enrichment?.joinery.length, items.length);
  assert.equal(reloaded?.enrichment?.matches.length, match.matches.length);
  assert.equal(reloaded?.enrichment?.extrusion.issues.length, report.issues.length);
  assert.equal(reloaded?.enrichment?.extrusion.ready, report.ready);

  // Le lecteur de grille ne fabrique jamais un tableau à partir d'un alignement de texte.
  assert.equal(readRuledGrid([], [txt("P-1", 10, 10)]), null);
});
