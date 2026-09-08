import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { extractStairs, polygonArea, type StairSegment, type StairText } from "../src/lib/plan-import/pdf-vector-stairs.ts";
import { resolveStairs } from "../src/lib/architecture/stairs.ts";
import { assembleMultiLevelPlan, type LevelSource } from "../src/lib/projects/multi-level-plan.ts";
import { buildSceneModel } from "../src/lib/3d/scene-model.ts";
import { resolveSelection } from "../src/lib/3d/selection.ts";
import { TYPE_LABEL } from "../src/lib/3d/entity-panel-view.ts";
import type { Level, ProjectPlan, Stair } from "../src/types/index.ts";

// Ticket « ESCALIERS ARCHITECTURAUX RÉELS — VILLA MIMOUN ».
//
// LA MATIÈRE DE CES TESTS EST LE DOSSIER LUI-MÊME. `mimoun-escalier.json` n'est pas un dessin
// inventé pour la circonstance : ce sont les traits et les textes RÉELS des pages 3 (plan de
// maçonnerie RDC) et 4 (étage) du dossier Villa Mimoun, extraits du PDF vectoriel et convertis en
// mètres, dans un rayon de 8,5 m autour du mot « Escalier » — donc bruit compris : hachures de
// murs, lignes de cote, traits d'axe en pointillés, garde-corps, mobilier voisin. C'est ce bruit
// qui rend le test utile : sans lui, n'importe quelle lecture naïve passerait.
//
// Ce que le dossier dit, et que ces tests exigent :
//   25 marches numérotées 1 à 25, dont 2 balancées dans le quart tournant du bas ;
//   26 nez de marche dessinés — donc 26 contremarches, la dernière déposant sur le plancher ;
//   emmarchement 1,287 m mesuré, confirmé par la cote imprimée « 1.29 » ;
//   giron 0,30 m ; hauteur franchie 4,45 m (coupes : plancher RDC +0,20 m, étage +4,65 m).
// Ce qu'il ne dit PAS : la hauteur d'une marche. Elle doit rester marquée « déduite ».

interface FixturePage { segments: number[][]; texts: StairText[] }
const fixture = JSON.parse(readFileSync(new URL("./fixtures/mimoun-escalier.json", import.meta.url), "utf8")) as Record<string, FixturePage>;
const segmentsOf = (page: FixturePage): StairSegment[] => page.segments.map(([ax, ay, bx, by]) => ({ ax, ay, bx, by }));
const read = (key: "p3" | "p4", levelId: string) => extractStairs(segmentsOf(fixture[key]), fixture[key].texts, levelId);

test("les deux plans du dossier décrivent le même escalier : 25 marches numérotées, 2 volées et un quart tournant balancé", () => {
  for (const [key, levelId] of [["p3", "level-0"], ["p4", "level-1"]] as const) {
    const stairs = read(key, levelId);
    // UN seul ouvrage par page, malgré les hachures, les lignes de cote et le dallage voisins, qui
    // sont eux aussi des suites de traits parallèles régulièrement espacés.
    assert.equal(stairs.length, 1, `${key} : un seul escalier attendu`);
    const stair = stairs[0];
    assert.equal(stair.name, "Escalier");
    assert.equal(stair.treads.length, 25, `${key} : 25 marches`);
    assert.equal(stair.nosings, 26, `${key} : 26 nez de marche`);
    // L'ordre de montée vient des numéros IMPRIMÉS dans chaque marche, pas d'une hypothèse sur la
    // forme : 1 en bas, 25 en haut, sans trou.
    assert.deepEqual(stair.treads.map((tread) => tread.printedNumber), Array.from({ length: 25 }, (_, index) => index + 1));
    assert.deepEqual(stair.warnings, []);

    assert.equal(stair.flights.length, 2, `${key} : deux volées droites`);
    assert.deepEqual(stair.flights.map((flight) => flight.steps).sort((a, b) => a - b), [2, 21]);
    // Les deux volées sont perpendiculaires : la montée change d'axe au quart tournant.
    const [first, second] = stair.flights;
    assert.equal(first.direction.x * second.direction.x + first.direction.y * second.direction.y, 0);
    assert.equal(stair.treads.filter((tread) => tread.kind === "winder").length, 2, `${key} : deux marches balancées`);
    assert.equal(stair.landings.length, 0, `${key} : un quart tournant balancé n'est pas un palier`);

    assert.equal(stair.width, 1.287);
    assert.equal(stair.printedWidth, 1.29, `${key} : la cote imprimée confirme l'emmarchement mesuré`);
    assert.ok(Math.abs(stair.tread - 0.3) <= 0.005, `giron mesuré ${stair.tread}`);
    // L'emprise est un L — jamais la boîte englobante, qui annexerait la pièce voisine.
    assert.equal(stair.footprint.length, 6, `${key} : contour rectilinéaire à 6 sommets`);
  }

  // Même géométrie sur les deux planches, aux origines de page près : c'est ce qui permettra de
  // reconnaître qu'il s'agit d'un seul ouvrage (voir le test d'assemblage plus bas).
  const [rdc] = read("p3", "level-0");
  const [floor] = read("p4", "level-1");
  const vector = (stair: typeof rdc) => [stair.ascent.to.x - stair.ascent.from.x, stair.ascent.to.y - stair.ascent.from.y];
  const [dx, dy] = vector(rdc);
  const [ex, ey] = vector(floor);
  assert.ok(Math.hypot(dx - ex, dy - ey) < 0.05, `vecteurs de montée ${dx},${dy} vs ${ex},${ey}`);
});

