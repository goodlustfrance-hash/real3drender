import type { Coordinate, ProjectPlan, Wall, Door, Window as PlanWindow } from '../../types/index.ts';

/** LE TRACÉ : CE QUE L'UTILISATEUR DESSINE LUI-MÊME PAR-DESSUS SON PLAN.
 *
 *  Demande d'usage (« je veux une vraie application ») : la maquette dépendait entièrement d'une
 *  lecture automatique des plans. Quand elle échouait, le projet était bloqué. Les éditeurs qui
 *  « marchent toujours » font l'inverse : le plan est posé en fond, mis à l'échelle sur une cote
 *  connue, et l'utilisateur trace ses murs par-dessus, puis pose portes et fenêtres.
 *
 *  Ce module est le modèle de ce tracé, sans interface : des niveaux, chacun avec son fond, ses murs
 *  et ses ouvertures, TOUT EN MÈTRES, x vers la droite et y vers le bas comme sur le plan. Il se
 *  convertit en bâtiment (`planFromTrace`) et se relit depuis un bâtiment existant
 *  (`traceFromPlan`) : une lecture automatique imparfaite se CORRIGE alors en 2D au lieu d'être
 *  subie. Ce que l'utilisateur trace est une donnée confirmée par lui (`source: "user"`). */
export interface TraceBackground { documentId: string; page?: number; /** Vue d'un fichier CAO (DWG, DXF) dessinée en image : son échelle vient des unités du fichier. */ cad?: boolean; label: string; /** Taille de l'image en pixels. */ width: number; height: number; /** Échelle : mètres par pixel. `calibrated` dit si elle vient d'une cote cliquée. */ metresPerPixel: number; calibrated: boolean; opacity?: number; /** Position du coin haut-gauche de l'image, en mètres (l'origine par défaut). */ origin?: Coordinate }
export interface TraceWall { id: string; start: Coordinate; end: Coordinate; thickness: number }
export interface TraceOpening { id: string; wallId: string; type: 'door' | 'window'; /** Centre le long du mur, de 0 à 1. */ t: number; width: number; height: number; sill: number }
export interface TraceLevel { id: string; name: string; height: number; background?: TraceBackground; walls: TraceWall[]; openings: TraceOpening[] }
export interface TraceDocument { version: 1; levels: TraceLevel[] }

export const TRACE_LIMITS = { levels: 12, walls: 2000, openings: 2000 } as const;
export const DEFAULT_WALL_THICKNESS = .2, DEFAULT_LEVEL_HEIGHT = 2.7;
export const DEFAULT_OPENING = { door: { width: .9, height: 2.1, sill: 0 }, window: { width: 1.2, height: 1.25, sill: .9 } } as const;

export const emptyTrace = (): TraceDocument => ({ version: 1, levels: [{ id: 'niveau-0', name: 'Rez-de-chaussée', height: DEFAULT_LEVEL_HEIGHT, walls: [], openings: [] }] });
export const wallLength = (wall: { start: Coordinate; end: Coordinate }) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
export const pointOnWall = (wall: { start: Coordinate; end: Coordinate }, t: number): Coordinate => ({ x: wall.start.x + (wall.end.x - wall.start.x) * t, y: wall.start.y + (wall.end.y - wall.start.y) * t });

/** Le point du mur le plus proche d'un point, sa position relative et sa distance. */
export function projectOnWall(wall: { start: Coordinate; end: Coordinate }, point: Coordinate): { t: number; distance: number; point: Coordinate } {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, squared = dx * dx + dy * dy;
  const t = squared > 0 ? Math.min(1, Math.max(0, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / squared)) : 0;
  const on = pointOnWall(wall, t);
  return { t, distance: Math.hypot(point.x - on.x, point.y - on.y), point: on };
}

/** L'ACCROCHAGE d'un point en cours de tracé. Dans l'ordre : une extrémité de mur existante (les
 *  murs se rejoignent exactement), le corps d'un mur (une cloison part d'un mur), puis l'alignement
 *  horizontal ou vertical avec le point de départ (la plupart des murs sont d'équerre). `reach` est
 *  la portée en mètres — elle dépend du zoom, c'est l'interface qui la donne. */
