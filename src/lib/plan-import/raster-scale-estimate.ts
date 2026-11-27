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
// confirmer » (voir planFromRasterMass), et une seule dimension connue suffit à la corriger.
//
// UN PLAN AU TRAIT (murs dessinés par leurs deux faces, sans aplat) n'a pas de mur plein : son
// épaisseur de mur est alors l'ÉCART entre deux traits fins parallèles (voir outlinedWallScale).
// Quand l'image ne montre ni l'un ni l'autre — un croquis à trait simple — rien n'est estimé.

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
/** L'encre telle que le lecteur de murs la définit (voir inkMask, raster-wall-mass.ts). */
const INK_LUMINANCE = 170, INK_SATURATION = 80, INK_SATURATED_FLOOR = 110;
/** Largeur du liseré d'anticrénelage autour d'un trait noir. */
const HALO_PX = 2;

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
  // Du NOIR, ou presque, d'abord : un aplat coloré (sol, zone, légende) n'est pas un mur poché.
  const black = new Uint8Array(size);
  // … puis TOUTE L'ENCRE, telle que le lecteur de murs la voit (gris soutenu, couleur franche) : bien
  // des plans d'annonce remplissent leurs murs en gris ou en bleu. Pris au noir seul, ces murs
  // n'existaient pas, et l'échelle sortait d'un détail du mobilier — fausse de 70 % sur un plan aux
  // murs gris. L'encre entière n'est consultée que si le noir ne montre AUCUN mur plein.
  const inked = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    const k = index * 4, r = pixels[k], g = pixels[k + 1], b = pixels[k + 2];
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (high < DARK) black[index] = 1;
    if (0.299 * r + 0.587 * g + 0.114 * b < INK_LUMINANCE || (high - low > INK_SATURATION && low < INK_SATURATED_FLOOR)) inked[index] = 1;
  }
  const dark = solidWalls(black, width, height);
  if (dark?.solid) return dark.solid;
  // Un trait noir anticrénelé s'entoure d'un liseré gris : ce n'est pas un mur gris. Les murs en
  // couleur ne comptent que s'il en reste une fois ôté ce qui borde le noir (deux pixels) ; leur
  // épaisseur, elle, est mesurée sur l'encre entière, cerne compris.
  const apart = Uint8Array.from(inked);
  for (let row = 0; row < height; row += 1) for (let col = 0; col < width; col += 1) {
    if (black[row * width + col] !== 1) continue;
    for (let dy = -HALO_PX; dy <= HALO_PX; dy += 1) for (let dx = -HALO_PX; dx <= HALO_PX; dx += 1) {
      const x = col + dx, y = row + dy;
      if (x >= 0 && y >= 0 && x < width && y < height) apart[y * width + x] = 0;
    }
  }
  if (solidWalls(apart, width, height)?.solid) {
    const coloured = solidWalls(inked, width, height);
    if (coloured?.solid) return coloured.solid;
  }
  return dark ? outlinedWallScale(black, width, height, dark.limit, dark.box) : null;
}

/** Les murs PLEINS d'un masque d'encre : leur épaisseur dominante. `solid` est nul quand le masque
 *  n'en montre pas ; `limit` et `box` servent alors à chercher des murs en double trait. */
function solidWalls(dark: Uint8Array, width: number, height: number): { solid: WallScaleEstimate | null; limit: number; box: { minX: number; maxX: number; minY: number; maxY: number } } | null {
  const size = width * height;
  let ink = 0;
  for (let index = 0; index < size; index += 1) ink += dark[index];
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
  const box = { minX, maxX, minY, maxY };
  // Pas de mur PLEIN : le dessin est peut-être au trait, ses murs tracés par leurs deux faces.
  if (wallInk < ink * MIN_WALL_INK_SHARE) return { solid: null, limit, box };
  // L'épaisseur dominante, lissée sur ±1 pixel : l'anticrénelage étale un mur sur deux largeurs.
  let best = 0, bestMass = 0;
  for (let thickness = MIN_WALL_PX; thickness <= limit; thickness += 1) {
    const mass = histogram[thickness] + (histogram[thickness - 1] ?? 0) * 0.5 + (histogram[thickness + 1] ?? 0) * 0.5;
    if (mass > bestMass) { bestMass = mass; best = thickness; }
  }
  if (best === 0 || bestMass < wallInk * 0.12) return { solid: null, limit, box };
  const metresPerPixel = ASSUMED_WALL_THICKNESS_M / best;
  const extent = Math.max(maxX - minX, maxY - minY) * metresPerPixel;
  if (!(extent >= MIN_EXTENT_M && extent <= MAX_EXTENT_M)) return { solid: null, limit, box };
  return { solid: { metresPerPixel, wallPixels: best }, limit, box };
}

/** Un trait est FIN jusqu'à cette largeur : au-delà, c'est de la matière. */
const MAX_LINE_PX = 3;
/** Longueur cumulée (en pixels) qu'il faut au moins lire à l'épaisseur dominante : quelques mètres de
 *  murs, pas l'intérieur d'une lettre ou d'un symbole. */
const MIN_OUTLINED_RUN_PX = 400;