test("rien n'est inventé : sans le mot écrit sur le plan, aucun escalier — et les traits réguliers non numérotés restent dehors", () => {
  // Le mot « Escalier » est la preuve d'existence. Retiré, la page contient toujours ses 26 nez de
  // marche, ses hachures et ses lignes de cote : elle ne doit plus produire aucun ouvrage.
  const page = fixture.p3;
  const muted = page.texts.filter((entry) => !/escalier/i.test(entry.text));
  assert.equal(extractStairs(segmentsOf(page), muted, "level-0").length, 0);

  // Et le mot seul ne suffit pas non plus : sans nez de marche à pas constant, il ne se passe rien.
  assert.equal(extractStairs([], page.texts, "level-0").length, 0);

  // Une nappe régulière posée CONTRE l'escalier — même emmarchement, même giron, collée au limon —
  // n'y entre pas : elle ne porte aucun numéro de marche imprimé. C'est le cas des hachures, des
  // dallages et des calepinages, qui abondent sur un plan d'exécution.
  const [reference] = read("p3", "level-0");
  // Collée au limon gauche de la volée principale, donc RÉELLEMENT adjacente — le contact ne suffit
  // pas à l'écarter, seule la numérotation absente la distingue de marches.
  const beside: StairSegment[] = Array.from({ length: 7 }, (_, index) => {
    const y = reference.ascent.to.y + 0.3 * index;
    return { ax: reference.bounds.minX - reference.width, ay: y, bx: reference.bounds.minX, by: y };
  });
  const [unpolluted] = extractStairs([...segmentsOf(page), ...beside], page.texts, "level-0");
  assert.equal(unpolluted.treads.length, 25, "les traits sans numéro ne rejoignent pas l'ouvrage");

  // Et si des traits prolongeaient PARFAITEMENT la volée — même limon, même pas, dans le
  // prolongement exact —, la géométrie seule serait incapable de les distinguer de marches. C'est
  // alors la NUMÉROTATION qui tranche : elle ne couvre plus toutes les marches construites, et
  // l'ouvrage part en reconstruction partielle avec sa raison écrite. Jamais 31 marches présentées
  // comme lues dans le dossier.
  const extended: StairSegment[] = [];
  for (let index = 1; index <= 6; index += 1) {
    const y = reference.bounds.minY - 0.298 * index;
    extended.push({ ax: reference.bounds.minX, ay: y, bx: reference.bounds.minX + 1.287, by: y });
  }
  const [inflated] = extractStairs([...segmentsOf(page), ...extended], page.texts, "level-0");
  assert.ok(inflated.treads.length > 25, "la géométrie seule ne peut pas les écarter");
  assert.ok(inflated.warnings.some((warning) => /confirmer/i.test(warning)), `avertissement attendu, reçu ${JSON.stringify(inflated.warnings)}`);
});

