import assert from "node:assert/strict";
import test from "node:test";
import { dossierRoof, type AltitudeMark } from "../src/lib/architecture/document-marks.ts";
import { defaultRoofForLevel, PREVIEW_RIDGE_HEIGHT_M, ROOF_COTE_TOLERANCE_M } from "../src/lib/3d/roof.ts";
import type { Wall } from "../src/types/index.ts";

// LA COUVERTURE QUE LE DOSSIER COTE.
//
// Une façade d'exécution écrit sa sablière et son faîtage en toutes lettres — mesuré sur un dossier
// réel : « Sablière 2.73 » neuf fois, « Faîtage 4.37 » quatre fois. Ces deux altitudes suffisent à
// poser une couverture exacte : base, hauteur, donc pente. L'outil n'en proposait qu'un aperçu à
// 1,60 m de faîtage, quelle que soit la maison.
//
// Ce que ces tests fixent : la cote prime l'aperçu, plusieurs sablières ne se contredisent pas (un
// bâtiment à décrochés en cote une par corps, la plus basse donne la naissance), et une cote qui ne
// décrit pas CE niveau-là ne le déforme pas.

const mark = (element: AltitudeMark["element"], altitude: number): AltitudeMark =>
  ({ element, altitude, x: 0, y: 0, documentId: "d", documentName: "façade", page: 1 }) as AltitudeMark;

const wall = (id: string, sx: number, sy: number, ex: number, ey: number, height = 2.5): Wall => ({
  id, start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: 0.2, thicknessStatus: "known",
  height, heightStatus: "known", baseElevationZ: 0, levelId: "level-0", confidence: 1,
});
const box = (height = 2.5): Wall[] => [
  wall("n", 0, 0, 10, 0, height), wall("s", 0, 6, 10, 6, height),
  wall("o", 0, 0, 0, 6, height), wall("e", 10, 0, 10, 6, height),
];

test("la sablière la plus basse et le faîtage le plus haut décrivent la couverture", () => {
  const read = dossierRoof([mark("eaves", 3.16), mark("eaves", 2.73), mark("ridge", 4.37), mark("lintel", 2.15)]);
  assert.deepEqual(read, { eavesZ: 2.73, ridgeZ: 4.37 });
});

test("sans faîtage, ou avec un faîtage qui ne domine pas sa sablière, rien n'est affirmé", () => {
  assert.equal(dossierRoof([mark("eaves", 2.73)]), null);
  assert.equal(dossierRoof([mark("ridge", 4.37)]), null);
  assert.equal(dossierRoof([mark("eaves", 4.37), mark("ridge", 2.73)]), null);
});

test("le toit proposé prend les cotes du dossier plutôt que son faîtage d'aperçu", () => {
  const roof = defaultRoofForLevel(box(), "level-0", "gable", 0, { eavesZ: 2.73, ridgeZ: 4.37 });
  assert.ok(roof);
  assert.equal(roof.baseElevationZ, 2.73, "la naissance des pans est la sablière cotée");
  assert.equal(roof.ridgeHeight, 1.64, "le faîtage est une différence, pas une convention");
});

test("sans cote au dossier, la proposition d'aperçu est exactement celle d'avant", () => {
  const roof = defaultRoofForLevel(box(), "level-0", "gable", 0, null);
  assert.ok(roof);
  assert.equal(roof.baseElevationZ, 2.5, "le haut des murs relevés");
  assert.equal(roof.ridgeHeight, PREVIEW_RIDGE_HEIGHT_M);
});

test("une cote qui passe sous le haut des murs décrit un autre corps : l'aperçu reprend la main", () => {
  const roof = defaultRoofForLevel(box(6), "level-0", "gable", 0, { eavesZ: 2.73, ridgeZ: 4.37 });
  assert.ok(roof);
  assert.equal(roof.baseElevationZ, 6, `à plus de ${ROOF_COTE_TOLERANCE_M} m sous les murs, la cote ne décrit pas ce niveau`);
  assert.equal(roof.ridgeHeight, PREVIEW_RIDGE_HEIGHT_M);
});

test("un toit plat reste plat, coté ou non", () => {
  const roof = defaultRoofForLevel(box(), "level-0", "flat", 0, { eavesZ: 2.73, ridgeZ: 4.37 });
  assert.ok(roof);
  assert.equal(roof.ridgeHeight, 0);
});

// --- LA TOITURE COTÉE EST EFFECTIVE, PAS SEULEMENT PROPOSÉE (ticket « LIVRAISON PRODUIT », §9) ----

import { documentedRoofFor } from "../src/lib/3d/roof.ts";

const roofWalls = [
  { id: "w1", start: { x: 0, y: 0 }, end: { x: 12, y: 0 }, thickness: 0.2, thicknessStatus: "known" as const, height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1 },
  { id: "w2", start: { x: 12, y: 0 }, end: { x: 12, y: 8 }, thickness: 0.2, thicknessStatus: "known" as const, height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1 },
  { id: "w3", start: { x: 12, y: 8 }, end: { x: 0, y: 8 }, thickness: 0.2, thicknessStatus: "known" as const, height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1 },
  { id: "w4", start: { x: 0, y: 8 }, end: { x: 0, y: 0 }, thickness: 0.2, thicknessStatus: "known" as const, height: 2.7, baseElevationZ: 0, levelId: "level-0", confidence: 1 },
];
const noEdits = { roof: null };

test("une sablière et un faîtage cotés donnent une toiture RÉELLE, à la hauteur du dossier", () => {
  const roof = documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 2.73, ridgeZ: 4.37 }, noEdits);
  assert.ok(roof, "le dossier cote sa couverture : elle doit exister");
  assert.equal(roof!.baseElevationZ, 2.73);
  assert.equal(roof!.ridgeHeight, 1.64, "la hauteur du faîtage est la différence des deux cotes, pas un aperçu");
});

test("sans cotes au dossier, AUCUNE toiture n'est fabriquée", () => {
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, null, noEdits), null);
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, undefined, noEdits), null);
});

test("un faîtage qui ne domine pas la sablière n'est pas une toiture", () => {
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 4, ridgeZ: 3 }, noEdits), null);
});

test("la toiture de l'utilisateur prime sur celle du dossier", () => {
  const sienne = documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 2.73, ridgeZ: 4.37 }, noEdits)!;
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 2.73, ridgeZ: 4.37 }, { roof: sienne }), null);
});

test("une toiture RETIRÉE ne revient pas : c'est tout l'objet de roofDismissed", () => {
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 2.73, ridgeZ: 4.37 }, { roof: null, roofDismissed: true }), null);
});

test("une cote qui ne domine pas le haut des murs décrit un autre corps de bâtiment : rien n'est montré", () => {
  // Sablière annoncée à 1,50 m alors que les murs montent à 2,70 : ce n'est pas la couverture d'ici.
  assert.equal(documentedRoofFor(roofWalls, "level-0", 0, { eavesZ: 1.5, ridgeZ: 3 }, noEdits), null);
});
