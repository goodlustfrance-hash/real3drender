// Ticket « CORRIGER P-2 / P-8 SANS TOUCHER AUX AUTRES MURS ».
//
// Cinq contrôles, tous sur des mesures RÉELLES du dossier Villa Mimoun (planche de maçonnerie du
// rez-de-chaussée, échelle 1/100) :
//   1. le défaut lui-même — un jambage de 35 cm capturait la face de 3,22 m du mur voisin ;
//   2. l'appariement ne dépend plus de l'ordre de lecture — c'était toute la faiblesse du « plus
//      proche voisin » ;
//   3. un jambage n'existe QUE s'il prolonge un mur, et disparaît sinon ;
//   4. P-2 et P-8 sont lues à leur place et à la largeur que la nomenclature leur donne ;
//   5. aucun mur n'est allongé au-delà de la maçonnerie dessinée — l'interdit du point 3 du ticket.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  buildVectorGeometry, joinBands, masonryStrokeWidth, pairRuns,
  COLLINEAR_TOLERANCE_M, FACE_TOLERANCE_M, MAX_WALL_THICKNESS_M, MIN_WALL_LENGTH_M, MIN_WALL_THICKNESS_M,
  type Run, type VectorSegment,
} from "../src/lib/plan-import/pdf-vector-walls.ts";

const pair = (runs: Run[]) => pairRuns(runs, MIN_WALL_THICKNESS_M, MAX_WALL_THICKNESS_M, MIN_WALL_LENGTH_M);
const join = (runs: Run[]) => joinBands(pair(runs).bands, COLLINEAR_TOLERANCE_M * 3);

/** LE CAS P-2, tel que la planche le donne. Six bords horizontaux autour de y = 13,3…13,6 m :
 *  le mur est la paire 13,407 / 13,606, tracée sur EXACTEMENT la même étendue de 3,222 m. Les deux
 *  bouts de 0,35 et 0,38 m sont le retour d'angle qui forme le jambage haut de la porte. */
const P2_RUNS: Run[] = [
  { fixed: 13.305, lo: 35.945, hi: 36.326 },
  { fixed: 13.322, lo: 35.962, hi: 36.314 },
  { fixed: 13.390, lo: 36.326, hi: 37.998 },
  { fixed: 13.407, lo: 35.962, hi: 39.184 },
  { fixed: 13.606, lo: 35.962, hi: 39.184 },
  { fixed: 13.619, lo: 35.945, hi: 37.469 },
];

/** LE CAS P-8 : un mur vertical de 16 cm à x ≈ 17,86 m, dont la maçonnerie n'est tracée que par ses
 *  deux jambages — 10,6 cm en bas, 27,9 cm en haut. Entre les deux, 99 cm de vide : la porte. */
const P8_RUNS: Run[] = [
  { fixed: 17.772, lo: 13.619, hi: 13.724 }, { fixed: 17.772, lo: 14.711, hi: 14.990 },
  { fixed: 17.788, lo: 13.606, hi: 13.712 }, { fixed: 17.788, lo: 14.728, hi: 15.007 },
  { fixed: 17.937, lo: 13.606, hi: 13.712 }, { fixed: 17.937, lo: 14.728, hi: 15.007 },
  { fixed: 17.954, lo: 13.619, hi: 13.724 }, { fixed: 17.954, lo: 14.711, hi: 14.990 },
];

interface Fixture { metresPerPoint: number; segments: VectorSegment[]; marks: Array<{ reference: string; position: { x: number; y: number } }> }
const fixture: Fixture = JSON.parse(readFileSync(new URL("./fixtures/mimoun-p2-p8.json", import.meta.url), "utf8"));
/** Ce que la nomenclature de menuiserie du dossier donne pour ces deux portes. Elle ne fabrique
 *  aucune géométrie : elle sert de CONTRÔLE de ce qui a été mesuré sur le dessin. */
const NOMENCLATURE: Record<string, number> = { "P-2": 0.85, "P-8": 1.0 };

