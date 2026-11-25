// RECONSTRUCTION TOPOLOGIQUE DES MURS.
//
// Un mur mesuré sur un dessin s'arrête là où son trait s'arrête : à la FACE du mur qu'il rejoint,
// pas à son axe. Extrudés tels quels, deux murs en L laissent un vide carré à l'angle, une cloison
// flotte à quelques centimètres de la façade, et la « maison » n'est qu'un ensemble de boîtes.
//
// Règle générale, sans exception de fichier :
//   - une extrémité proche de l'AXE d'un autre mur non parallèle est prolongée (ou raccourcie)
//     LE LONG DE SA PROPRE DIRECTION jusqu'à l'intersection des deux axes — un mur ne change jamais
//     d'orientation pour se raccorder ;
//   - deux murs colinéaires dont les extrémités se touchent presque sont raccordés bout à bout ;
//   - un mur dupliqué (mêmes extrémités) est retiré, et ses ouvertures sont reportées sur le mur
//     conservé ;
//   - la tolérance vient de l'ÉPAISSEUR des murs concernés, jamais d'un seuil ajusté à un plan.
//
// Les ouvertures gardent leur position ABSOLUE : leur `positionOnWall` est recalculé quand
// l'extrémité de départ de leur mur bouge.
import type { Opening, PlanUnit, Wall } from "../../types";
import { toMeters } from "../3d/coordinates.ts";

export interface TopologyReport {
  walls: number;
  endpoints: number;
  /** Extrémités raccordées à un autre mur après l'étape. */
  connected: number;
  /** Extrémités restées libres. */
  dangling: number;
  /** Extrémités déplacées pour se raccorder. */
  snapped: number;
  duplicatesRemoved: number;
  shortRemoved: number;
  /** Groupes de murs reliés, tous niveaux confondus. */
  components: number;
}

const FALLBACK_THICKNESS_M = 0.15;
/** Déplacement maximal d'une extrémité : au-delà, ce n'est plus un raccord, c'est une invention. */
const MAX_MOVE_M = 0.6;
/** Angle en dessous duquel deux murs sont considérés parallèles (degrés). */
const PARALLEL_DEG = 12;
/** Angle au-dessus duquel deux murs peuvent se raccorder en angle ou en T (degrés). */
const CORNER_DEG = 25;
/** Écart latéral maximal entre deux murs pour les dire colinéaires (m). */
const COLLINEAR_OFFSET_M = 0.04;
const DUPLICATE_M = 0.03;
const MIN_WALL_M = 0.05;
/** En deçà (un centième de millimètre), deux positions sont la même : sans ce seuil, les
 *  arrondis flottants font osciller les raccords d'une passe à l'autre. */
const EPSILON_M = 1e-5;
/** Les extrémités raccordées sont arrondies au dixième de millimètre : un point fixe exact. */
const roundPlan = (value: number, perMetre: number) => Math.round((value / perMetre) * 1e4) / 1e4 * perMetre;

interface Line { wall: Wall; ax: number; ay: number; bx: number; by: number; ux: number; uy: number; length: number; half: number }

const thicknessOf = (wall: Wall, unit: PlanUnit): number => {
  const value = wall.thickness ?? wall.estimatedThickness;
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : FALLBACK_THICKNESS_M / toMeters(1, unit);
};

function lineOf(wall: Wall, unit: PlanUnit): Line | null {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length === 0) return null;
  return { wall, ax: wall.start.x, ay: wall.start.y, bx: wall.end.x, by: wall.end.y, ux: dx / length, uy: dy / length, length, half: thicknessOf(wall, unit) / 2 };
}

const angleBetween = (first: Line, second: Line): number => {
  const dot = Math.abs(first.ux * second.ux + first.uy * second.uy);
  return (Math.acos(Math.min(1, dot)) * 180) / Math.PI;
};

/** Distance d'un point au SEGMENT d'un mur, et paramètre le long de l'axe (non borné). */
function projection(line: Line, x: number, y: number): { t: number; distance: number; lateral: number } {
  const t = (x - line.ax) * line.ux + (y - line.ay) * line.uy;
  const lateral = Math.abs((x - line.ax) * -line.uy + (y - line.ay) * line.ux);
  const clamped = Math.max(0, Math.min(line.length, t));
  const distance = Math.hypot(x - (line.ax + line.ux * clamped), y - (line.ay + line.uy * clamped));
  return { t, distance, lateral };
}

/** Intersection des axes infinis de deux murs. */
function axisIntersection(first: Line, second: Line): { x: number; y: number } | null {
  const denominator = first.ux * second.uy - first.uy * second.ux;
  if (Math.abs(denominator) < 1e-9) return null;
  const s = ((second.ax - first.ax) * second.uy - (second.ay - first.ay) * second.ux) / denominator;
  return { x: first.ax + first.ux * s, y: first.ay + first.uy * s };
}

