import type { Coordinate, ProjectPlan, Stair, Wall, Door, Window as PlanWindow } from '../../types/index.ts';
import type { FurniturePlacement } from '../3d/types.ts';
import { stepsAlongPath } from '../projects/dossier-stairs.ts';
import { validEnvelope, WALL_FINISHES, type TraceEnvelope, type WallFinish } from './facade-materials.ts';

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
export interface TraceWall { id: string; start: Coordinate; end: Coordinate; thickness: number; /** Hauteur propre à ce mur (muret, garde-corps, mur plus haut) ; sinon celle du niveau. */ height?: number; /** Revêtement extérieur propre à ce mur ; sinon celui de l'enveloppe (voir facade-materials.ts). */ finish?: WallFinish }
/** Le toit choisi dans le tracé : aucun, plat, ou deux pans avec la hauteur du faîtage. */
export interface TraceRoof { kind: 'none' | 'flat' | 'gable'; ridgeHeight?: number }
export interface TraceOpening { id: string; wallId: string; type: 'door' | 'window'; /** Centre le long du mur, de 0 à 1. */ t: number; width: number; height: number; sill: number }
/** Un escalier tracé : la ligne de montée, du pied à l'arrivée, et la largeur de la volée. */
export interface TraceStair { id: string; path: Coordinate[]; width: number }
/** Un meuble du catalogue posé sur le plan : centre, rotation (radians), échelle de son emprise. */
export interface TraceFurniture { id: string; assetId: string; position: Coordinate; rotation: number; scale: { x: number; y: number } }
/** UN TEXTE POSÉ SUR LE PLAN. Un « nom de pièce » nomme l'espace clos où il tombe — dans la maquette
 *  3D comme sur la planche, avec sa surface ; une « note » est imprimée telle quelle. `size` est un
 *  facteur de taille (1 = texte courant de la planche, 3 mm pour un nom de pièce). */
export interface TraceLabel { id: string; position: Coordinate; text: string; kind: 'room' | 'note'; size?: number; rotation?: number }
/** Une cote posée à la main entre deux points : imprimée sur la planche avec sa longueur. */
export interface TraceDimension { id: string; a: Coordinate; b: Coordinate }
export interface TraceLevel { id: string; name: string; height: number; background?: TraceBackground; walls: TraceWall[]; openings: TraceOpening[]; stairs?: TraceStair[]; furniture?: TraceFurniture[]; labels?: TraceLabel[]; dims?: TraceDimension[] }
export interface TraceDocument { version: 1; levels: TraceLevel[]; roof?: TraceRoof; /** Matériaux des façades : murs, soubassement, couverture, menuiseries. */ envelope?: TraceEnvelope; /** Le cartouche de la planche exportée (voir plan-sheet.ts). */ titleBlock?: import('./plan-sheet.ts').TitleBlock }

/** Une image acceptée dans un cartouche (logo, plan de situation) : PNG ou JPEG en base64, de taille raisonnable. */
export const isSheetImage = (value: unknown): value is string => typeof value === 'string' && value.length <= 700_000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value);

export const TRACE_LIMITS = { levels: 12, walls: 2000, openings: 2000, stairs: 40, furniture: 600, labels: 400, dims: 400 } as const;
export const DEFAULT_STAIR_WIDTH = .9;
export const TRACE_PROVIDER = 'plan-trace';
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
  if (!(length > 0) || opening.t - half < -1e-9 || opening.t + half > 1 + 1e-9 || opening.sill < 0 || opening.sill + opening.height > (wall.height ?? level.height) + 1e-9) return false;
  return !level.openings.some((other) => other.id !== opening.id && other.wallId === opening.wallId && Math.abs(other.t - opening.t) * length < (other.width + opening.width) / 2 - 1e-9);
}

/** Tout ce qu'un niveau place dans le plan, passé par une même transformation de points (mise à
 *  l'échelle, décalage) : murs, escaliers, meubles, textes, cotes. Les ouvertures suivent leur mur. */