export function snapPoint(point: Coordinate, walls: TraceWall[], reach: number, from?: Coordinate): { point: Coordinate; kind: 'end' | 'wall' | 'axis' | 'free' } {
  let best: { point: Coordinate; distance: number } | null = null;
  for (const wall of walls) for (const end of [wall.start, wall.end]) {
    const distance = Math.hypot(point.x - end.x, point.y - end.y);
    if (distance <= reach && (!best || distance < best.distance)) best = { point: end, distance };
  }
  if (best) return { point: { ...best.point }, kind: 'end' };
  let aligned = point, axis = false;
  if (from) {
    // D'équerre quand le trait s'écarte de moins de 6° de l'horizontale ou de la verticale.
    const dx = Math.abs(point.x - from.x), dy = Math.abs(point.y - from.y);
    if (dy <= dx * .105) { aligned = { x: point.x, y: from.y }; axis = true; }
    else if (dx <= dy * .105) { aligned = { x: from.x, y: point.y }; axis = true; }
  }
  for (const wall of walls) {
    const projected = projectOnWall(wall, aligned);
    if (projected.distance <= reach && (!best || projected.distance < best.distance)) best = { point: projected.point, distance: projected.distance };
  }
  if (best) return { point: best.point, kind: 'wall' };
  return { point: aligned, kind: axis ? 'axis' : 'free' };
}

/** Une ouverture tient-elle dans son mur, sans en chevaucher une autre ? */
export function openingFits(opening: TraceOpening, level: TraceLevel): boolean {
  const wall = level.walls.find((item) => item.id === opening.wallId);
  if (!wall) return false;
  const length = wallLength(wall), half = opening.width / 2 / length;
  if (!(length > 0) || opening.t - half < -1e-9 || opening.t + half > 1 + 1e-9 || opening.sill < 0 || opening.sill + opening.height > level.height + 1e-9) return false;
  return !level.openings.some((other) => other.id !== opening.id && other.wallId === opening.wallId && Math.abs(other.t - opening.t) * length < (other.width + opening.width) / 2 - 1e-9);
}

/** Mise à l'échelle sur une cote connue : deux points cliqués, la distance réelle entre eux. Tout
 *  ce qui est déjà tracé sur le niveau suit le fond (le fond reste ancré à l'origine). */
export function calibrateLevel(level: TraceLevel, a: Coordinate, b: Coordinate, realMetres: number): TraceLevel {
  const drawn = Math.hypot(b.x - a.x, b.y - a.y);
  if (!level.background || !(drawn > 1e-9) || !(realMetres > 0)) return level;
  const factor = realMetres / drawn, scale = (p: Coordinate) => ({ x: p.x * factor, y: p.y * factor });
  return { ...level, background: { ...level.background, metresPerPixel: level.background.metresPerPixel * factor, calibrated: true, ...(level.background.origin ? { origin: scale(level.background.origin) } : {}) },
    walls: level.walls.map((wall) => ({ ...wall, start: scale(wall.start), end: scale(wall.end) })) };
}

const finite = (...values: unknown[]) => values.every((value) => typeof value === 'number' && Number.isFinite(value));
const text = (value: unknown, max = 120): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

/** Contrôle d'un tracé reçu du navigateur : forme, bornes, références. Rien n'est corrigé en silence. */
export function validateTrace(input: unknown): TraceDocument | null {
  const doc = input as TraceDocument | null;
  if (!doc || typeof doc !== 'object' || doc.version !== 1 || !Array.isArray(doc.levels) || doc.levels.length < 1 || doc.levels.length > TRACE_LIMITS.levels) return null;
  const ids = new Set<string>();
  const fresh = (id: unknown) => { if (!text(id, 80) || ids.has(id)) return false; ids.add(id); return true; };
  for (const level of doc.levels) {
    if (!level || !fresh(level.id) || !text(level.name) || !finite(level.height) || level.height < 1.8 || level.height > 12) return null;
    if (!Array.isArray(level.walls) || !Array.isArray(level.openings) || level.walls.length > TRACE_LIMITS.walls || level.openings.length > TRACE_LIMITS.openings) return null;
    const background = level.background;
    if (background !== undefined && (!background || !text(background.documentId, 80) || !text(background.label, 200) || !finite(background.width, background.height, background.metresPerPixel)
      || background.width <= 0 || background.height <= 0 || background.metresPerPixel <= 0 || typeof background.calibrated !== 'boolean'
      || (background.cad !== undefined && typeof background.cad !== 'boolean')
      || (background.origin !== undefined && (!background.origin || !finite(background.origin.x, background.origin.y)))
      || (background.page !== undefined && (!Number.isInteger(background.page) || background.page < 1)))) return null;
    const walls = new Set<string>();
    for (const wall of level.walls) {
      if (!wall || !fresh(wall.id) || !wall.start || !wall.end || !finite(wall.start.x, wall.start.y, wall.end.x, wall.end.y, wall.thickness)) return null;
      if (wall.thickness < .03 || wall.thickness > 1.5 || wallLength(wall) < .05 || [wall.start.x, wall.start.y, wall.end.x, wall.end.y].some((value) => Math.abs(value) > 5000)) return null;
      walls.add(wall.id);
    }
    for (const opening of level.openings) {
      if (!opening || !fresh(opening.id) || !walls.has(opening.wallId) || (opening.type !== 'door' && opening.type !== 'window')) return null;
      if (!finite(opening.t, opening.width, opening.height, opening.sill) || opening.t < 0 || opening.t > 1 || opening.width < .2 || opening.width > 20 || opening.height < .2 || opening.sill < 0) return null;
    }
  }
  return doc;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** LE BÂTIMENT D'UN TRACÉ. Les niveaux s'empilent dans l'ordre ; chaque mur a la hauteur de son
 *  niveau ; une ouverture qui ne tient pas dans son mur n'est pas exportée (l'interface la signale
 *  avant). `base` est le bâtiment existant du projet : ce que le tracé ne décrit pas (escaliers,
 *  terrain, finitions documentées) est conservé, et un mur ou une ouverture dont l'identifiant
 *  existe déjà garde ses autres propriétés. Les pièces sont recalculées dès que les murs changent. */