const byLevel = (walls: Wall[]): Map<string, Wall[]> => {
  const groups = new Map<string, Wall[]>();
  for (const wall of walls) {
    const key = wall.levelId ?? "";
    const list = groups.get(key);
    if (list) list.push(wall); else groups.set(key, [wall]);
  }
  return groups;
};

/** Toutes les ouvertures qui percent ce mur, par hôte principal ou par liaison secondaire. */
const hostsWall = (opening: Opening, wallId: string) => opening.hostWallId === wallId || Boolean(opening.hostBindings?.some((binding) => binding.hostWallId === wallId));

export interface TopologyResult {
  walls: Wall[];
  openings: Opening[];
  report: TopologyReport;
}

/** Raccorde les murs d'un plan, niveau par niveau. Fonction pure.
 *
 *  Un raccord peut en appeler un autre : un mur prolongé jusqu'à l'axe de son voisin rapproche à
 *  son tour une troisième extrémité. Les passes se répètent donc jusqu'à ce que plus rien ne bouge
 *  — c'est ce point fixe qui rend la reconstruction idempotente. */
export function reconnectWalls(walls: Wall[], openings: Opening[], unit: PlanUnit): TopologyResult {
  const MAX_PASSES = 8;
  let current: TopologyResult = { walls, openings, report: { walls: walls.length, endpoints: 0, connected: 0, dangling: 0, snapped: 0, duplicatesRemoved: 0, shortRemoved: 0, components: 0 } };
  const movedEndpoints = new Set<string>();
  let duplicatesRemoved = 0;
  let shortRemoved = 0;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const before = new Map(current.walls.map((wall) => [wall.id, wall] as const));
    const next = reconnectOnce(current.walls, current.openings, unit);
    duplicatesRemoved += next.report.duplicatesRemoved;
    shortRemoved += next.report.shortRemoved;
    let changed = next.report.duplicatesRemoved > 0 || next.report.shortRemoved > 0;
    for (const wall of next.walls) {
      const previous = before.get(wall.id);
      if (!previous) continue;
      const tolerance = EPSILON_M / toMeters(1, unit);
      if (Math.abs(previous.start.x - wall.start.x) > tolerance || Math.abs(previous.start.y - wall.start.y) > tolerance) { movedEndpoints.add(`${wall.id}:a`); changed = true; }
      if (Math.abs(previous.end.x - wall.end.x) > tolerance || Math.abs(previous.end.y - wall.end.y) > tolerance) { movedEndpoints.add(`${wall.id}:b`); changed = true; }
    }
    current = next;
    if (!changed) break;
  }
  return { ...current, report: { ...current.report, snapped: movedEndpoints.size, duplicatesRemoved, shortRemoved } };
}

