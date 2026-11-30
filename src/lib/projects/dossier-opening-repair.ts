import type { Opening, ProjectPlan, Wall } from '../../types/index.ts';
import { segmentWallWithOpenings, segmentWallsWithOpenings } from '../3d/geometry.ts';

/** LES OUVERTURES D'UNE PROPOSITION IA, RATTACHÉES LÀ OÙ ELLE LES A ELLE-MÊME PLACÉES.
 *
 *  MESURÉ en production : deux analyses payées (65 murs, 13 portes, 18 fenêtres) refusées en bloc
 *  parce que moins de 80 % des ouvertures se découpaient dans leur mur. Un modèle de vision donne
 *  pour chaque ouverture PLUSIEURS écritures de la même chose — un mur hôte, un point du plan, une
 *  position relative, une allège — et elles ne concordent pas toujours :
 *   - les murs sont rendus COUPÉS aux tableaux : l'ouverture tombe dans le vide entre deux tronçons
 *     alignés, ou sur un tronçon plus court qu'elle ;
 *   - `positionOnWall` est donné en mètres, ou sur le mauvais tronçon, alors que le point est juste ;
 *   - l'allège est donnée en altitude absolue (3,90 m à l'étage) au lieu d'une hauteur dans le niveau.
 *
 *  Rien n'est inventé ici : le POINT et la LARGEUR que la proposition donne à l'ouverture disent où
 *  elle est. Les tronçons alignés qu'elle traverse redeviennent un seul mur hôte continu (ce que la
 *  consigne demandait), la position relative est recalculée depuis le point, et une allège absolue
 *  est ramenée au niveau. Une correction n'est gardée que si le moteur de rendu découpe alors
 *  réellement l'ouverture ; sinon l'ouverture reste telle quelle, non placée et à confirmer. */
export interface OpeningRepair { plan: ProjectPlan; repaired: number; reasons: Record<string, number> }

const ALIGNED = .2, REACH = .3;
const METERS = { m: 1, cm: .01, mm: .001 } as const;

export function openingRejections(plan: ProjectPlan): Array<{ id: string; reason: string }> {
  return segmentWallsWithOpenings(plan.walls, [...plan.doors, ...plan.windows, ...plan.openings], plan.unit).rejectedOpenings;
}

export function repairDossierOpenings(source: ProjectPlan): OpeningRepair {
  const k = METERS[source.unit] ?? 1;
  let walls = source.walls.map((wall) => ({ ...wall }));
  const all: Opening[] = [...source.doors, ...source.windows, ...source.openings].map((opening) => ({ ...opening }));
  const cuts = (opening: Opening, among: Wall[], openings: Opening[]) => {
    const host = among.find((wall) => wall.id === opening.hostWallId && (!opening.levelId || opening.levelId === wall.levelId));
    if (!host) return false;
    try { return segmentWallWithOpenings(host, openings, source.unit).validOpenings.some((valid) => valid.id === opening.id); } catch { return false; }
  };
  let repaired = 0;
  for (let index = 0; index < all.length; index += 1) {
    const opening = all[index]!;
    if (cuts(opening, walls, all)) continue;
    const width = opening.width;
    if (!opening.position || !Number.isFinite(opening.position.x) || !Number.isFinite(opening.position.y)) continue;
    // Allège absolue : ramenée au niveau quand le niveau est au-dessus du sol et que l'écart tient.
    const level = source.levels.find((item) => item.id === opening.levelId);
    const sills = [opening.elevationZ];
    if (level && level.elevationZ > 0 && opening.elevationZ !== undefined && opening.elevationZ >= level.elevationZ) sills.push(opening.elevationZ - level.elevationZ);
    const attempts: Array<{ walls: Wall[]; all: Opening[] }> = [];
    for (const elevationZ of sills) {
      const vertical = { ...opening, ...(elevationZ === undefined ? {} : { elevationZ }) };
      attempts.push({ walls, all: all.map((item, at) => (at === index ? vertical : item)) });
      if (width && Number.isFinite(width) && width > 0) {
        const rehosted = rehost(vertical, width * k, walls, all, k);
        if (rehosted) attempts.push({ walls: rehosted.walls, all: rehosted.all.map((item, at) => (at === index ? rehosted.opening : item)) });
      }
    }
    const kept = attempts.find((attempt) => cuts(attempt.all[index]!, attempt.walls, attempt.all)
      // Une correction ne doit rien défaire : tout ce qui se découpait avant se découpe encore.
      && all.every((other, at) => at === index || !cuts(other, walls, all) || cuts(attempt.all[at]!, attempt.walls, attempt.all)));
    if (!kept) continue;
    walls = kept.walls; all.splice(0, all.length, ...kept.all); repaired += 1;
  }
  const byId = new Map(all.map((opening) => [opening.id, opening]));
  const plan = { ...source, walls,
    doors: source.doors.map((door) => ({ ...door, ...byId.get(door.id) })) as ProjectPlan['doors'],
    windows: source.windows.map((window) => ({ ...window, ...byId.get(window.id) })) as ProjectPlan['windows'],
    openings: source.openings.map((opening) => ({ ...opening, ...byId.get(opening.id) })) };
  const reasons: Record<string, number> = {};
  for (const rejected of openingRejections(plan)) reasons[rejected.reason] = (reasons[rejected.reason] ?? 0) + 1;
  return { plan, repaired, reasons };
}

