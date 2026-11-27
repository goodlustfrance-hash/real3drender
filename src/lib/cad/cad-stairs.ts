// LES ESCALIERS D'UN DESSIN CAD.
//
// Le lecteur d'escaliers des plans PDF (plan-import/pdf-vector-stairs.ts) exige le MOT « Escalier »
// écrit à côté de l'ouvrage : sur une page d'exécution de 27 000 traits, c'est ce qui distingue des
// marches d'un calepinage. Un export DWG, lui, ne l'écrit presque jamais — et l'escalier manquait
// alors à toute la maquette, alors qu'il est dessiné marche par marche.
//
// Sur un dessin CAD, le calque fait une partie de ce tri : les murs et les menuiseries sont nommés
// et écartés d'ici. Reste à ne retenir qu'une géométrie qui ne peut guère être autre chose :
//
//   - VOLÉE DROITE : une nappe d'au moins six nez de marche parallèles, à giron constant de
//     22 à 40 cm, sur une largeur d'emmarchement de 60 cm à 2,50 m — lue par le MÊME moteur que les
//     plans PDF, auquel on désigne la nappe comme le ferait le mot écrit ;
//   - ESCALIER TOURNANT : au moins huit traits de même longueur qui convergent vers un même centre,
//     à pas angulaire régulier — des marches en éventail entre deux rayons.
//
// Ce module ne lit ni la hauteur de marche (un plan ne la porte pas : elle est déduite de la hauteur
// d'étage par architecture/stairs.ts) ni le sens de montée d'un escalier tournant, qu'aucun trait ne
// dit : il est annoncé « à confirmer ».
import type { Coordinate, Stair } from "../../types";
import { extractStairs, ladders, MAX_STAIR_WIDTH_M, MIN_STAIR_WIDTH_M, type Ladder, type StairSegment } from "../plan-import/pdf-vector-stairs.ts";

/** Nez de marche qu'il faut au moins compter, faute du mot écrit : un calepinage de quelques traits
 *  ou un meuble à lattes n'en aligne pas autant à giron d'escalier. */
const MIN_CAD_NOSINGS = 6;
/** Part des intervalles entre deux nez de marche où un autre trait peut tomber (trait d'axe). */
const MAX_BETWEEN_SHARE = 0.5;
/** Marches en éventail qu'il faut au moins compter pour un escalier tournant. */
/** Largeur à partir de laquelle une nappe peut porter deux volées côte à côte. */
const MIN_DOUBLE_FLIGHT_WIDTH_M = 1.4;
const MIN_FAN_TREADS = 8;
const MIN_FAN_STEP = (4 * Math.PI) / 180;
const MAX_FAN_STEP = (30 * Math.PI) / 180;
/** Giron d'une marche tournante, mesuré sur la ligne de foulée (au milieu de l'emmarchement). */
const MIN_FAN_GOING_M = 0.12;
const MAX_FAN_GOING_M = 0.6;
const CENTRE_BIN_M = 0.1;
const round = (value: number) => Math.round(value * 1000) / 1000;

type ProjectStair = Stair;
type StairEntry = ProjectStair;