test("un jambage de 35 cm ne capture plus la face de 3,22 m du mur voisin", () => {
  const bands = pair(P2_RUNS).bands;
  // LE MUR. Ses deux faces sont tracées sur la même étendue, à 20 cm l'une de l'autre : c'est la
  // seule lecture possible, et c'est celle qui doit sortir.
  const wall = bands.find((band) => Math.abs(band.lo - 35.962) < 1e-9 && Math.abs(band.hi - 39.184) < 1e-9);
  assert.ok(wall, `le mur de 3,22 m n'a pas été formé : ${JSON.stringify(bands)}`);
  assert.ok(Math.abs(wall.thickness - 0.199) < 1e-9, `épaisseur ${wall.thickness}`);
  assert.equal(wall.jamb, false, "un mur de 3,22 m n'est pas un jambage");

  // LE DÉFAUT. Avant correction, le bout de 0,351 m (y = 13,322) s'appariait à la face de 3,222 m
  // (y = 13,407) : 8,5 cm d'épaisseur, 35 cm de long, et la face du mur consommée pour rien. Le
  // recouvrement valait pourtant 100 % du plus COURT des deux bords — c'est ce rapport, et lui seul,
  // qui donnait à un jambage la priorité sur un mur.
  const stolen = bands.find((band) => Math.abs(band.thickness - 0.085) < 0.01 && band.hi - band.lo < 0.5);
  assert.equal(stolen, undefined, "un bout de 35 cm s'est de nouveau approprié une longue face");
  // Et le mur n'est pas non plus découpé en tronçons : au plus une bande par famille de tracé.
  assert.ok(bands.filter((band) => band.lo < 36.4 && band.hi > 37.4).length <= 2, "le mur ressort fragmenté");

  // UN BORD QUI EFFLEURE N'EST PAS UNE FACE. Ce bord de 1,5 m ne fait face au mur que sur 18 cm,
  // soit un huitième de sa propre longueur : c'est un ouvrage voisin qui passe par là, pas la
  // seconde face de ce mur. Il doit rester sans partenaire, et ne rien changer au reste.
  const grazing = pair([...P2_RUNS, { fixed: 13.557, lo: 39.0, hi: 40.5 }]).bands;
  assert.deepEqual(grazing, bands, "un bord qui n'effleure le mur que sur un huitième de sa longueur s'y est apparié");

  // Le même principe entre deux bords LIBRES : trois mètres chacun, trente centimètres en regard.
  // Ce sont deux murs qui se croisent, pas les deux faces d'un seul — et trente centimètres
  // suffiraient pourtant à faire un mur si l'on ne regardait que la longueur du recouvrement.
  assert.deepEqual(pair([{ fixed: 20, lo: 0, hi: 3 }, { fixed: 20.2, lo: 2.7, hi: 6 }]).bands, [], "deux bords qui se croisent ont formé un mur");
});

test("le meilleur appariement gagne, quel que soit l'ordre de lecture des bords", () => {
  // L'ancien parcours servait les bords du plus bas au plus haut et donnait à chacun, à son tour, le
  // meilleur partenaire encore libre : le résultat dépendait donc de l'ordre du balayage, ce qui
  // n'est pas une lecture de dessin mais un artefact d'algorithme. Le classement global doit rendre
  // exactement la même chose sur toutes les permutations.
  const reference = JSON.stringify(pair(P2_RUNS).bands);
  const orders = [
    [...P2_RUNS].reverse(),
    [...P2_RUNS].sort((first, second) => (first.hi - first.lo) - (second.hi - second.lo)),
    [...P2_RUNS].sort((first, second) => (second.hi - second.lo) - (first.hi - first.lo)),
    [P2_RUNS[3], P2_RUNS[0], P2_RUNS[5], P2_RUNS[1], P2_RUNS[4], P2_RUNS[2]],
  ];
  for (const order of orders) assert.equal(JSON.stringify(pair(order).bands), reference, "le résultat dépend de l'ordre de lecture");
  // …et le mur le mieux assorti est bien formé, pas seulement le premier rencontré.
  const bands = pair(P2_RUNS).bands;
  assert.ok(bands.some((band) => band.hi - band.lo > 3), "le mur de 3,22 m manque");
  // Les murs sont RENDUS dans l'ordre du dessin, jamais dans celui du classement : l'identifiant
  // d'un mur est son rang, et il n'a aucune raison de dépendre de la qualité de son appariement.
  const drawn = [...bands].sort((first, second) => first.centre - second.centre || first.lo - second.lo);
  assert.deepEqual(bands, drawn, "les murs sortent dans l'ordre du classement et non dans celui du dessin");
});

test("un jambage n'existe que s'il prolonge un mur, et disparaît sinon", () => {
  // P-8 : les deux jambages de 10,6 cm sont trop courts pour faire un mur, et pourtant ce sont eux
  // qui referment la baie par le bas. Réunis au mur du dessus par-dessus les 99 cm de vide, ils lui
  // rendent son emprise réelle.
  const joined = join(P8_RUNS);
  assert.ok(joined.length > 0, "le mur de P-8 n'a pas été formé");
  for (const band of joined) {
    assert.ok(band.lo <= 13.62 && band.hi >= 14.99, `emprise incomplète : [${band.lo}, ${band.hi}]`);
    assert.ok(Math.abs(band.thickness - 0.166) < 0.02, `épaisseur ${band.thickness}`);
  }
  // LA CONTREPARTIE, et c'est elle qui empêche cette exception de peupler le plan de bouts de
  // maçonnerie : les mêmes jambages, SANS le mur qu'ils prolongent, ne produisent rien du tout.
  assert.deepEqual(join(P8_RUNS.filter((run) => run.hi < 14)), [], "un jambage isolé est devenu un mur");
  // Et un jambage n'attrape pas n'importe quel mur : décalé d'une épaisseur incompatible, il reste
  // orphelin plutôt que d'allonger le voisin.
  const mismatched = P8_RUNS.map((run) => (run.hi < 14 ? { ...run, fixed: run.fixed + (run.fixed < 17.86 ? -0.06 : 0.06) } : run));
  for (const band of join(mismatched)) assert.ok(band.lo > 14, `un jambage d'épaisseur incompatible a allongé un mur : [${band.lo}, ${band.hi}]`);
  // Et il doit rester un JAMBAGE, c'est-à-dire quelque chose qui se construit : deux centimètres de
  // maçonnerie ne sont pas un retour de mur, c'est une fin de trait. Le mur garde alors son emprise.
  const sliver = P8_RUNS.map((run) => (run.hi < 14 ? { ...run, hi: run.lo + 0.02 } : run));
  for (const band of join(sliver)) assert.ok(band.lo > 14, `deux centimètres de trait ont allongé un mur : [${band.lo}, ${band.hi}]`);
});

