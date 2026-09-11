import assert from "node:assert/strict";
import test from "node:test";
import { METRES_PER_POINT_AT_1_1, metresPerPoint, scaleFromPrintedCotes, verifyScale, type VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";

// L'ÉCHELLE MESURÉE SUR LES COTES, PLUTÔT QU'ANNONCÉE PAR UN CARTOUCHE.
//
// Mesuré sur un dossier réel (NIGHTY NINE, plan RDC) : le cartouche imprimé annonce « 1/50 », mais
// il n'est pas extractible — son texte est vectorisé. Le seul texte d'échelle lisible de la page
// est une annotation parasite de bibliothèque de mobilier, « Echelle: 1/75 ». Et c'est ELLE qui
// dit vrai : treize cotes imprimées, de 1,20 m à 8,50 m, confrontées chacune à la ligne qu'elle
// cote, s'accordent sur 1/75 à 0,1 % près.
//
// Le contrôle qui refusait la planche comparait l'emprise des murs (20,84 m) à la plus grande cote
// imprimée (18,90 m) : 10,3 % d'écart. Mais une margelle de piscine et une terrasse débordent du
// hors-tout coté — ce proxy mesurait autre chose que ce qu'il croyait.

const segment = (ax: number, ay: number, bx: number, by: number, width = 0.5): VectorSegment => ({ ax, ay, bx, by, width, colour: "#000000", paint: 0 });
const text = (value: string, x: number, y: number) => ({ text: value, x, y });

/** Une cote de `metres` posée sur une ligne horizontale à l'échelle 1/`denominator`. */
function cote(metres: number, denominator: number, y: number, x0 = 100) {
  const length = metres / metresPerPoint(denominator);
  return { segment: segment(x0, y, x0 + length, y), text: text(metres.toFixed(2), x0 + length / 2, y + 6) };
}

test("plusieurs cotes indépendantes mesurent l'échelle, sans cartouche", () => {
  const drawn = [8.5, 7.9, 3.9, 2.4, 1.2].map((metres, index) => cote(metres, 75, 100 + index * 40));
  const found = scaleFromPrintedCotes(drawn.map(d => d.text), drawn.map(d => d.segment));
  assert.ok(found, "cinq cotes concordantes doivent suffire");
  assert.equal(found.denominator, 75);
  assert.equal(found.cotes.length, 5);
  assert.ok(Math.abs(found.metresPerPoint - metresPerPoint(75)) / metresPerPoint(75) < 0.005);
});

test("une cote isolée ne fait pas une échelle", () => {
  const one = cote(8.5, 75, 100);
  assert.equal(scaleFromPrintedCotes([one.text], [one.segment]), null, "un seul nombre trouve toujours une ligne à sa mesure");
  const two = [cote(8.5, 75, 100), cote(3.9, 75, 160)];
  assert.equal(scaleFromPrintedCotes(two.map(d => d.text), two.map(d => d.segment)), null, "deux non plus");
});

test("des lignes qui ne portent pas la cote sont ignorées", () => {
  const drawn = [8.5, 7.9, 3.9, 2.4, 1.2].map((metres, index) => cote(metres, 75, 100 + index * 40));
  // Un cadre de planche, une diagonale, et une ligne à l'autre bout du dessin : aucune n'est
  // annotée par ces cotes, aucune ne doit produire d'échelle concurrente.
  const decoys = [segment(0, 0, 1190, 0), segment(0, 0, 800, 600), segment(100, 700, 900, 700)];
  const found = scaleFromPrintedCotes(drawn.map(d => d.text), [...drawn.map(d => d.segment), ...decoys]);
  assert.ok(found);
  assert.equal(found.denominator, 75);
});

test("des cotes qui se contredisent ne produisent aucune échelle", () => {
  const mixed = [cote(8.5, 50, 100), cote(7.9, 75, 160), cote(3.9, 100, 220), cote(2.4, 125, 280)];
  const found = scaleFromPrintedCotes(mixed.map(d => d.text), mixed.map(d => d.segment));
  assert.equal(found, null, "quatre échelles différentes ne font pas un accord");
});

test("l'échelle mesurée confirme le cartouche, et l'emprise cesse alors de refuser seule", () => {
  const drawn = [8.5, 7.9, 3.9, 2.4, 1.2].map((metres, index) => cote(metres, 75, 100 + index * 40));
  const measured = scaleFromPrintedCotes(drawn.map(d => d.text), drawn.map(d => d.segment));
  const common = { metresPerPoint: metresPerPoint(75), extent: { width: 20.84, height: 8.55 }, thicknesses: [0.2, 0.2, 0.25], texts: ["18.90", "10.20", "8.50"] };

  const withoutCotes = verifyScale(common);
  assert.equal(withoutCotes.ok, false, "sans mesure, le proxy d'emprise reste le seul repère et il refuse");

  const withCotes = verifyScale({ ...common, measured });
  assert.equal(withCotes.ok, true);
  const envelope = withCotes.checks.find(check => check.label.startsWith("emprise"))!;
  assert.equal(envelope.ok, false, "l'écart d'emprise reste MESURÉ et affiché, il n'est pas effacé");
  assert.ok(withCotes.checks.some(check => check.label.includes("5 cotes imprimées")));
});

test("une échelle mesurée qui contredit le cartouche refuse la lecture", () => {
  // Le cartouche annonce 1/50, les cotes mesurent 1/75 : la planche est une réduction.
  const drawn = [8.5, 7.9, 3.9, 2.4, 1.2].map((metres, index) => cote(metres, 75, 100 + index * 40));
  const measured = scaleFromPrintedCotes(drawn.map(d => d.text), drawn.map(d => d.segment));
  const check = verifyScale({ metresPerPoint: metresPerPoint(50), extent: { width: 13.9, height: 5.7 }, thicknesses: [0.2, 0.2], texts: ["13.90"], measured });
  assert.equal(check.ok, false);
  assert.match(check.reason ?? "", /échelle mesurée/);
  const compared = check.checks.find(c => c.label.includes("cotes imprimées"))!;
  assert.equal(compared.expected, 75, "la mesure est rapportée telle quelle");
  assert.equal(compared.measured, 50, "et le cartouche aussi — l'utilisateur voit les deux");
  assert.ok(compared.deltaPercent > 30);
});

test("le dénominateur mesuré reste dans les échelles d'un plan d'architecture", () => {
  // Des cotes minuscules posées sur un très long trait donneraient une échelle absurde : hors
  // plage, elles ne sont même pas appariées.
  const long = segment(0, 100, 1100, 100);
  const texts = [1.2, 1.4, 1.6, 1.7].map((value, index) => text(value.toFixed(2), 100 + index * 200, 106));
  assert.equal(scaleFromPrintedCotes(texts, [long]), null);
  assert.ok(metresPerPoint(75) / METRES_PER_POINT_AT_1_1 === 75);
});