function straightStairs(segments: StairSegment[], levelId: string): ProjectStair[] {
  const candidates: Ladder[] = [...ladders(segments, "h"), ...ladders(segments, "v")]
    .filter((ladder) => ladder.lines.length >= MIN_CAD_NOSINGS && ladder.hi - ladder.lo >= MIN_STAIR_WIDTH_M && ladder.hi - ladder.lo <= MAX_STAIR_WIDTH_M)
    // UN SOL À LAMES N'EST PAS UN ESCALIER. Un parquet dessine ses lames tous les 10 à 15 cm : une
    // sur deux fait un « giron » parfait de 28 cm, et un bout de séjour devenait un escalier de cinq
    // marches. Une vraie volée n'a rien ENTRE deux nez de marche, sinon un trait d'axe de loin en
    // loin ; un trait dans plus de la moitié des intervalles est un motif de sol.
    .filter((ladder) => (ladder.between ?? 0) <= (ladder.lines.length - 1) * MAX_BETWEEN_SHARE)
    .sort((first, second) => second.lines.length - first.lines.length);
  const stairs: ProjectStair[] = [];
  const overlaps = (a: { minX: number; minY: number; maxX: number; maxY: number }, b: { minX: number; minY: number; maxX: number; maxY: number }) => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
  const taken: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
  for (const ladder of candidates) {
    const first = ladder.lines[0], last = ladder.lines[ladder.lines.length - 1];
    const box = ladder.axis === "h"
      ? { minX: ladder.lo, maxX: ladder.hi, minY: Math.min(first, last), maxY: Math.max(first, last) }
      : { minX: Math.min(first, last), maxX: Math.max(first, last), minY: ladder.lo, maxY: ladder.hi };
    if (taken.some((other) => overlaps(box, other))) continue;
    // Le mot que le dessin n'écrit pas : la nappe est désignée par son centre, et seuls les traits
    // de son voisinage sont lus — une autre volée qui la touche (palier, quart tournant) en fait
    // partie, le reste du plan non.
    const centre = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    const reach = MAX_STAIR_WIDTH_M + 1;
    const local = segments.filter((segment) => Math.min(segment.ax, segment.bx) >= box.minX - reach && Math.max(segment.ax, segment.bx) <= box.maxX + reach
      && Math.min(segment.ay, segment.by) >= box.minY - reach && Math.max(segment.ay, segment.by) <= box.maxY + reach);
    const [stair] = extractStairs(local, [{ text: "Escalier", x: centre.x, y: centre.y }], levelId);
    if (!stair || stair.treads.length < MIN_CAD_NOSINGS - 1) continue;
    // La même volée retrouvée depuis une autre nappe (ses deux sens de lecture) n'est pas un second escalier.
    if (taken.some((other) => overlaps(stair.bounds, other))) continue;
    taken.push(stair.bounds);
    const exact = stair.warnings.length === 0 && stair.nosings === stair.treads.length + 1;
    // DEUX VOLÉES CÔTE À CÔTE (escalier à retour). Leurs nez de marche sont alignés : la nappe les
    // prend pour UNE volée deux fois trop large, moitié moins haute — six marches pour franchir un
    // étage, soit 39 cm de contremarche (mesuré). Le trait du JOUR central, ou du limon commun, les
    // sépare : parallèle au sens de montée, au milieu de l'emmarchement, sur presque toute la volée.
    const well = stair.flights.length <= 1 ? wellOf(ladder, box, local) : null;
    if (well !== null && stair.treads.every((tread) => tread.kind === "straight" && tread.polygon.length === 4)) {
      const count = stair.treads.length;
      const half = (polygon: Coordinate[], side: "low" | "high"): Coordinate[] => {
        const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const [x0, x1, y0, y1] = ladder.axis === "h"
          ? (side === "low" ? [minX, well, minY, maxY] : [well, maxX, minY, maxY])
          : (side === "low" ? [minX, maxX, minY, well] : [minX, maxX, well, maxY]);
        return [{ x: round(x0), y: round(y0), space: "plan" }, { x: round(x1), y: round(y0), space: "plan" }, { x: round(x1), y: round(y1), space: "plan" }, { x: round(x0), y: round(y1), space: "plan" }];
      };
      // La première volée monte dans l'ordre lu ; la seconde revient. Entre les deux, le palier
      // occupe une contremarche : les indices portent l'altitude de chaque marche.
      const up = stair.treads.map((tread, index) => ({ index: index + 1, kind: "straight" as const, polygon: half(tread.polygon, "low"), treadElevationZ: 0 }));
      const back = [...stair.treads].reverse().map((tread, index) => ({ index: count + 2 + index, kind: "straight" as const, polygon: half(tread.polygon, "high"), treadElevationZ: 0 }));
      const flightWidth = round(Math.min(well - (ladder.axis === "h" ? box.minX : box.minY), (ladder.axis === "h" ? box.maxX : box.maxY) - well));
      stairs.push({
        id: `cad-${stair.id}-${stairs.length}`, levelId, name: "Escalier à deux volées", position: { ...stair.centre, space: "plan" },
        dimensions: { width: round(stair.bounds.maxX - stair.bounds.minX), height: round(stair.bounds.maxY - stair.bounds.minY) },
        footprint: stair.footprint, width: flightWidth, widthStatus: "measured", tread: stair.tread, treadStatus: "measured",
        flights: [], landings: [], steps: [...up, ...back], stepCount: count * 2, riserCount: count * 2 + 2, ascent: stair.ascent,
        incomplete: true,
        warnings: [...stair.warnings, `Escalier à deux volées de ${count} marches reconnu à ses nez de marche et à son jour central : le palier n'est pas dessiné, et le dessin ne dit ni la volée de départ ni le sens de montée — à confirmer.`],
        confidence: 0.6, provenance: { source: "imported", provider: "cad-stairs" },
      } as unknown as ProjectStair);
      continue;
    }
    stairs.push({
      id: `cad-${stair.id}-${stairs.length}`, levelId, name: "Escalier", position: { ...stair.centre, space: "plan" },
      dimensions: { width: round(stair.bounds.maxX - stair.bounds.minX), height: round(stair.bounds.maxY - stair.bounds.minY) },
      footprint: stair.footprint, width: stair.width, widthStatus: "measured", tread: stair.tread, treadStatus: "measured",
      flights: stair.flights, landings: stair.landings,
      steps: stair.treads.map((tread, index) => ({ index: index + 1, kind: tread.kind, polygon: tread.polygon, treadElevationZ: 0 })),
      stepCount: stair.treads.length, riserCount: stair.nosings, ascent: stair.ascent,
      incomplete: true,
      warnings: [...stair.warnings, "Escalier reconnu à ses nez de marche, sans mention écrite sur le dessin : ouvrage et sens de montée à confirmer.", ...(exact ? [] : [`Nombre exact de marches à confirmer : ${stair.treads.length} marche(s) pour ${stair.nosings} nez de marche comptés.`])],
      confidence: 0.6, provenance: { source: "imported", provider: "cad-stairs" },
    } as unknown as ProjectStair);
  }
  return stairs;
}