/** UN PLAN AU TRAIT : chaque mur est dessiné par ses DEUX FACES, deux traits fins parallèles. Son
 *  épaisseur est l'écart, faces comprises, le plus souvent traversé — une rangée de pixels qui
 *  coupe un mur vertical rencontre trait, blanc, trait, et le fait sur toute la longueur du mur. Les
 *  pièces donnent des écarts bien plus grands, les lettres des écarts sans suite.
 *
 *  Le double trait doit être ISOLÉ : du vide, au moins deux fois son écart, de part et d'autre. Une
 *  hachure (trait, blanc, trait, blanc, trait…) et les trois traits d'un vitrage répètent leur
 *  écart ; ce n'est pas l'épaisseur d'un mur, et l'échelle qu'on en tirerait serait fausse du
 *  simple au double. */
function outlinedWallScale(dark: Uint8Array, width: number, height: number, limit: number, box: { minX: number; maxX: number; minY: number; maxY: number }): WallScaleEstimate | null {
  const histogram = new Float64Array(limit + 1);
  const starts: number[] = [], ends: number[] = [];
  const scan = (length: number, at: (index: number) => number) => {
    // Les traits rencontrés le long de la rangée : [début, fin[.
    starts.length = 0; ends.length = 0;
    let open = -1;
    for (let index = 0; index <= length; index += 1) {
      const on = index < length && dark[at(index)] === 1;
      if (on && open === -1) open = index;
      if (!on && open !== -1) { starts.push(open); ends.push(index); open = -1; }
    }
    for (let run = 0; run + 1 < starts.length; run += 1) {
      const first = ends[run] - starts[run], second = ends[run + 1] - starts[run + 1];
      if (first > MAX_LINE_PX || second > MAX_LINE_PX) continue;
      const gap = starts[run + 1] - ends[run];
      const thickness = first + gap + second;
      if (gap < MIN_WALL_PX - 1 || thickness > limit) continue;
      const before = run === 0 ? Infinity : starts[run] - ends[run - 1];
      const after = run + 2 >= starts.length ? Infinity : starts[run + 2] - ends[run + 1];
      if (before < gap * 2 || after < gap * 2) continue;
      histogram[thickness] += 1;
    }
  };
  // En travers des murs VERTICAUX, rangée par rangée ; puis des murs HORIZONTAUX, colonne par colonne.
  for (let row = 0; row < height; row += 1) scan(width, (col) => row * width + col);
  for (let col = 0; col < width; col += 1) scan(height, (row) => row * width + col);
  let best = 0, bestMass = 0, total = 0;
  for (let thickness = MIN_WALL_PX; thickness <= limit; thickness += 1) {
    total += histogram[thickness];
    const mass = histogram[thickness] + (histogram[thickness - 1] ?? 0) * 0.5 + (histogram[thickness + 1] ?? 0) * 0.5;
    if (mass > bestMass) { bestMass = mass; best = thickness; }
  }
  if (best === 0 || histogram[best] < MIN_OUTLINED_RUN_PX || bestMass < total * 0.2) return null;
  const metresPerPixel = ASSUMED_WALL_THICKNESS_M / best;
  const extent = Math.max(box.maxX - box.minX, box.maxY - box.minY) * metresPerPixel;
  if (!(extent >= MIN_EXTENT_M && extent <= MAX_EXTENT_M)) return null;
  return { metresPerPixel, wallPixels: best };
}

/** L'ÉPAISSEUR DU TRAIT DE DESSIN, en pixels : celle des cotes, du mobilier, des battants — la plus
 *  répandue des épaisseurs fines d'un masque d'encre. Elle dit si une image est assez définie pour
 *  qu'à une échelle donnée un trait ne passe pas pour une cloison. `mask` : 1 = encre, tel que le
 *  lecteur de murs le voit (voir inkMask) — un trait anticrénelé y est plus large que son cœur noir. */
export function dominantStrokePixels(mask: Uint8Array, width: number, height: number, maxThickness: number): number | null {
  const size = width * height;
  if (size === 0 || mask.length < size) return null;
  const limit = Math.max(2, Math.round(maxThickness));
  const across = new Uint16Array(size);
  for (let row = 0; row < height; row += 1) {
    let start = -1;
    for (let col = 0; col <= width; col += 1) {
      const on = col < width && mask[row * width + col] === 1;
      if (on && start === -1) start = col;
      if (!on && start !== -1) { const run = Math.min(65535, col - start); for (let fill = start; fill < col; fill += 1) across[row * width + fill] = run; start = -1; }
    }
  }
  const lengths = new Float64Array(limit + 1);
  for (let col = 0; col < width; col += 1) {
    let start = -1;
    for (let row = 0; row <= height; row += 1) {
      const on = row < height && mask[row * width + col] === 1;
      if (on && start === -1) start = row;
      if (!on && start !== -1) {
        const run = row - start;
        // Chaque pixel pèse l'inverse de son épaisseur : on compte des LONGUEURS de trait.
        for (let fill = start; fill < row; fill += 1) { const thickness = Math.min(run, across[fill * width + col]); if (thickness <= limit) lengths[thickness] += 1 / thickness; }
        start = -1;
      }
    }
  }
  let pen = 0, most = 0;
  for (let thickness = 1; thickness <= limit; thickness += 1) if (lengths[thickness] > most) { most = lengths[thickness]; pen = thickness; }
  return pen > 0 && most >= 50 ? pen : null;
}

