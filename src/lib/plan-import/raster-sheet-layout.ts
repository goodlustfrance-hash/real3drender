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

// LA PLANCHE COMPOSÉE : LE PLAN N'EST QU'UNE PARTIE DE LA FEUILLE (ticket « FAIS QUE LA LECTURE
// LOCALE LISE BIEN CES PLANCHES COMPOSÉES »).
//
// MESURÉ sur une planche d'agencement de restaurant : le plan occupe un tiers de la feuille ; le
// reste porte une photo d'isolant, un schéma acoustique, un détail de doublage, une légende et un
// grand titre. La lecture prenait toute la feuille pour le dessin : à l'échelle écrite, 64
// « portes » pour 142 murs.
//
// Ce qui distingue le plan du reste, sans rien supposer de sa place : ses MURS. Une maçonnerie
// pochée est une encre pleine et épaisse, d'un seul tenant d'un bout à l'autre du bâtiment ; une
// photo n'est pas noire, un texte et un schéma n'ont pas cette épaisseur. La plus grande masse
// d'encre pleine — reliée par-dessus les baies — désigne le plan ; ce qui en est loin n'en fait pas
// partie.
//
// GARDE-FOUS : un plan aux murs en traits (pas de poché) n'a pas de masse pleine, et rien n'est
// rogné ; une masse qui couvre déjà presque toute la feuille ne rogne rien non plus. Le cadre et
// l'échelle de la page ne changent pas : les pixels écartés sont blanchis, pas déplacés.
export const PLAN_REGION = {
  /** Côté d'une cellule, en fraction du long côté de l'image : l'épaisseur minimale d'un mur poché. */
  cellShare: 1 / 520,
  /** Une cellule est pleine quand presque tous ses pixels sont très sombres. */
  darkLuminance: 90, solidShare: 0.9,
  /** Portée du pontage entre deux masses (une baie, une vitrine), en cellules. */
  bridgeCells: 14,
  /** Assez de cellules pleines pour être des murs ; sinon, pas de masse. */
  minCells: 60,
  /** Marge gardée autour de la masse, en fraction de son plus grand côté. */
  margin: 0.06,
  /** Rattachement d'une masse voisine : taille minimale, écart maximal (en fraction du plus grand
   *  côté du bâtiment déjà réuni), et part de son étendue qui doit lui faire face. */
  joinMinCells: 6, joinReach: 0.25, joinFacing: 0.6,
  /** Une masse qui occupe déjà cette part de la feuille : rien à rogner. */
  fullShare: 0.7,
} as const;

