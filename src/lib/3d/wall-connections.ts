import type { Coordinate, PlanUnit, Wall } from '../../types/index.ts';

export interface WallConnection { end: 'start'|'end'; point: Coordinate; targetId: string; distanceCm: number; }
/** Explicit suggestions only: extend along the existing axis, on the same level/elevation. */
export function wallConnections(wall: Wall, walls: readonly Wall[], unit: PlanUnit): WallConnection[] {
  const factor = unit === 'mm' ? .001 : unit === 'cm' ? .01 : 1;
  const dx = wall.end.x-wall.start.x, dy = wall.end.y-wall.start.y, length = Math.hypot(dx,dy);
  if (length < 1e-8) return [];
  const results: WallConnection[] = [];
  for (const end of ['start','end'] as const) {
    const from = wall[end], sign = end === 'start' ? -1 : 1, u = {x:dx/length*sign,y:dy/length*sign};
    let nearest: WallConnection | undefined;
    for (const other of walls) {
      if (other.id === wall.id || other.levelId !== wall.levelId || Math.abs((other.baseElevationZ??0)-(wall.baseElevationZ??0))*factor > .01) continue;
      const v = {x:other.end.x-other.start.x,y:other.end.y-other.start.y};
      const w = {x:other.start.x-from.x,y:other.start.y-from.y};
      const cross = u.x*v.y-u.y*v.x;
      let t: number;
      if (Math.abs(cross) < 1e-8) {
        if (Math.abs(w.x*u.y-w.y*u.x)*factor > .001) continue;
        const positions = [other.start,other.end].map(p=>(p.x-from.x)*u.x+(p.y-from.y)*u.y);
        if (Math.min(...positions) <= 0 && Math.max(...positions) >= 0) continue;
        const candidates = positions.filter(n=>n*factor > .001);
        if (!candidates.length) continue;
        t = Math.min(...candidates);
      } else {
        t = (w.x*v.y-w.y*v.x)/cross;
        const s = (w.x*u.y-w.y*u.x)/cross;
        if (s < -1e-8 || s > 1+1e-8) continue;
      }
      const distanceCm = t*factor*100;
      // Small join assistance, never an automatic reconstruction across the room.
      if (distanceCm <= .1 || distanceCm > 100 || (nearest && nearest.distanceCm <= distanceCm)) continue;
      nearest = {end,point:{x:from.x+u.x*t,y:from.y+u.y*t},targetId:other.id,distanceCm};
    }
    if (nearest) results.push(nearest);
  }
  return results;
}
