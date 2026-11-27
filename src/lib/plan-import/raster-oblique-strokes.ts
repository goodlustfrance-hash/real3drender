// LES TRAITS FINS OBLIQUES D'UNE IMAGE DE PLAN.
//
// La vectorisation d'une image ne rend que des traits horizontaux et verticaux : c'est ce dont
// les murs ont besoin. Mais les marches d'un escalier tournant RAYONNENT — autant de traits fins
// obliques, que personne ne lisait. L'escalier manquait, et la lecture des masses prenait le
// faisceau serré de ses marches, près du noyau, pour une gerbe de petits murs.
//
// Ce module lit ces traits dans les pixels, sans modèle, en les SUIVANT rangée après rangée :
//
//   1. COUPES — chaque rangée de pixels coupe un trait en une courte suite de pixels d'encre. Une
//      coupe longue est un mur ou un trait couché dans le sens de la rangée : elle est ignorée ;
//   2. FILS — une coupe se prolonge par celle qui la chevauche à la rangée suivante. Le fil casse
//      dès que deux traits se rejoignent ou se séparent : deux marches voisines d'un éventail,
//      même très serrées, restent deux fils tant qu'un pixel blanc les sépare ;
//   3. TRAITS — un fil est découpé en tronçons droits ; un arc (battant de porte, limon courbe)
//      donne des tronçons trop courts pour être rendus ;
//   4. RACCORDS — deux tronçons bout à bout sur la même droite sont un seul trait. Une marche est
//      souvent dessinée par DEUX traits (nez et contremarche) qui se rejoignent en un seul : le
//      fil casse à leur jonction, et sans raccord la marche n'était lue que sur la moitié de sa
//      longueur — trop courte pour être une marche.
//
// Le suivi est fait deux fois : par rangées pour les traits plutôt debout, par colonnes pour les
// traits plutôt couchés. Les traits horizontaux et verticaux, lus ailleurs, ne sont pas rendus.
//
// Il rend des segments en pixels. Il ne décide pas de ce qu'ils sont : c'est la lecture des
// escaliers (cad-stairs.ts) qui reconnaît des marches à leur disposition.

export interface PixelStroke { ax: number; ay: number; bx: number; by: number }

/** En deçà de cet écart à l'horizontale ou à la verticale, le trait n'est pas « oblique ». */
const MIN_OBLIQUE_DEG = 6;
/** Écart toléré (en pixels) entre un fil et la droite d'un de ses tronçons. */
const STRAIGHT_TOLERANCE_PX = 1.5;
const MAX_STROKES = 6000;

interface Chain { start: number; centres: number[]; low: number; high: number; extended: boolean }

/** Suit les traits le long de l'axe `major` (rangées ou colonnes). `at(major, minor)` : l'encre.
 *  Rend, pour chaque fil, ses centres de coupe successifs. */
