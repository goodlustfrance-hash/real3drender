import assert from "node:assert/strict";
import test from "node:test";
import {
  buildVectorGeometry, masonryStrokeWidth, metresPerPoint, pairRuns, parseScaleLabel, verifyScale,
  printedFloorSurfaces, scaleContradiction,
  MIN_STROKES_PER_CLASS, MAX_WALL_THICKNESS_M, type VectorSegment,
} from "../src/lib/plan-import/pdf-vector-walls.ts";
import { classifySource, readVectorPlanPage, VectorPlanError } from "../src/lib/plan-import/pdf-vector-plan.ts";
import { createVectorGeometryHandler } from "../src/lib/plan-import/vector-geometry-handler.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

// Ticket « PDF VECTORIEL → GÉOMÉTRIE XY MÉTRIQUE RÉELLE ».
//
// Aucun appel réseau, aucune IA : toute la lecture est déterministe. Le dernier test construit un
// VRAI PDF vectoriel et le relit de bout en bout — c'est la seule façon de prouver que des points
// PDF deviennent des mètres justes.

const K = metresPerPoint(100); // 1 pt à l'échelle 1/100

/** Segment en POINTS. `buildVectorGeometry` reçoit des points et l'échelle, comme en production. */
const seg = (ax: number, ay: number, bx: number, by: number, width = 4, colour = "#000000"): VectorSegment =>
  ({ ax, ay, bx, by, width, colour, paint: 20 });

/** Un bord de mur dessiné en N morceaux — c'est ainsi qu'un PDF réel est tracé. */
function edge(ax: number, ay: number, bx: number, by: number, pieces = 6, width = 4, colour = "#000000"): VectorSegment[] {
  return Array.from({ length: pieces }, (_, index) => {
    const t0 = index / pieces, t1 = (index + 1) / pieces;
    return seg(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, width, colour);
  });
}

/** Deux bords parallèles distants de `thickness` mètres : une bande de mur. */
function band(x0: number, x1: number, y: number, thicknessM: number, pieces = 6): VectorSegment[] {
  const half = thicknessM / K / 2;
  return [...edge(x0, y - half, x1, y - half, pieces), ...edge(x0, y + half, x1, y + half, pieces)];
}

test("la plume de la maçonnerie est reconnue, les annotations et la végétation sont écartées", () => {
  const drawing = [
    ...edge(0, 0, 400, 0, 40, 0.5),                 // chaîne de cotes : trait fin
    ...edge(0, 60, 400, 60, 40, 1),                 // mobilier : trait fin
    ...edge(0, 20, 400, 20, 40, 4, "#58ba48"),      // végétation : ÉPAISSE mais verte
    ...band(0, 300, 200, 0.2, 30),                  // maçonnerie : épaisse et noire
  ];
  assert.equal(masonryStrokeWidth(drawing), 4, "la classe noire la plus épaisse est la maçonnerie");

  // Un trait épais ISOLÉ ne définit pas une plume : il faut une famille.
  const isolated = [...edge(0, 0, 400, 0, 40, 1), ...edge(0, 5, 10, 5, MIN_STROKES_PER_CLASS - 1, 9)];
  assert.equal(masonryStrokeWidth(isolated), 1, "une poignée de traits épais ne remplace pas la plume dominante");
  assert.equal(masonryStrokeWidth([]), null);
});

test("une face courte ne capture jamais la longue face d'un mur mieux appariée", () => {
  // Mesures du conflit P-2 sur la vraie planche : le bout de 0,35 m arrive avant une face de
  // 3,22 m, mais cette face possède un vis-à-vis de même longueur à 20 cm. L'ancien parcours
  // glouton consommait la longue face avec le petit segment situé à 9 cm.
  const read = pairRuns([
    { fixed: 13.32, lo: 35.96, hi: 36.31 },
    { fixed: 13.41, lo: 35.96, hi: 39.18 },
    { fixed: 13.61, lo: 35.96, hi: 39.18 },
  ], 0.07, 0.6, 0.25);

  assert.equal(read.bands.length, 1, "la paire longue reste entière");
  assert.ok(Math.abs(read.bands[0].thickness - 0.2) < 1e-9, `épaisseur ${read.bands[0].thickness} m`);
  assert.ok(Math.abs((read.bands[0].hi - read.bands[0].lo) - 3.22) < 1e-9, "recouvrement longitudinal complet");
  assert.equal(read.unpaired, 1, "le petit segment reste sans paire au lieu de fragmenter le mur");
});

