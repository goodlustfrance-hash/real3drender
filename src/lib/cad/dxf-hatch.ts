// Lecture des HACHURES (HATCH) d'un DXF, que `dxf-parser` ne rend pas.
//
// Sur un plan d'architecte, le mur COUPÉ est souvent un APLAT : un contour fermé rempli de noir (le
// « poché »). Un export ArchiCAD ne dessine même parfois ses murs que comme cela — quelques traits
// de contour, et l'aplat. Ignorer les hachures, c'était ignorer les murs eux-mêmes (mesuré : 583
// hachures non lues dans un plan de restaurant, dont 158 aplats pleins sur le calque des murs
// porteurs ; la maquette n'avait que les murs redessinés en traits).
//
// Ce module ne fait que LIRE : il rend, pour chaque hachure, son calque, son motif et ses contours
// en points, dans le repère où elle est écrite (le dessin, ou la définition de son bloc). Il ne
// décide pas de ce qu'est un mur — c'est cad-walls.ts, d'après le calque et la géométrie.
import type { CADPoint } from "./canonical-cad.ts";

export interface DxfHatch {
  layer: string;
  /** Nom du motif (« SOLID », « ANSI31 »…). */
  pattern: string;
  /** Aplat plein (code 70 = 1) : seule forme lue comme matière ; un motif hachuré est un rendu. */
  solid: boolean;
  /** Contours fermés, sans répétition du premier point. */
  loops: CADPoint[][];
  paperSpace: boolean;
}

export interface DxfHatches {
  /** Hachures posées directement dans le dessin. */
  entities: DxfHatch[];
  /** Hachures des définitions de blocs, par nom de bloc : elles suivent chaque insertion. */
  blocks: Map<string, DxfHatch[]>;
}

type Pair = [number, string];

const ARC_STEP = Math.PI / 12;

function arcPoints(centre: CADPoint, radius: number, start: number, end: number, counterClockwise: boolean): CADPoint[] {
  let sweep = counterClockwise ? end - start : start - end;
  while (sweep <= 0) sweep += Math.PI * 2;
  const steps = Math.max(2, Math.ceil(sweep / ARC_STEP));
  const points: CADPoint[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const angle = counterClockwise ? start + (sweep * index) / steps : start - (sweep * index) / steps;
    points.push({ x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) });
  }
  return points;
}

/** Un sommet de polyligne à ARRONDI (bulge) : l'arc est développé, comme pour une polyligne. */
function bulgePoints(from: CADPoint, to: CADPoint, bulge: number): CADPoint[] {
  const chord = Math.hypot(to.x - from.x, to.y - from.y);
  if (!bulge || chord === 0) return [];
  const theta = 4 * Math.atan(bulge);
  const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const normal = { x: -(to.y - from.y) / chord, y: (to.x - from.x) / chord };
  const distance = Math.sqrt(Math.max(0, radius * radius - (chord / 2) ** 2)) * Math.sign(bulge) * (Math.abs(theta) > Math.PI ? -1 : 1);
  const centre = { x: mid.x + normal.x * distance, y: mid.y + normal.y * distance };
  const start = Math.atan2(from.y - centre.y, from.x - centre.x);
  const steps = Math.max(2, Math.ceil(Math.abs(theta) / ARC_STEP));
  const points: CADPoint[] = [];
  for (let step = 1; step < steps; step += 1) {
    const angle = start + (theta * step) / steps;
    points.push({ x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) });
  }
  return points;
}

/** Les contours d'UNE hachure, lus dans ses paires. Un contour dont un bord n'est pas lisible
 *  (ellipse, spline) est abandonné en entier : jamais un contour approximé de travers. */
