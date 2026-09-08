import assert from "node:assert/strict";
import test from "node:test";
import {
  buildVectorGeometry, metresPerPoint, MAX_OPENING_M, type VectorSegment,
} from "../src/lib/plan-import/pdf-vector-walls.ts";
import { segmentWallWithOpenings } from "../src/lib/3d/geometry.ts";

// Ticket « FINIR VILLA MIMOUN : OUVERTURES FUSIONNÉES + GRANDES BAIES ».
//
// CE QUE CES CINQ TESTS TIENNENT, ET POURQUOI CHACUN EXISTE
//
// La lecture d'une ouverture ne repose plus sur « deux bandes alignées séparées par un vide » — ce
// critère fabriquait des portes là où le dessin n'en porte aucune (une cour plantée, un mur plein
// dont l'appariement des bords avait échoué) et fusionnait deux portes jumelles en une seule. Elle
// repose sur ce qui est TRACÉ : la maçonnerie absente, et les tableaux qui la referment.
//
// Les murs, eux, sont VALIDÉS : aucun de ces tests ne tolère qu'un axe, une épaisseur ou un nombre
// de murs change. La seule exception admise — l'extrémité d'un mur qui avance jusqu'au jambage réel
// d'une baie — est tenue par cinq preuves, et le test 4 casse chacune séparément.

const K = metresPerPoint(100); // 1 pt à l'échelle 1/100
const M = (metres: number) => metres / K; // mètres -> points

const seg = (ax: number, ay: number, bx: number, by: number, width = 4, colour = "#000000"): VectorSegment =>
  ({ ax, ay, bx, by, width, colour, paint: 20 });

function edge(ax: number, ay: number, bx: number, by: number, pieces = 6, width = 4): VectorSegment[] {
  return Array.from({ length: pieces }, (_, index) => {
    const t0 = index / pieces, t1 = (index + 1) / pieces;
    return seg(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, width);
  });
}

/** Une bande de maçonnerie horizontale : ses deux bords, distants de `thickness` mètres. */
const band = (x0: number, x1: number, y: number, thickness = 0.2, pieces = 20): VectorSegment[] =>
  [...edge(x0, y - M(thickness) / 2, x1, y - M(thickness) / 2, pieces), ...edge(x0, y + M(thickness) / 2, x1, y + M(thickness) / 2, pieces)];

/** Le TABLEAU : le retour de maçonnerie qui referme le mur sur l'ouverture. */
const reveal = (x: number, y: number, thickness = 0.2): VectorSegment[] =>
  edge(x, y - M(thickness) / 2, x, y + M(thickness) / 2, 3);

/** La MENUISERIE tracée : deux nus fins, dans l'alignement de ceux du mur. */
const joinery = (x0: number, x1: number, y: number, thickness = 0.2): VectorSegment[] =>
  [...edge(x0, y - M(thickness) / 2, x1, y - M(thickness) / 2, 4, 0.5), ...edge(x0, y + M(thickness) / 2, x1, y + M(thickness) / 2, 4, 0.5)];

/** Un POTEAU : un carré de béton, plus étroit que le mur ne le traverse. */
const column = (x: number, y: number, side = 0.3): VectorSegment[] => {
  const half = M(side) / 2;
  return [...edge(x - half, y - half, x - half, y + half, 3), ...edge(x + half, y - half, x + half, y + half, 3)];
};

/** Repère de menuiserie imprimé, en mètres — comme le fait `readVectorPlanPage`. */
const mark = (reference: string, x: number, y: number) => ({ reference, position: { x: x * K, y: y * K } });

const widths = (geometry: { openings: Array<{ width: number }> }) => geometry.openings.map((opening) => Math.round(opening.width * 100) / 100).sort((a, b) => a - b);

test("deux portes jumelles séparées par un trumeau font DEUX ouvertures, jamais une seule", () => {
  // Le trumeau mesure 0,20 m : trop court pour faire un mur, donc invisible à la construction des
  // murs — mais il est DESSINÉ, et c'est cela qui
  // sépare les deux portes. C'est le cas P-7 / P-8 du dossier réel, lu 2,11 m d'un seul tenant.
  const pier0 = 200 + M(1), pier1 = pier0 + M(0.2);
  const drawing = [
    ...band(0, 200, 100), ...band(pier0, pier1, 100), ...band(pier1 + M(1), 500, 100),
    ...reveal(200, 100), ...reveal(pier0, 100), ...reveal(pier1, 100), ...reveal(pier1 + M(1), 100),
  ];
  const geometry = buildVectorGeometry(drawing, K, "level-0");
  assert.ok(geometry);
  assert.equal(geometry.walls.length, 1, "un mur percé deux fois reste UN mur");
  assert.deepEqual(widths(geometry), [1, 1], "deux ouvertures d'un mètre, mesurées");

  // SABOTAGE : le trumeau n'est plus dessiné. Alors rien ne prouve qu'il y a deux ouvertures, et on
  // n'en invente pas : le trou est lu tel qu'il est tracé. On ne découpe JAMAIS pour faire entrer
  // une fiche — il faut la preuve géométrique.
  const merged = buildVectorGeometry(
    [...band(0, 200, 100), ...band(pier1 + M(1), 500, 100), ...reveal(200, 100), ...reveal(pier1 + M(1), 100)],
    K, "level-0",
  );
  assert.deepEqual(widths(merged!), [2.2], "sans trumeau tracé, une seule ouverture — et on le dit");
});

