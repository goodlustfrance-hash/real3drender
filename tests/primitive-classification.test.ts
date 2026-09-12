// Mission « RASTER → primitives → classification sémantique → candidats structurels ».
//
// Le défaut : sur un SCAN il n'y a plus de plume, et le mobilier s'apparie en « murs » exactement
// comme la maçonnerie. Mesuré sur Villa Oasis (plan d'exécution scanné, 1/119) : 3 190 m de faces
// appariées sur un bâtiment de 34 × 20 m, et un histogramme d'épaisseurs PLAT de 7 à 62 cm — la
// signature d'un appariement qui a tout pris.
//
// Ce que ces contrôles vérifient, dans l'ordre :
//   1. la cavité d'un mur est vide, celle d'un meuble est pleine — la preuve centrale ;
//   2. une ligne d'axe est traversée de part en part, une face de maçonnerie jamais ;
//   3. un calepinage est une famille à pas régulier ;
//   4. un cartouche est de l'encre que du blanc sépare du dessin ;
//   5. les classes écartées ne participent PAS à l'appariement, les classes sûres et inconnues si ;
//   6. la chasse topologique de `structuralWalls` se retire quand la classification a eu lieu ;
//   7. sur le dossier RÉEL, l'emprise et les pièces cessent d'être fausses.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { classifyPlanPrimitives, NON_STRUCTURAL_CLASSES, type PrimitiveClass } from "../src/lib/plan-import/primitive-classification.ts";
import { structuralWalls, metresPerPoint, type ExtractedWall, type VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";

/** Un trait de page, en POINTS : les primitives se mesurent en mètres par `metresPerPoint`. */
const stroke = (ax: number, ay: number, bx: number, by: number): VectorSegment =>
  ({ ax, ay, bx, by, width: 2, colour: "#000000", paint: 20 });

/** Repère de travail : 1 point = 1 cm. Les distances du dessin se lisent alors directement. */
const CM = 0.01;
const classify = (segments: VectorSegment[], texts: Array<{ text: string; x: number; y: number }> = []) =>
  classifyPlanPrimitives({ segments, metresPerPoint: CM, texts });
const at = (result: ReturnType<typeof classify>, axis: "h" | "v", fixed: number) =>
  result.primitives.find((primitive) => primitive.axis === axis && Math.abs(primitive.fixed - fixed) < 0.03);

test("la cavité d'un mur est VIDE : deux nus parallèles sans rien entre eux sont de la maçonnerie", () => {
  // Deux faces horizontales de 6 m, écartées de 20 cm, et deux refends qui s'y ABOUTENT.
  const result = classify([
    stroke(0, 0, 600, 0), stroke(0, 20, 600, 20),
    stroke(200, 20, 200, 300), stroke(400, 20, 400, 300),
  ]);
  const face = at(result, "h", 0);
  assert.ok(face, "le nu bas doit exister comme primitive");
  assert.equal(face.classification, "masonry");
  assert.equal(face.pairedThickness, 0.2);
  assert.match(face.evidence.join(" "), /cavité vide/);
});

test("la cavité d'un meuble est PLEINE : deux bords parallèles dont l'entre-deux porte du dessin ne sont pas un mur", () => {
  // Un lit : 2 m × 1,6 m, et le dessin de sa literie DANS l'entre-deux — ce qu'un mur n'a jamais.
  const bedding: VectorSegment[] = [];
  for (let x = 10; x < 200; x += 12) bedding.push(stroke(x, 4, x, 56));
  const result = classify([stroke(0, 0, 200, 0), stroke(0, 60, 200, 60), ...bedding]);
  const edge = at(result, "h", 0);
  assert.ok(edge);
  assert.equal(edge.classification, "furniture");
  assert.match(edge.evidence.join(" "), /aucun appariement à cavité vide/);
});

test("une ligne d'axe est TRAVERSÉE de part en part ; une face de maçonnerie ne l'est jamais", () => {
  // Une ligne de construction de 12 m, et six murets qui la franchissent largement des deux côtés.
  const crossers: VectorSegment[] = [];
  for (let x = 100; x <= 1100; x += 200) crossers.push(stroke(x, 100, x, 400));
  const result = classify([stroke(0, 250, 1200, 250), ...crossers]);
  const axis = at(result, "h", 2.5);
  assert.ok(axis);
  assert.equal(axis.classification, "annotations");
  assert.match(axis.evidence.join(" "), /traversée 6 fois/);
});

test("un calepinage est une famille parallèle à pas régulier, pas de la maçonnerie", () => {
  const tiles: VectorSegment[] = [];
  for (let index = 0; index < 8; index += 1) tiles.push(stroke(0, index * 40, 500, index * 40));
  const result = classify(tiles);
  const combed = result.primitives.filter((primitive) => primitive.classification === "hatch");
  assert.ok(combed.length >= 5, `au moins cinq lignes de motif, vu ${combed.length}`);
  assert.match(combed[0].evidence.join(" "), /pas régulier/);
});

test("un cartouche est de l'encre que du blanc sépare du dessin", () => {
  // Le dessin : un bâtiment à double nu. Le cartouche : un cadre isolé, très loin sur la planche.
  const result = classify([
    stroke(0, 0, 600, 0), stroke(0, 20, 600, 20), stroke(0, 400, 600, 400), stroke(0, 420, 600, 420),
    stroke(0, 0, 0, 420), stroke(20, 0, 20, 420), stroke(600, 0, 600, 420), stroke(580, 0, 580, 420),
    stroke(2000, 2000, 2400, 2000), stroke(2000, 2100, 2400, 2100), stroke(2000, 2000, 2000, 2100),
  ]);
  const cartouche = at(result, "h", 20);
  assert.ok(cartouche);
  assert.equal(cartouche.classification, "exterior");
  assert.equal(at(result, "h", 0)?.classification, "masonry");
});

test("les classes écartées ne participent PAS à l'appariement ; le reste y participe", () => {
  const bedding: VectorSegment[] = [];
  for (let x = 10; x < 200; x += 12) bedding.push(stroke(x, 4, x, 56));
  const walls = [stroke(0, 300, 600, 300), stroke(0, 320, 600, 320)];
  const result = classify([...walls, stroke(0, 0, 200, 0), stroke(0, 60, 200, 60), ...bedding]);
  const excludedLength = result.primitives
    .filter((primitive) => NON_STRUCTURAL_CLASSES.has(primitive.classification))
    .reduce((total, primitive) => total + (primitive.hi - primitive.lo), 0);
  assert.ok(excludedLength > 0, "le lit doit être écarté");
  assert.ok(result.structural.length < walls.length + 2 + bedding.length, "les traits écartés ne sont plus dans l'entrée de l'appariement");
  // Les deux nus de maçonnerie, eux, restent : on n'ampute jamais le bâtiment.
  for (const wall of walls) assert.ok(result.structural.includes(wall), "un nu de maçonnerie reste candidat");
});

test("un trait non orthogonal n'est pas classé, donc jamais écarté", () => {
  const oblique = stroke(0, 0, 300, 300);
  const result = classify([oblique, stroke(0, 400, 600, 400), stroke(0, 420, 600, 420)]);
  assert.ok(result.structural.includes(oblique), "ce que le module n'a pas mesuré, il ne le retire pas");
});

test("la chasse topologique se retire quand la classification a eu lieu", () => {
  // Un mur isolé, sans rien qui le rejoigne : la chasse le prend pour un fragment de mobilier.
  // Après classification, ce n'est plus son travail — l'hygiène géométrique le laisse passer.
  const lonely: ExtractedWall[] = [
    { id: "a", axis: "h", thickness: 0.2, start: { x: 0, y: 0 }, end: { x: 6, y: 0 } },
    { id: "b", axis: "h", thickness: 0.2, start: { x: 0, y: 3 }, end: { x: 6, y: 3 } },
  ];
  assert.equal(structuralWalls(lonely).kept.length, 0, "la chasse élague deux murs qui ne se rejoignent pas");
  assert.equal(structuralWalls(lonely, 0.25, { semanticallyClassified: true }).kept.length, 2,
    "classée, la planche garde ce que la classification a déjà prouvé");
});

/** LE DOSSIER RÉEL. Villa Oasis, plan d'exécution SCANNÉ du rez-de-chaussée, 33 pages, échelle
 *  utilisateur 1/119 (le cartouche imprime 1/50, mais le PDF a été recompressé). La planche porte
 *  cinq chambres meublées, cinq salles d'eau équipées, une cuisine, une piscine, ses lignes d'axe
 *  et son cartouche : tout ce qu'un appariement aveugle prend pour de la maçonnerie. */
const OASIS = "data/project-documents/8487120b-6398-4932-b952-7b2127a46346/4783e44b-a42b-4f21-a88f-28ea4dc3b2ea/f06b4afcf8dc42dfbbbf8a101f2e677c";

test("sur le dossier réel, la planche retrouve des GAMMES d'épaisseur au lieu d'un plateau", async (context) => {
  let bytes: ArrayBuffer;
  try {
    const file = readFileSync(OASIS);
    bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  } catch { return context.skip("dossier Villa Oasis absent de cette copie"); }
  const { extractPdfRasterPage } = await import("../src/lib/plan-import/pdf-raster-extract.ts");
  const { stripJoineryRuns } = await import("../src/lib/plan-import/raster-vectorize.ts");
  const page = await extractPdfRasterPage(bytes, 2);
  const perPoint = metresPerPoint(119);
  const result = classifyPlanPrimitives({
    segments: stripJoineryRuns(page.segments, perPoint).masonry,
    metresPerPoint: perPoint,
    gap: 0.12,
    texts: page.texts.map((entry) => ({ text: entry.text, x: entry.x * perPoint, y: entry.y * perPoint })),
  });
  // Un PLATEAU n'a pas de mode : chaque épaisseur y pèse le même poids. Une planche de maçonnerie
  // a des gammes — ici 23/24/21 cm de murs et 8 à 11 cm de cloisons.
  const modes = result.thicknessModes;
  assert.ok(modes.length > 0, "la planche doit porter des gammes d'épaisseur");
  const total = modes.reduce((sum, mode) => sum + mode.lengthM, 0);
  assert.ok(modes[0].lengthM / total > 0.05, "la gamme dominante doit peser plus qu'une épaisseur quelconque d'un plateau");
  assert.ok(modes[0].thicknessM >= 0.15 && modes[0].thicknessM <= 0.30,
    `la gamme dominante doit être une épaisseur de maçonnerie, vu ${modes[0].thicknessM} m`);
  // Le mobilier, les lignes d'axe et le cartouche sont nommés, comptés et retirés de l'appariement.
  const classes = new Set(result.excluded.map((entry) => entry.classification));
  for (const expected of ["furniture", "annotations", "exterior", "hatch"] as PrimitiveClass[]) {
    assert.ok(classes.has(expected), `la planche doit écarter du ${expected}`);
  }
  assert.ok(result.structural.length < page.segments.length * 0.75, "une part substantielle des traits n'est pas de la maçonnerie");
});

test("sur le dossier réel, la lecture cesse de déborder du bâtiment et retrouve ses pièces", async (context) => {
  let bytes: ArrayBuffer;
  try {
    const file = readFileSync(OASIS);
    bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  } catch { return context.skip("dossier Villa Oasis absent de cette copie"); }
  const { readVectorPlanPage } = await import("../src/lib/plan-import/pdf-vector-plan.ts");
  const reading = await readVectorPlanPage({ bytes, pageNumber: 2, levelId: "level-0", scaleDenominator: 119 });
  const evidence = reading.plan.pdfEvidence?.primitiveClassification;
  assert.ok(evidence, "une page scannée doit porter sa classification en preuve");
  // L'EMPRISE. Le plan imprime « Surface : 376 m² » pour un rez-de-chaussée d'environ 34 × 20 m ;
  // la lecture aveugle donnait 48,5 × 29,9 m, c'est-à-dire la planche entière, cartouche compris.
  assert.ok(reading.geometry.extent.width < 40, `emprise en largeur ${reading.geometry.extent.width} m : la lecture déborde encore`);
  assert.ok(reading.geometry.extent.height < 24, `emprise en hauteur ${reading.geometry.extent.height} m : la lecture déborde encore`);
  // LES PIÈCES. La lecture aveugle n'en fermait que 6, pour 128 m² — sur une planche qui imprime
  // « Surface : 376 m² ». Le contrôle porte sur le SENS de la correction, pas sur un compte
  // exact : la distribution d'Oasis n'est pas encore juste (le bassin teinté n'est pas reconnu
  // comme de l'eau, donc sa margelle compte encore pour de la maçonnerie, et les placards dessinés
  // en simple double trait ont une cavité vide comme un mur). Ce qui est acquis et ne doit pas
  // régresser : plus de pièces fermées et plus de surface qu'une lecture aveugle.
  const rooms = reading.plan.rooms ?? [];
  assert.ok(rooms.length > 6, `${rooms.length} pièces fermées : la lecture aveugle en fermait déjà 6`);
  const surface = rooms.reduce((total, room) => total + (room.estimatedArea ?? 0), 0);
  assert.ok(surface > 150, `${surface.toFixed(0)} m² fermés : la lecture aveugle en fermait déjà 128`);
});

test("un bord de meuble aligné avec un mur ne rentre pas dans la maçonnerie par la porte voisine", () => {
  // Un mur de 20 cm interrompu par une porte de 90 cm, puis qui REPREND à 20 cm : restauré.
  // Un bord de meuble aligné sur le même axe, sans second nu à 20 cm : écarté et il le reste.
  const result = classify([
    stroke(0, 0, 300, 0), stroke(0, 20, 300, 20),
    stroke(390, 0, 700, 0), stroke(390, 20, 700, 20),
    // La façade du meuble : alignée, à portée, mais son seul partenaire est à 1,60 m.
    stroke(800, 0, 1000, 0), stroke(800, 160, 1000, 160),
    stroke(800, 0, 800, 160), stroke(1000, 0, 1000, 160),
  ]);
  const resumed = at(result, "h", 0);
  assert.ok(resumed);
  assert.equal(resumed.classification, "masonry");
  const furniture = result.primitives.find((primitive) => primitive.axis === "h" && Math.abs(primitive.fixed - 1.6) < 0.03);
  assert.ok(furniture);
  assert.equal(furniture.classification, "furniture", "un bord dont le seul partenaire est à 1,60 m n'est pas un mur");
});
