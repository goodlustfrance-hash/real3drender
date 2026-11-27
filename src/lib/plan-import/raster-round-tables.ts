// LES TABLES RONDES DESSINÉES SUR UNE IMAGE DE PLAN.
//
// Un plan d'aménagement dessine ses tables. Depuis un DWG, l'application pose déjà les tables
// rondes dans la maquette (voir cad-furniture.ts) ; depuis une image, elle n'en faisait rien, et le
// même restaurant sortait meublé d'un côté, vide de l'autre.
//
// Une table ronde est un CERCLE FERMÉ : le blanc qu'il enferme est un disque. C'est ce disque qui
// est cherché, parmi les cellules de fond enfermées par l'encre NOIRE du dessin — les cotes et
// annotations en couleur, qui traversent souvent les tables, sont ignorées ici :
//
//   - son rectangle englobant est carré et il en occupe π/4 ;
//   - tous ses pixels tiennent dans le cercle de son diamètre, centré sur lui (un quart de disque —
//     le débattement d'une porte — remplit aussi π/4 de son carré, mais pas ce cercle-là) ;
//   - un second cercle de même centre, juste autour, est le bord du plateau : la table est la plus
//     grande des deux. Un TROISIÈME cercle concentrique fait un symbole technique, pas une table.
//
// LES SIÈGES AUTOUR D'UNE TABLE. Un siège seul ne se reconnaît pas sûrement : c'est un petit contour
// fermé parmi d'autres. Mais un petit contour fermé, compact, de la taille d'une assise, POSÉ CONTRE
// une table ronde, est un siège de cette table — et la table dit de quel côté il regarde. Ces
// cellules compactes sont rendues à part (`seats`) ; c'est l'appelant, qui connaît l'échelle du
// plan, qui garde celles qui touchent une table.
//
// Il rend des centres et des tailles en pixels. Ce qu'il ne lit pas : les banquettes, les tables
// rectangulaires, les sièges isolés — rien ne les distingue sûrement d'un autre rectangle du dessin.

export interface PixelDisc { x: number; y: number; diameter: number }
/** Une cellule compacte fermée : `size` est le côté moyen de son rectangle englobant. */
export interface PixelSeat { x: number; y: number; size: number }
export interface EnclosedShapes { tables: PixelDisc[]; seats: PixelSeat[] }

/** Un siège est compact : ni plus long que 1,6 fois sa largeur, ni creux. */
const SEAT_MAX_ASPECT = 1.6, SEAT_MIN_FILL = 0.6;
const MAX_SEATS = 1500;

const SQUARE_TOLERANCE = 0.08;
/** Part du carré englobant qu'occupe un disque : π/4, à quelques pour cent près (crénelage). */
const DISC_FILL_MIN = 0.735, DISC_FILL_MAX = 0.83;
const MAX_DISCS = 300;

/** `dark` : masque de l'encre NOIRE (1 = encre). Diamètres et tailles en pixels. */
export function enclosedShapes(dark: Uint8Array, width: number, height: number, minDiameter: number, maxDiameter: number, seat?: { min: number; max: number }): EnclosedShapes {
  const size = width * height;
  const seats: PixelSeat[] = [];
  if (size === 0 || dark.length < size || !(maxDiameter > minDiameter)) return { tables: [], seats };
  const limit = Math.ceil((Math.PI * (maxDiameter / 2 + 2) ** 2) * 1.05);
  const seen = new Uint8Array(size);
  const stack = new Int32Array(size);
  const members = new Int32Array(limit + 1);
  const found: PixelDisc[] = [];
  for (let start = 0; start < size && found.length < MAX_DISCS; start += 1) {
    if (dark[start] || seen[start]) continue;
    let top = 0, count = 0, kept = 0, border = false, sumX = 0, sumY = 0;
    let minX = width, maxX = 0, minY = height, maxY = 0;
    stack[top++] = start; seen[start] = 1;
    while (top > 0) {
      const index = stack[--top];
      const x = index % width, y = (index - x) / width;
      count += 1; sumX += x; sumY += y;
      if (kept <= limit) members[kept++] = index;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
      if (x > 0 && !seen[index - 1] && !dark[index - 1]) { seen[index - 1] = 1; stack[top++] = index - 1; }
      if (x < width - 1 && !seen[index + 1] && !dark[index + 1]) { seen[index + 1] = 1; stack[top++] = index + 1; }
      if (y > 0 && !seen[index - width] && !dark[index - width]) { seen[index - width] = 1; stack[top++] = index - width; }
      if (y < height - 1 && !seen[index + width] && !dark[index + width]) { seen[index + width] = 1; stack[top++] = index + width; }
    }
    if (border || count > limit) continue;
    const boxWidth = maxX - minX + 1, boxHeight = maxY - minY + 1;
    const diameter = (boxWidth + boxHeight) / 2;
    if (seat && seats.length < MAX_SEATS && diameter >= seat.min && diameter <= seat.max
      && Math.max(boxWidth, boxHeight) <= Math.min(boxWidth, boxHeight) * SEAT_MAX_ASPECT && count >= boxWidth * boxHeight * SEAT_MIN_FILL) {
      seats.push({ x: sumX / count, y: sumY / count, size: diameter });
    }
    if (diameter < minDiameter * 0.6 || diameter > maxDiameter) continue;
    if (Math.abs(boxWidth - boxHeight) > Math.max(2, diameter * SQUARE_TOLERANCE)) continue;
    const fill = count / (boxWidth * boxHeight);
    if (fill < DISC_FILL_MIN || fill > DISC_FILL_MAX) continue;
    const cx = sumX / count, cy = sumY / count;
    if (Math.abs(cx - (minX + maxX) / 2) > 1.5 || Math.abs(cy - (minY + maxY) / 2) > 1.5) continue;
    const reach = (diameter / 2 + 1.5) ** 2;
    let round = true;
    for (let index = 0; index < kept && round; index += 1) { const x = members[index] % width, y = (members[index] - x) / width; if ((x - cx) ** 2 + (y - cy) ** 2 > reach) round = false; }
    if (!round) continue;
    found.push({ x: cx, y: cy, diameter });
  }
  // LES CERCLES CONCENTRIQUES. Depuis le bord d'un disque, vers l'extérieur : un trait, un blanc, puis
  // un autre trait à la MÊME distance dans toutes les directions est un second cercle de même centre.
  const inked = (x: number, y: number) => { const px = Math.round(x), py = Math.round(y); return px < 0 || py < 0 || px >= width || py >= height || dark[py * width + px] === 1; };
  const DIRECTIONS = 16;
  const nextRing = (disc: PixelDisc, from: number): number | null => {
    const radii: number[] = [];
    for (let step = 0; step < DIRECTIONS; step += 1) {
      const angle = (step * Math.PI * 2) / DIRECTIONS, ux = Math.cos(angle), uy = Math.sin(angle);
      let radius = from;
      while (radius < from + 12 && !inked(disc.x + ux * radius, disc.y + uy * radius)) radius += 1;   // jusqu'au trait
      while (radius < from + 24 && inked(disc.x + ux * radius, disc.y + uy * radius)) radius += 1;    // à travers le trait
      const gapStart = radius;
      while (radius < maxDiameter / 2 + 4 && !inked(disc.x + ux * radius, disc.y + uy * radius)) radius += 1;
      if (radius >= maxDiameter / 2 + 4 || radius - gapStart < 2) return null;
      radii.push(radius);
    }
    const mean = radii.reduce((sum, value) => sum + value, 0) / radii.length;
    return radii.every((value) => Math.abs(value - mean) <= Math.max(2, mean * 0.04)) ? mean : null;
  };
  const tables: PixelDisc[] = [];
  for (const disc of found.sort((first, second) => second.diameter - first.diameter)) {
    const second = nextRing(disc, disc.diameter / 2 - 1);
    const third = second === null ? null : nextRing(disc, second - 1);
    if (third !== null) continue;
    const diameter = second === null ? disc.diameter : second * 2;
    if (diameter < minDiameter || diameter > maxDiameter) continue;
    // Le disque intérieur d'une table déjà retenue n'en est pas une seconde.
    if (tables.some((table) => Math.hypot(table.x - disc.x, table.y - disc.y) < table.diameter / 2)) continue;
    tables.push({ x: disc.x, y: disc.y, diameter });
  }
  // Le plateau d'une table n'est pas un siège.
  return { tables, seats: seats.filter((candidate) => !tables.some((table) => Math.hypot(table.x - candidate.x, table.y - candidate.y) < table.diameter / 2)) };
}

