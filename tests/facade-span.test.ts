import assert from "node:assert/strict";
import test from "node:test";
import {
  buildVectorGeometry, metresPerPoint, type PlanMarkPoint, type PrintedDimension, type VectorSegment,
} from "../src/lib/plan-import/pdf-vector-walls.ts";
import { confirmFacadeSpans, applyJoinery } from "../src/lib/architecture/plan-enrichment.ts";
import { buildSceneModel } from "../src/lib/3d/scene-model.ts";
import type { JoineryItem } from "../src/lib/architecture/menuiserie-schedule.ts";
import type { FacadeSpan, ProjectPlan } from "../src/types/index.ts";

// Ticket « BAIES DE FAÇADE SANS MUR MAÇONNÉ : B-2 / B-3 ».
//
// Sur la Villa Mimoun, la ligne sud du séjour ne porte AUCUNE maçonnerie : la baie B-2 est tendue
// sur 5,53 m entre un poteau et un mur de refend, B-3 sur 3,08 m. Les accrocher à un mur supposerait
// d'en inventer un — c'est exactement ce que ce ticket interdit ; les ignorer laisserait un pan de
// séjour ouvert sur le vide.
//
// Ces quatre tests tiennent les deux moitiés du contrat : la travée EXISTE quand le dessin et le
// repérage la prouvent, et elle N'EXISTE PAS dès qu'il manque une preuve — sans jamais qu'un mur
// maçonné soit créé au passage.

const K = metresPerPoint(100);
const M = (metres: number) => metres / K;

const seg = (ax: number, ay: number, bx: number, by: number, width = 4): VectorSegment =>
  ({ ax, ay, bx, by, width, colour: "#000000", paint: 20 });

function edge(ax: number, ay: number, bx: number, by: number, pieces = 6, width = 4): VectorSegment[] {
  return Array.from({ length: pieces }, (_, index) => {
    const t0 = index / pieces, t1 = (index + 1) / pieces;
    return seg(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, width);
  });
}
/** Une bande de maçonnerie : ses deux bords, à `thickness` mètres l'un de l'autre. */
const band = (x0: number, x1: number, y: number, thickness = 0.2): VectorSegment[] =>
  [...edge(x0, y - M(thickness) / 2, x1, y - M(thickness) / 2, 20), ...edge(x0, y + M(thickness) / 2, x1, y + M(thickness) / 2, 20)];
/** Les DEUX NUS du dormant d'une travée : traits fins, comme sur la planche réelle. */
const nus = (x0: number, x1: number, y: number, thickness = 0.09): VectorSegment[] =>
  [...edge(x0, y - M(thickness) / 2, x1, y - M(thickness) / 2, 5, 0.5), ...edge(x0, y + M(thickness) / 2, x1, y + M(thickness) / 2, 5, 0.5)];

const mark = (reference: string, x: number, y: number): PlanMarkPoint => ({ reference, position: { x: x * K, y: y * K } });
const cote = (value: number, x: number, y: number): PrintedDimension => ({ value, position: { x: x * K, y: y * K } });

// La villa : deux murs qui donnent l'emprise, et la travée tendue entre eux, là où rien n'est maçonné.
const WIDTH = M(5.53);
const SPAN_Y = 250;
const enclosure = [...band(0, 600, 100), ...band(0, 600, 400)];
/** La planche réelle trace aussi l'OUVRANT entre les deux nus : plus court, et à une distance qui
 *  ferait un dormant plausible. C'est lui qui, pris pour le second nu, raccourcissait la baie. */
const sash = edge(200 + M(0.2), SPAN_Y + M(0.015), 200 + WIDTH - M(0.3), SPAN_Y + M(0.015), 5, 0.5);
const drawing = [...enclosure, ...nus(200, 200 + WIDTH, SPAN_Y), ...sash];
const marks = [mark("B-2", 200 + WIDTH / 2, SPAN_Y)];
const cotes = [cote(5.53, 200 + WIDTH / 2, SPAN_Y - M(0.6))];
const read = (segments: VectorSegment[], options: { marks?: PlanMarkPoint[]; dimensions?: PrintedDimension[] } = { marks, dimensions: cotes }) =>
  buildVectorGeometry(segments, K, "level-0", options);