/** Le JOUR d'un escalier à deux volées : un trait parallèle au sens de montée, dans le tiers central
 *  de l'emmarchement, sur au moins 60 % de la longueur de la volée. Rend sa position sur l'axe de la
 *  largeur, ou `null`. */
function wellOf(ladder: Ladder, box: { minX: number; minY: number; maxX: number; maxY: number }, segments: StairSegment[]): number | null {
  const horizontal = ladder.axis === "h";
  const lo = horizontal ? box.minX : box.minY, hi = horizontal ? box.maxX : box.maxY;
  const from = horizontal ? box.minY : box.minX, to = horizontal ? box.maxY : box.maxX;
  // Deux volées d'au moins 70 cm chacune.
  if (hi - lo < MIN_DOUBLE_FLIGHT_WIDTH_M || to - from <= 0) return null;
  const candidates: number[] = [];
  for (const segment of segments) {
    const across = horizontal ? [segment.ax, segment.bx] : [segment.ay, segment.by];
    const along = horizontal ? [segment.ay, segment.by] : [segment.ax, segment.bx];
    if (Math.abs(across[0] - across[1]) > 0.01) continue;
    const position = (across[0] + across[1]) / 2;
    if (position < lo + (hi - lo) * 0.3 || position > hi - (hi - lo) * 0.3) continue;
    const covered = Math.min(Math.max(...along), to) - Math.max(Math.min(...along), from);
    if (covered >= (to - from) * 0.6) candidates.push(position);
  }
  if (candidates.length === 0) return null;
  candidates.sort((first, second) => first - second);
  return candidates[Math.floor(candidates.length / 2)];
}