export function planFromTrace(trace: TraceDocument, base?: ProjectPlan | null): ProjectPlan {
  const keep = base && base.unit === 'm' ? base : null;
  const mirror = keep?.coordinateSystem?.positiveY === 'up' ? -1 : 1;
  const out = (p: Coordinate): Coordinate => ({ x: round(p.x), y: round(p.y * mirror) });
  const user = { source: 'user' as const, provider: 'plan-trace', analyzedAt: new Date().toISOString() };
  const wallsById = new Map(keep?.walls.map((wall) => [wall.id, wall])), doorsById = new Map(keep?.doors.map((door) => [door.id, door])), windowsById = new Map(keep?.windows.map((window) => [window.id, window]));
  const levels: ProjectPlan['levels'] = [], walls: Wall[] = [], doors: Door[] = [], windows: PlanWindow[] = [];
  let elevationZ = 0, changed = !keep;
  trace.levels.forEach((level, index) => {
    const previous = keep?.levels.find((item) => item.id === level.id);
    // Un bâtiment existant garde les altitudes de ses niveaux (sous-sol compris) ; un niveau ajouté s'empile.
    const z = previous ? previous.elevationZ : elevationZ;
    levels.push({ ...previous, id: level.id, name: level.name, index: previous?.index ?? index, elevationZ: round(z), height: level.height, heightStatus: 'known', unit: 'm', provenance: previous?.provenance ?? user });
    elevationZ = z + level.height;
    for (const wall of level.walls) {
      const old = wallsById.get(wall.id), start = out(wall.start), end = out(wall.end);
      const same = old && old.levelId === level.id && Math.hypot(old.start.x - start.x, old.start.y - start.y) < .002 && Math.hypot(old.end.x - end.x, old.end.y - end.y) < .002 && Math.abs((old.thickness ?? 0) - wall.thickness) < .002;
      if (same && old.height === level.height) { walls.push(old); continue; }
      changed = true;
      walls.push({ ...(same ? old : {}), id: wall.id, start, end, thickness: wall.thickness, thicknessStatus: 'known', height: level.height, heightStatus: 'known', baseElevationZ: old?.baseElevationZ ?? 0, levelId: level.id, confidence: 1, provenance: user });
    }
    for (const opening of level.openings) {
      const wall = level.walls.find((item) => item.id === opening.wallId);
      if (!wall || !openingFits(opening, level)) continue;
      const old = opening.type === 'door' ? doorsById.get(opening.id) : windowsById.get(opening.id), position = out(pointOnWall(wall, opening.t));
      const same = old && old.hostWallId === wall.id && Math.abs((old.positionOnWall ?? -1) - opening.t) < 1e-4 && Math.abs((old.width ?? 0) - opening.width) < .002 && Math.abs((old.height ?? 0) - opening.height) < .002 && Math.abs((old.elevationZ ?? 0) - opening.sill) < .002;
      const item = same ? old : { ...old, id: opening.id, type: opening.type, hostWallId: wall.id, levelId: level.id, position, positionStatus: 'known' as const, positionOnWall: opening.t, width: opening.width, height: opening.height, heightStatus: 'known' as const, elevationZ: opening.sill, confidence: 1, provenance: user, reconstructionStatus: undefined, reconstructionNote: undefined, reconstructionConcerns: undefined };
      if (opening.type === 'door') doors.push(item as Door); else windows.push(item as PlanWindow);
    }
  });
  if (keep && (walls.length !== keep.walls.length || doors.length !== keep.doors.length || windows.length !== keep.windows.length || levels.length !== keep.levels.length)) changed = true;
  const hosts = new Set(walls.map((wall) => wall.id)), levelIds = new Set(levels.map((level) => level.id));
  const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  // Le contrôle du plan exige des coordonnées entre 0 et `dimensions` : l'étendue part de l'origine.
  const dimensions = { width: Math.max(keep?.dimensions?.width ?? 0, .1, ...xs.map((x) => round(x + .001))), height: Math.max(keep?.dimensions?.height ?? 0, .1, ...ys.map((y) => round(y + .001))) };
  const inLevel = <T extends { levelId?: string }>(items: T[] | undefined) => (items ?? []).filter((item) => !item.levelId || levelIds.has(item.levelId));
  return {
    ...(keep ?? { unit: 'm' as const, stairs: [], detectedElements: [], coordinateSystem: { unit: 'm' as const, origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: 'right' as const, positiveY: 'down' as const, documentOrientation: dimensions.width >= dimensions.height ? 'landscape' as const : 'portrait' as const } }),
    unit: 'm', dimensions, levels, walls, doors, windows,
    openings: (keep?.openings ?? []).filter((opening) => opening.hostWallId && hosts.has(opening.hostWallId)),
    // Des murs déplacés ne referment plus les mêmes contours : les pièces sont recalculées.
    rooms: changed ? [] : inLevel(keep?.rooms),
    stairs: inLevel(keep?.stairs), detectedElements: keep?.detectedElements ?? [],
    confidence: 1, provenance: user,
  } as ProjectPlan;
}

