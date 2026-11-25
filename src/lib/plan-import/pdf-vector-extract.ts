// LECTURE VECTORIELLE D'UNE PAGE PDF (ticket « PDF VECTORIEL → GÉOMÉTRIE XY MÉTRIQUE RÉELLE »).
//
// POURQUOI
//
// Les plans d'exécution d'un bureau d'études sont des PDF VECTORIELS : la page 3 du dossier Villa
// Mimoun contient 22 463 chemins et une seule image. Demander à un modèle de vision de redessiner
// ces murs à partir d'une capture raster, c'est jeter une géométrie exacte pour la faire deviner —
// et payer pour cela. Ce module lit les traits tels qu'ils ont été tracés.
//
// CE QU'IL FAIT EXACTEMENT
//
// Il rejoue la liste d'opérateurs de la page en tenant la pile de transformations (save / restore /
// transform), exactement comme le ferait le moteur de rendu, et renvoie chaque segment dans le
// repère de la page, en POINTS. Il conserve pour chacun ce qui permettra de le trier plus tard :
// l'épaisseur du trait, sa couleur, et l'opérateur de peinture. Aucune interprétation
// architecturale ici — c'est le rôle de pdf-vector-walls.ts, qui est pur et testable sans PDF.
//
// pdfjs est importé DYNAMIQUEMENT (module serveur uniquement).
import type { VectorSegment } from "./pdf-vector-walls.ts";

export interface PdfCurve {
  points: Array<{ x: number; y: number }>;
  colour: string;
  width: number;
  paint: number;
}

export interface PdfVectorPage {
  /** Dimensions de la page, en points. */
  width: number;
  height: number;
  segments: VectorSegment[];
  /** Original Bézier control points, kept separately from the legacy wall segments. */
  curves?: PdfCurve[];
  /** Nombre d'images bitmap rencontrées : une page essentiellement raster en contient beaucoup et
   *  ne doit PAS être traitée comme vectorielle. */
  images: number;
  /** Textes de la page avec leur position en points — servent à vérifier l'échelle sur les cotes
   *  réellement imprimées, et à NOMMER les espaces que les murs referment ; jamais à deviner la
   *  géométrie. La position est celle du COIN du texte ; `width`/`height` permettent d'en déduire
   *  le centre, seul point qui tombe réellement dans la pièce où le nom est écrit. */
  texts: Array<{ text: string; x: number; y: number; width?: number; height?: number; rotation?: number }>;
}

/** LES SEULS TEXTES DE LA PAGE, sans rejouer ses chemins. Une planche de maçonnerie porte 27 000
 *  segments : les reconstruire pour lire dix noms de pièces coûte des secondes pour rien. */
export async function extractPdfPageTexts(bytes: ArrayBuffer, pageNumber: number): Promise<PdfVectorPage["texts"]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const target = Math.min(Math.max(1, Math.trunc(pageNumber)), pdf.numPages);
  const page = await pdf.getPage(target);
  const viewport = page.getViewport({ scale: 1 });
  return readTexts(await page.getTextContent(), viewport.height);
}

/** Textes d'un contenu pdfjs, ramenés dans le repère de la page (y vers le bas, comme les traits). */
function readTexts(content: { items: unknown[] }, pageHeight: number): PdfVectorPage["texts"] {
  const texts: PdfVectorPage["texts"] = [];
  for (const entry of content.items) {
    const item = entry as { str?: unknown; transform?: unknown; width?: unknown; height?: unknown };
    if (typeof item.str !== "string" || item.str.trim().length === 0) continue;
    const transform = item.transform as number[] | undefined;
    if (!Array.isArray(transform) || transform.length < 6) continue;
    texts.push({
      text: item.str.trim(), x: transform[4], y: pageHeight - transform[5],
      rotation: Math.atan2(-transform[1], transform[0]),
      ...(typeof item.width === "number" ? { width: item.width } : {}),
      ...(typeof item.height === "number" ? { height: item.height } : {}),
    });
  }
  return texts;
}