function follow(at: (major: number, minor: number) => boolean, majors: number, minors: number, maxCut: number): Array<{ start: number; centres: number[] }> {
  const done: Array<{ start: number; centres: number[] }> = [];
  let active: Chain[] = [];
  const cutsLow: number[] = [], cutsHigh: number[] = [];
  for (let major = 0; major <= majors; major += 1) {
    // Les coupes COURTES de cette rangée : [début, fin[.
    cutsLow.length = 0; cutsHigh.length = 0;
    if (major < majors) {
      let open = -1;
      for (let minor = 0; minor <= minors; minor += 1) {
        const on = minor < minors && at(major, minor);
        if (on && open === -1) open = minor;
        if (!on && open !== -1) { if (minor - open <= maxCut) { cutsLow.push(open); cutsHigh.push(minor); } open = -1; }
      }
    }
    // Qui prolonge qui : une coupe et un fil se suivent s'ils se chevauchent, à un pixel près.
    const before = new Int32Array(cutsLow.length).fill(-1), beforeCount = new Uint8Array(cutsLow.length);
    const afterCount = new Uint8Array(active.length);
    let from = 0;
    for (let chain = 0; chain < active.length; chain += 1) {
      while (from < cutsLow.length && cutsHigh[from] < active[chain].low) from += 1;
      for (let cut = from; cut < cutsLow.length && cutsLow[cut] <= active[chain].high; cut += 1) {
        if (afterCount[chain] < 255) afterCount[chain] += 1;
        if (beforeCount[cut] < 255) beforeCount[cut] += 1;
        before[cut] = chain;
      }
    }
    const next: Chain[] = [];
    for (let cut = 0; cut < cutsLow.length; cut += 1) {
      const centre = (cutsLow[cut] + cutsHigh[cut] - 1) / 2;
      const chain = beforeCount[cut] === 1 && afterCount[before[cut]] === 1 ? active[before[cut]] : null;
      if (chain) { chain.centres.push(centre); chain.low = cutsLow[cut]; chain.high = cutsHigh[cut]; chain.extended = true; next.push(chain); }
      else next.push({ start: major, centres: [centre], low: cutsLow[cut], high: cutsHigh[cut], extended: false });
    }
    for (const chain of active) { if (!chain.extended) done.push({ start: chain.start, centres: chain.centres }); chain.extended = false; }
    // `next` est dans l'ordre des coupes, donc trié : la recherche de la rangée suivante en dépend.
    active = next;
    for (const chain of active) chain.extended = false;
  }
  return done;
}

/** Découpe un fil en tronçons droits (Ramer-Douglas-Peucker) : indices de début et de fin. */
function straightPieces(xs: number[], ys: number[]): Array<[number, number]> {
  const pieces: Array<[number, number]> = [];
  const stack: Array<[number, number]> = [[0, xs.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    if (last - first < 2) { if (last > first) pieces.push([first, last]); continue; }
    const dx = xs[last] - xs[first], dy = ys[last] - ys[first], length = Math.hypot(dx, dy) || 1;
    let worst = 0, at = -1;
    for (let index = first + 1; index < last; index += 1) {
      const off = Math.abs((xs[index] - xs[first]) * dy - (ys[index] - ys[first]) * dx) / length;
      if (off > worst) { worst = off; at = index; }
    }
    if (worst > STRAIGHT_TOLERANCE_PX && at !== -1) { stack.push([first, at], [at, last]); } else pieces.push([first, last]);
  }
  return pieces;
}

/** Écart d'angle toléré entre deux tronçons d'un même trait. */
const JOIN_ANGLE_DEG = 6;

/** Raccorde les tronçons d'un même trait : le plus long d'abord, auquel se joignent ceux qui le
 *  prolongent ou le doublent — même direction, dans son couloir (à moins de `lateral` de sa
 *  droite), bout à bout ou côte à côte. Le trait rendu est la droite AJUSTÉE sur tous ses tronçons :
 *  quand une marche est faite de deux traits qui s'écartent en coin, c'est leur axe, pas l'un
 *  des deux bords. */
function joinPieces(pieces: PixelStroke[], reach: number, lateral: number): PixelStroke[] {
  const lengthOf = (stroke: PixelStroke) => Math.hypot(stroke.bx - stroke.ax, stroke.by - stroke.ay);
  const order = [...pieces].sort((first, second) => lengthOf(second) - lengthOf(first));
  const used = new Uint8Array(order.length);
  const joined: PixelStroke[] = [];
  const sine = Math.sin((JOIN_ANGLE_DEG * Math.PI) / 180);
  for (let index = 0; index < order.length; index += 1) {
    if (used[index]) continue;
    used[index] = 1;
    const members = [order[index]];
    let stroke = { ...order[index] };
    for (let grown = true; grown;) {
      grown = false;
      const length = lengthOf(stroke), ux = (stroke.bx - stroke.ax) / length, uy = (stroke.by - stroke.ay) / length;
      for (let other = 0; other < order.length; other += 1) {
        if (used[other]) continue;
        const piece = order[other];
        if (Math.abs(ux * (piece.by - piece.ay) - uy * (piece.bx - piece.ax)) / (lengthOf(piece) || 1) > sine) continue;
        const ends = [[piece.ax, piece.ay], [piece.bx, piece.by]].map(([x, y]) => ({ along: (x - stroke.ax) * ux + (y - stroke.ay) * uy, across: Math.abs(-(x - stroke.ax) * uy + (y - stroke.ay) * ux) }));
        if (ends[0].across > lateral || ends[1].across > lateral) continue;
        if (Math.max(ends[0].along, ends[1].along) < -reach || Math.min(ends[0].along, ends[1].along) > length + reach) continue;
        used[other] = 1; members.push(piece); grown = true;
      }
      if (!grown) break;
      // La droite ajustée sur tous les tronçons, chacun pesant sa longueur.
      let weight = 0, mx = 0, my = 0;
      for (const member of members) { const w = lengthOf(member); weight += 2 * w; mx += w * (member.ax + member.bx); my += w * (member.ay + member.by); }
      mx /= weight; my /= weight;
      let cxx = 0, cyy = 0, cxy = 0;
      for (const member of members) for (const [x, y] of [[member.ax, member.ay], [member.bx, member.by]]) { const w = lengthOf(member); cxx += w * (x - mx) ** 2; cyy += w * (y - my) ** 2; cxy += w * (x - mx) * (y - my); }
      const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy), ax = Math.cos(theta), ay = Math.sin(theta);
      let low = Infinity, high = -Infinity;
      for (const member of members) for (const [x, y] of [[member.ax, member.ay], [member.bx, member.by]]) { const along = (x - mx) * ax + (y - my) * ay; if (along < low) low = along; if (along > high) high = along; }
      stroke = { ax: mx + ax * low, ay: my + ay * low, bx: mx + ax * high, by: my + ay * high };
    }
    joined.push(stroke);
  }
  return joined;
}

