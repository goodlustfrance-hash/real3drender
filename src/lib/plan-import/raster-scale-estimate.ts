// L'ÉCHELLE D'UNE IMAGE DE PLAN SANS COTES LISIBLES, ESTIMÉE SUR L'ÉPAISSEUR DE SES MURS.
//
// Une capture d'écran, un plan commercial, un croquis mis au net n'ont souvent ni cotes ni
// cartouche : rien à mesurer pour l'échelle. La lecture locale était alors refusée (NO_SCALE) et
// l'image partait vers un modèle de vision, qui PROPOSE une géométrie — mesuré sur un rez-de-chaussée
// réel : quatre murs en rectangle, là où le dessin en porte une soixantaine. Les murs étaient
// pourtant sur l'image, en aplats noirs parfaitement lisibles.
//
// Ce qu'une image dit sans ambiguïté, c'est l'épaisseur de ses murs EN PIXELS : le trait plein le
// plus épais et le plus répandu du dessin. En lui donnant l'épaisseur d'un mur courant (20 cm), on
// obtient une échelle ESTIMÉE — fausse de quelques dizaines de pour cent au pire, mais qui permet
// de lire TOUTE la géométrie du dessin, dans ses vraies proportions.
//
// Elle n'est jamais présentée comme mesurée : le plan qui en sort porte un constat « échelle à
// confirmer » (voir planFromRasterMass), et une seule dimension connue suffit à la corriger. Quand
// l'image ne montre aucun mur plein (murs en double trait, croquis au trait fin), rien n'est estimé.

/** Épaisseur prêtée au mur le plus répandu du dessin. */
export const ASSUMED_WALL_THICKNESS_M = 0.2;
/** En deçà, c'est du trait, pas un mur plein ; au-delà, un aplat (sol, cartouche), pas un mur. */
const MIN_WALL_PX = 4;
const MAX_WALL_SHARE = 1 / 40;
/** Part minimale de l'encre du dessin qui doit être du mur plein pour qu'une épaisseur s'en dégage. */
const MIN_WALL_INK_SHARE = 0.08;
/** Un dessin de bâtiment fait entre 3 m et 400 m de côté : hors de là, l'estimation est écartée. */
const MIN_EXTENT_M = 3;
const MAX_EXTENT_M = 400;
const DARK = 96;

export interface WallScaleEstimate {
  metresPerPixel: number;
  /** Épaisseur des murs pleins mesurée sur l'image, en pixels. */
  wallPixels: number;
}

/** `pixels` : image RGBA. Rend l'échelle estimée, ou `null` quand l'image ne montre pas de murs
 *  pleins d'une épaisseur dominante. */
export function estimateScaleFromWallThickness(pixels: ArrayLike<number>, width: number, height: number): WallScaleEstimate | null {
  const size = width * height;
  if (size === 0 || pixels.length < size * 4) return null;
  const dark = new Uint8Array(size);
  let ink = 0;
  for (let index = 0; index < size; index += 1) {
    const k = index * 4;
    // Du NOIR, ou presque : un aplat coloré (sol, zone, légende) n'est pas un mur poché.
    const high = Math.max(pixels[k], pixels[k + 1], pixels[k + 2]);
    if (high < DARK) { dark[index] = 1; ink += 1; }
  }
  if (ink < 400) return null;
  // L'épaisseur LOCALE d'un pixel d'encre : la plus courte de ses deux traversées, horizontale et
  // verticale. Sur un mur, c'est son épaisseur ; sur un trait fin, un ou deux pixels.
  const across = new Uint16Array(size);
  for (let row = 0; row < height; row += 1) {
    let start = -1;
    for (let col = 0; col <= width; col += 1) {
      const on = col < width && dark[row * width + col] === 1;
      if (on && start === -1) start = col;
      if (!on && start !== -1) { const run = Math.min(65535, col - start); for (let fill = start; fill < col; fill += 1) across[row * width + fill] = run; start = -1; }
    }
  }
  const limit = Math.max(MIN_WALL_PX + 1, Math.round(Math.max(width, height) * MAX_WALL_SHARE));
  const histogram = new Float64Array(limit + 1);
  let minX = width, maxX = -1, minY = height, maxY = -1;
  for (let col = 0; col < width; col += 1) {
    let start = -1;
    for (let row = 0; row <= height; row += 1) {
      const on = row < height && dark[row * width + col] === 1;
      if (on && start === -1) start = row;
      if (!on && start !== -1) {
        const run = row - start;
        for (let fill = start; fill < row; fill += 1) {
          const thickness = Math.min(run, across[fill * width + col]);
          if (thickness >= MIN_WALL_PX && thickness <= limit) histogram[thickness] += 1;
        }
        if (col < minX) minX = col; if (col > maxX) maxX = col; if (start < minY) minY = start; if (row - 1 > maxY) maxY = row - 1;
        start = -1;
      }
    }
  }
  let wallInk = 0;
  for (let thickness = MIN_WALL_PX; thickness <= limit; thickness += 1) wallInk += histogram[thickness];
  if (wallInk < ink * MIN_WALL_INK_SHARE) return null;
  // L'épaisseur dominante, lissée sur ±1 pixel : l'anticrénelage étale un mur sur deux largeurs.
  let best = 0, bestMass = 0;
  for (let thickness = MIN_WALL_PX; thickness <= limit; thickness += 1) {
    const mass = histogram[thickness] + (histogram[thickness - 1] ?? 0) * 0.5 + (histogram[thickness + 1] ?? 0) * 0.5;
    if (mass > bestMass) { bestMass = mass; best = thickness; }
  }
  if (best === 0 || bestMass < wallInk * 0.12) return null;
  const metresPerPixel = ASSUMED_WALL_THICKNESS_M / best;
  const extent = Math.max(maxX - minX, maxY - minY) * metresPerPixel;
  if (!(extent >= MIN_EXTENT_M && extent <= MAX_EXTENT_M)) return null;
  return { metresPerPixel, wallPixels: best };
}
