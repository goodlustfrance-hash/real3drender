// GROUPES DE MURS.
//
// Sur un même niveau, les murs d'un bâtiment se touchent. Des groupes séparés de plusieurs dizaines
// de mètres ne sont jamais « un détail » : ce sont plusieurs bâtiments, ou des dessins d'une même
// planche extrudés ensemble. Ce module les mesure ; il ne les déplace ni ne les masque jamais.
import type { ProjectPlan, Wall } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import type { PlanBounds, UnresolvedElement, WallGroup } from "./building-model.ts";

/** Écart au-delà duquel deux murs ne se touchent plus (en plus de leurs demi-épaisseurs). */
const TOUCH_M = 0.6;
/** Au-delà, un groupe secondaire est signalé. */
export const SEPARATED_GROUP_M = 3;

function segmentDistance(a: Wall, b: Wall): number {
  const point = (px: number, py: number, s: Wall) => {
    const dx = s.end.x - s.start.x, dy = s.end.y - s.start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.start.x) * dx + (py - s.start.y) * dy) / lengthSquared));
    return Math.hypot(px - (s.start.x + dx * t), py - (s.start.y + dy * t));
  };
  const orientation = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const crosses = orientation(a.start, a.end, b.start) * orientation(a.start, a.end, b.end) < 0 && orientation(b.start, b.end, a.start) * orientation(b.start, b.end, a.end) < 0;
  if (crosses) return 0;
  return Math.min(point(a.start.x, a.start.y, b), point(a.end.x, a.end.y, b), point(b.start.x, b.start.y, a), point(b.end.x, b.end.y, a));
}

const boundsOf = (walls: Wall[]): PlanBounds => {
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
};

const boundsDistance = (a: PlanBounds, b: PlanBounds): number => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));

export function wallGroups(plan: ProjectPlan): { groups: WallGroup[]; unresolved: UnresolvedElement[] } {
  const metre = toMeters(1, plan.unit);
  const groups: WallGroup[] = [];
  const unresolved: UnresolvedElement[] = [];
  const levelIds = plan.levels.length > 0 ? plan.levels.map((level) => level.id) : [""];
  for (const levelId of levelIds) {
    const walls = plan.walls.filter((wall) => (levelId === "" ? true : !wall.levelId || wall.levelId === levelId));
    if (walls.length === 0) continue;
    const parent = walls.map((_, index) => index);
    const find = (index: number): number => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; };
    // Tri par abscisse : deux murs dont les emprises en X sont éloignées ne se touchent pas.
    const order = walls.map((wall, index) => ({ index, lo: Math.min(wall.start.x, wall.end.x), hi: Math.max(wall.start.x, wall.end.x) })).sort((a, b) => a.lo - b.lo);
    for (let i = 0; i < order.length; i += 1) {
      const a = walls[order[i].index];
      const reachA = ((a.thickness ?? a.estimatedThickness ?? 0.15 / metre) / 2);
      for (let j = i + 1; j < order.length; j += 1) {
        if (order[j].lo > order[i].hi + TOUCH_M / metre + 1 / metre) break;
        const b = walls[order[j].index];
        const reach = reachA + (b.thickness ?? b.estimatedThickness ?? 0.15 / metre) / 2 + TOUCH_M / metre;
        if (segmentDistance(a, b) <= reach) parent[find(order[i].index)] = find(order[j].index);
      }
    }
    const members = new Map<number, Wall[]>();
    walls.forEach((wall, index) => { const root = find(index); const list = members.get(root); if (list) list.push(wall); else members.set(root, [wall]); });
    const levelGroups = [...members.values()].map((list) => ({ list, bounds: boundsOf(list), length: list.reduce((total, wall) => total + Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) * metre, 0) }))
      .sort((a, b) => b.length - a.length);
    const main = levelGroups[0];
    levelGroups.forEach((group, index) => {
      const distance = index === 0 ? 0 : boundsDistance(group.bounds, main.bounds) * metre;
      const id = `group-${levelId || "plan"}-${index}`;
      groups.push({ id, levelId, wallIds: group.list.map((wall) => wall.id), bounds: group.bounds, length: Math.round(group.length * 100) / 100, main: index === 0, distanceToMain: Math.round(distance * 100) / 100 });
      if (index > 0 && distance > SEPARATED_GROUP_M) {
        unresolved.push({ id, kind: "group", ...(levelId ? { levelId } : {}), status: "needs_confirmation", reason: `${group.list.length} mur(s) (${group.length.toFixed(1)} m) séparé(s) de ${distance.toFixed(1)} m du bâtiment principal : autre bâtiment ou dessin à écarter ?` });
      }
    });
  }
  return { groups, unresolved };
}