export function mapLevelPoints(level: TraceLevel, move: (point: Coordinate) => Coordinate): TraceLevel {
  return { ...level, walls: level.walls.map((wall) => ({ ...wall, start: move(wall.start), end: move(wall.end) })),
    ...(level.stairs ? { stairs: level.stairs.map((stair) => ({ ...stair, path: stair.path.map(move) })) } : {}),
    ...(level.furniture ? { furniture: level.furniture.map((item) => ({ ...item, position: move(item.position) })) } : {}),
    ...(level.labels ? { labels: level.labels.map((label) => ({ ...label, position: move(label.position) })) } : {}),
    ...(level.dims ? { dims: level.dims.map((dim) => ({ ...dim, a: move(dim.a), b: move(dim.b) })) } : {}) };
}

/** Mise à l'échelle sur une cote connue : deux points cliqués, la distance réelle entre eux. Tout
 *  ce qui est déjà tracé sur le niveau suit le fond (le fond reste ancré à l'origine). */
export function calibrateLevel(level: TraceLevel, a: Coordinate, b: Coordinate, realMetres: number): TraceLevel {
  const drawn = Math.hypot(b.x - a.x, b.y - a.y);
  if (!level.background || !(drawn > 1e-9) || !(realMetres > 0)) return level;
  const factor = realMetres / drawn, scale = (p: Coordinate) => ({ x: p.x * factor, y: p.y * factor });
  return { ...mapLevelPoints(level, scale), background: { ...level.background, metresPerPixel: level.background.metresPerPixel * factor, calibrated: true, ...(level.background.origin ? { origin: scale(level.background.origin) } : {}) } };
}

const finite = (...values: unknown[]) => values.every((value) => typeof value === 'number' && Number.isFinite(value));
const text = (value: unknown, max = 120): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

/** Une coupe de la planche : son axe, sa position (0 à 1, absente : automatique) et son sens de vue. */
const validSection = (input: unknown) => {
  const section = input as Record<string, unknown> | null;
  return Boolean(section) && typeof section === 'object' && (section!.axis === 'horizontal' || section!.axis === 'vertical')
    && (section!.at === undefined || (typeof section!.at === 'number' && section!.at >= 0 && section!.at <= 1)) && (section!.flip === undefined || typeof section!.flip === 'boolean')
    && Object.keys(section!).every((key) => key === 'axis' || key === 'at' || key === 'flip');
};

/** Le cartouche d'un tracé : rubriques de texte bornées, images PNG ou JPEG, réglages connus seulement. */
export function validTitleBlock(input: unknown): input is import('./plan-sheet.ts').TitleBlock {
  const block = input as Record<string, unknown> | null;
  if (!block || typeof block !== 'object' || Array.isArray(block)) return false;
  for (const [key, value] of Object.entries(block)) {
    if (key === 'scale') { if (value !== undefined && !(typeof value === 'number' && value >= 10 && value <= 1000)) return false; }
    else if (key === 'format') { if (value !== undefined && !['A4', 'A3', 'A2', 'A1'].includes(String(value))) return false; }
    else if (key === 'layout') { if (value !== undefined && value !== 'together' && value !== 'per-level') return false; }
    else if (key === 'legend' || key === 'surfaces') { if (value !== undefined && typeof value !== 'boolean') return false; }
    else if (key === 'levels') { if (value !== undefined && (!Array.isArray(value) || value.length > TRACE_LIMITS.levels || value.some((item) => typeof item !== 'string' || item.length > 80))) return false; }
    else if (key === 'logo' || key === 'situation') { if (value !== undefined && !isSheetImage(value)) return false; }
    else if (key === 'logoRatio' || key === 'situationRatio') { if (value !== undefined && !(typeof value === 'number' && value > .05 && value < 20)) return false; }
    else if (key === 'north') { if (value !== undefined && !(typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 720)) return false; }
    else if (key === 'northArrow' || key === 'stamp' || key === 'facades' || key === 'section') { if (value !== undefined && typeof value !== 'boolean') return false; }
    else if (key === 'sectionAxis') { if (value !== undefined && value !== 'horizontal' && value !== 'vertical') return false; }
    else if (key === 'sectionAt') { if (value !== undefined && !(typeof value === 'number' && value >= 0 && value <= 1)) return false; }
    else if (key === 'sections') { if (value !== undefined && (!Array.isArray(value) || value.length > 4 || !value.every(validSection))) return false; }
    else if (!['header', 'project', 'client', 'architect', 'contact', 'reference', 'index', 'date', 'notes', 'phase'].includes(key) || (value !== undefined && (typeof value !== 'string' || value.length > 800))) return false;
  }
  return true;
}