/** Un tracé dont un mur dépasse à gauche ou au-dessus de l'origine est décalé d'un bloc — murs et
 *  fonds ensemble, tous niveaux du même vecteur — pour que tout soit en coordonnées positives. */
export function withPositiveOrigin(trace: TraceDocument): TraceDocument {
  const walls = trace.levels.flatMap((level) => level.walls);
  const dx = Math.max(0, -Math.min(0, ...walls.flatMap((wall) => [wall.start.x, wall.end.x]))), dy = Math.max(0, -Math.min(0, ...walls.flatMap((wall) => [wall.start.y, wall.end.y])));
  if (dx === 0 && dy === 0) return trace;
  const move = (p: Coordinate) => ({ x: p.x + dx, y: p.y + dy });
  return { ...trace, levels: trace.levels.map((level) => ({ ...level, walls: level.walls.map((wall) => ({ ...wall, start: move(wall.start), end: move(wall.end) })),
    ...(level.background ? { background: { ...level.background, origin: move(level.background.origin ?? { x: 0, y: 0 }) } } : {}) })) };
}

/** Le tracé d'un bâtiment existant, pour le corriger en 2D. Les fonds ne sont pas connus ici. */
export function traceFromPlan(plan: ProjectPlan): TraceDocument {
  const k = plan.unit === 'cm' ? .01 : plan.unit === 'mm' ? .001 : 1, mirror = plan.coordinateSystem?.positiveY === 'up' ? -1 : 1;
  const into = (p: Coordinate): Coordinate => ({ x: p.x * k, y: p.y * k * mirror });
  const levels = (plan.levels.length ? [...plan.levels].sort((a, b) => a.elevationZ - b.elevationZ) : [{ id: 'niveau-0', name: 'Rez-de-chaussée', height: DEFAULT_LEVEL_HEIGHT / k }]).filter((level) => (level as { role?: string }).role !== 'roof');
  const single = levels.length === 1;
  return { version: 1, levels: levels.map((level) => {
    const walls = plan.walls.filter((wall) => wall.levelId === level.id || (single && !wall.levelId)).map((wall) => ({ id: wall.id, start: into(wall.start), end: into(wall.end), thickness: Math.min(1.5, Math.max(.03, (wall.thickness ?? wall.estimatedThickness ?? DEFAULT_WALL_THICKNESS / k) * k)) })).filter((wall) => wallLength(wall) >= .05);
    const hosts = new Set(walls.map((wall) => wall.id)), height = Math.min(12, Math.max(1.8, level.height * k));
    const openings = [...plan.doors, ...plan.windows].filter((opening) => opening.hostWallId && hosts.has(opening.hostWallId) && opening.positionOnWall !== undefined && opening.width)
      .map((opening) => ({ id: opening.id, wallId: opening.hostWallId!, type: opening.type as 'door' | 'window', t: Math.min(1, Math.max(0, opening.positionOnWall!)), width: opening.width! * k,
        height: (opening.height ?? DEFAULT_OPENING[opening.type as 'door' | 'window'].height / k) * k, sill: (opening.elevationZ ?? 0) * k }));
    return { id: level.id, name: level.name, height, walls, openings };
  }) };
}