test("un mur est une BANDE : deux bords en vis-à-vis, épaisseur mesurée, jamais une ligne seule", () => {
  const geometry = buildVectorGeometry(band(0, 300, 200, 0.2, 30), K, "level-0");
  assert.ok(geometry);
  assert.equal(geometry.walls.length, 1);
  const [wall] = geometry.walls;
  assert.equal(wall.axis, "h");
  // Épaisseur MESURÉE entre les deux bords, pas une valeur par défaut.
  assert.ok(Math.abs(wall.thickness - 0.2) < 0.005, `épaisseur ${wall.thickness} m`);
  // L'axe passe au milieu des deux bords.
  assert.ok(Math.abs(wall.start.y - 200 * K) < 0.005);
  assert.ok(Math.abs((wall.end.x - wall.start.x) - 300 * K) < 0.01, "longueur mesurée");

  // Un bord SEUL n'est pas un mur : rien n'est fermé, rien n'est inventé.
  assert.equal(buildVectorGeometry(edge(0, 200, 300, 200, 30), K, "level-0"), null);
  // Deux bords trop éloignés ne sont pas les deux faces d'un même mur.
  const tooFar = [...edge(0, 0, 300, 0, 30), ...edge(0, (MAX_WALL_THICKNESS_M / K) * 1.5, 300, (MAX_WALL_THICKNESS_M / K) * 1.5, 30)];
  assert.equal(buildVectorGeometry(tooFar, K, "level-0"), null);
});

/** Le TABLEAU : le retour de maçonnerie qui ferme le mur sur une ouverture. Tout plan en dessine un
 *  à chaque jambage — et c'est lui qui distingue une baie d'une simple absence de mur. */
function reveal(x: number, y: number, thicknessM: number): VectorSegment[] {
  const half = thicknessM / K / 2;
  return edge(x, y - half, x, y + half, 3);
}

test("un mur percé reste UN mur, et l'interruption est l'ouverture — largeur mesurée, hauteur jamais inventée", () => {
  const gap = 0.9 / K;
  const pierced = [
    ...band(0, 200, 100, 0.2, 20), ...band(200 + gap, 500, 100, 0.2, 20),
    ...reveal(200, 100, 0.2), ...reveal(200 + gap, 100, 0.2),
  ];
  const geometry = buildVectorGeometry(pierced, K, "level-0");
  assert.ok(geometry);
  assert.equal(geometry.walls.length, 1, "les deux morceaux forment un seul mur");
  assert.equal(geometry.openings.length, 1);
  const [opening] = geometry.openings;
  assert.equal(opening.hostWallId, geometry.walls[0].id);
  assert.ok(Math.abs(opening.width - 0.9) < 0.01, `largeur ${opening.width} m`);
  // L'ouverture est DANS son mur : c'est ce qui la rend exploitable en aval.
  assert.ok(opening.positionOnWall > 0 && opening.positionOnWall < 1, `position ${opening.positionOnWall}`);
  // Aucune hauteur, aucune allège, aucun type : un plan est une coupe horizontale.
  assert.equal((opening as unknown as { height?: number }).height, undefined);

  // Un vide trop large n'est pas une porte : ce sont deux murs distincts.
  const distant = [...band(0, 200, 100, 0.2, 20), ...band(200 + 8 / K, 500, 100, 0.2, 20)];
  const split = buildVectorGeometry(distant, K, "level-0");
  assert.equal(split?.walls.length, 2);
  assert.equal(split?.openings.length, 0);

  // ET UN VIDE SANS TABLEAUX N'EST PAS UNE OUVERTURE. Le même mur, le même vide de 0,90 m, mais la
  // maçonnerie ne s'y referme sur rien : c'est une cour, une terrasse, un retrait — pas une porte.
  const unclosed = [...band(0, 200, 100, 0.2, 20), ...band(200 + gap, 500, 100, 0.2, 20)];
  const bare = buildVectorGeometry(unclosed, K, "level-0");
  assert.equal(bare?.walls.length, 1, "le mur reste le même");
  assert.equal(bare?.openings.length, 0, "sans tableau, rien n'est percé");
  assert.equal(bare?.refusedOpenings.length, 1);
  assert.match(bare!.refusedOpenings[0].reason, /tableau/);
});