/** Contrôle d'un tracé reçu du navigateur : forme, bornes, références. Rien n'est corrigé en silence. */
export function validateTrace(input: unknown): TraceDocument | null {
  const doc = input as TraceDocument | null;
  if (!doc || typeof doc !== 'object' || doc.version !== 1 || !Array.isArray(doc.levels) || doc.levels.length < 1 || doc.levels.length > TRACE_LIMITS.levels) return null;
  if (doc.roof !== undefined && (!doc.roof || !['none', 'flat', 'gable'].includes(doc.roof.kind) || (doc.roof.ridgeHeight !== undefined && (!finite(doc.roof.ridgeHeight) || doc.roof.ridgeHeight < .2 || doc.roof.ridgeHeight > 15)))) return null;
  if (doc.titleBlock !== undefined && !validTitleBlock(doc.titleBlock)) return null;
  if (doc.envelope !== undefined && !validEnvelope(doc.envelope)) return null;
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
      if (wall.height !== undefined && (!finite(wall.height) || wall.height < .2 || wall.height > 12)) return null;
      if (wall.finish !== undefined && !(WALL_FINISHES as readonly unknown[]).includes(wall.finish)) return null;
      if (wall.thickness < .03 || wall.thickness > 1.5 || wallLength(wall) < .05 || [wall.start.x, wall.start.y, wall.end.x, wall.end.y].some((value) => Math.abs(value) > 5000)) return null;
      walls.add(wall.id);
    }
    if ((level.stairs !== undefined && (!Array.isArray(level.stairs) || level.stairs.length > TRACE_LIMITS.stairs)) || (level.furniture !== undefined && (!Array.isArray(level.furniture) || level.furniture.length > TRACE_LIMITS.furniture))) return null;
    for (const stair of level.stairs ?? []) {
      if (!stair || !fresh(stair.id) || !Array.isArray(stair.path) || stair.path.length < 2 || stair.path.length > 6 || !finite(stair.width) || stair.width < .5 || stair.width > 5) return null;
      if (stair.path.some((point) => !point || !finite(point.x, point.y) || Math.abs(point.x) > 5000 || Math.abs(point.y) > 5000)) return null;
    }
    for (const item of level.furniture ?? []) {
      if (!item || !fresh(item.id) || !text(item.assetId, 160) || !item.position || !item.scale || !finite(item.position.x, item.position.y, item.rotation, item.scale.x, item.scale.y)) return null;
      if (item.scale.x < .1 || item.scale.x > 10 || item.scale.y < .1 || item.scale.y > 10 || Math.abs(item.position.x) > 5000 || Math.abs(item.position.y) > 5000) return null;
    }
    if ((level.labels !== undefined && (!Array.isArray(level.labels) || level.labels.length > TRACE_LIMITS.labels)) || (level.dims !== undefined && (!Array.isArray(level.dims) || level.dims.length > TRACE_LIMITS.dims))) return null;
    const near = (point: Coordinate | undefined) => Boolean(point) && finite(point!.x, point!.y) && Math.abs(point!.x) <= 5000 && Math.abs(point!.y) <= 5000;
    for (const label of level.labels ?? []) {
      if (!label || !fresh(label.id) || !near(label.position) || typeof label.text !== 'string' || label.text.length > 160 || (label.kind !== 'room' && label.kind !== 'note')) return null;
      if ((label.size !== undefined && (!finite(label.size) || label.size < .4 || label.size > 4)) || (label.rotation !== undefined && !finite(label.rotation))) return null;
    }
    for (const dim of level.dims ?? []) if (!dim || !fresh(dim.id) || !near(dim.a) || !near(dim.b) || Math.hypot(dim.b.x - dim.a.x, dim.b.y - dim.a.y) < .02) return null;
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
  const user = { source: 'user' as const, provider: TRACE_PROVIDER, analyzedAt: new Date().toISOString() };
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
      const height = wall.height ?? level.height;
      if (same && old.height === height) { walls.push(old); continue; }
      changed = true;
      walls.push({ ...(same ? old : {}), id: wall.id, start, end, thickness: wall.thickness, thicknessStatus: 'known', height, heightStatus: 'known', baseElevationZ: old?.baseElevationZ ?? 0, levelId: level.id, confidence: 1, provenance: user });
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
  // LES NOMS DE PIÈCES POSÉS DANS LE TRACÉ nomment les espaces clos où ils tombent, par le même
  // chemin que les noms lus sur une planche (voir reconstruct.ts, documentedSpaces). Sur un niveau
  // qui en porte, ils remplacent les noms lus automatiquement ; ailleurs, ceux-ci restent.
  const named = trace.levels.flatMap((level) => (level.labels ?? []).filter((label) => label.kind === 'room' && label.text.trim()).map((label) => ({ label: label.text.trim().slice(0, 60), point: out(label.position), levelId: level.id, spaceId: null, represented: false, sharedWith: [] as string[], reason: null })));
  const namedLevels = new Set(named.map((space) => space.levelId));
  const documentedSpaces = named.length ? [...(keep?.documentedSpaces ?? []).filter((space) => !space.levelId || !namedLevels.has(space.levelId)), ...named] : keep?.documentedSpaces;
  // Un nom ajouté ou changé se lit sur des pièces recalculées : la reconstruction ne renomme pas une pièce existante.
  const signature = (spaces: Array<{ label: string; point: Coordinate }> | undefined) => (spaces ?? []).map((space) => `${space.label}@${Math.round(space.point.x * 10)},${Math.round(space.point.y * 10)}`).sort().join('|');
  if (named.length && signature(named) !== signature((keep?.documentedSpaces ?? []).filter((space) => space.levelId && namedLevels.has(space.levelId)))) changed = true;
  const tracedStairs: Stair[] = [];
  trace.levels.forEach((level, index) => {
    const from = levels[index]!, above = levels.filter((item) => item.elevationZ > from.elevationZ).sort((a, b) => a.elevationZ - b.elevationZ)[0];
    for (const stair of level.stairs ?? []) {
      const path = stair.path.map(out), totalRise = above ? above.elevationZ - from.elevationZ : level.height, built = stepsAlongPath(path, stair.width, totalRise);
      if (!built) continue;
      tracedStairs.push({ id: stair.id, name: 'Escalier', position: { x: round((path[0]!.x + path[path.length - 1]!.x) / 2), y: round((path[0]!.y + path[path.length - 1]!.y) / 2) }, levelId: level.id, ...(above ? { connectsToLevelId: above.id } : {}),
        width: stair.width, widthStatus: 'measured', steps: built.steps, stepCount: built.stepCount, riserCount: built.stepCount + 1, totalRise: round(totalRise), totalRiseStatus: 'derived',
        riserHeight: round(built.riserHeight), riserHeightStatus: 'derived', tread: round(built.tread), treadStatus: 'derived', ascent: { from: path[0]!, to: path[path.length - 1]! }, confidence: 1, provenance: user });
    }
  });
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
    ...(documentedSpaces ? { documentedSpaces } : {}),
    // Les escaliers lus automatiquement sont conservés ; ceux du tracé sont reconstruits depuis lui.
    stairs: [...inLevel(keep?.stairs).filter((stair) => stair.provenance?.provider !== TRACE_PROVIDER), ...tracedStairs], detectedElements: keep?.detectedElements ?? [],
    confidence: 1, provenance: user,
  } as ProjectPlan;
}

