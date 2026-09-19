// LES APPAREILS SANITAIRES DESSINÉS SUR LA PLANCHE.
//
// POURQUOI
//
// Une planche d'architecte ÉCRIT « Salon », « Chambre 1 », mais très souvent elle ne fait que
// DESSINER la salle de bain : une cuvette de WC, une vasque, un receveur. Sur Villa Mimoun, sept
// pièces d'eau et pas une seule étiquette — elles s'appelaient donc « Pièce 1, 2, 3 » et
// l'utilisateur ne trouvait « aucune salle de bain », alors que son propre plan les montre.
//
// CE QUI EST LU
//
// Deux formes, tracées en courbes de Bézier et mesurées à leur taille RÉELLE une fois la planche
// calée : l'ovale fermé d'une cuvette ou d'une vasque (≈ 0,40 × 0,55 m) et le demi-ovale d'un
// lavabo (≈ 0,20 × 0,40 m). Un cercle (tabouret, feu de cuisson, table ronde, pastille de marche) a
// un rapport de côtés de 1 et ne passe pas ; un coussin ou une lampe est trop petit ; un évier
// dessiné en trois courbes n'est pas un de ces symboles.
//
// CE QUI N'EST PAS FAIT
//
// Aucune reconnaissance d'image, aucune IA, aucun appel réseau. Une planche qui dessine ses
// sanitaires autrement (segments, blocs pleins) ne rend simplement rien : aucune pièce n'est alors
// nommée, rien n'est inventé. Et un nom ainsi déduit reste « à confirmer » : il ne remplace jamais
// un nom écrit.
import type { Coordinate, ProjectPlan } from "../../types";
import type { ProjectDocument } from "../projects/project-document.ts";
import { pageNumberOf } from "../projects/pdf-pages.ts";

/** Un appareil sanitaire lu sur la planche d'un niveau, replacé dans le repère du plan (mètres). */
export interface SanitaryFixture {
  levelId: string;
  point: Coordinate;
  /** « bowl » : ovale fermé (cuvette, vasque) ; « basin » : demi-ovale (lavabo). */
  kind: "bowl" | "basin";
  width: number;
  length: number;
}

/** Un sous-chemin courbe d'une page, dans le repère de la page (points PDF, y vers le bas). */
export interface CurvedShape { minX: number; minY: number; maxX: number; maxY: number; curves: number; lines: number }

interface Range { minWidth: number; maxWidth: number; minLength: number; maxLength: number; minAspect: number; maxAspect: number }
/** Cuvette ou vasque : 30-50 cm de large, 42-72 cm de long, nettement allongée. */
const BOWL: Range = { minWidth: 0.3, maxWidth: 0.5, minLength: 0.42, maxLength: 0.72, minAspect: 1.15, maxAspect: 1.9 };
/** Lavabo en demi-ovale : 16-30 cm de profondeur, 33-72 cm de large. */
const BASIN: Range = { minWidth: 0.16, maxWidth: 0.3, minLength: 0.33, maxLength: 0.72, minAspect: 1.6, maxAspect: 3.2 };

/** La nature d'un sous-chemin courbe, ou `null` quand ce n'est pas un appareil sanitaire. */
export function classifySanitaryShape(shape: CurvedShape, metresPerPoint: number): SanitaryFixture["kind"] | null {
  if (shape.lines > 1) return null;
  const a = (shape.maxX - shape.minX) * metresPerPoint, b = (shape.maxY - shape.minY) * metresPerPoint;
  const width = Math.min(a, b), length = Math.max(a, b), aspect = length / Math.max(width, 1e-6);
  const within = (range: Range) => width >= range.minWidth && width <= range.maxWidth && length >= range.minLength && length <= range.maxLength && aspect >= range.minAspect && aspect <= range.maxAspect;
  if (shape.curves >= 4 && within(BOWL)) return "bowl";
  if (shape.curves === 2 && within(BASIN)) return "basin";
  return null;
}

/** LES APPAREILS D'UNE PAGE, replacés dans le repère du plan. Pure. Un même symbole peint deux fois
 *  (remplissage puis contour) n'est compté qu'une fois. */
export function sanitaryFixturesFromShapes(shapes: CurvedShape[], frame: {
  metresPerPoint: number;
  offset: Coordinate;
  envelope: { minX: number; maxX: number; minY: number; maxY: number };
  levelId: string;
}): SanitaryFixture[] {
  const fixtures: SanitaryFixture[] = [];
  for (const shape of shapes) {
    const kind = classifySanitaryShape(shape, frame.metresPerPoint);
    if (!kind) continue;
    const point = {
      x: ((shape.minX + shape.maxX) / 2) * frame.metresPerPoint + frame.offset.x,
      y: ((shape.minY + shape.maxY) / 2) * frame.metresPerPoint + frame.offset.y,
    };
    const { envelope } = frame;
    if (point.x < envelope.minX || point.x > envelope.maxX || point.y < envelope.minY || point.y > envelope.maxY) continue;
    if (fixtures.some((other) => other.kind === kind && Math.hypot(other.point.x - point.x, other.point.y - point.y) < 0.05)) continue;
    const a = (shape.maxX - shape.minX) * frame.metresPerPoint, b = (shape.maxY - shape.minY) * frame.metresPerPoint;
    fixtures.push({ levelId: frame.levelId, point, kind, width: Math.round(Math.min(a, b) * 100) / 100, length: Math.round(Math.max(a, b) * 100) / 100 });
  }
  return fixtures;
}

