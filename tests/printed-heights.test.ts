import assert from "node:assert/strict";
import test from "node:test";
import { dossierLintel, plateCeilingHeight, readAltitudeMarks, readSillMarks } from "../src/lib/architecture/document-marks.ts";
import { openingHeightsFromLintel } from "../src/lib/architecture/plan-enrichment.ts";
import type { Opening, ProjectPlan } from "../src/types/index.ts";

// LA HAUTEUR D'UNE BAIE EST UNE SOUSTRACTION, PAS UNE CONVENTION.
//
// Un plan d'étage est une coupe horizontale : il donne la largeur d'une ouverture et, quand il
// l'écrit, son ALLÈGE — « All 0.90 vr ». Il ne donne jamais son dessus. Les façades du même
// dossier cotent le LINTEAU en toutes lettres. Mesuré sur un dossier réel : 10 ouvertures
// parfaitement relevées restaient invisibles dans la scène faute de hauteur, et le linteau
// « Linteau+2.15 » de la page façades n'était même pas lu — la cote y est COLLÉE à son libellé,
// et le lecteur n'acceptait qu'une cote isolée.

const meta = { documentId: "d", documentName: "dossier", page: 4 };

test("une altitude collée à son libellé est lue, avec ce qu'elle désigne", () => {
  const marks = readAltitudeMarks({ texts: [
    { text: "Linteau+2.15", x: 100, y: 400 },
    { text: "Sablière+2.73", x: 100, y: 300 },
    { text: "Faîtage +4.37", x: 100, y: 200 },
  ], ...meta });
  assert.deepEqual(marks.map((mark) => [mark.element, mark.altitude]), [["lintel", 2.15], ["eaves", 2.73], ["ridge", 4.37]]);
  // La forme historique — cote isolée, libellé posé sur la même ligne de rappel — n'a pas bougé.
  const classic = readAltitudeMarks({ texts: [{ text: "Niveau dalle", x: 10, y: 500 }, { text: "+4.65m", x: 900, y: 503 }], ...meta });
  assert.deepEqual(classic.map((mark) => [mark.element, mark.altitude]), [["slab", 4.65]]);
});

test("le linteau du dossier n'est retenu que si les façades s'accordent", () => {
  const at = (altitude: number, page: number) => readAltitudeMarks({ texts: [{ text: `Linteau+${altitude.toFixed(2)}`, x: 0, y: 0 }], ...meta, page });
  assert.equal(dossierLintel([...at(2.15, 4), ...at(2.15, 5)]), 2.15);
  assert.equal(dossierLintel([...at(2.15, 4), ...at(2.4, 5)]), null, "deux linteaux différents ne se moyennent pas");
  assert.equal(dossierLintel([]), null);
});

test("les allèges écrites sur un plan sont relevées, suffixes de menuiserie compris", () => {
  const marks = readSillMarks([
    { text: "All 0.90 vr", x: 1, y: 2 },
    { text: "All 0.00", x: 3, y: 4 },
    { text: "All 1.20 vi vf", x: 5, y: 6 },
    { text: "Allège: 1,10", x: 7, y: 8 },
    { text: "Allée 4.00", x: 9, y: 10 },
    { text: "All 9.00", x: 11, y: 12 },
  ]);
  assert.deepEqual(marks.map((mark) => mark.sill), [0.9, 0, 1.2, 1.1]);
  assert.equal(marks[0].label, "All 0.90 vr", "le suffixe est conservé tel quel, jamais interprété");
});

const plan = (openings: Opening[]): ProjectPlan => ({
  schemaVersion: "1.0", unit: "m",
  coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
  levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
  walls: [{ id: "w", start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 }],
  rooms: [], doors: [], windows: [], openings, stairs: [], detectedElements: [], facadeSpans: [],
} as unknown as ProjectPlan);

const opening = (id: string, elevationZ?: number, height?: number): Opening => ({
  id, type: "opening", hostWallId: "w", levelId: "level-0", position: { x: 4, y: 0 }, positionOnWall: 0.5, width: 1.2,
  ...(elevationZ === undefined ? {} : { elevationZ }), ...(height === undefined ? {} : { height, heightStatus: "known" as const }), confidence: 1,
});

test("hauteur = linteau − allège, et rien n'est complété sans allège lue", () => {
  const before = plan([opening("fenetre", 0.9), opening("porte", 0), opening("sans-allege")]);
  const after = openingHeightsFromLintel(before, 2.15);
  assert.deepEqual(after.openings.map((o) => [o.id, o.height ?? null, o.heightStatus ?? null]), [
    ["fenetre", 1.25, "known"],
    ["porte", 2.15, "known"],
    ["sans-allege", null, null],
  ]);
  assert.deepEqual(openingHeightsFromLintel(before, null), before, "sans linteau lu, le plan ne bouge pas");
});

test("une hauteur déjà mesurée ne bouge pas, et une soustraction invraisemblable est écartée", () => {
  const documented = openingHeightsFromLintel(plan([opening("fiche", 0.9, 1.4)]), 2.15);
  assert.equal(documented.openings[0].height, 1.4, "la fiche de menuiserie prime sur la soustraction");
  // Allège au-dessus du linteau : la soustraction est négative, donc ce linteau ne décrit pas
  // cette baie — on n'écrit rien plutôt que d'inventer.
  assert.equal(openingHeightsFromLintel(plan([opening("incoherente", 2.4)]), 2.15).openings[0].height, undefined);
});

test("la hauteur sous plafond d'une planche reste une lecture, jamais un arbitrage", () => {
  assert.equal(plateCeilingHeight([{ text: "HSP 2.50" }, { text: "HSP 2.50" }])!.metres, 2.5);
  assert.equal(plateCeilingHeight([{ text: "hsp 260" }])!.metres, 2.6, "la planche qui cote en centimètres est lue aussi");
  assert.equal(plateCeilingHeight([{ text: "HSP 2.50" }, { text: "HSP 3.20" }]), null);
});