test("ni cote, ni hachure, ni mobilier, ni cadre ne devient un mur", () => {
  const hatch: VectorSegment[] = [];
  // Hachure de poché : des traits ÉPAIS ET NOIRS comme le mur, mais à 45°.
  for (let i = 0; i < 40; i += 1) hatch.push(seg(10 + i * 4, 100, 20 + i * 4, 110));
  const drawing = [
    ...band(0, 400, 200, 0.2, 30),                       // le mur, seul vrai
    ...hatch,
    ...edge(0, 400, 900, 400, 60, 0.5),                  // chaîne de cotes hors bâtiment
    ...edge(0, 420, 900, 420, 60, 0.5),
    ...edge(500, 100, 560, 160, 30, 1),                  // mobilier
    ...edge(0, 20, 900, 20, 30, 4, "#58ba48"),           // végétation épaisse mais verte
  ];
  const geometry = buildVectorGeometry(drawing, K, "level-0");
  assert.ok(geometry);
  assert.equal(geometry.walls.length, 1, "seule la bande de maçonnerie devient un mur");
  assert.equal(geometry.dropped.nonOrthogonal, hatch.length, "toute la hachure est écartée");
  assert.ok(geometry.dropped.thinStrokes > 100, "les traits fins sont écartés en masse");
  // L'emprise reste celle du MUR, pas celle de la feuille : la cotation ne l'étire pas.
  assert.ok(geometry.extent.width < 400 * K + 0.05, `emprise ${geometry.extent.width} m`);
});

test("l'échelle vient du cartouche et doit être confirmée par les cotes imprimées, sinon refus", () => {
  assert.equal(parseScaleLabel("Echelle 1/100 Date 16-03-2023"), 100);
  assert.equal(parseScaleLabel("échelle 1:50"), 50);
  assert.equal(parseScaleLabel("Villa Isolée"), null);
  // 1 pt = 1/72 pouce ; à 1/100 il vaut 3,528 cm sur le terrain.
  assert.ok(Math.abs(metresPerPoint(100) - 0.035278) < 1e-5);
  assert.ok(Math.abs(metresPerPoint(50) - metresPerPoint(100) / 2) < 1e-9);

  const printed = ["31.71", "14.43", "5.15", "0.20", "1/100", "16", "22", "25"];
  const good = verifyScale({ metresPerPoint: K, extent: { width: 32.8, height: 14.4 }, thicknesses: [0.1, 0.2, 0.15], texts: printed });
  assert.equal(good.ok, true, good.reason);
  assert.equal(good.checks.length, 2, "deux repères indépendants");
  assert.equal(good.checks[0].expected, 31.71, "la cote de référence est une cote hors-tout, avec décimales");

  // Les ENTIERS d'un plan sont des numéros — d'axe, de marche d'escalier — pas des cotes. Sans
  // cette règle, « 22 » (la 22ᵉ marche) se faisait passer pour une dimension hors-tout.
  assert.notEqual(good.checks[0].expected, 22);

  // Une erreur d'ÉCHELLE (dessin au 1/50 lu comme du 1/100) double tout : elle doit être refusée,
  // jamais rattrapée en redimensionnant le dessin.
  const wrong = verifyScale({ metresPerPoint: metresPerPoint(200), extent: { width: 65.6, height: 28.8 }, thicknesses: [0.2, 0.4, 0.3], texts: printed });
  assert.equal(wrong.ok, false);
  assert.match(wrong.reason ?? "", /pas redimensionné de force/);

  // Des épaisseurs absurdes trahissent aussi une échelle fausse.
  const absurd = verifyScale({ metresPerPoint: K, extent: { width: 31.7, height: 14.4 }, thicknesses: [3.4, 4.1, 5.2], texts: printed });
  assert.equal(absurd.ok, false);
  assert.equal(absurd.checks.find((check) => check.label.includes("épaisseur"))?.ok, false);

  // Sans repère indépendant, on ne confirme rien — on ne suppose pas non plus.
  assert.equal(verifyScale({ metresPerPoint: K, extent: { width: 31.7, height: 14.4 }, thicknesses: [], texts: [] }).ok, false);
});