function reconnectOnce(walls: Wall[], openings: Opening[], unit: PlanUnit): TopologyResult {
  const perMetre = 1 / toMeters(1, unit);
  const maxMove = MAX_MOVE_M * perMetre;
  const collinearOffset = COLLINEAR_OFFSET_M * perMetre;
  let snapped = 0;
  let duplicatesRemoved = 0;
  let shortRemoved = 0;
  /** Nouvelle géométrie de chaque mur modifié, et ancien départ pour recaler ses ouvertures. */
  const moved = new Map<string, { start: { x: number; y: number }; end: { x: number; y: number }; shift: number; oldLength: number; newLength: number; reversed: boolean }>();
  const removed = new Map<string, string | null>();

  for (const levelWalls of byLevel(walls).values()) {
    const lines = levelWalls.map((wall) => lineOf(wall, unit)).filter((line): line is Line => line !== null);

    // 1. DOUBLONS : deux murs aux mêmes extrémités. On garde celui qui porte le plus d'ouvertures,
    //    puis la mesure la plus sûre.
    const duplicateTolerance = DUPLICATE_M * perMetre;
    const openingCount = (wall: Wall) => openings.filter((opening) => hostsWall(opening, wall.id)).length;
    for (let i = 0; i < lines.length; i += 1) {
      const a = lines[i];
      if (removed.has(a.wall.id)) continue;
      for (let j = i + 1; j < lines.length; j += 1) {
        const b = lines[j];
        if (removed.has(b.wall.id)) continue;
        // La canonicalisation a déjà confronté ces murs aux traces du dessin. Une proximité
        // géométrique ne peut ni annuler sa décision ni perdre des identifiants source.
        if (a.wall.canonical || b.wall.canonical) continue;
        const same = Math.hypot(a.ax - b.ax, a.ay - b.ay) <= duplicateTolerance && Math.hypot(a.bx - b.bx, a.by - b.by) <= duplicateTolerance;
        const swapped = Math.hypot(a.ax - b.bx, a.ay - b.by) <= duplicateTolerance && Math.hypot(a.bx - b.ax, a.by - b.ay) <= duplicateTolerance;
        if (!same && !swapped) continue;
        const keepA = openingCount(a.wall) > openingCount(b.wall) || (openingCount(a.wall) === openingCount(b.wall) && (a.wall.thicknessStatus === "known" || b.wall.thicknessStatus !== "known") && a.wall.confidence >= b.wall.confidence);
        const [kept, dropped] = keepA ? [a, b] : [b, a];
        removed.set(dropped.wall.id, kept.wall.id);
        duplicatesRemoved += 1;
        if (!keepA) break;
      }
    }
    const live = lines.filter((line) => !removed.has(line.wall.id));

    // 2. RACCORDS : chaque extrémité cherche le raccord le plus proche.
    const targets = new Map<string, { a: { x: number; y: number }; b: { x: number; y: number } }>();
    for (const line of live) {
      // Les axes canoniques et les rectangles de poteaux CAD portent des mesures conservées.
      // Les autres murs peuvent les rejoindre, sans déplacer leurs extrémités.
      if (line.wall.canonical || line.wall.provenance?.provider === "cad-solid") continue;
      const next = { a: { x: line.ax, y: line.ay }, b: { x: line.bx, y: line.by } };
      for (const side of ["a", "b"] as const) {
        const ex = side === "a" ? line.ax : line.bx, ey = side === "a" ? line.ay : line.by;
        let best: { x: number; y: number; move: number } | null = null;
        for (const other of live) {
          if (other === line) continue;
          const tolerance = Math.max(line.half, other.half) + 0.05 * perMetre;
          const angle = angleBetween(line, other);
          if (angle >= CORNER_DEG) {
            const near = projection(other, ex, ey);
            if (near.distance > tolerance + line.half) continue;
            const crossing = axisIntersection(line, other);
            if (!crossing) continue;
            const along = projection(other, crossing.x, crossing.y);
            if (along.t < -tolerance || along.t > other.length + tolerance) continue;
            const move = Math.hypot(crossing.x - ex, crossing.y - ey);
            if (move > Math.min(maxMove, tolerance * 2 + line.half)) continue;
            // Le raccord ne doit jamais retourner le mur : l'extrémité reste du même côté.
            const t = (crossing.x - line.ax) * line.ux + (crossing.y - line.ay) * line.uy;
            if (side === "a" ? t >= line.length - MIN_WALL_M * perMetre : t <= MIN_WALL_M * perMetre) continue;
            if (!best || move < best.move) best = { x: crossing.x, y: crossing.y, move };
          } else if (angle <= PARALLEL_DEG) {
            const reach = projection(line, other.ax, other.ay).lateral;
            if (reach > collinearOffset) continue;
            for (const [ox, oy] of [[other.ax, other.ay], [other.bx, other.by]] as const) {
              const gap = Math.hypot(ox - ex, oy - ey);
              if (gap <= EPSILON_M * perMetre || gap > tolerance * 2) continue;
              const t = (ox - line.ax) * line.ux + (oy - line.ay) * line.uy;
              // Seul un raccord BOUT À BOUT compte : l'autre extrémité doit prolonger ce mur.
              if (side === "a" ? t > 0 : t < line.length) continue;
              // Raccord bout à bout DÉTERMINISTE : le mur d'identifiant le plus grand rejoint
              // l'extrémité de l'autre, qui ne bouge pas pour lui. Un raccord « au milieu de
              // l'écart » se refaisait à chaque passe dès que l'autre extrémité bougeait aussi, et ne
              // convergeait jamais exactement.
              if (line.wall.id < other.wall.id) continue;
              const x = line.ax + line.ux * t;
              const y = line.ay + line.uy * t;
              const move = Math.hypot(x - ex, y - ey);
              if (move > maxMove) continue;
              if (!best || move < best.move) best = { x, y, move };
            }
          }
        }
        if (best && best.move > EPSILON_M * perMetre) {
          // L'arrondi porte sur la position LE LONG de l'axe : arrondir x et y séparément décalait
          // l'extrémité hors de l'axe et faisait tourner le mur d'une fraction de degré.
          const along = roundPlan((best.x - line.ax) * line.ux + (best.y - line.ay) * line.uy, perMetre);
          next[side] = { x: line.ax + line.ux * along, y: line.ay + line.uy * along };
          snapped += 1;
        }
      }
      targets.set(line.wall.id, next);
    }

    for (const line of live) {
      const target = targets.get(line.wall.id);
      if (!target) continue;
      const moveA = Math.hypot(target.a.x - line.ax, target.a.y - line.ay);
      const moveB = Math.hypot(target.b.x - line.bx, target.b.y - line.by);
      if (moveA < 1e-9 && moveB < 1e-9) continue;
      const newLength = Math.hypot(target.b.x - target.a.x, target.b.y - target.a.y);
      const shift = (target.a.x - line.ax) * line.ux + (target.a.y - line.ay) * line.uy;
      const reversed = (target.b.x - target.a.x) * line.ux + (target.b.y - target.a.y) * line.uy < 0;
      moved.set(line.wall.id, { start: target.a, end: target.b, shift, oldLength: line.length, newLength, reversed });
    }
  }

  // 3. APPLICATION : murs déplacés, doublons retirés, murs devenus trop courts retirés s'ils ne
  //    portent aucune ouverture.
  const nextWalls: Wall[] = [];
  for (const wall of walls) {
    if (removed.has(wall.id)) continue;
    const change = moved.get(wall.id);
    if (change && (change.reversed || change.newLength < MIN_WALL_M * perMetre)) {
      if (!openings.some((opening) => hostsWall(opening, wall.id))) { removed.set(wall.id, null); shortRemoved += 1; continue; }
      nextWalls.push(wall);
      moved.delete(wall.id);
      continue;
    }
    nextWalls.push(change ? { ...wall, start: { ...wall.start, x: change.start.x, y: change.start.y }, end: { ...wall.end, x: change.end.x, y: change.end.y } } : wall);
  }
  const wallById = new Map(nextWalls.map((wall) => [wall.id, wall] as const));

  const retarget = (t: number | undefined, wallId: string): number | undefined => {
    const change = moved.get(wallId);
    if (t === undefined || !change) return t;
    const absolute = t * change.oldLength - change.shift;
    return Math.max(0, Math.min(1, absolute / change.newLength));
  };
  const nextOpenings = openings.map((opening) => {
    let result = opening;
    const replacement = opening.hostWallId ? removed.get(opening.hostWallId) : undefined;
    if (replacement) {
      const from = walls.find((wall) => wall.id === opening.hostWallId);
      const to = wallById.get(replacement);
      if (from && to && opening.positionOnWall !== undefined) {
        const x = from.start.x + (from.end.x - from.start.x) * opening.positionOnWall;
        const y = from.start.y + (from.end.y - from.start.y) * opening.positionOnWall;
        const length = Math.hypot(to.end.x - to.start.x, to.end.y - to.start.y);
        const t = length === 0 ? 0.5 : ((x - to.start.x) * (to.end.x - to.start.x) + (y - to.start.y) * (to.end.y - to.start.y)) / (length * length);
        result = { ...result, hostWallId: replacement, positionOnWall: Math.max(0, Math.min(1, t)) };
      }
    } else if (opening.hostWallId && moved.has(opening.hostWallId)) {
      result = { ...result, positionOnWall: retarget(opening.positionOnWall, opening.hostWallId) };
    }
    if (result.hostBindings?.some((binding) => moved.has(binding.hostWallId))) {
      result = { ...result, hostBindings: result.hostBindings.map((binding) => (moved.has(binding.hostWallId) ? { ...binding, positionOnWall: retarget(binding.positionOnWall, binding.hostWallId) } : binding)) };
    }
    return result;
  });

  // 4. MESURE : extrémités raccordées, extrémités libres, groupes reliés.
  const parent = new Map(nextWalls.map((wall) => [wall.id, wall.id] as const));
  const find = (id: string): string => { let root = id; while (parent.get(root) !== root) root = parent.get(root) as string; parent.set(id, root); return root; };
  let connected = 0;
  let endpoints = 0;
  for (const levelWalls of byLevel(nextWalls).values()) {
    const lines = levelWalls.map((wall) => lineOf(wall, unit)).filter((line): line is Line => line !== null);
    for (const line of lines) {
      for (const [x, y] of [[line.ax, line.ay], [line.bx, line.by]] as const) {
        endpoints += 1;
        let joined = false;
        for (const other of lines) {
          if (other === line) continue;
          if (projection(other, x, y).distance <= Math.max(line.half, other.half) + 0.05 * perMetre) {
            joined = true;
            parent.set(find(line.wall.id), find(other.wall.id));
          }
        }
        if (joined) connected += 1;
      }
    }
  }
  const components = new Set(nextWalls.map((wall) => find(wall.id))).size;

  return {
    walls: nextWalls,
    openings: nextOpenings,
    report: { walls: nextWalls.length, endpoints, connected, dangling: endpoints - connected, snapped, duplicatesRemoved, shortRemoved, components },
  };
}