export function detectPlanRegion(pixels: Uint8ClampedArray, width: number, height: number, scale: number): DrawingBounds | undefined {
  if (width < 200 || height < 200 || !Number.isFinite(scale) || scale <= 0) return;
  const cell = Math.max(3, Math.round(Math.max(width, height) * PLAN_REGION.cellShare));
  const columns = Math.floor(width / cell), rows = Math.floor(height / cell);
  if (columns < 20 || rows < 20) return;
  const solid = new Uint8Array(columns * rows);
  let count = 0;
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    let dark = 0;
    for (let y = row * cell; y < (row + 1) * cell; y += 1) for (let x = column * cell; x < (column + 1) * cell; x += 1) {
      const i = (y * width + x) * 4;
      if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < PLAN_REGION.darkLuminance) dark += 1;
    }
    if (dark >= cell * cell * PLAN_REGION.solidShare) { solid[row * columns + column] = 1; count += 1; }
  }
  if (count < PLAN_REGION.minCells) return;
  // Composantes des cellules pleines, deux cellules étant voisines à portée de pontage.
  const label = new Int32Array(columns * rows).fill(-1);
  const reach = PLAN_REGION.bridgeCells;
  type Mass = { cells: number; x0: number; y0: number; x1: number; y1: number };
  const masses: Mass[] = [];
  let best: Mass | null = null;
  const stack: number[] = [];
  for (let start = 0; start < solid.length; start += 1) {
    if (!solid[start] || label[start] !== -1) continue;
    let cells = 0, x0 = columns, y0 = rows, x1 = 0, y1 = 0;
    label[start] = start; stack.push(start);
    while (stack.length > 0) {
      const index = stack.pop()!, row = Math.floor(index / columns), column = index % columns;
      cells += 1; x0 = Math.min(x0, column); x1 = Math.max(x1, column); y0 = Math.min(y0, row); y1 = Math.max(y1, row);
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        const r = row + dy, c = column + dx;
        if (r < 0 || c < 0 || r >= rows || c >= columns) continue;
        const next = r * columns + c;
        if (solid[next] && label[next] === -1) { label[next] = start; stack.push(next); }
      }
    }
    const mass = { cells, x0, y0, x1, y1 };
    masses.push(mass);
    if (!best || cells > best.cells) best = mass;
  }
  if (!best || best.cells < PLAN_REGION.minCells) return;
  // UN BÂTIMENT EST FAIT DE PLUSIEURS MASSES : une fenêtre ou une vitrine coupe le poché d'une
  // façade, et l'autre moitié du plan est une masse à part (mesuré : un appartement amputé de sa
  // chambre). Une masse voisine est du même bâtiment quand elle est EN FACE de lui — dans le
  // prolongement de ses murs, sur l'essentiel de sa propre étendue. Un titre ou un détail posé de
  // biais dans un coin de la feuille ne l'est pas.
  best = { ...best };
  for (let grown = true; grown;) {
    grown = false;
    for (const mass of masses) {
      if (mass.cells < PLAN_REGION.joinMinCells || (mass.x0 >= best.x0 && mass.x1 <= best.x1 && mass.y0 >= best.y0 && mass.y1 <= best.y1)) continue;
      const reachCells = Math.max(best.x1 - best.x0, best.y1 - best.y0) * PLAN_REGION.joinReach;
      const gapX = Math.max(0, mass.x0 - best.x1, best.x0 - mass.x1), gapY = Math.max(0, mass.y0 - best.y1, best.y0 - mass.y1);
      const overlapX = Math.min(mass.x1, best.x1) - Math.max(mass.x0, best.x0) + 1, overlapY = Math.min(mass.y1, best.y1) - Math.max(mass.y0, best.y0) + 1;
      const facing = (gapX <= reachCells && overlapY >= (mass.y1 - mass.y0 + 1) * PLAN_REGION.joinFacing) || (gapY <= reachCells && overlapX >= (mass.x1 - mass.x0 + 1) * PLAN_REGION.joinFacing);
      if (!facing) continue;
      best = { cells: best.cells + mass.cells, x0: Math.min(best.x0, mass.x0), y0: Math.min(best.y0, mass.y0), x1: Math.max(best.x1, mass.x1), y1: Math.max(best.y1, mass.y1) };
      mass.cells = 0;
      grown = true;
    }
  }
  const margin = Math.ceil(Math.max(best.x1 - best.x0, best.y1 - best.y0) * PLAN_REGION.margin) + 2;
  const px0 = Math.max(0, (best.x0 - margin) * cell), py0 = Math.max(0, (best.y0 - margin) * cell);
  const px1 = Math.min(width - 1, (best.x1 + 1 + margin) * cell), py1 = Math.min(height - 1, (best.y1 + 1 + margin) * cell);
  if ((px1 - px0) * (py1 - py0) >= width * height * PLAN_REGION.fullShare) return;
  return { x0: px0 / scale, y0: py0 / scale, x1: px1 / scale, y1: py1 / scale };
}

/** Le cadre de la feuille (s'il est prouvé), resserré sur le plan (s'il n'occupe qu'une partie). */
export function planDrawingBounds(pixels: Uint8ClampedArray, width: number, height: number, scale: number, texts: readonly PositionedText[]): DrawingBounds | undefined {
  const sheet = detectDrawingBounds(pixels, width, height, scale, texts);
  const region = detectPlanRegion(sheet ? drawingPixels(pixels, width, height, scale, sheet) : pixels, width, height, scale);
  if (!region) return sheet;
  return sheet ? { x0: Math.max(sheet.x0, region.x0), y0: Math.max(sheet.y0, region.y0), x1: Math.min(sheet.x1, region.x1), y1: Math.min(sheet.y1, region.y1) } : region;
}