/** Un tracé dont un mur dépasse à gauche ou au-dessus de l'origine est décalé d'un bloc — murs et
 *  fonds ensemble, tous niveaux du même vecteur — pour que tout soit en coordonnées positives. */
export function withPositiveOrigin(trace: TraceDocument): TraceDocument {
  const points = trace.levels.flatMap((level) => [...level.walls.flatMap((wall) => [wall.start, wall.end]), ...(level.stairs ?? []).flatMap((stair) => stair.path), ...(level.furniture ?? []).map((item) => item.position), ...(level.labels ?? []).map((label) => label.position), ...(level.dims ?? []).flatMap((dim) => [dim.a, dim.b])]);
  const dx = Math.max(0, -Math.min(0, ...points.map((point) => point.x))), dy = Math.max(0, -Math.min(0, ...points.map((point) => point.y)));
  if (dx === 0 && dy === 0) return trace;
  const move = (p: Coordinate) => ({ x: p.x + dx, y: p.y + dy });
  return { ...trace, levels: trace.levels.map((level) => ({ ...mapLevelPoints(level, move),
    ...(level.background ? { background: { ...level.background, origin: move(level.background.origin ?? { x: 0, y: 0 }) } } : {}) })) };
}

/** Le tracé d'un bâtiment existant, pour le corriger en 2D. Les fonds ne sont pas connus ici. */
export function traceFromPlan(plan: ProjectPlan): TraceDocument {
  const k = plan.unit === 'cm' ? .01 : plan.unit === 'mm' ? .001 : 1, mirror = plan.coordinateSystem?.positiveY === 'up' ? -1 : 1;
  const into = (p: Coordinate): Coordinate => ({ x: p.x * k, y: p.y * k * mirror });
  const levels = (plan.levels.length ? [...plan.levels].sort((a, b) => a.elevationZ - b.elevationZ) : [{ id: 'niveau-0', name: 'Rez-de-chaussée', height: DEFAULT_LEVEL_HEIGHT / k }]).filter((level) => (level as { role?: string }).role !== 'roof');
  const single = levels.length === 1;
  return { version: 1, levels: levels.map((level) => {
    const walls = plan.walls.filter((wall) => wall.levelId === level.id || (single && !wall.levelId)).map((wall) => ({ id: wall.id, start: into(wall.start), end: into(wall.end), thickness: Math.min(1.5, Math.max(.03, (wall.thickness ?? wall.estimatedThickness ?? DEFAULT_WALL_THICKNESS / k) * k)),
      ...(Number.isFinite(wall.height) && Math.abs(wall.height * k - Math.min(12, Math.max(1.8, level.height * k))) > .01 && wall.height * k >= .2 && wall.height * k <= 12 ? { height: wall.height * k } : {}) })).filter((wall) => wallLength(wall) >= .05);
    const hosts = new Set(walls.map((wall) => wall.id)), height = Math.min(12, Math.max(1.8, level.height * k));
    const openings = [...plan.doors, ...plan.windows].filter((opening) => opening.hostWallId && hosts.has(opening.hostWallId) && opening.positionOnWall !== undefined && opening.width)
      .map((opening) => ({ id: opening.id, wallId: opening.hostWallId!, type: opening.type as 'door' | 'window', t: Math.min(1, Math.max(0, opening.positionOnWall!)), width: opening.width! * k,
        height: (opening.height ?? DEFAULT_OPENING[opening.type as 'door' | 'window'].height / k) * k, sill: (opening.elevationZ ?? 0) * k }));
    const stairs = plan.stairs.filter((stair) => stair.provenance?.provider === TRACE_PROVIDER && stair.levelId === level.id && stair.ascent && stair.width).map((stair) => ({ id: stair.id, path: [into(stair.ascent!.from), into(stair.ascent!.to)], width: stair.width! * k }));
    return { id: level.id, name: level.name, height, walls, openings, ...(stairs.length ? { stairs } : {}) };
  }) };
}