test("P-2 et P-8 sont lues sur la planche réelle, à la largeur que la nomenclature leur donne", () => {
  const geometry = buildVectorGeometry(fixture.segments, fixture.metresPerPoint, "level-0", { marks: fixture.marks });
  assert.ok(geometry, "aucune géométrie lue sur la planche");
  for (const [reference, width] of Object.entries(NOMENCLATURE)) {
    const mark = fixture.marks.find((entry) => entry.reference === reference);
    assert.ok(mark, `repère absent de la planche : ${reference}`);
    const found = geometry.openings.filter((opening) => Math.hypot(opening.position.x - mark.position.x, opening.position.y - mark.position.y) <= 0.7);
    assert.ok(found.length > 0, `${reference} n'est pas détectée`);
    // La largeur vient du DESSIN — la fiche ne fait que confirmer ce qui a été mesuré. Cinq
    // centimètres sur un tracé au 1/100, c'est un demi-millimètre sur la planche.
    for (const opening of found) assert.ok(Math.abs(opening.width - width) <= 0.05, `${reference} mesurée ${opening.width} m contre ${width} m à la fiche`);
  }
  // Les ouvertures que la planche donnait DÉJÀ ne sont pas perdues au passage.
  for (const reference of ["F-2", "F-3", "P-3"]) {
    const mark = fixture.marks.find((entry) => entry.reference === reference)!;
    assert.ok(geometry.openings.some((opening) => Math.hypot(opening.position.x - mark.position.x, opening.position.y - mark.position.y) <= 1), `${reference} a disparu`);
  }
});

test("aucun mur n'est allongé au-delà de la maçonnerie dessinée", () => {
  const geometry = buildVectorGeometry(fixture.segments, fixture.metresPerPoint, "level-0", { marks: fixture.marks })!;
  const scale = fixture.metresPerPoint;
  const stroke = masonryStrokeWidth(fixture.segments)!;
  const masonry = fixture.segments
    .filter((segment) => Math.round(segment.width * 100) / 100 === stroke && /^#0{3,8}$/i.test(segment.colour))
    .map((segment) => ({ ax: segment.ax * scale, ay: segment.ay * scale, bx: segment.bx * scale, by: segment.by * scale }));

  for (const wall of geometry.walls) {
    const horizontal = wall.axis === "h";
    const centre = horizontal ? wall.start.y : wall.start.x;
    const lo = horizontal ? Math.min(wall.start.x, wall.end.x) : Math.min(wall.start.y, wall.end.y);
    const hi = horizontal ? Math.max(wall.start.x, wall.end.x) : Math.max(wall.start.y, wall.end.y);
    // Les traits RÉELLEMENT tracés sur les deux faces de ce mur, et rien d'autre.
    let drawnLo = Infinity, drawnHi = -Infinity;
    for (const segment of masonry) {
      const across = horizontal ? segment.ay - segment.by : segment.ax - segment.bx;
      if (Math.abs(across) > 0.01) continue;
      const fixed = horizontal ? (segment.ay + segment.by) / 2 : (segment.ax + segment.bx) / 2;
      if (Math.abs(Math.abs(fixed - centre) - wall.thickness / 2) > FACE_TOLERANCE_M) continue;
      const first = horizontal ? segment.ax : segment.ay, second = horizontal ? segment.bx : segment.by;
      drawnLo = Math.min(drawnLo, first, second); drawnHi = Math.max(drawnHi, first, second);
    }
    assert.ok(Number.isFinite(drawnLo), `${wall.id} ne repose sur aucun trait de maçonnerie`);
    // Un millimètre de garde pour l'arrondi de publication ; au-delà, le mur aurait été inventé.
    assert.ok(lo >= drawnLo - 0.002, `${wall.id} commence ${(drawnLo - lo).toFixed(3)} m avant la maçonnerie dessinée`);
    assert.ok(hi <= drawnHi + 0.002, `${wall.id} finit ${(hi - drawnHi).toFixed(3)} m après la maçonnerie dessinée`);
  }
});