type Matrix = [number, number, number, number, number, number];
const multiply = (m: Matrix, n: number[]): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Les sous-chemins COURBES d'une page (au moins deux Bézier), avec leur emprise. Seule lecture de
 *  fichier du module ; la décision est prise par les fonctions pures ci-dessus. */
export async function extractCurvedShapes(bytes: ArrayBuffer, pageNumber: number): Promise<CurvedShape[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { OPS } = pdfjs;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), verbosity: 0 }).promise;
  const page = await pdf.getPage(Math.min(Math.max(1, Math.trunc(pageNumber)), pdf.numPages));
  const viewport = page.getViewport({ scale: 1 });
  const operators = await page.getOperatorList();
  let matrix = Array.from(viewport.transform as number[]) as Matrix;
  const stack: Matrix[] = [];
  const shapes: CurvedShape[] = [];
  for (let index = 0; index < operators.fnArray.length; index += 1) {
    const fn = operators.fnArray[index];
    const args = operators.argsArray[index] as unknown[];
    if (fn === OPS.save) { stack.push(matrix.slice() as Matrix); continue; }
    if (fn === OPS.restore) { matrix = stack.pop() ?? matrix; continue; }
    if (fn === OPS.transform) { matrix = multiply(matrix, args as number[]); continue; }
    if (fn !== OPS.constructPath) continue;
    const source = (args[1] as unknown[])?.[0] as ArrayLike<number> | undefined;
    if (!source || typeof source !== "object") continue;
    const length = source.length ?? Object.keys(source).length;
    const apply = (x: number, y: number): [number, number] => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
    let points: Array<[number, number]> = [], curves = 0, lines = 0;
    const flush = () => {
      if (curves >= 2 && points.length > 2) {
        const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
        shapes.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), curves, lines });
      }
      points = []; curves = 0; lines = 0;
    };
    // Même codage que pdf-vector-extract.ts : 0 moveTo, 1 lineTo, 2 cubique, 3 quadratique, 4 closePath.
    for (let cursor = 0; cursor < length;) {
      const op = source[cursor++];
      if (op === 0) { flush(); points.push(apply(source[cursor++], source[cursor++])); }
      else if (op === 1) { points.push(apply(source[cursor++], source[cursor++])); lines += 1; }
      else if (op === 2) { for (let k = 0; k < 3; k += 1) points.push(apply(source[cursor++], source[cursor++])); curves += 1; }
      else if (op === 3) { for (let k = 0; k < 2; k += 1) points.push(apply(source[cursor++], source[cursor++])); curves += 1; }
      else if (op === 4) continue;
      else break;
    }
    flush();
  }
  return shapes;
}

const ENVELOPE_MARGIN_M = 0.5;

/** LES APPAREILS SANITAIRES DES PLANCHES D'ÉTAGE d'un projet, un relevé par niveau calé. Même
 *  correspondance planche ↔ niveau que les noms de pièces (space-label-reader.ts). Rend `null` quand
 *  rien n'est lisible — l'appelant enregistre alors une liste vide, pour ne pas relire à chaque
 *  ouverture. */
export async function readSanitaryFixtures(input: {
  plan: ProjectPlan;
  documents: ProjectDocument[];
  bytesOf: (documentId: string) => Promise<Buffer | null>;
}): Promise<SanitaryFixture[] | null> {
  const sources = input.plan.architecturalSources?.levels
    ?? (input.plan.pdfEvidence && input.plan.levels.length === 1
      ? [{ levelId: input.plan.levels[0].id, offset: { x: 0, y: 0 }, plan: { pdfEvidence: input.plan.pdfEvidence } as unknown as ProjectPlan }]
      : []);
  const fixtures: SanitaryFixture[] = [];
  let read = false;
  for (const source of sources) {
    const level = input.plan.levels.find((candidate) => candidate.id === source.levelId);
    const metresPerPoint = source.plan.pdfEvidence?.metresPerPoint;
    if (!level || !metresPerPoint || !Number.isFinite(metresPerPoint)) continue;
    const sheet = input.documents.find((document) => document.type === "floor_plan" && document.level === level.index);
    const page = pageNumberOf(sheet?.viewId) ?? source.plan.pdfEvidence?.page ?? null;
    if (!sheet || !page) continue;
    const bytes = await input.bytesOf(sheet.sourceDocumentId ?? sheet.id);
    if (!bytes) continue;
    const walls = input.plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id);
    if (walls.length === 0) continue;
    let shapes: CurvedShape[];
    try {
      shapes = await extractCurvedShapes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, page);
    } catch { continue; }
    read = true;
    const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    const envelope = { minX: Math.min(...xs) - ENVELOPE_MARGIN_M, maxX: Math.max(...xs) + ENVELOPE_MARGIN_M, minY: Math.min(...ys) - ENVELOPE_MARGIN_M, maxY: Math.max(...ys) + ENVELOPE_MARGIN_M };
    fixtures.push(...sanitaryFixturesFromShapes(shapes, { metresPerPoint, offset: source.offset ?? { x: 0, y: 0 }, envelope, levelId: level.id }));
  }
  return read ? fixtures : null;
}
