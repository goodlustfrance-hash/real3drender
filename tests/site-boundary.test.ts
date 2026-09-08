// Ticket « MUR DE CLÔTURE + PORTAIL / PORTILLON RÉELS ».
//
// CE QUI EST DESSINÉ SUR LA PAGE RÉELLE (Villa Mimoun, PDF Maçonnerie p.6) et que ces tests
// tiennent :
//
//   • le côté droit de l'enceinte est tracé en TROIS morceaux séparés par deux vides, et la page
//     COTE ces vides : « 5.00 » et « 1.20 », écrits à 21 cm de leur milieu. Ce sont les accès ;
//   • les autres interruptions (10 cm dans un angle, entre l'axe du mur et le trait de sa face) n'en
//     sont pas : un mur qui rejoint son voisin n'ouvre pas un passage ;
//   • et surtout : le mot « clôture » n'apparaît NULLE PART dans les 22 pages du dossier, pas plus
//     que « portail » ou « portillon ». Aucune hauteur n'y est écrite. Elle ne doit donc pas être
//     inventée, et la nature des accès reste à confirmer.
import assert from "node:assert/strict";
import test from "node:test";
import { boundaryRuns, parcelOutline, type SiteSegment, type SiteTextItem } from "../src/lib/plan-import/pdf-site-plan.ts";
import { buildSitePlan } from "../src/lib/plan-import/pdf-site-reader.ts";
import { applySceneEditOperation, createSceneEdits } from "../src/lib/3d/scene-edits.ts";

const M = 0.04;
const seg = (ax: number, ay: number, bx: number, by: number, width = 0.12): SiteSegment => ({ ax, ay, bx, by, width, colour: "#000000" });
const text = (value: string, x: number, y: number): SiteTextItem => ({ text: value, x, y });
const box = (x0: number, y0: number, x1: number, y1: number, width = 0.12): SiteSegment[] => [
  seg(x0, y0, x1, y0, width), seg(x0, y1, x1, y1, width), seg(x0, y0, x0, y1, width), seg(x1, y0, x1, y1, width),
];
const filler = (count: number): SiteSegment[] => Array.from({ length: count }, (_, i) => seg(2000 + (i % 40), 2000 + Math.floor(i / 40), 2000 + (i % 40) + 0.4, 2000 + Math.floor(i / 40)));

/** Une enceinte de 32 × 32 m dessinée COMME SUR LA PAGE RÉELLE : en DOUBLE LIGNE (les deux faces
 *  du mur, 5 pt = 0,20 m d'écart), avec les dépassements d'angle du dessinateur, et un côté droit
 *  coupé par un vide de 1,20 m puis un de 5,00 m. Ces dépassements laissent, entre l'axe du mur et
 *  le bout de sa face, des jeux de 10 cm : ce ne sont PAS des ouvertures, et c'est précisément ce
 *  que le décor doit reproduire pour que la règle soit mise à l'épreuve. */
const enclosureWithGates = (): SiteSegment[] => [
  // Face extérieure, avec dépassements aux angles.
  seg(100, 90, 100, 900, 0.36), seg(100, 900, 905, 900, 0.36),
  // Face intérieure.
  seg(105, 105, 105, 895, 0.36), seg(105, 895, 895, 895, 0.36),
  // Le côté bas est coupé en deux par une CASSURE DE TRACÉ de 8 pt (0,32 m) — le genre de trou
  // qu'un dessin laisse là où une ligne de cote traverse. Ce n'est pas un passage : un mur de
  // clôture ne s'ouvre pas sur 32 cm, et le confondre avec un accès en inventerait un troisième.
  seg(105, 100, 480, 100, 0.36), seg(488, 100, 895, 100, 0.36),
  seg(105, 105, 480, 105, 0.36), seg(488, 105, 895, 105, 0.36),
  // Côté droit, DEUX faces, chacune en trois morceaux : vide de 30 pt (1,20 m) puis de 125 pt (5,00 m).
  seg(900, 90, 900, 200, 0.36), seg(900, 230, 900, 400, 0.36), seg(900, 525, 900, 900, 0.36),
  seg(895, 105, 895, 200, 0.36), seg(895, 230, 895, 400, 0.36), seg(895, 525, 895, 895, 0.36),
];
const BUILDING = [{ x: 8, y: 8 }, { x: 20, y: 8 }, { x: 20, y: 20 }, { x: 8, y: 20 }];
const PAGE = { width: 60, height: 60 };