test("une cour entre deux ailes n'est pas une porte, et un mur plein retrouvé n'est pas une baie", () => {
  // 1. LA COUR. Deux murs alignés, un vide de 2 m, et RIEN de dessiné : la maçonnerie ne se referme
  //    sur aucun tableau. C'est le cas mesuré à 4,36 m sur le dossier réel, entre deux ailes de la
  //    villa, qui captait le repère de la porte d'entrée.
  const yard = [...band(0, 200, 100), ...band(200 + M(2), 500, 100)];
  const read = buildVectorGeometry(yard, K, "level-0");
  assert.ok(read);
  assert.equal(read.openings.length, 0, "aucune ouverture inventée");
  assert.equal(read.refusedOpenings.length, 1, "l'interruption est refusée, pas passée sous silence");
  assert.match(read.refusedOpenings[0].reason, /tableau/);
  assert.ok(Math.abs(read.refusedOpenings[0].width - 2) < 0.02, "la largeur refusée est celle qui a été mesurée");

  // 2. LE MUR PLEIN. Mêmes tableaux, mais une face de maçonnerie est tracée d'un bout à l'autre du
  //    vide : le mur continue. C'est le cas P-3, lu 3,06 m alors que la maçonnerie y est pleine.
  const solid = [
    ...band(0, 200, 100), ...band(200 + M(2), 500, 100),
    ...reveal(200, 100), ...reveal(200 + M(2), 100),
    ...edge(200, 100 - M(0.2) / 2, 200 + M(2), 100 - M(0.2) / 2, 8),
    ...edge(200, 100 + M(0.2) / 2, 200 + M(2), 100 + M(0.2) / 2, 8),
  ];
  const full = buildVectorGeometry(solid, K, "level-0");
  assert.equal(full?.openings.length, 0, "là où la maçonnerie est dessinée, il n'y a pas de trou");
  assert.equal(full?.walls.length, 1);
});

test("une grande baie n'est plus refusée sur sa largeur : c'est la menuiserie tracée qui l'atteste", () => {
  // 8,45 m — bien au-delà de MAX_OPENING_M. Sur le dossier réel, c'est la baie B-4 du salon : la
  // maçonnerie s'arrête, la menuiserie continue jusqu'à un poteau rond. L'ancienne limite de largeur
  // la refusait sans la regarder.
  const wide = M(8.45);
  const drawing = [
    ...band(0, 200, 100), ...joinery(200, 200 + wide, 100), ...column(200 + wide, 100),
    ...band(200 + wide + M(0.3), 500, 100),
  ];
  const geometry = buildVectorGeometry(drawing, K, "level-0", { marks: [mark("B-4", 200 + wide / 2, 100)] });
  assert.ok(geometry);
  assert.ok(wide * K > MAX_OPENING_M, "la baie est bien plus large que l'ancienne limite");
  assert.equal(geometry.openings.length, 1);
  // La baie s'arrête au NU du poteau, pas à son axe : 8,45 m moins le demi-poteau.
  assert.ok(Math.abs(geometry.openings[0].width - 8.3) < 0.05, `largeur mesurée ${geometry.openings[0].width} m`);

  // L'OUVERTURE PERCE RÉELLEMENT SON MUR. Ce n'est pas une formalité : une baie en about affleure
  // l'extrémité du mur, et le moteur 3D refuse une ouverture dont l'intervalle sort du mur — au
  // dixième de millimètre près. Une baie « lue » mais recalée par l'extrudeur laisserait un pan de
  // façade aveugle sans que rien ne le signale. On le vérifie donc en découpant vraiment.
  const host = geometry.walls.find((wall) => wall.id === geometry.openings[0].hostWallId);
  assert.ok(host, "l'ouverture a un mur hôte");
  const cut = segmentWallWithOpenings(
    { id: host!.id, start: host!.start, end: host!.end, thickness: host!.thickness, thicknessStatus: "known" as const, height: 3, heightStatus: "preview-default" as const, baseElevationZ: 0, levelId: "level-0", confidence: 1 },
    geometry.openings.map((opening) => ({
      id: opening.id, type: "opening" as const, hostWallId: opening.hostWallId, levelId: "level-0",
      position: opening.position, positionStatus: "known" as const, positionOnWall: opening.positionOnWall,
      width: opening.width, height: 2.2, elevationZ: 0, confidence: 1,
    })),
    "m",
  );
  assert.deepEqual(cut.rejectedOpenings, [], "la baie n'est pas recalée par l'extrudeur");
  assert.equal(cut.validOpenings.length, 1, "elle troue vraiment le mur");
});

