import { PDFDocument, type PDFImage, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState, moveTo, lineTo, closePath, appendBezierCurve, stroke, fill, fillAndStroke, setLineWidth, setStrokingRgbColor, setFillingRgbColor, setLineCap, LineCapStyle, rectangle, clip, endPath, setDashPattern, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Paint, PlanSheet } from './plan-sheet.ts';

/** LA PLANCHE EN PDF VECTORIEL, TÉLÉCHARGÉE EN UN CLIC (demande d'usage : « un mode plus simple pour
 *  exporter »). Avant, il fallait passer par la fenêtre d'impression du navigateur et y régler marges
 *  et échelle — c'est là que les plans sortaient de travers. Le PDF est écrit ici, à partir de la
 *  même liste de formes que l'aperçu (voir plan-sheet.ts) : une page par planche, au format exact
 *  (A4 à A1), en millimètres vrais. Imprimé « taille réelle », 1 cm vaut l'échelle annoncée.
 *  Polices standard du PDF (Helvetica) : aucun fichier de police à embarquer. */
const POINTS_PER_MM = 72 / 25.4;
const colour = (hex: string | undefined) => {
  const value = (hex ?? '#000').replace('#', ''), full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value.padEnd(6, '0');
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16) / 255) as [number, number, number];
};
// Caractères hors du jeu des polices standard : remplacés par leur équivalent le plus proche.
const FALLBACK: Record<string, string> = { '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '–': '-', '—': '-', ' ': ' ', ' ': ' ', '≈': '~', '→': '->', '⌀': 'Ø' };

export async function sheetPdf(sheet: PlanSheet, title = 'Plan'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title); doc.setCreator('Real3DRender'); doc.setProducer('Real3DRender'); doc.setCreationDate(new Date());
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  const clean = (value: string) => [...value].map((char) => (supported.has(char.codePointAt(0)!) ? char : FALLBACK[char] ?? (supported.has(char.normalize('NFD').codePointAt(0)!) ? char.normalize('NFD')[0]! : '?'))).join('');
  const height = sheet.height, k = POINTS_PER_MM, images = new Map<string, PDFImage>();
  const X = (x: number) => x * k, Y = (y: number) => (height - y) * k;
  for (const sheetPage of sheet.pages) {
    const page = doc.addPage([sheet.width * k, sheet.height * k]);
    for (const shape of sheetPage.shapes) {
      if (shape.t === 'text') { drawText(page, shape.bold ? bold : regular, clean(shape.text), shape, X, Y, k); continue; }
      if (shape.t === 'image') {
        // Logo, plan de situation : intégrés une fois, ajustés sans déformation et centrés dans leur cadre.
        let image = images.get(shape.src);
        if (!image) { image = shape.src.startsWith('data:image/png') ? await doc.embedPng(shape.src) : await doc.embedJpg(shape.src); images.set(shape.src, image); }
        const width = Math.min(shape.w, (shape.h * image.width) / image.height), tall = (width * image.height) / image.width;
        page.drawImage(image, { x: X(shape.x + (shape.w - width) / 2), y: Y(shape.y + (shape.h - tall) / 2 + tall), width: width * k, height: tall * k });
        continue;
      }
      if (shape.t === 'clip') { page.pushOperators(pushGraphicsState(), rectangle(X(shape.x), Y(shape.y + shape.h), shape.w * k, shape.h * k), clip(), endPath()); continue; }
      if (shape.t === 'unclip') { page.pushOperators(popGraphicsState()); continue; }
      const path = shape.t === 'line' ? [moveTo(X(shape.x1), Y(shape.y1)), lineTo(X(shape.x2), Y(shape.y2))]
        : shape.t === 'poly' ? [...shape.points.map(([x, y], index) => (index ? lineTo(X(x), Y(y)) : moveTo(X(x), Y(y)))), ...(shape.closed ? [closePath()] : [])]
        : shape.t === 'rect' ? [rectangle(X(shape.x), Y(shape.y + shape.h), shape.w * k, shape.h * k)]
        : arcPath(shape.cx, shape.cy, shape.r, shape.a0, shape.a1, X, Y);
      paint(page, shape.t === 'line' ? { ...shape, fill: undefined, stroke: shape.stroke ?? '#000' } : shape, path, k, shape.t !== 'line' && shape.t !== 'arc');
    }
  }
  return doc.save();
}

function paint(page: PDFPage, shape: Paint, path: ReturnType<typeof moveTo>[], k: number, canFill: boolean) {
  const filled = canFill && Boolean(shape.fill), stroked = Boolean(shape.stroke);
  if (!filled && !stroked) return;
  const ops = [pushGraphicsState()];
  if (stroked) ops.push(setStrokingRgbColor(...colour(shape.stroke)), setLineWidth((shape.width ?? .25) * k), setLineCap(shape.cap === 'square' ? LineCapStyle.Projecting : LineCapStyle.Butt));
  if (stroked && shape.dash?.length) ops.push(setDashPattern(shape.dash.map((value) => value * k), 0));
  if (filled) ops.push(setFillingRgbColor(...colour(shape.fill)));
  ops.push(...path, filled && stroked ? fillAndStroke() : filled ? fill() : stroke(), popGraphicsState());
  page.pushOperators(...ops);
}

/** Un arc de cercle en courbes de Bézier (au plus un quart de tour par courbe), par le plus court. */
function arcPath(cx: number, cy: number, r: number, a0: number, a1: number, X: (x: number) => number, Y: (y: number) => number) {
  let delta = a1 - a0;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta <= -Math.PI) delta += Math.PI * 2;
  const parts = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2))), step = delta / parts, handle = (4 / 3) * Math.tan(step / 4);
  const at = (angle: number) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)] as const;
  const ops = [moveTo(X(at(a0)[0]), Y(at(a0)[1]))];
  for (let index = 0; index < parts; index += 1) {
    const s = a0 + step * index, e = s + step, [x0, y0] = at(s), [x3, y3] = at(e);
    ops.push(appendBezierCurve(X(x0 - handle * r * Math.sin(s)), Y(y0 + handle * r * Math.cos(s)), X(x3 + handle * r * Math.sin(e)), Y(y3 - handle * r * Math.cos(e)), X(x3), Y(y3)));
  }
  return ops;
}

function drawText(page: PDFPage, font: PDFFont, value: string, shape: { x: number; y: number; size: number; anchor?: 'start' | 'middle' | 'end'; color?: string; rotate?: number }, X: (x: number) => number, Y: (y: number) => number, k: number) {
  if (!value) return;
  const size = shape.size * k, width = font.widthOfTextAtSize(value, size), shift = shape.anchor === 'middle' ? -width / 2 : shape.anchor === 'end' ? -width : 0;
  // Sur la page, une rotation horaire (y vers le bas) est une rotation antihoraire négative en PDF.
  const angle = (-(shape.rotate ?? 0) * Math.PI) / 180;
  page.drawText(value, { x: X(shape.x) + shift * Math.cos(angle), y: Y(shape.y) + shift * Math.sin(angle), size, font, color: rgb(...colour(shape.color)), rotate: degrees((angle * 180) / Math.PI) });
}