test("une planche ne contient pas un plancher plus grand qu'elle : l'échelle du cartouche est réfutée", () => {
  // La surface de niveau IMPRIMÉE par l'architecte, dans les graphies que l'OCR d'un scan produit.
  assert.deepEqual(printedFloorSurfaces(["Surfaçe", ":", "376m°"]), [376]);
  assert.deepEqual(printedFloorSurfaces(["128,50 m2"]), [128.5]);
  assert.deepEqual(printedFloorSurfaces(["Surface : 376 m²"]), [376]);
  // Ni une cote, ni un numéro, ni une pièce : seul un NIVEAU est comparé à sa planche.
  assert.deepEqual(printedFloorSurfaces(["31.71", "1/50", "03/18", "12 m²"]), []);

  // A3 (1191 × 842 pt) au 1/50 : la planche entière mesure 312 m². Un rez-de-chaussée de 376 m²
  // n'y tient pas — la planche est une réduction, et son cartouche annonce l'échelle d'origine.
  const page = { width: 1191, height: 842 };
  const refuted = scaleContradiction({ metresPerPoint: metresPerPoint(50), statedDenominator: 50, page, texts: ["1/50", "Surface : 376m²"] });
  assert.ok(refuted, "l'inégalité est géométrique, pas une tolérance");
  assert.equal(refuted.printedSurfaceM2, 376);
  assert.equal(refuted.sheetSurfaceM2, 312);
  // Ce qui est PROUVÉ est un minorant, jamais la vraie échelle : rien n'est redimensionné de force.
  assert.equal(refuted.minimumDenominator, 55);

  // La même planche au 1/100 contient largement ce plancher : aucune contradiction à signaler.
  assert.equal(scaleContradiction({ metresPerPoint: metresPerPoint(100), statedDenominator: 100, page, texts: ["1/100", "Surface : 376m²"] }), null);
  // Une planche qui n'imprime aucune surface de niveau ne prouve rien — et n'accuse donc rien.
  assert.equal(scaleContradiction({ metresPerPoint: metresPerPoint(50), statedDenominator: 50, page, texts: ["1/50", "31.71"] }), null);
});