/** Produit des deux matrices affines PDF [a b c d e f]. */
function multiply(m: number[], n: number[]): number[] {
  return [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}
const applyMatrix = (m: number[], x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Échelle moyenne d'une matrice — l'épaisseur d'un trait est exprimée dans l'espace utilisateur
 *  courant, il faut donc la ramener dans le repère de la page pour pouvoir la comparer d'un dessin
 *  à l'autre. */
const matrixScale = (m: number[]): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;

export async function extractPdfVectorPage(bytes: ArrayBuffer, pageNumber: number): Promise<PdfVectorPage> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { OPS } = pdfjs;
  // `slice(0)` copie : pdfjs détache le tampon qu'on lui confie (voir pdf-pages.ts).
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
  const target = Math.min(Math.max(1, Math.trunc(pageNumber)), pdf.numPages);
  const page = await pdf.getPage(target);
  const viewport = page.getViewport({ scale: 1 });
  const operators = await page.getOperatorList();

  // Les opérateurs qui PEIGNENT réellement un chemin. `endPath` (chemin de découpe) en est absent :
  // un rectangle de clipping n'est pas un trait du dessin.
  const PAINTS = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);

  let matrix = Array.from(viewport.transform as number[]);
  let lineWidth = 1;
  // DEUX COULEURS, ET ELLES NE DISENT PAS LA MÊME CHOSE. Un PDF tient l'encre de TRAIT et l'encre de
  // REMPLISSAGE séparément, et un plan s'en sert : la planche mesurée pose 194 couleurs de
  // remplissage pour 95 couleurs de trait. Ne suivre que le trait attribuait à chaque surface
  // pleine — une hachure de mur, un aplat de menuiserie — la dernière couleur de trait rencontrée,
  // c'est-à-dire la couleur d'un AUTRE dessin. Le tri par couche s'en trouvait faussé.
  let strokeColour = "#000000";
  let fillColour = "#000000";
  const stack: Array<{ matrix: number[]; lineWidth: number; strokeColour: string; fillColour: string }> = [];
  const segments: VectorSegment[] = [];
  const curves: PdfCurve[] = [];
  let images = 0;

  // La couleur d'un segment est celle de l'opérateur qui l'a peint : le contour d'une surface
  // pleine est de l'encre de remplissage, un trait est de l'encre de trait. Un chemin à la fois
  // rempli ET tracé montre son trait — c'est lui qu'on voit sur le bord.
  const FILL_ONLY = new Set<number>([OPS.fill, OPS.eoFill]);
  const pushPolyline = (points: Array<[number, number]>, paint: number, width: number) => {
    const colour = FILL_ONLY.has(paint) ? fillColour : strokeColour;
    for (let index = 1; index < points.length; index += 1) {
      const [ax, ay] = points[index - 1];
      const [bx, by] = points[index];
      if (ax === bx && ay === by) continue;
      segments.push({ ax, ay, bx, by, width, colour, paint });
    }
  };

  for (let index = 0; index < operators.fnArray.length; index += 1) {
    const fn = operators.fnArray[index];
    const args = operators.argsArray[index] as unknown[];
    if (fn === OPS.save) { stack.push({ matrix: matrix.slice(), lineWidth, strokeColour, fillColour }); continue; }
    if (fn === OPS.restore) { const previous = stack.pop(); if (previous) { matrix = previous.matrix; lineWidth = previous.lineWidth; strokeColour = previous.strokeColour; fillColour = previous.fillColour; } continue; }
    if (fn === OPS.transform) { matrix = multiply(matrix, args as number[]); continue; }
    if (fn === OPS.setLineWidth) { lineWidth = Number(args[0]) || 0; continue; }
    if (fn === OPS.setStrokeRGBColor) { strokeColour = String(args[0]); continue; }
    if (fn === OPS.setFillRGBColor) { fillColour = String(args[0]); continue; }
    if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintXObject) { images += 1; continue; }
    if (fn !== OPS.constructPath) continue;

    const paint = Number(args[0]);
    if (!PAINTS.has(paint)) continue;
    // Les coordonnées arrivent sous la forme [op, x, y, op, x, y…] où op suit DrawOPS :
    // 0 moveTo, 1 lineTo, 2 courbe cubique (6 valeurs), 3 courbe quadratique (4), 4 closePath.
    const container = (args[1] as unknown[])?.[0];
    if (!container || typeof container !== "object") continue;
    const source = container as ArrayLike<number>;
    const length = source.length ?? Object.keys(source).length;
    const width = lineWidth * matrixScale(matrix);
    let points: Array<[number, number]> = [];
    let first: [number, number] | null = null;
    for (let cursor = 0; cursor < length;) {
      const op = source[cursor++];
      if (op === 0) {
        if (points.length > 1) pushPolyline(points, paint, width);
        const point = applyMatrix(matrix, source[cursor++], source[cursor++]);
        points = [point]; first = point;
      } else if (op === 1) {
        points.push(applyMatrix(matrix, source[cursor++], source[cursor++]));
      } else if (op === 2) {
        const controls = [points.at(-1), applyMatrix(matrix, source[cursor++], source[cursor++]), applyMatrix(matrix, source[cursor++], source[cursor++]), applyMatrix(matrix, source[cursor++], source[cursor++])];
        if (controls.every((point): point is [number, number] => !!point)) curves.push({ points: controls.map(([x, y]) => ({ x, y })), width, colour: FILL_ONLY.has(paint) ? fillColour : strokeColour, paint });
        // Preserve the historic wall extraction; symbol readers use the real curve above.
        points.push(controls[3]!);
      } else if (op === 3) {
        cursor += 2;
        points.push(applyMatrix(matrix, source[cursor++], source[cursor++]));
      } else if (op === 4) {
        if (first && points.length > 1) points.push(first);
      } else break;
    }
    if (points.length > 1) pushPolyline(points, paint, width);
  }

  const texts = readTexts(await page.getTextContent(), viewport.height);

  return { width: viewport.width, height: viewport.height, segments, curves, images, texts };
}