/** LE MOBILIER DU TRACÉ ↔ LA COUCHE MOBILIER DU PROJET. Les meubles vivent dans les modifications
 *  de scène (jamais dans le bâtiment) : ceux du Studio et ceux du tracé sont LES MÊMES objets. Le
 *  tracé les relit tous, et les réécrit en gardant, pour un meuble déjà connu, tout ce qu'il ne
 *  décrit pas (variante, matière, hauteur de pose, échelle verticale). */
export function furnitureFromPlacements(placements: FurniturePlacement[], levelId: string, single: boolean): TraceFurniture[] {
  return placements.filter((placement) => placement.levelId === levelId || (single && !placement.levelId)).filter((placement) => [placement.transform.position.x, placement.transform.position.y, placement.transform.rotationZ, placement.transform.scale.x, placement.transform.scale.y].every(Number.isFinite))
    .map((placement) => ({ id: placement.entityId, assetId: placement.assetId, position: { ...placement.transform.position }, rotation: placement.transform.rotationZ, scale: { x: placement.transform.scale.x, y: placement.transform.scale.y } }));
}
export function placementsFromTrace(trace: TraceDocument, previous: FurniturePlacement[]): FurniturePlacement[] {
  const known = new Map(previous.map((placement) => [placement.entityId, placement]));
  return trace.levels.flatMap((level) => (level.furniture ?? []).map((item) => {
    const old = known.get(item.id);
    return { ...old, entityId: item.id, entityType: 'furniture' as const, levelId: level.id, assetId: item.assetId,
      transform: { position: { x: round(item.position.x), y: round(item.position.y) }, elevationZ: old?.transform.elevationZ ?? 0, rotationZ: item.rotation, scale: { x: item.scale.x, y: item.scale.y, z: old?.transform.scale.z ?? 1 } },
      provenance: old?.provenance ?? { source: 'user' as const, provider: TRACE_PROVIDER } };
  }));
}