test("un vrai PDF vectoriel devient des murs en mètres justes ; une page sans traits est refusée", async () => {
  // Mur de 10,00 m de long et 0,20 m d'épaisseur, dessiné à l'échelle 1/100 : 283,46 pt de long et
  // 5,67 pt d'épaisseur. Les valeurs viennent de la définition du point PostScript, pas d'un réglage.
  const lengthPt = 10 / K, thicknessPt = 0.2 / K;
  const y = 400;
  // Une page vectorielle réelle porte des milliers de traits : le mur est tracé en 200 morceaux, et
  // le dessin est accompagné de ses annotations. En dessous, la page ne serait pas reconnue comme
  // vectorielle — et c'est le comportement voulu.
  const strokes: string[] = ["0 0 0 RG", "4 w"];
  const pieces = 200;
  for (let i = 0; i < pieces; i += 1) {
    const x0 = 100 + (lengthPt * i) / pieces, x1 = 100 + (lengthPt * (i + 1)) / pieces;
    strokes.push(`${x0} ${y} m ${x1} ${y} l S`);
    strokes.push(`${x0} ${y + thicknessPt} m ${x1} ${y + thicknessPt} l S`);
  }
  // Traits fins d'annotation, pour que la plume épaisse soit bien une famille DISTINCTE.
  strokes.push("0.5 w");
  for (let i = 0; i < 120; i += 1) strokes.push(`${100 + i * 2} 200 m ${101 + i * 2} 200 l S`);
  const pdf = buildPdf(`${strokes.join("\n")}\nBT /F1 8 Tf 100 60 Td (Echelle 1/100) Tj ET\nBT /F1 8 Tf 100 45 Td (10.00) Tj ET`, 700, 500);

  const reading = await readVectorPlanPage({ bytes: pdf, pageNumber: 1, levelId: "level-0" });
  assert.equal(reading.sourceKind, "pdf_vector");
  assert.equal(reading.scaleLabel, "1/100");
  assert.equal(reading.scale.ok, true);
  assert.equal(reading.plan.walls.length, 1);
  const [wall] = reading.plan.walls;
  assert.ok(Math.abs(wall.thickness! - 0.2) < 0.01, `épaisseur lue ${wall.thickness} m`);
  assert.ok(Math.abs(Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) - 10) < 0.05, "longueur lue en mètres");
  assert.equal(wall.thicknessStatus, "known", "l'épaisseur est MESURÉE");
  assert.equal(wall.heightStatus, "preview-default", "la hauteur ne se lit pas sur un plan : elle reste annoncée comme provisoire");
  assert.equal(reading.plan.provenance?.provider, "pdf-vector");

  // UNE ÉCHELLE QUI NE SE VÉRIFIE PAS EST REFUSÉE. Le même dessin, avec un cartouche annonçant
  // 1/50 : le mur ne mesurerait plus que 5 m alors que la cote imprimée en annonce 10. Le dessin
  // n'est pas redimensionné pour faire coïncider les deux — la lecture s'arrête.
  const mislabelled = buildPdf(`${strokes.join("\n")}\nBT /F1 8 Tf 100 60 Td (Echelle 1/50) Tj ET\nBT /F1 8 Tf 100 45 Td (10.00) Tj ET`, 700, 500);
  await assert.rejects(
    () => readVectorPlanPage({ bytes: mislabelled, pageNumber: 1, levelId: "level-0" }),
    (error: unknown) => error instanceof VectorPlanError && error.code === "SCALE_UNVERIFIED",
  );

  // Une page sans traits est refusée AVEC sa raison — jamais devinée.
  assert.equal(classifySource(12, 0), "raster");
  assert.equal(classifySource(5000, 0), "pdf_vector");
  assert.equal(classifySource(5000, 40), "hybrid");
  const blank = buildPdf("BT /F1 12 Tf 40 40 Td (Couverture) Tj ET", 400, 300);
  await assert.rejects(() => readVectorPlanPage({ bytes: blank, pageNumber: 1, levelId: "level-0" }), (error: unknown) => error instanceof VectorPlanError && error.code === "NOT_VECTOR");

  // Le handler traduit ce refus sans mentir : ni 500, ni « une erreur est survenue ».
  const document: ProjectDocument = { id: "d1", projectId: "p1", filename: "liasse.pdf", mimeType: "application/pdf", byteSize: 10, type: "floor_plan", level: 0, confirmedByUser: true, confidence: 1, source: "user", order: 0, analysisStatus: "pending", createdAt: "2026-09-06T00:00:00.000Z", viewId: "p1" };
  const handler = createVectorGeometryHandler({
    requireUser: async () => ({ userId: "u1" }) as never,
    getProject: async () => ({ id: "p1", documents: [document] }),
    getFile: async () => Buffer.from(new Uint8Array(blank)),
  });
  const response = await handler(new Request("http://local"), { params: Promise.resolve({ id: "p1", documentId: "d1" }) });
  assert.equal(response.status, 422);
  const payload = await response.json();
  assert.equal(payload.code, "NOT_VECTOR");
  assert.match(payload.error, /raster/i);
});

/** PDF minimal d'UNE page portant un flux de contenu donné. Écrit à la main : le test a besoin d'un
 *  PDF réellement relu par pdfjs, pas d'un simulacre. */
function buildPdf(content: string, width: number, height: number): ArrayBuffer {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>`,
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => { offsets.push(body.length); body += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const startxref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${startxref}\n%%EOF\n`;
  return new TextEncoder().encode(body).buffer as ArrayBuffer;
}