/** La même réparation sur la réponse BRUTE du modèle : mêmes noms de champs, rien de garanti. Une
 *  réponse dont la forme ne s'y prête pas est rendue telle quelle — le contrôle dira pourquoi. */
export function repairRawDossierOpenings(raw: unknown): { raw: unknown; repaired: number } {
  if (!raw || typeof raw !== 'object') return { raw, repaired: 0 };
  const source = raw as Record<string, unknown>;
  const items = (key: string) => (Array.isArray(source[key]) ? (source[key] as unknown[]).filter((item) => item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') : null);
  const walls = items('walls')?.filter((wall) => { const w = wall as Partial<Wall>; return w.start && w.end && [w.start.x, w.start.y, w.end.x, w.end.y].every(Number.isFinite); });
  if (!walls || walls.length !== (source.walls as unknown[]).length) return { raw, repaired: 0 };
  const lists = { doors: items('doors') ?? [], windows: items('windows') ?? [], openings: items('openings') ?? [] };
  for (const key of ['doors', 'windows', 'openings'] as const) if (Array.isArray(source[key]) && (source[key] as unknown[]).length !== lists[key].length) return { raw, repaired: 0 };
  const unit = source.unit === 'cm' || source.unit === 'mm' ? source.unit : 'm';
  try {
    const { plan, repaired } = repairDossierOpenings({ ...source, unit, walls, ...lists, levels: Array.isArray(source.levels) ? source.levels : [] } as unknown as ProjectPlan);
    if (!repaired) return { raw, repaired: 0 };
    // Le point suit la position recalculée : la normalisation exige qu'il soit sur son mur hôte.
    const onHost = <T extends Opening>(list: T[]) => list.map((opening) => {
      const host = plan.walls.find((wall) => wall.id === opening.hostWallId), t = opening.positionOnWall;
      return host && t !== undefined && Number.isFinite(t) && t >= 0 && t <= 1 ? { ...opening, position: { x: host.start.x + (host.end.x - host.start.x) * t, y: host.start.y + (host.end.y - host.start.y) * t } } : opening;
    });
    return { raw: { ...source, walls: plan.walls, doors: onHost(plan.doors), windows: onHost(plan.windows), openings: onHost(plan.openings) }, repaired };
  } catch { return { raw, repaired: 0 }; }
}

/** Le mur que l'ouverture traverse, d'après son point et sa largeur : les tronçons alignés qu'elle
 *  touche, réunis en un seul hôte quand ils sont plusieurs. Longueurs en mètres. */
function rehost(opening: Opening, width: number, walls: Wall[], all: Opening[], k: number): { walls: Wall[]; all: Opening[]; opening: Opening } | null {
  const point = { x: opening.position.x * k, y: opening.position.y * k };
  const frame = (wall: Wall) => {
    const sx = wall.start.x * k, sy = wall.start.y * k, ex = wall.end.x * k, ey = wall.end.y * k, length = Math.hypot(ex - sx, ey - sy);
    return { sx, sy, ex, ey, length, ux: (ex - sx) / length, uy: (ey - sy) / length };
  };
  const sameLevel = walls.filter((wall) => (!opening.levelId || wall.levelId === opening.levelId) && frame(wall).length > 1e-6);
  // L'axe : celui du tronçon le plus proche du point, dans la portée de l'ouverture.
  let axis: ReturnType<typeof frame> | null = null, nearest = Infinity;
  for (const wall of sameLevel) {
    const f = frame(wall), along = (point.x - f.sx) * f.ux + (point.y - f.sy) * f.uy, across = Math.abs((point.x - f.sx) * -f.uy + (point.y - f.sy) * f.ux);
    const outside = Math.max(0, -along, along - f.length), distance = Math.hypot(across, outside);
    if (across <= Math.max(ALIGNED, (wall.thickness ?? 0) * k) && outside <= width / 2 + REACH && distance < nearest) { nearest = distance; axis = f; }
  }
  if (!axis) return null;
  const a = axis, centre = (point.x - a.sx) * a.ux + (point.y - a.sy) * a.uy, from = centre - width / 2, to = centre + width / 2;
  const span = (wall: Wall) => {
    const f = frame(wall), parallel = Math.abs(f.ux * a.ux + f.uy * a.uy) > .999;
    const offset = (px: number, py: number) => Math.abs((px - a.sx) * -a.uy + (py - a.sy) * a.ux);
    if (!parallel || offset(f.sx, f.sy) > ALIGNED || offset(f.ex, f.ey) > ALIGNED) return null;
    const s = (f.sx - a.sx) * a.ux + (f.sy - a.sy) * a.uy, e = (f.ex - a.sx) * a.ux + (f.ey - a.sy) * a.uy;
    return { wall, min: Math.min(s, e), max: Math.max(s, e) };
  };
  const touched = sameLevel.map(span).filter((item): item is NonNullable<ReturnType<typeof span>> => item !== null && item.max >= from - REACH && item.min <= to + REACH);
  if (!touched.length) return null;
  const min = Math.min(...touched.map((item) => item.min)), max = Math.max(...touched.map((item) => item.max));
  if (from < min - 1e-6 || to > max + 1e-6) return null;
  // L'hôte garde l'identité, l'épaisseur et la hauteur du plus long tronçon réuni.
  const keeper = touched.reduce((best, item) => (item.max - item.min > best.max - best.min ? item : best)).wall;
  const absorbed = new Set(touched.map((item) => item.wall.id).filter((id) => id !== keeper.id));
  const at = (distance: number) => ({ x: (a.sx + a.ux * distance) / k, y: (a.sy + a.uy * distance) / k });
  const host: Wall = { ...keeper, start: at(min), end: at(max), connectedWallIds: keeper.connectedWallIds?.filter((id) => !absorbed.has(id)) };
  const ratio = (x: number, y: number) => Math.min(1, Math.max(0, ((x * k - a.sx) * a.ux + (y * k - a.sy) * a.uy - min) / (max - min)));
  const members = new Map(touched.map((item) => [item.wall.id, item.wall]));
  const nextAll = all.map((other) => {
    if (other.id === opening.id || !other.hostWallId || !members.has(other.hostWallId)) return other;
    // Une ouverture déjà portée par un tronçon réuni garde son point réel sur le mur continu.
    const old = members.get(other.hostWallId)!;
    if (other.positionOnWall === undefined || !Number.isFinite(other.positionOnWall)) return { ...other, hostWallId: host.id };
    const t = Math.min(1, Math.max(0, other.positionOnWall));
    return { ...other, hostWallId: host.id, positionOnWall: ratio(old.start.x + (old.end.x - old.start.x) * t, old.start.y + (old.end.y - old.start.y) * t) };
  });
  const nextWalls = walls.filter((wall) => !absorbed.has(wall.id)).map((wall) => (wall.id === keeper.id ? host
    : wall.connectedWallIds?.some((id) => absorbed.has(id)) ? { ...wall, connectedWallIds: [...new Set(wall.connectedWallIds.map((id) => (absorbed.has(id) ? host.id : id)))] } : wall));
  return { walls: nextWalls, all: nextAll, opening: { ...opening, hostWallId: host.id, positionOnWall: (centre - min) / (max - min) } };
}