const fiche = (over: Partial<JoineryItem> = {}): JoineryItem => ({
  reference: "B-2", kind: "baie", level: "0", structure: null, width: 5.43, height: 3, sill: 0, lintel: 3,
  material: "Aluminium", operation: "Coulissante", leaves: 2, composed: false, stacked: false, parts: [],
  page: 8, confidence: 1, issues: [], ...over,
});

test("une travée de façade se lit là où aucun mur n'est dessiné, et n'en crée aucun", () => {
  const geometry = read(drawing);
  assert.ok(geometry);
  assert.equal(geometry.facadeSpans.length, 1);
  const [span] = geometry.facadeSpans;
  assert.equal(span.reference, "B-2");
  // La largeur est MESURÉE entre les deux jambages, pas recopiée de la fiche (5,43 m).
  assert.ok(Math.abs(span.width - 5.53) < 0.02, `largeur mesurée ${span.width} m`);
  // L'épaisseur est celle du DORMANT, pas d'une paroi : 9 cm sur le dossier réel.
  assert.ok(Math.abs(span.thickness - 0.09) < 0.01, `dormant ${span.thickness} m`);
  assert.equal(span.printedWidth, 5.53);

  // ET SURTOUT : la travée n'est pas un mur. Le dessin en portait deux, il en porte toujours deux.
  const withoutSpan = read(enclosure, {});
  assert.equal(geometry.walls.length, withoutSpan!.walls.length, "aucun mur maçonné créé");
  assert.deepEqual(geometry.walls.map((wall) => wall.id), withoutSpan!.walls.map((wall) => wall.id));
  assert.deepEqual(geometry.walls.map((wall) => [wall.start, wall.end]), withoutSpan!.walls.map((wall) => [wall.start, wall.end]));
});

test("quatre preuves sur le plan, et chacune cassée retient la travée", () => {
  // 1. UN SEUL NU : un axe, une cote, un bord de terrasse n'ont pas d'épaisseur de dormant.
  assert.equal(read([...enclosure, ...edge(200, SPAN_Y, 200 + WIDTH, SPAN_Y, 5, 0.5)])!.facadeSpans.length, 0);
  // 2. DE LA MAÇONNERIE SUR UN NU : la « travée » n'est que le doublon fin d'un bord de mur. Un seul
  //    bord suffit à le prouver — il ne fait pas de mur à lui seul, et pourtant la baie tombe.
  const onNu = edge(200, SPAN_Y - M(0.09) / 2, 200 + WIDTH, SPAN_Y - M(0.09) / 2, 20);
  assert.equal(read([...enclosure, ...nus(200, 200 + WIDTH, SPAN_Y), ...onNu])!.facadeSpans.length, 0);
  // 2 bis. LES NUS SONT DANS UN MUR : ce sont les traits d'ouvrant d'une fenêtre déjà percée, pas
  //        une façade vitrée. La maçonnerie n'est pas sur les nus eux-mêmes, mais elle les recouvre.
  assert.equal(read([...enclosure, ...nus(200, 200 + WIDTH, SPAN_Y), ...band(200, 200 + WIDTH, SPAN_Y, 0.3)])!.facadeSpans.length, 0);
  // 3. AUCUN REPÈRE IMPRIMÉ dans la travée : rien ne dit quelle menuiserie s'y trouve.
  assert.equal(read(drawing, { dimensions: cotes })!.facadeSpans.length, 0);
  // 4. LA COTE NE RETROUVE PAS LA MESURE : le repère est imprimé à côté d'autre chose que sa baie.
  assert.equal(read(drawing, { marks, dimensions: [cote(2.4, 200 + WIDTH / 2, SPAN_Y - M(0.6))] })!.facadeSpans.length, 0);
  // 5. HORS DE L'EMPRISE DES MURS : une élévation de détail, un ouvrage voisin — pas cette façade.
  const outside = [...enclosure, ...nus(200, 200 + WIDTH, 700)];
  assert.equal(read(outside, { marks: [mark("B-2", 200 + WIDTH / 2, 700)], dimensions: [cote(5.53, 200 + WIDTH / 2, 700)] })!.facadeSpans.length, 0);
});