test("le mur ne s'allonge que sur preuve : cinq preuves, et chacune cassée le retient", () => {
  const wide = M(6);
  const complete = {
    wall: band(0, 200, 100),
    trace: joinery(200, 200 + wide, 100),
    jamb: column(200 + wide, 100),
    marks: [mark("B-2", 200 + wide / 2, 100)],
    far: band(200 + wide + M(0.3), 500, 100),
    extra: [] as VectorSegment[],
  };
  const build = (parts: Partial<typeof complete>) => buildVectorGeometry(
    [...(parts.wall ?? []), ...(parts.trace ?? []), ...(parts.jamb ?? []), ...(parts.far ?? []), ...(parts.extra ?? [])],
    K, "level-0", { marks: parts.marks ?? [] },
  ) as ReturnType<typeof buildVectorGeometry> & { walls: Array<{ id: string; end: { x: number } }> };

  const geometry = build(complete);
  const extended = geometry.walls.find((wall) => wall.extendedTo?.includes("B-2"));
  assert.ok(extended, "avec les cinq preuves, l'extrémité avance jusqu'au jambage");
  assert.ok(Math.abs(extended!.end.x - (200 + wide) * K + 0.15) < 0.05, `extrémité ${extended!.end.x} m`);
  assert.equal(geometry.openings.length, 1, "et la baie perce ce mur");

  // 1. sans menuiserie tracée : rien ne dit qu'une baie continue le mur.
  assert.equal(build({ ...complete, trace: [] }).walls.some((wall) => wall.extendedTo), false);
  // 2. sans jambage à l'autre bout : une terrasse, pas une baie.
  assert.equal(build({ ...complete, jamb: [], far: [] }).walls.some((wall) => wall.extendedTo), false);
  // 3. sans repère imprimé : aucune menuiserie n'est annoncée là.
  assert.equal(build({ ...complete, marks: [] }).walls.some((wall) => wall.extendedTo), false);
  // 4. de la maçonnerie dessinée dans l'intervalle : le mur continue, on ne lui mange pas sa matière.
  //    Un seul nu suffit à le prouver — et il ne fait pas de mur, donc l'extrémité ne bouge pas.
  const inner = edge(200 + M(2), 100 - M(0.2) / 2, 200 + M(3), 100 - M(0.2) / 2, 4);
  assert.equal(build({ ...complete, extra: inner }).walls.some((wall) => wall.extendedTo), false);

  // 5. LE REPÈRE EST DÉJÀ SERVI par une ouverture : on ne prolonge pas un mur pour lui en fabriquer
  //    une seconde. C'est ce qui interdit l'allongement opportuniste « pour faire correspondre ».
  const pierced = {
    ...complete,
    wall: [...band(0, 200 - M(1.2), 100), ...band(200 - M(0.4), 200, 100), ...reveal(200 - M(1.2), 100), ...reveal(200 - M(0.4), 100)],
    marks: [mark("B-2", 200 + M(0.3), 100)],
  };
  assert.equal(build(pierced).openings.length, 1, "le repère est déjà servi par un vrai trou");
  assert.equal(build(pierced).walls.some((wall) => wall.extendedTo), false);
});

test("l'exception ne déplace qu'une extrémité : axes, épaisseurs et nombre de murs sont inchangés", () => {
  const wide = M(6);
  const drawing = [
    ...band(0, 200, 100), ...joinery(200, 200 + wide, 100), ...column(200 + wide, 100),
    ...band(200 + wide + M(0.3), 500, 100),
    ...band(0, 500, 300, 0.3), // un second mur, sans baie : il ne doit strictement pas bouger.
  ];
  const before = buildVectorGeometry(drawing, K, "level-0")!;
  const after = buildVectorGeometry(drawing, K, "level-0", { marks: [mark("B-2", 200 + wide / 2, 100)] })!;

  assert.equal(after.walls.length, before.walls.length, "aucun mur créé ni supprimé");
  assert.deepEqual(after.walls.map((wall) => wall.id), before.walls.map((wall) => wall.id));
  assert.deepEqual(after.walls.map((wall) => wall.thickness), before.walls.map((wall) => wall.thickness), "épaisseurs inchangées");
  assert.deepEqual(after.walls.map((wall) => wall.axis), before.walls.map((wall) => wall.axis));
  // Un seul mur change, et d'une seule coordonnée : son extrémité.
  const moved = before.walls.filter((wall, index) => JSON.stringify(wall.start) !== JSON.stringify(after.walls[index].start) || JSON.stringify(wall.end) !== JSON.stringify(after.walls[index].end));
  assert.equal(moved.length, 1);
  const twin = after.walls.find((wall) => wall.id === moved[0].id)!;
  assert.deepEqual(twin.start, moved[0].start, "l'origine du mur ne bouge pas");
  assert.equal(twin.end.y, moved[0].end.y, "son axe ne bouge pas");
  assert.ok(twin.end.x > moved[0].end.x, "seule l'extrémité nécessaire avance");
  // L'emprise du bâtiment n'est pas retouchée : la baie s'arrête sur un jambage qui existait déjà.
  assert.deepEqual(after.extent, before.extent);
});