test("le mur suit la parcelle et s'interrompt là où le dessin s'interrompt", () => {
  const segments = [...enclosureWithGates(), ...filler(200)];
  const parcel = parcelOutline(segments, M, BUILDING, PAGE);
  assert.ok(!("refused" in parcel), "la parcelle doit être trouvée");
  const built = boundaryRuns(parcel.polygon, 0.2, segments, M);

  // DEUX ouvertures, et deux seulement : les raccords d'angle n'en sont pas.
  // DEUX, et deux seulement : ni la cassure de tracé de 32 cm en bas, ni les jeux d'angle de 10 cm.
  assert.equal(built.openings.length, 2, JSON.stringify(built.openings));
  const widths = built.openings.map((opening) => Number(opening.width.toFixed(2))).sort((a, b) => a - b);
  assert.deepEqual(widths, [1.2, 5]);

  // Le mur bâti ne recouvre PAS les ouvertures : aucun tronçon ne traverse un vide.
  for (const opening of built.openings) {
    const ox0 = Math.min(opening.start.y, opening.end.y), ox1 = Math.max(opening.start.y, opening.end.y);
    for (const run of built.runs) {
      const vertical = Math.abs(run.end.x - run.start.x) < 1e-6;
      if (!vertical || Math.abs(run.start.x - opening.start.x) > 0.01) continue;
      const r0 = Math.min(run.start.y, run.end.y), r1 = Math.max(run.start.y, run.end.y);
      assert.ok(r1 <= ox0 + 1e-6 || r0 >= ox1 - 1e-6, `un tronçon traverse une ouverture : ${JSON.stringify(run)}`);
    }
  }
  // Le mur bâti fait bien le tour, moins les accès : 4 × 31,8 m d'axe − 6,20 m d'ouvertures.
  const total = built.runs.reduce((sum, run) => sum + Math.hypot(run.end.x - run.start.x, run.end.y - run.start.y), 0);
  assert.ok(Math.abs(total - (4 * 31.8 - 6.2)) < 0.5, `longueur bâtie ${total.toFixed(2)} m`);
});

test("la largeur d'un accès est confirmée par la cote imprimée à côté de lui", () => {
  const walls = [{ ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 }, { ax: 20, ay: 10, bx: 0, by: 10 }, { ax: 0, ay: 10, bx: 0, by: 0 }];
  const building = [seg(200, 200, 700, 200, 0.96), seg(700, 200, 700, 450, 0.96), seg(700, 450, 200, 450, 0.96), seg(200, 450, 200, 200, 0.96)];
  const enclosure = [
    seg(50, 50, 1200, 50, 0.36), seg(50, 1000, 1200, 1000, 0.36), seg(50, 50, 50, 1000, 0.36),
    seg(1200, 50, 1200, 300, 0.36), seg(1200, 425, 1200, 1000, 0.36),
  ];
  const texts = [
    text("1/100", 1300, 1150),
    text("20.00", 450, 190), text("20.00", 450, 460), text("10.00", 190, 325), text("10.00", 710, 325),
    text("20.00", 450, 210), text("20.00", 450, 440), text("10.00", 210, 325), text("10.00", 690, 325),
    text("+20 cm", 450, 325),
    // LA COTE DE L'ACCÈS, écrite à côté de son vide : 125 pt = 5,00 m.
    text("5.00", 1215, 362),
  ];
  const read = buildSitePlan({ segments: [...building, ...enclosure, ...filler(420)], texts, pageNumber: 6, documentId: "d", documentName: "masse.pdf", buildingWalls: walls, pageSize: { width: 1400, height: 1200 } });
  assert.ok(read.ok, `lecture refusée : ${read.ok ? "" : read.reason}`);
  const boundary = read.site.boundary;
  assert.ok(boundary, `aucune clôture : ${JSON.stringify(read.site.refused)}`);
  assert.equal(boundary.openings.length, 1);
  const opening = boundary.openings[0];
  assert.ok(Math.abs(opening.width - 5) < 0.06, `largeur ${opening.width}`);
  assert.equal(opening.widthStatus, "measured", "une cote imprimée à côté du vide doit le confirmer");
  // La nature n'est PAS déduite de la largeur : le plan ne la nomme pas.
  assert.equal(opening.nature, null);
  // Le mur repose sur le terrain, à l'altitude du sol naturel — jamais à 0.
  assert.equal(boundary.elevationZ, read.site.parcel?.elevationZ);
  assert.equal(boundary.thickness, 0.2);
  assert.equal(boundary.sourceDocument, "masse.pdf");
  assert.equal(boundary.page, 6);
});