test("sans fiche menuiserie, aucun vitrage : c'est la cinquième preuve", () => {
  const [candidate] = read(drawing)!.facadeSpans;
  const span: FacadeSpan = { id: candidate.id, levelId: "level-0", start: candidate.start, end: candidate.end, thickness: candidate.thickness, reference: "B-2", printedWidth: candidate.printedWidth, confidence: 0.5 };
  const enrichment = { levelId: "level-0", items: [fiche()], matches: [], ceilings: [], voidDeclared: false, documentId: "doc" };

  const confirmed = confirmFacadeSpans([span], [enrichment]);
  assert.equal(confirmed.length, 1);
  // La hauteur, l'allège et le linteau viennent de la FICHE : un plan est une coupe horizontale.
  assert.equal(confirmed[0].height, 3);
  assert.equal(confirmed[0].sillHeight, 0);
  assert.equal(confirmed[0].joinery?.lintel, 3);
  assert.equal(confirmed[0].joinery?.material, "Aluminium");
  assert.equal(confirmed[0].joinery?.reference, "B-2");

  // AUCUNE FICHE à ce repère : la travée n'existe pas, et sans hauteur elle ne peut rien dessiner.
  assert.deepEqual(confirmFacadeSpans([span], [{ ...enrichment, items: [] }]), []);
  // LARGEUR DISCORDANTE : le repère est imprimé à côté d'autre chose que sa baie.
  assert.deepEqual(confirmFacadeSpans([span], [{ ...enrichment, items: [fiche({ width: 1.2 })] }]), []);
  // REPÈRE DÉJÀ SERVI par une ouverture percée dans un mur : une fiche désigne UNE menuiserie.
  const served = { ...enrichment, matches: [{ openingId: "o1", reference: "B-2", method: "reference-mark" as const, confidence: 0.95, distance: 0.4, widthDelta: 0, documentId: "doc", page: 3, warnings: [] }] };
  assert.deepEqual(confirmFacadeSpans([span], [served]), []);
});

test("la travée produit un vitrage réel, et rien de plein derrière", () => {
  const geometry = read(drawing)!;
  const walls = geometry.walls.map((wall) => ({ ...wall, thicknessStatus: "known" as const, height: 4.2, baseElevationZ: 0, levelId: "level-0", confidence: 1 }));
  const candidate: FacadeSpan = { id: "s0", levelId: "level-0", start: geometry.facadeSpans[0].start, end: geometry.facadeSpans[0].end, thickness: geometry.facadeSpans[0].thickness, reference: "B-2", confidence: 0.5 };
  const plan = {
    schemaVersion: "1.0", unit: "m",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 4.2, unit: "m" }],
    rooms: [], walls, doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1,
    facadeSpans: [candidate],
  } as unknown as ProjectPlan;

  // Tant que la fiche manque, la scène ne dessine rien : l'invariant tient jusqu'au rendu.
  assert.equal(buildSceneModel(plan, [], plan.levels)[0].facadeSpans.length, 0);

  const enriched = applyJoinery(plan, [{ levelId: "level-0", items: [fiche()], matches: [], ceilings: [], voidDeclared: false, documentId: "doc" }]);
  const view = buildSceneModel(enriched, [], enriched.levels)[0];
  assert.equal(view.facadeSpans.length, 1, "la baie est dessinée");
  assert.equal(view.walls.length, walls.length, "et le nombre de murs maçonnés n'a pas bougé");
  const [drawn] = view.facadeSpans;
  assert.ok(Math.abs(Math.hypot(drawn.end.x - drawn.start.x, drawn.end.y - drawn.start.y) - 5.53) < 0.02, "largeur du plan");
  assert.equal(drawn.height, 3, "hauteur de la fiche");
  assert.equal(drawn.sillHeight, 0, "allège de la fiche");
  // L'épaisseur reste celle du dormant : aucun volume de maçonnerie n'est posé derrière le vitrage.
  assert.ok(drawn.thickness < 0.15, `dormant ${drawn.thickness} m`);
});