/** LES PIÈCES DU BÂTIMENT, DANS LE REPÈRE DU TRACÉ : leur nom, leur contour et leur surface (m²).
 *  Elles viennent de la reconstruction (les contours que les murs referment) ; le tracé les affiche
 *  et en tire le métré. Elles datent du dernier enregistrement : un mur déplacé depuis ne les a pas
 *  encore changées, et l'interface le dit. */
export interface TraceRoom { levelId: string; name: string; polygon: Coordinate[]; area: number }
export function roomsForTrace(plan: ProjectPlan): TraceRoom[] {
  const k = plan.unit === 'cm' ? .01 : plan.unit === 'mm' ? .001 : 1, mirror = plan.coordinateSystem?.positiveY === 'up' ? -1 : 1;
  const single = plan.levels.length <= 1 ? plan.levels[0]?.id ?? 'niveau-0' : null;
  return plan.rooms.filter((room) => (room.polygon?.length ?? 0) >= 3 && (room.levelId || single)).map((room) => {
    const polygon = room.polygon!.map((point) => ({ x: point.x * k, y: point.y * k * mirror }));
    let twice = 0;
    for (let index = 0; index < polygon.length; index += 1) { const a = polygon[index]!, b = polygon[(index + 1) % polygon.length]!; twice += a.x * b.y - b.x * a.y; }
    return { levelId: room.levelId ?? single!, name: room.name, polygon, area: Math.round(Math.abs(twice) * 50) / 100 };
  }).filter((room) => room.area >= .5).slice(0, 400);
}

/** LE MÉTRÉ D'UN TRACÉ, en lignes de tableur : par niveau, les longueurs et surfaces de murs
 *  (ouvertures déduites), le nombre d'ouvertures, puis les pièces et leur surface au sol. */
export function quantitySurvey(trace: TraceDocument, rooms: TraceRoom[]): string[][] {
  const fr = (value: number) => value.toFixed(2).replace('.', ',');
  const rows: string[][] = [['Niveau', 'Élément', 'Quantité', 'Unité']];
  for (const level of trace.levels) {
    const length = level.walls.reduce((sum, wall) => sum + wallLength(wall), 0);
    const fitted = level.openings.filter((opening) => openingFits(opening, level));
    const openingsArea = fitted.reduce((sum, opening) => sum + opening.width * opening.height, 0);
    rows.push([level.name, 'Murs — longueur totale', fr(length), 'm'], [level.name, 'Murs — surface (ouvertures déduites)', fr(Math.max(0, length * level.height - openingsArea)), 'm²'],
      [level.name, 'Hauteur sous plafond', fr(level.height), 'm'], [level.name, 'Portes', String(fitted.filter((opening) => opening.type === 'door').length), 'u'],
      [level.name, 'Fenêtres', String(fitted.filter((opening) => opening.type === 'window').length), 'u'], [level.name, 'Escaliers', String(level.stairs?.length ?? 0), 'u'], [level.name, 'Meubles', String(level.furniture?.length ?? 0), 'u']);
    const own = rooms.filter((room) => room.levelId === level.id);
    for (const room of own) rows.push([level.name, `Pièce — ${room.name}`, fr(room.area), 'm²']);
    if (own.length) rows.push([level.name, 'Surface au sol totale des pièces', fr(own.reduce((sum, room) => sum + room.area, 0)), 'm²']);
  }
  return rows;
}