test("le quart tournant est LU : une diagonale donne des marches balancées, son absence donne un palier", () => {
  // Deux volées perpendiculaires qui se touchent, dessinées à la main pour isoler la seule chose
  // qui change entre les deux lectures : la diagonale de balancement.
  const build = (withDiagonal: boolean): StairSegment[] => {
    const segments: StairSegment[] = [];
    // Volée haute : 4 nez de marche horizontaux, emmarchement 1,20 m, giron 0,30 m.
    for (let index = 0; index < 4; index += 1) segments.push({ ax: 0, ay: index * 0.3, bx: 1.2, by: index * 0.3 });
    // Volée basse : 3 nez de marche verticaux, dans le prolongement, sous le carré d'angle.
    for (let index = 0; index < 3; index += 1) segments.push({ ax: 1.2 + index * 0.3, ay: 0.9, bx: 1.2 + index * 0.3, by: 2.1 });
    if (withDiagonal) segments.push({ ax: 1.2, ay: 0.9, bx: 0, by: 2.1 });
    return segments;
  };
  const numbers: StairText[] = [
    { text: "Escalier", x: 2.4, y: 1.5 },
    // Une cote imprimée juste à côté, mais qui ne vaut PAS l'emmarchement : elle ne doit rien
    // confirmer. Une cote « proche » n'est pas une cote « de cet ouvrage ».
    { text: "3.50", x: 2.2, y: 0.4 },
    ...[[1.95, 1.5], [1.65, 1.5], [0.9, 1.9], [0.3, 1.1], [0.6, 0.75], [0.6, 0.45], [0.6, 0.15]].map(([x, y], index) => ({ text: String(index + 1), x, y })),
  ];

  const [balanced] = extractStairs(build(true), numbers, "level-0");
  assert.equal(balanced.printedWidth, undefined, "aucune cote du dessin ne vaut l'emmarchement : rien n'est confirmé");
  assert.equal(balanced.treads.filter((tread) => tread.kind === "winder").length, 2);
  assert.equal(balanced.landings.length, 0);
  // Une marche balancée est un vrai triangle : les deux moitiés du carré d'angle, pas deux fois lui.
  const winders = balanced.treads.filter((tread) => tread.kind === "winder");
  const square = 1.2 * 1.2;
  for (const winder of winders) assert.ok(Math.abs(polygonArea(winder.polygon) - square / 2) < 0.02, `aire ${polygonArea(winder.polygon)}`);
  assert.ok(Math.abs(winders.reduce((total, winder) => total + polygonArea(winder.polygon), 0) - square) < 0.02);

  const [flat] = extractStairs(build(false), numbers, "level-0");
  assert.equal(flat.landings.length, 1, "sans diagonale, la surface d'angle est un palier");
  assert.equal(flat.treads.filter((tread) => tread.kind === "winder").length, 0);
  assert.ok(Math.abs(polygonArea(flat.landings[0].polygon) - square) < 0.02);
});

test("du dessin au bâtiment : les deux lectures sont réunies, l'escalier relie RDC et étage, sa hauteur de marche est marquée déduite", () => {
  const levels: Level[] = [
    { id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 4.2, heightStatus: "known", unit: "m" },
    { id: "level-1", name: "Étage 1", index: 1, elevationZ: 4.45, height: 3.2, heightStatus: "known", unit: "m" },
  ];
  const asStair = (key: "p3" | "p4", levelId: string): Stair => {
    const [read] = extractStairs(segmentsOf(fixture[key]), fixture[key].texts, levelId);
    return {
      id: `${levelId}:${read.id}`, levelId, name: read.name, position: read.centre, confidence: 1,
      footprint: read.footprint, width: read.width, printedWidth: read.printedWidth, widthStatus: "measured",
      tread: read.tread, treadStatus: "measured", flights: read.flights, landings: read.landings,
      steps: read.treads.map((tread, index) => ({ index: index + 1, kind: tread.kind, polygon: tread.polygon, treadElevationZ: 0, printedNumber: tread.printedNumber })),
      stepCount: read.treads.length, riserCount: read.nosings, ascent: read.ascent, warnings: [],
    };
  };
  // Les deux lectures restent volontairement DÉCALÉES l'une de l'autre, comme dans le bâtiment réel
  // (3,3 m d'écart après recalage des niveaux) : c'est le cas qui a fait naître un second escalier
  // fantôme à l'étage.
  const resolved = resolveStairs([asStair("p3", "level-0"), asStair("p4", "level-1")], levels);
  assert.equal(resolved.stairs.length, 1, "un seul ouvrage");
  assert.equal(resolved.merged.length, 1);
  const stair = resolved.stairs[0];
  assert.equal(stair.levelId, "level-0", "on monte depuis le niveau le plus bas");
  assert.equal(stair.connectsToLevelId, "level-1");
  assert.equal(stair.totalRise, 4.45);
  assert.equal(stair.totalRiseStatus, "measured");
  assert.equal(stair.riserCount, 26);
  assert.equal(stair.riserHeight, 0.171);
  assert.equal(stair.riserHeightStatus, "derived", "aucun document du dossier ne cote la hauteur de marche");
  assert.equal(stair.treadStatus, "measured");
  assert.ok((stair.warnings ?? []).some((warning) => /déduite/i.test(warning)), "la déduction est écrite, pas tue");

  // LES MARCHES RELIENT RÉELLEMENT LES DEUX NIVEAUX : la première est à une contremarche du
  // plancher de départ, la dernière à une contremarche du plancher d'arrivée, et aucune ne le
  // dépasse.
  const elevations = (stair.steps ?? []).map((step) => step.treadElevationZ);
  assert.equal(elevations.length, 25);
  assert.equal(elevations[0], 0.171);
  // La dernière marche est à UNE contremarche du plancher d'arrivée — au millimètre d'arrondi près,
  // la hauteur de marche étant arrondie au millimètre puis répétée 25 fois.
  assert.ok(Math.abs((stair.totalRise as number) - elevations[24] - 0.171) < 0.01, `dernière marche à ${elevations[24]}`);
  for (let index = 1; index < elevations.length; index += 1) {
    assert.ok(elevations[index] > elevations[index - 1], "chaque marche est au-dessus de la précédente");
    assert.ok(elevations[index] <= (stair.totalRise as number), "aucune marche ne dépasse le plancher d'arrivée");
  }
});