/** Les tables rondes seules. */
export function enclosedDiscs(dark: Uint8Array, width: number, height: number, minDiameter: number, maxDiameter: number): PixelDisc[] {
  return enclosedShapes(dark, width, height, minDiameter, maxDiameter).tables;
}

/** Diamètres d'une table ronde, à l'échelle du plan : ceux d'un plan CAD (voir cad-furniture.ts). */
const TABLE_MIN_M = 0.5, TABLE_MAX_M = 2.2;
/** Côté d'une assise dessinée, et distance maximale entre son bord et celui de sa table. */
const SEAT_MIN_M = 0.25, SEAT_MAX_M = 0.6, SEAT_REACH_M = 0.45;
const round3 = (value: number) => Math.round(value * 1000) / 1000;

export interface ImageFurnitureItem { kind: "round-table" | "chair"; position: { x: number; y: number }; rotationZ: number; width: number; depth: number }

/** Du dessin au mobilier, À L'ÉCHELLE DU PLAN (mètres) : les tables au diamètre d'une table, et les
 *  assises posées contre l'une d'elles, tournées vers elle. Une assise loin de toute table n'est pas
 *  rendue : rien ne dit que c'en est une. */
export function imageFurniture(tables: Array<{ position: { x: number; y: number }; diameter: number }>, seatCells: Array<{ position: { x: number; y: number }; size: number }>): ImageFurnitureItem[] {
  const kept = tables.filter((table) => table.diameter >= TABLE_MIN_M && table.diameter <= TABLE_MAX_M);
  const chairs = seatCells.flatMap((cell): ImageFurnitureItem[] => {
    if (cell.size < SEAT_MIN_M || cell.size > SEAT_MAX_M) return [];
    const table = kept.map((candidate) => ({ candidate, gap: Math.hypot(candidate.position.x - cell.position.x, candidate.position.y - cell.position.y) - candidate.diameter / 2 - cell.size / 2 }))
      .filter((entry) => entry.gap >= -cell.size * 0.25 && entry.gap <= SEAT_REACH_M).sort((first, second) => first.gap - second.gap)[0];
    if (!table) return [];
    // Même convention que pour un plan CAD : le siège regarde sa table.
    const rotationZ = Math.atan2(table.candidate.position.y - cell.position.y, table.candidate.position.x - cell.position.x) - Math.PI / 2;
    // L'assise dessinée est le coussin : le siège, dossier et accoudoirs compris, est un peu plus large.
    const width = round3(Math.min(0.75, cell.size * 1.25));
    return [{ kind: "chair", position: { x: round3(cell.position.x), y: round3(cell.position.y) }, rotationZ: round3(rotationZ), width, depth: width }];
  });
  return [...kept.map((table): ImageFurnitureItem => ({ kind: "round-table", position: { x: round3(table.position.x), y: round3(table.position.y) }, rotationZ: 0, width: round3(table.diameter), depth: round3(table.diameter) })), ...chairs];
}

