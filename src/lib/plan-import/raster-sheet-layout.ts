/** Separates a bordered drawing sheet from its title block. Coordinates stay in page points:
 * neither the source image nor the drawing's origin/scale is changed. Ambiguous layouts are
 * left intact. A rectangle alone is insufficient: it could be the building's exterior walls. */
export interface DrawingBounds { x0: number; y0: number; x1: number; y1: number }
interface PositionedText { text: string; x: number; y: number }

export function detectDrawingBounds(
  pixels: Uint8ClampedArray, width: number, height: number, scale: number,
  texts: readonly PositionedText[],
): DrawingBounds | undefined {
  if (width < 100 || height < 100 || !Number.isFinite(scale) || scale <= 0) return;
  // Two different administrative fields, including scale or format, must be read below the
  // separator. Repeated OCR words do not count as independent evidence.
  const fields = texts.flatMap((entry) => {
    const word = entry.text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]/g, '');
    const category = /^(echelle|scale)$/.test(word) ? 'scale'
      : /^(format|size)$/.test(word) ? 'format'
      : /^(date|architecte|architect|maitre)$/.test(word) ? word : null;
    return category && entry.y * scale > height * 0.7 ? [{ category, x: entry.x * scale, y: entry.y * scale }] : [];
  });
  const hasFields = (items: typeof fields) => {
    const categories = new Set(items.map((item) => item.category));
    return categories.size >= 2 && (categories.has('scale') || categories.has('format'));
  };
  if (!hasFields(fields)) return;
  const ink = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 190;
  };
  // Long rules on all FOUR margins establish a sheet frame, independently of wall detection.
  const vertical: number[] = [];
  const ya = Math.ceil(height * 0.08), yb = Math.floor(height * 0.92);
  for (let x = 0; x < width; x += 1) {
    if (x > width * 0.06 && x < width * 0.94) continue;
    let count = 0;
    for (let y = ya; y <= yb; y += 1) if (ink(x, y)) count += 1;
    if (count / (yb - ya + 1) >= 0.9) vertical.push(x);
  }
  const left = vertical.filter((x) => x < width * 0.06), right = vertical.filter((x) => x > width * 0.94);
  if (!left.length || !right.length) return;
  const x0 = Math.max(...left), x1 = Math.min(...right);
  const rows: number[] = [];
  for (let y = 0; y < height; y += 1) {
    if (y > height * 0.06 && y < height * 0.65) continue;
    let count = 0;
    for (let x = x0; x <= x1; x += 1) if (ink(x, y)) count += 1;
    if (count / (x1 - x0 + 1) >= 0.9) rows.push(y);
  }
  const top = rows.filter((y) => y < height * 0.06), bottom = rows.filter((y) => y > height * 0.94);
  if (!top.length || !bottom.length) return;
  // The separator must span the frame and have the administrative fields BELOW it. A short
  // table in a corner cannot justify erasing the rest of the bottom of the drawing.
  const enclosedFields = fields.filter((field) => field.x > x0 && field.x < x1 && field.y < Math.min(...bottom));
  if (!hasFields(enclosedFields)) return;
  const firstFieldY = Math.min(...enclosedFields.map((field) => field.y));
  // Prefer the rule immediately preceding the title block, not an unrelated full-width
  // dimension line higher on the sheet. Start at the top of that rule's ink band.
  let separator = rows.filter((y) => y >= height * 0.65 && y < height * 0.94 && y < firstFieldY).at(-1);
  if (separator === undefined) return;
  const rowSet = new Set(rows);
  while (rowSet.has(separator - 1)) separator -= 1;
  const pad = Math.max(2, Math.ceil(scale));
  return { x0: (x0 + pad) / scale, x1: (x1 - pad) / scale, y0: (Math.max(...top) + pad) / scale, y1: (separator - pad) / scale };
}

/** A copy only when a layout has been proven. Original pixels remain available for OCR/preview. */
export function drawingPixels(
  pixels: Uint8ClampedArray, width: number, height: number, scale: number, bounds?: DrawingBounds,
): Uint8ClampedArray {
  if (!bounds) return pixels;
  const result = pixels.slice();
  const x0 = Math.ceil(bounds.x0 * scale), x1 = Math.floor(bounds.x1 * scale);
  const y0 = Math.ceil(bounds.y0 * scale), y1 = Math.floor(bounds.y1 * scale);
  for (let y = 0; y < height; y += 1) {
    if (y < y0 || y > y1) result.fill(255, y * width * 4, (y + 1) * width * 4);
    else {
      result.fill(255, y * width * 4, (y * width + x0) * 4);
      result.fill(255, (y * width + x1 + 1) * 4, (y + 1) * width * 4);
    }
  }
  return result;
}

/** Administrative text stays in the page's full OCR for scale, classification and provenance;
 * only geometry consumers (rooms, stairs, dimensions, joinery marks) use this subset. */
export function drawingTexts<T extends PositionedText>(texts: T[], bounds?: DrawingBounds): T[] {
  return bounds ? texts.filter(({ x, y }) => x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1) : texts;
}