interface Radial { angle: number; inner: number; outer: number }

function fanStairs(segments: StairSegment[], levelId: string, excluded: Array<{ minX: number; minY: number; maxX: number; maxY: number }>): StairEntry[] {
  const inExcluded = (x: number, y: number) => excluded.some((box) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY);
  const treads = segments.map((segment) => ({ ...segment, length: Math.hypot(segment.bx - segment.ax, segment.by - segment.ay) }))
    .filter((segment) => segment.length >= MIN_STAIR_WIDTH_M && segment.length <= MAX_STAIR_WIDTH_M && !inExcluded((segment.ax + segment.bx) / 2, (segment.ay + segment.by) / 2));
  if (treads.length < MIN_FAN_TREADS) return [];
  // Les centres possibles : là où les droites de deux traits VOISINS et non parallèles se coupent,
  // du côté où ils convergent. Chaque paire vote ; un éventail fait voter des dizaines de paires
  // pour le même point.
  const votes = new Map<string, { x: number; y: number; count: number }>();
  const reach = MAX_STAIR_WIDTH_M * 2;
  for (let i = 0; i < treads.length; i += 1) {
    const a = treads[i];
    for (let j = i + 1; j < treads.length; j += 1) {
      const b = treads[j];
      if (Math.abs((a.ax + a.bx) / 2 - (b.ax + b.bx) / 2) > reach || Math.abs((a.ay + a.by) / 2 - (b.ay + b.by) / 2) > reach) continue;
      const adx = a.bx - a.ax, ady = a.by - a.ay, bdx = b.bx - b.ax, bdy = b.by - b.ay;
      const cross = adx * bdy - ady * bdx;
      const sine = Math.abs(cross) / (a.length * b.length);
      if (sine < Math.sin(MIN_FAN_STEP) || sine > Math.sin(MAX_FAN_STEP * 2)) continue;
      const t = ((b.ax - a.ax) * bdy - (b.ay - a.ay) * bdx) / cross;
      const u = ((b.ax - a.ax) * ady - (b.ay - a.ay) * adx) / cross;
      // Le point de concours est HORS des deux traits : des marches rayonnent, elles ne se croisent pas.
      if ((t > -0.02 && t < 1.02) || (u > -0.02 && u < 1.02)) continue;
      const x = a.ax + adx * t, y = a.ay + ady * t;
      if (Math.hypot(x - (a.ax + a.bx) / 2, y - (a.ay + a.by) / 2) > reach * 1.5) continue;
      const key = `${Math.round(x / CENTRE_BIN_M)}:${Math.round(y / CENTRE_BIN_M)}`;
      const vote = votes.get(key);
      if (vote) { vote.x += x; vote.y += y; vote.count += 1; } else votes.set(key, { x, y, count: 1 });
    }
  }
  const centres = [...votes.values()].filter((vote) => vote.count >= MIN_FAN_TREADS).sort((first, second) => second.count - first.count);
  const stairs: StairEntry[] = [];
  const used: Coordinate[] = [];
  for (const vote of centres) {
    let centre = { x: vote.x / vote.count, y: vote.y / vote.count };
    if (used.some((other) => Math.hypot(other.x - centre.x, other.y - centre.y) < 1)) continue;
    // LE CENTRE EST AJUSTÉ SUR LES MARCHES. Le vote le donne à une case près (10 cm) ; or dix
    // centimètres d'erreur font varier d'autant le rayon lu d'une marche à l'autre, et un éventail
    // régulier paraissait ne plus l'être. Le point le plus proche de TOUTES les droites des marches
    // (moindres carrés) est son vrai centre.
    for (let pass = 0; pass < 3; pass += 1) {
      let sxx = 0, sxy = 0, syy = 0, bx = 0, by = 0, count = 0;
      for (const tread of treads) {
        const nx = -(tread.by - tread.ay) / tread.length, ny = (tread.bx - tread.ax) / tread.length;
        const off = (centre.x - tread.ax) * nx + (centre.y - tread.ay) * ny;
        const reachTo = Math.min(Math.hypot(tread.ax - centre.x, tread.ay - centre.y), Math.hypot(tread.bx - centre.x, tread.by - centre.y));
        if (Math.abs(off) > CENTRE_BIN_M * 1.5 || reachTo > reach) continue;
        const along = tread.ax * nx + tread.ay * ny;
        sxx += nx * nx; sxy += nx * ny; syy += ny * ny; bx += nx * along; by += ny * along; count += 1;
      }
      const determinant = sxx * syy - sxy * sxy;
      if (count < MIN_FAN_TREADS || Math.abs(determinant) < 1e-6) break;
      const refined = { x: (bx * syy - by * sxy) / determinant, y: (by * sxx - bx * sxy) / determinant };
      if (Math.hypot(refined.x - centre.x, refined.y - centre.y) > CENTRE_BIN_M * 3) break;
      centre = refined;
    }
    // Les marches de CET éventail : les traits dont la droite passe par le centre, qui s'en éloignent.
    const radials: Radial[] = [];
    for (const tread of treads) {
      const dx = tread.bx - tread.ax, dy = tread.by - tread.ay;
      const off = Math.abs((centre.x - tread.ax) * dy - (centre.y - tread.ay) * dx) / tread.length;
      if (off > 0.06) continue;
      const da = Math.hypot(tread.ax - centre.x, tread.ay - centre.y), db = Math.hypot(tread.bx - centre.x, tread.by - centre.y);
      const inner = Math.min(da, db), outer = Math.max(da, db);
      // Le centre n'est pas ENTRE les deux extrémités : c'est un rayon, pas un diamètre.
      if (Math.abs(outer - inner - tread.length) > 0.03 || inner < 0.05) continue;
      const far = da > db ? { x: tread.ax, y: tread.ay } : { x: tread.bx, y: tread.by };
      radials.push({ angle: Math.atan2(far.y - centre.y, far.x - centre.x), inner, outer });
    }
    if (radials.length < MIN_FAN_TREADS + 1) continue;
    // Mêmes rayons pour toutes les marches (médianes), à dix centimètres près — ou à un dixième du
    // rayon pour un grand escalier : ses limons ne sont pas toujours tracés du centre exact où
    // convergent ses marches (mesuré : 20 cm de dérive sur un escalier de 2 m de rayon).
    const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
    const inner = median(radials.map((radial) => radial.inner)), outer = median(radials.map((radial) => radial.outer));
    const tolerance = Math.max(0.1, outer * 0.1);
    const regular = radials.filter((radial) => Math.abs(radial.inner - inner) <= tolerance && Math.abs(radial.outer - outer) <= tolerance).sort((first, second) => first.angle - second.angle);
    // Doublons (le même rayon tracé deux fois) retirés.
    const drawnAngles = regular.map((radial) => radial.angle).filter((angle, index, all) => index === 0 || angle - all[index - 1] > MIN_FAN_STEP / 2);
    if (drawnAngles.length < MIN_FAN_TREADS + 1) continue;
    const drawnGaps = drawnAngles.map((angle, index) => (index + 1 < drawnAngles.length ? drawnAngles[index + 1] - angle : drawnAngles[0] + Math.PI * 2 - angle));
    const step = median(drawnGaps.filter((gap) => gap <= MAX_FAN_STEP));
    if (!(step >= MIN_FAN_STEP && step <= MAX_FAN_STEP)) continue;
    // UNE MARCHE MASQUÉE. Une flèche de montée, un texte, la main courante recouvrent parfois un
    // trait de marche, et l'éventail se coupait en deux moitiés dont une seule était rendue. Un
    // écart d'exactement DEUX pas entre deux marches dessinées est une marche manquante : elle est
    // restituée à mi-chemin. Deux manquantes de suite ne le sont pas.
    const angles: number[] = [];
    drawnAngles.forEach((angle, index) => {
      angles.push(angle);
      if (index + 1 < drawnAngles.length && Math.abs(drawnGaps[index] - step * 2) <= step * 0.3) angles.push(angle + drawnGaps[index] / 2);
    });
    // La plus longue suite de rayons à pas régulier, en tenant compte du passage par ±π.
    const gaps = angles.map((angle, index) => (index + 1 < angles.length ? angles[index + 1] - angle : angles[0] + Math.PI * 2 - angle));
    const fits = (gap: number) => Math.abs(gap - step) <= step * 0.4;
    let best: number[] = [];
    const count = angles.length;
    if (gaps.every(fits)) best = angles.map((_, index) => index);
    else for (let start = 0; start < count; start += 1) {
      // Une suite commence là où l'écart PRÉCÉDENT n'est pas un pas de marche.
      if (fits(gaps[(start - 1 + count) % count])) continue;
      const run = [start];
      for (let offset = 0; offset < count - 1 && fits(gaps[(start + offset) % count]); offset += 1) run.push((start + offset + 1) % count);
      if (run.length > best.length) best = run;
    }
    if (best.length < MIN_FAN_TREADS + 1) continue;
    const going = step * ((inner + outer) / 2);
    if (going < MIN_FAN_GOING_M || going > MAX_FAN_GOING_M) continue;
    const at = (radius: number, angle: number): Coordinate => ({ x: round(centre.x + radius * Math.cos(angle)), y: round(centre.y + radius * Math.sin(angle)), space: "plan" });
    const sequence = best.map((index, order) => angles[index] + (order > 0 && angles[index] < angles[best[0]] ? Math.PI * 2 : 0));
    const steps = sequence.slice(0, -1).map((angle, index) => ({ index: index + 1, kind: "winder" as const, polygon: [at(inner, angle), at(outer, angle), at(outer, sequence[index + 1]), at(inner, sequence[index + 1])], treadElevationZ: 0 }));
    const footprint = [...sequence.map((angle) => at(outer, angle)), ...[...sequence].reverse().map((angle) => at(inner, angle))];
    const xs = footprint.map((point) => point.x), ys = footprint.map((point) => point.y);
    const middle = (index: number) => at((inner + outer) / 2, (sequence[index] + sequence[index + 1]) / 2);
    used.push(centre);
    stairs.push({
      id: `cad-stair-fan-${levelId}-${stairs.length}`, levelId, name: "Escalier tournant",
      position: at((inner + outer) / 2, (sequence[0] + sequence[sequence.length - 1]) / 2),
      dimensions: { width: round(Math.max(...xs) - Math.min(...xs)), height: round(Math.max(...ys) - Math.min(...ys)) },
      footprint, width: round(outer - inner), widthStatus: "measured", tread: round(going), treadStatus: "measured",
      flights: [], landings: [], steps, stepCount: steps.length, riserCount: steps.length + 1,
      ascent: { from: middle(0), to: middle(steps.length - 1) },
      incomplete: true,
      warnings: [`Escalier tournant reconnu à ses ${steps.length} marches en éventail (giron ${Math.round(going * 100)} cm sur la ligne de foulée) : le dessin ne dit pas le sens de montée, à confirmer.`],
      confidence: 0.6, provenance: { source: "imported", provider: "cad-stairs" },
    } as unknown as StairEntry);
  }
  return stairs;
}

/** Les escaliers dessinés sur un niveau CAD. `segments` : les traits hors calques de murs et de
 *  menuiseries, en MÈTRES dans le repère du plan. */
export function cadStairs(segments: StairSegment[], levelId: string): ProjectStair[] {
  const straight = straightStairs(segments, levelId);
  const boxes = straight.flatMap((stair) => {
    const points = stair.footprint ?? [];
    if (points.length === 0) return [];
    const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
    return [{ minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }];
  });
  return [...straight, ...fanStairs(segments, levelId, boxes)];
}