test("aucune hauteur n'est inventée quand le dossier n'en écrit aucune", () => {
  const walls = [{ ax: 0, ay: 0, bx: 20, by: 0 }, { ax: 20, ay: 0, bx: 20, by: 10 }, { ax: 20, ay: 10, bx: 0, by: 10 }, { ax: 0, ay: 10, bx: 0, by: 0 }];
  const building = [seg(200, 200, 700, 200, 0.96), seg(700, 200, 700, 450, 0.96), seg(700, 450, 200, 450, 0.96), seg(200, 450, 200, 200, 0.96)];
  const enclosure = box(50, 50, 1200, 1000, 0.36);
  const cotes = [
    text("1/100", 1300, 1150),
    text("20.00", 450, 190), text("20.00", 450, 460), text("10.00", 190, 325), text("10.00", 710, 325),
    text("20.00", 450, 210), text("20.00", 450, 440), text("10.00", 210, 325), text("10.00", 690, 325),
  ];
  const read = (texts: SiteTextItem[]) => {
    const result = buildSitePlan({ segments: [...building, ...enclosure, ...filler(420)], texts, pageNumber: 6, documentId: "d", documentName: "masse.pdf", buildingWalls: walls, pageSize: { width: 1400, height: 1200 } });
    assert.ok(result.ok, `lecture refusée : ${result.ok ? "" : result.reason}`);
    return result.site.boundary;
  };

  // 1. Dossier muet — comme la page réelle : rien n'est affirmé.
  const silent = read(cotes);
  assert.ok(silent);
  assert.equal(silent.height, null, "aucune hauteur ne doit être produite");
  assert.equal(silent.heightStatus, "undocumented");
  assert.equal(silent.heightSource, null);
  // Un aperçu existe pour pouvoir dessiner quelque chose, mais il est marqué comme tel.
  assert.ok(silent.previewHeight > 0);
  assert.notEqual(silent.previewHeight, silent.height);

  // 2. Dossier qui NOMME la clôture et écrit sa hauteur : elle est lue, avec sa provenance.
  const documented = read([...cotes, text("Clôture", 640, 60), text("2.20", 660, 70)]);
  assert.ok(documented);
  assert.equal(documented.height, 2.2);
  assert.equal(documented.heightStatus, "documented");
  assert.match(documented.heightSource ?? "", /masse\.pdf p\.6 — « Clôture »/);
});

test("le Studio ne laisse renseigner que ce que le dossier ne dit pas", () => {
  const context = { placements: [], levelIds: ["level-0"], levels: [], catalog: [], walls: [], openings: [], rooms: [], unit: "m" as const };
  const edits = createSceneEdits();
  // La hauteur manquante est saisissable…
  const set = applySceneEditOperation(edits, { kind: "boundary-set", patch: { heightM: 2.4 } }, context);
  assert.ok(set.ok, set.ok ? "" : set.reason);
  assert.equal(set.edits.boundary?.heightM, 2.4);
  // …la visibilité aussi, sans effacer la hauteur déjà saisie.
  const hidden = applySceneEditOperation(set.edits, { kind: "boundary-set", patch: { hidden: true } }, context);
  assert.ok(hidden.ok);
  assert.equal(hidden.edits.boundary?.hidden, true);
  assert.equal(hidden.edits.boundary?.heightM, 2.4);
  // …mais une hauteur absurde est refusée, plutôt que de produire un mur de 40 m.
  const absurd = applySceneEditOperation(edits, { kind: "boundary-set", patch: { heightM: 40 } }, context);
  assert.ok(!absurd.ok);
  assert.match(absurd.reason, /entre 0,30 et 6 m/);
  // Et le reste de la scène n'est pas touché : la clôture est une couche à part.
  assert.deepEqual({ ...set.edits, boundary: undefined }, { ...edits, boundary: undefined });
});