function readLoops(pairs: Pair[]): CADPoint[][] {
  const loops: CADPoint[][] = [];
  let index = pairs.findIndex(([code]) => code === 91);
  if (index === -1) return loops;
  const count = Number(pairs[index][1]);
  index += 1;
  const number = (at: number) => Number(pairs[at]?.[1]);
  for (let loop = 0; loop < count && index < pairs.length; loop += 1) {
    while (index < pairs.length && pairs[index][0] !== 92) index += 1;
    if (index >= pairs.length) break;
    const flags = number(index);
    index += 1;
    const points: CADPoint[] = [];
    let readable = true;
    if (flags & 2) {
      // Contour POLYLIGNE : 72 (arrondis ?), 73 (fermé), 93 (nombre de sommets), puis 10/20 (/42).
      let hasBulge = false, vertices = 0;
      while (index < pairs.length && pairs[index][0] !== 10) {
        if (pairs[index][0] === 72) hasBulge = number(index) === 1;
        if (pairs[index][0] === 93) vertices = number(index);
        index += 1;
      }
      const raw: Array<{ point: CADPoint; bulge: number }> = [];
      for (let vertex = 0; vertex < vertices && index + 1 < pairs.length; vertex += 1) {
        if (pairs[index][0] !== 10 || pairs[index + 1][0] !== 20) { readable = false; break; }
        const point = { x: number(index), y: number(index + 1) };
        index += 2;
        let bulge = 0;
        if (hasBulge && pairs[index]?.[0] === 42) { bulge = number(index); index += 1; }
        raw.push({ point, bulge });
      }
      raw.forEach((entry, at) => {
        points.push(entry.point);
        points.push(...bulgePoints(entry.point, raw[(at + 1) % raw.length].point, entry.bulge));
      });
    } else {
      // Contour par BORDS : 93 (nombre de bords), puis pour chacun 72 (type) et sa géométrie.
      while (index < pairs.length && pairs[index][0] !== 93) index += 1;
      const edges = number(index);
      index += 1;
      for (let edge = 0; edge < edges && index < pairs.length; edge += 1) {
        if (pairs[index][0] !== 72) { readable = false; break; }
        const type = number(index);
        index += 1;
        if (type === 1) {
          const from = { x: number(index), y: number(index + 1) }, to = { x: number(index + 2), y: number(index + 3) };
          index += 4;
          if (points.length === 0) points.push(from);
          points.push(to);
        } else if (type === 2) {
          const centre = { x: number(index), y: number(index + 1) }, radius = number(index + 2);
          const start = (number(index + 3) * Math.PI) / 180, end = (number(index + 4) * Math.PI) / 180;
          const counterClockwise = number(index + 5) === 1;
          index += 6;
          points.push(...arcPoints(centre, radius, start, end, counterClockwise));
        } else { readable = false; break; }
      }
    }
    // Le dernier point d'un contour par bords revient sur le premier : il n'est pas répété.
    if (points.length > 1 && Math.hypot(points[0].x - points[points.length - 1].x, points[0].y - points[points.length - 1].y) < 1e-9) points.pop();
    if (readable && points.length >= 3 && points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) loops.push(points);
    if (!readable) {
      // On saute jusqu'au contour suivant plutôt que de lire ses paires comme celles d'un autre.
      while (index < pairs.length && pairs[index][0] !== 92 && pairs[index][0] !== 75) index += 1;
    }
  }
  return loops;
}

/** Toutes les hachures d'un texte DXF (déjà réaligné, voir dxf-repair.ts). */
export function readDxfHatches(text: string): DxfHatches {
  const result: DxfHatches = { entities: [], blocks: new Map() };
  if (!text.includes("HATCH")) return result;
  const lines = text.split("\n");
  let section = "";
  let block: string | null = null;
  let awaitingBlockName = false;
  let current: Pair[] | null = null;
  const flush = () => {
    if (!current) return;
    const pairs = current;
    current = null;
    const value = (code: number) => pairs.find(([entry]) => entry === code)?.[1];
    const loops = readLoops(pairs);
    if (loops.length === 0) return;
    const hatch: DxfHatch = { layer: value(8) ?? "0", pattern: value(2) ?? "", solid: Number(value(70)) === 1, loops, paperSpace: Number(value(67)) === 1 };
    if (section === "BLOCKS" && block !== null) {
      const list = result.blocks.get(block);
      if (list) list.push(hatch); else result.blocks.set(block, [hatch]);
    } else if (section === "ENTITIES") result.entities.push(hatch);
  };
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number(lines[index]);
    const value = lines[index + 1].replace(/\r$/, "").trim();
    if (!Number.isInteger(code)) continue;
    if (code === 0) {
      flush();
      awaitingBlockName = false;
      if (value === "SECTION") section = "";
      else if (value === "ENDSEC") { section = ""; block = null; }
      else if (value === "BLOCK") { block = ""; awaitingBlockName = true; }
      else if (value === "ENDBLK") block = null;
      else if (value === "HATCH") current = [];
      continue;
    }
    if (code === 2 && section === "") { section = value; continue; }
    if (awaitingBlockName && code === 2) { block = value; awaitingBlockName = false; continue; }
    if (current) current.push([code, value]);
  }
  flush();
  return result;
}