test("dans le Studio : l'escalier est posé sur son niveau de départ, sélectionnable et inspectable — et rien d'autre n'a bougé", () => {
  const provenance = { source: "imported" as const, provider: "pdf-vector" };
  const level = (id: string, index: number): Level => ({ id, name: id, index, elevationZ: 0, height: 2.6, heightStatus: "known", unit: "m", provenance });
  const plan = (withStairs: boolean): ProjectPlan => ({
    schemaVersion: "1.0", unit: "m", coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [level("level-0", 0)], rooms: [],
    walls: [
      { id: "w1", start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.6, baseElevationZ: 0, levelId: "level-0", confidence: 1, provenance },
      { id: "w2", start: { x: 0, y: 0 }, end: { x: 0, y: 6 }, thickness: 0.2, thicknessStatus: "known", height: 2.6, baseElevationZ: 0, levelId: "level-0", confidence: 1, provenance },
    ],
    doors: [], windows: [],
    openings: [{ id: "o1", type: "opening", hostWallId: "w1", levelId: "level-0", position: { x: 4, y: 0 }, width: 0.9, confidence: 1, provenance }],
    facadeSpans: [{ id: "s1", levelId: "level-0", start: { x: 2, y: 6 }, end: { x: 5, y: 6 }, thickness: 0.09, reference: "B-2", height: 2.2, confidence: 1, provenance }],
    stairs: withStairs ? [{
      id: "st1", levelId: "level-0", connectsToLevelId: "level-1", name: "Escalier", position: { x: 3, y: 3 }, confidence: 1, provenance,
      width: 1.29, widthStatus: "measured", tread: 0.3, treadStatus: "measured", totalRise: 2.8, riserCount: 10, riserHeight: 0.28, riserHeightStatus: "derived",
      stepCount: 9, steps: Array.from({ length: 9 }, (_, index) => ({ index: index + 1, kind: "straight" as const, polygon: [{ x: 2, y: 3 + index * 0.3 }, { x: 3.29, y: 3 + index * 0.3 }, { x: 3.29, y: 3.3 + index * 0.3 }, { x: 2, y: 3.3 + index * 0.3 }], treadElevationZ: (index + 1) * 0.28 })),
    }] : [],
    detectedElements: [], confidence: 1, provenance,
  });

  // L'ESCALIER EST UNE COUCHE DE PLUS : il n'enlève ni ne déplace rien. Le même dossier assemblé
  // avec et sans escalier doit produire des murs, des ouvertures et des travées IDENTIQUES.
  const sources = (withStairs: boolean): LevelSource[] => [{ level: 0, name: "RDC", plan: plan(withStairs) }];
  const without = assembleMultiLevelPlan(sources(false)).plan;
  const with_ = assembleMultiLevelPlan(sources(true)).plan;
  assert.deepEqual(with_.walls, without.walls);
  assert.deepEqual(with_.openings, without.openings);
  assert.deepEqual(with_.facadeSpans, without.facadeSpans);
  assert.deepEqual(with_.doors, without.doors);
  assert.deepEqual(with_.windows, without.windows);
  assert.equal(without.stairs.length, 0);
  assert.equal(with_.stairs.length, 1);

  // Rendu : l'escalier appartient au niveau d'où l'on monte, et à lui seul.
  const model = buildSceneModel(plan(true), [], [level("level-0", 0), level("level-1", 1)]);
  assert.deepEqual(model.map((view) => view.stairs.length), [1, 0]);
  // Un escalier sans hauteur de marche ne se dessine pas : une reconstruction partielle n'a pas à
  // devenir un escalier plat posé au sol.
  const unresolved = plan(true);
  const partial = buildSceneModel({ ...unresolved, stairs: unresolved.stairs.map((stair) => ({ ...stair, riserHeight: undefined })) }, [], [level("level-0", 0)]);
  assert.equal(partial[0].stairs.length, 0);

  // Sélection et inspection.
  const entity = resolveSelection(plan(true), { entityId: "st1", entityType: "stair", levelId: "level-0" });
  assert.ok(entity);
  assert.equal(entity.entityType, "stair");
  assert.equal(TYPE_LABEL[entity.entityType], "Escalier");
  assert.equal(entity.name, "Escalier");
  assert.equal(entity.levelName, "level-0");
  assert.equal(entity.stair?.riserHeightStatus, "derived");
  assert.equal(entity.stair?.steps?.length, 9);
});