/** `ink` : masque d'encre (1 = encre). `maxThickness` : épaisseur maximale d'un trait, en pixels ;
 *  `minLength` : longueur minimale d'un trait rendu, en pixels. */
export function obliqueStrokes(ink: Uint8Array, width: number, height: number, options: { maxThickness: number; minLength: number }): PixelStroke[] {
  if (width * height === 0 || ink.length < width * height) return [];
  const strokes: PixelStroke[] = [];
  // Un trait incliné à 45° est coupé sur 1,4 fois son épaisseur ; au-delà de 2,2 fois, il est
  // plus couché que debout et c'est l'autre suivi qui le lit.
  const maxCut = Math.max(3, Math.round(options.maxThickness * 2.2));
  // Les tronçons sont gardés dès le quart de la longueur demandée : c'est raccordés qu'ils la font.
  const minPiece = Math.max(6, options.minLength / 4);
  const collect = (chains: Array<{ start: number; centres: number[] }>, upright: boolean) => {
    for (const chain of chains) {
      if (chain.centres.length < minPiece * 0.6 || strokes.length >= MAX_STROKES) continue;
      const along = chain.centres.map((_, index) => chain.start + index);
      const xs = upright ? chain.centres : along, ys = upright ? along : chain.centres;
      for (const [first, last] of straightPieces(xs, ys)) {
        const dx = xs[last] - xs[first], dy = ys[last] - ys[first];
        if (Math.hypot(dx, dy) < minPiece) continue;
        // Chaque suivi ne rend que les traits qui lui reviennent : debout pour l'un, couchés pour l'autre.
        if (upright ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) >= Math.abs(dx)) continue;
        const degrees = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
        if (Math.min(degrees, 90 - degrees) < MIN_OBLIQUE_DEG) continue;
        strokes.push({ ax: xs[first], ay: ys[first], bx: xs[last], by: ys[last] });
      }
    }
  };
  collect(follow((row, col) => ink[row * width + col] === 1, height, width, maxCut), true);
  collect(follow((col, row) => ink[row * width + col] === 1, width, height, maxCut), false);
  return joinPieces(strokes, options.maxThickness * 2.5, options.maxThickness)
    .filter((stroke) => Math.hypot(stroke.bx - stroke.ax, stroke.by - stroke.ay) >= options.minLength);
}
