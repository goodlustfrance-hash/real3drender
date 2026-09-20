// LE CONTRAT DE PLACEMENT D'UN OBJET — un seul, pour tous les gestes.
//
// POURQUOI CE MODULE EXISTE
//
// Jusqu'ici, rien ne vérifiait qu'un meuble restait hors des murs. `validateFurnitureEdit` ne
// contrôlait que la finitude des nombres : « Position X = 999 » envoyait l'objet à un kilomètre du
// bâtiment sans un mot, et un canapé glissé contre un mur y entrait. Pire, le magnétisme de mur
// (furniture-snap.ts) plaçait le CENTRE de l'objet à 3 cm de la face : un canapé de 90 cm de
// profondeur y était enfoncé de 42 cm à chaque relâchement près d'un mur.
//
// Et un objet mural n'existait pas : un miroir était un meuble comme un autre, posé au sol.
//
// CE QUE LE CONTRAT DIT
//
// L'emprise d'un objet est son rectangle RÉEL : dimensions nominales × échelle, tourné. Un mur est un
// solide : son axe, épaissi de part et d'autre jusqu'à ses faces finies. Poser contre une face est
// permis ; entrer dans le solide ne l'est pas. Sur un geste libre (glisser, tourner, redimensionner),
// l'objet est RAMENÉ contre la face — le plus petit déplacement possible, perpendiculaire au mur. S'il
// ne tient pas (il traverserait l'autre mur), le geste est refusé avec sa raison. Sur une valeur
// saisie, rien n'est deviné : la valeur est refusée, avec sa raison.
//
// Module PUR : aucune dépendance au rendu, testable tel quel.
import type { Coordinate, Level, Opening, PlanUnit, Wall } from "../../types";
import type { FurnitureAssetRef, FurnitureNominalDimensions, FurnitureTransform } from "./types";
import { convertUnit, toMeters } from "./coordinates.ts";

export type FurnitureMount = "floor" | "wall" | "ceiling";

/** Recouvrement toléré avec un mur : une pose « contre » arrondie au millimètre n'est pas une
 *  pénétration. */
export const CONTACT_TOLERANCE_M = 0.01;
/** Jeu laissé entre l'objet et la face après une correction. */
export const REST_CLEARANCE_M = 0.005;
/** Au-delà de cette distance du bâtiment, une position n'est pas une pose : c'est une erreur de
 *  saisie. Assez large pour une terrasse ou un jardin attenant, assez courte pour refuser 999 m. */
export const BUILDING_MARGIN_M = 5;
/** Hauteur de pose par défaut d'un objet mural sans indication du catalogue (bas de l'objet). */
export const DEFAULT_WALL_MOUNT_HEIGHT_M = 1.1;
/** Épaisseur supposée d'un mur dont le plan ne dit rien. */
const FALLBACK_THICKNESS_M = 0.1;

export function furnitureMount(asset: Pick<FurnitureAssetRef, "mount"> | null | undefined): FurnitureMount {
  return asset?.mount ?? "floor";
}

interface Footprint { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number; hw: number; hd: number }

/** Le rectangle réellement occupé au sol, en mètres. L'axe local X porte la largeur, l'axe local Y la
 *  profondeur — la même convention que furnitureWallDistances (room-view.ts). */
function footprintOf(transform: FurnitureTransform, dimensions: FurnitureNominalDimensions, unit: PlanUnit): Footprint {
  const r = transform.rotationZ;
  return {
    cx: toMeters(transform.position.x, unit), cy: toMeters(transform.position.y, unit),
    ux: Math.cos(r), uy: Math.sin(r), vx: -Math.sin(r), vy: Math.cos(r),
    hw: (dimensions.width * transform.scale.x) / 2, hd: (dimensions.depth * transform.scale.y) / 2,
  };
}

/** L'emprise au sol d'un meuble posé, en mètres : les quatre coins de son rectangle tourné. */
export function furnitureFootprintPolygon(transform: FurnitureTransform, dimensions: FurnitureNominalDimensions, unit: PlanUnit): Coordinate[] {
  const fp = footprintOf(transform, dimensions, unit);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: fp.cx + a * fp.hw * fp.ux + b * fp.hd * fp.vx, y: fp.cy + a * fp.hw * fp.uy + b * fp.hd * fp.vy }));
}

interface WallSolid { id: string; sx: number; sy: number; ax: number; ay: number; nx: number; ny: number; length: number; half: number }

function wallSolid(wall: Wall, unit: PlanUnit): WallSolid | null {
  const sx = toMeters(wall.start.x, unit), sy = toMeters(wall.start.y, unit);
  const ex = toMeters(wall.end.x, unit), ey = toMeters(wall.end.y, unit);
  const length = Math.hypot(ex - sx, ey - sy);
  if (!(length > 1e-6)) return null;
  const ax = (ex - sx) / length, ay = (ey - sy) / length;
  const thickness = toMeters(wall.thickness ?? wall.estimatedThickness ?? convertUnit(FALLBACK_THICKNESS_M, "m", unit), unit);
  return { id: wall.id, sx, sy, ax, ay, nx: -ay, ny: ax, length, half: Math.max(thickness, 0.01) / 2 };
}

interface Penetration { wallId: string; depth: number; beyondFace: number; pushX: number; pushY: number }

/** Profondeur de pénétration de l'emprise dans le solide du mur, et la poussée qui l'en sort du côté
 *  où se trouve son centre. `null` quand l'emprise ne fait que toucher la face. */
function penetrationOf(fp: Footprint, wall: WallSolid): Penetration | null {
  const rx = fp.cx - wall.sx, ry = fp.cy - wall.sy;
  const along = rx * wall.ax + ry * wall.ay;
  const reachAlong = fp.hw * Math.abs(fp.ux * wall.ax + fp.uy * wall.ay) + fp.hd * Math.abs(fp.vx * wall.ax + fp.vy * wall.ay);
  // Hors de l'étendue du mur (au-delà de ses extrémités), aucun contact avec CE mur.
  if (along + reachAlong <= CONTACT_TOLERANCE_M || along - reachAlong >= wall.length - CONTACT_TOLERANCE_M) return null;
  const signed = rx * wall.nx + ry * wall.ny;
  const reach = fp.hw * Math.abs(fp.ux * wall.nx + fp.uy * wall.ny) + fp.hd * Math.abs(fp.vx * wall.nx + fp.vy * wall.ny);
  const overlap = Math.min(signed + reach, wall.half) - Math.max(signed - reach, -wall.half);
  if (overlap <= CONTACT_TOLERANCE_M) return null;
  // Sortir par le côté du centre : c'est la pièce où l'objet est posé.
  const side = signed >= 0 ? 1 : -1;
  const move = side > 0 ? wall.half - (signed - reach) : (signed + reach) + wall.half;
  return { wallId: wall.id, depth: overlap, beyondFace: move, pushX: wall.nx * side * (move + REST_CLEARANCE_M), pushY: wall.ny * side * (move + REST_CLEARANCE_M) };
}

export type PlacementResult =
  | { ok: true; transform: FurnitureTransform; corrected: boolean }
  | { ok: false; reason: string };

export interface PlacementInput {
  transform: FurnitureTransform;
  asset: Pick<FurnitureAssetRef, "name" | "nominalDimensions" | "mount"> | null | undefined;
  walls: Wall[];
  levelId?: string;
  levels?: Level[];
  unit: PlanUnit;
  openings?: Opening[];
  /** `true` pour un geste libre (on ramène l'objet contre la face), `false` pour une valeur saisie
   *  (on refuse, on ne devine pas). */
  correct: boolean;
  /** La pièce ouverte dans l'atelier : l'objet y reste. Un glisser qui l'emmenait à travers trois
   *  murs dans la pièce voisine le faisait disparaître de la vue, toujours sélectionné. */
  room?: { name: string; polygon: Coordinate[] } | null;
}

/** Tolérance autour du contour d'une pièce : le contour d'inondation s'arrête à quelques
 *  centimètres de la face finie, et un miroir posé sur la face a son centre juste au-delà. */
export const ROOM_TOLERANCE_M = 0.3;

function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const p = polygon[i], q = polygon[j];
    if ((p.y > point.y) !== (q.y > point.y) && point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
  }
  return inside;
}

/** Le point du contour le plus proche, et sa distance. */
function nearestOnPolygon(point: Coordinate, polygon: Coordinate[]): { point: Coordinate; distance: number } {
  let best = { point, distance: Infinity };
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index], b = polygon[(index + 1) % polygon.length];
    const dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
    const candidate = { x: a.x + dx * t, y: a.y + dy * t };
    const distance = Math.hypot(point.x - candidate.x, point.y - candidate.y);
    if (distance < best.distance) best = { point: candidate, distance };
  }
  return best;
}

const onLevel = (wall: Wall, levelId: string | undefined) => !levelId || !wall.levelId || wall.levelId === levelId;
const metres = (value: number) => `${value.toFixed(2).replace(".", ",")} m`;

/** LE CONTRAT. Renvoie la transformation acceptée (éventuellement ramenée contre une face), ou la
 *  raison exacte du refus. */
export function resolveFurniturePlacement(input: PlacementInput): PlacementResult {
  const { transform, unit } = input;
  if (![transform.position.x, transform.position.y, transform.elevationZ, transform.rotationZ].every(Number.isFinite)) {
    return { ok: false, reason: "valeur non numérique" };
  }
  const walls = input.walls.filter((wall) => onLevel(wall, input.levelId));
  const mount = furnitureMount(input.asset);

  // 1. DANS LE BÂTIMENT. L'emprise des murs du niveau, élargie d'une terrasse.
  if (walls.length > 0) {
    const xs = walls.flatMap((wall) => [toMeters(wall.start.x, unit), toMeters(wall.end.x, unit)]);
    const ys = walls.flatMap((wall) => [toMeters(wall.start.y, unit), toMeters(wall.end.y, unit)]);
    const x = toMeters(transform.position.x, unit), y = toMeters(transform.position.y, unit);
    if (x < Math.min(...xs) - BUILDING_MARGIN_M || x > Math.max(...xs) + BUILDING_MARGIN_M || y < Math.min(...ys) - BUILDING_MARGIN_M || y > Math.max(...ys) + BUILDING_MARGIN_M) {
      return { ok: false, reason: "position hors du bâtiment — l'objet doit rester dans une pièce ou sur une terrasse attenante" };
    }
  }

  // 2. UNE HAUTEUR POSSIBLE. Jamais sous le sol ; jamais au-dessus du plafond du niveau.
  const elevation = toMeters(transform.elevationZ, unit);
  if (elevation < -1e-6) return { ok: false, reason: "hauteur de pose négative — l'objet passerait sous le sol" };
  const dimensions = input.asset?.nominalDimensions;
  const level = input.levels?.find((candidate) => candidate.id === input.levelId);
  if (dimensions && level && Number.isFinite(level.height)) {
    const ceiling = toMeters(level.height, level.unit);
    const top = elevation + dimensions.height * transform.scale.z;
    if (top > ceiling + CONTACT_TOLERANCE_M) return { ok: false, reason: `le haut de l'objet (${metres(top)}) dépasserait le plafond du niveau (${metres(ceiling)})` };
  }
  // 3. DANS LA PIÈCE OUVERTE. Un geste libre qui sort de la pièce est ramené sur son contour — les
  //    murs feront le reste ; une valeur saisie qui en sort est refusée.
  let current = transform;
  let roomCorrected = false;
  const room = input.room?.polygon && input.room.polygon.length >= 3 ? input.room : null;
  if (room) {
    const centre = { x: toMeters(transform.position.x, unit), y: toMeters(transform.position.y, unit) };
    const polygon = room.polygon.map((point) => ({ x: toMeters(point.x, unit), y: toMeters(point.y, unit) }));
    if (!pointInPolygon(centre, polygon)) {
      const nearest = nearestOnPolygon(centre, polygon);
      if (nearest.distance > ROOM_TOLERANCE_M) {
        if (!input.correct) return { ok: false, reason: `l'objet sortirait de la pièce « ${room.name} » — changez de pièce pour l'y déplacer` };
        current = { ...transform, position: { x: convertUnit(nearest.point.x, "m", unit), y: convertUnit(nearest.point.y, "m", unit) } };
        roomCorrected = true;
      }
    }
  }
  if (!dimensions) return { ok: true, transform: current, corrected: roomCorrected };

  // 4. HORS DES MURS. Au plus quatre corrections : un angle de pièce en demande deux.
  const solids = walls.map((wall) => wallSolid(wall, unit)).filter((solid): solid is WallSolid => solid !== null);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const fp = footprintOf(current, dimensions, unit);
    let worst: Penetration | null = null;
    for (const solid of solids) {
      const hit = penetrationOf(fp, solid);
      if (hit && (!worst || hit.depth > worst.depth)) worst = hit;
    }
    if (!worst) return { ok: true, transform: current, corrected: roomCorrected || attempt > 0 };
    if (!input.correct) {
      return { ok: false, reason: `l'objet dépasserait de ${metres(worst.beyondFace)} la face d'un mur — posez-le contre la face du mur` };
    }
    current = { ...current, position: { x: current.position.x + convertUnit(worst.pushX, "m", unit), y: current.position.y + convertUnit(worst.pushY, "m", unit) } };
  }
  const width = dimensions.width * transform.scale.x, depth = dimensions.depth * transform.scale.y;
  return { ok: false, reason: `l'objet (${metres(width)} × ${metres(depth)}) ne tient pas entre ces murs à cet endroit${mount === "wall" ? "" : " — réduisez-le, tournez-le ou déplacez-le"}` };
}

/** Distance sous laquelle un meuble relâché près d'un mur vient s'y plaquer. */
export const WALL_SNAP_DISTANCE_M = 0.25;
/** Un meuble presque parallèle au mur (à 8° près) est remis d'équerre avant d'y être plaqué ; au-delà,
 *  sa rotation est celle que l'utilisateur a choisie, et seul son coin le plus proche vient au contact. */
export const WALL_SNAP_ALIGN_RAD = (8 * Math.PI) / 180;

/** L'AIMANTATION MURALE D'UN MEUBLE AU SOL : sa face la plus proche — la face ARRIÈRE d'un canapé posé
 *  dos au mur, pas son centre — vient contre la face finie du mur, à quelques millimètres. Calculée sur
 *  l'emprise réelle (dimensions × échelle, rotation) ; un meuble presque parallèle est d'abord remis
 *  d'équerre. Rend `null` quand aucun mur n'est à moins de 25 cm, ou quand l'aimantation ferait entrer
 *  l'objet dans un autre mur (le contrat strict en décide). */
export function snapAgainstWall(input: Omit<PlacementInput, "correct">): { transform: FurnitureTransform; wallId: string } | null {
  const { unit } = input;
  const dimensions = input.asset?.nominalDimensions;
  if (!dimensions || furnitureMount(input.asset) !== "floor") return null;
  const solids = input.walls.filter((wall) => onLevel(wall, input.levelId)).map((wall) => wallSolid(wall, unit)).filter((solid): solid is WallSolid => solid !== null);
  const gapTo = (transform: FurnitureTransform, solid: WallSolid) => {
    const fp = footprintOf(transform, dimensions, unit);
    const rx = fp.cx - solid.sx, ry = fp.cy - solid.sy;
    const along = rx * solid.ax + ry * solid.ay;
    const spread = fp.hw * Math.abs(fp.ux * solid.ax + fp.uy * solid.ay) + fp.hd * Math.abs(fp.vx * solid.ax + fp.vy * solid.ay);
    if (along + spread <= 0 || along - spread >= solid.length) return null;
    const signed = rx * solid.nx + ry * solid.ny, side = signed >= 0 ? 1 : -1;
    const reach = fp.hw * Math.abs(fp.ux * solid.nx + fp.uy * solid.ny) + fp.hd * Math.abs(fp.vx * solid.nx + fp.vy * solid.ny);
    return { gap: Math.abs(signed) - solid.half - reach, side };
  };
  let best: { solid: WallSolid; gap: number } | null = null;
  for (const solid of solids) {
    const measured = gapTo(input.transform, solid);
    if (!measured || measured.gap <= CONTACT_TOLERANCE_M || measured.gap > WALL_SNAP_DISTANCE_M) continue;
    if (!best || measured.gap < best.gap) best = { solid, gap: measured.gap };
  }
  if (!best) return null;
  // D'équerre si c'est presque le cas : l'écart à l'axe du mur, modulo un quart de tour.
  const wallAngle = Math.atan2(best.solid.ay, best.solid.ax);
  const quarter = Math.PI / 2;
  let delta = (input.transform.rotationZ - wallAngle) % quarter;
  if (delta > quarter / 2) delta -= quarter;
  if (delta < -quarter / 2) delta += quarter;
  let transform = Math.abs(delta) <= WALL_SNAP_ALIGN_RAD ? { ...input.transform, rotationZ: input.transform.rotationZ - delta } : input.transform;
  const measured = gapTo(transform, best.solid);
  if (!measured || measured.gap <= CONTACT_TOLERANCE_M) return null;
  const move = measured.gap - REST_CLEARANCE_M;
  transform = { ...transform, position: {
    x: transform.position.x - convertUnit(best.solid.nx * measured.side * move, "m", unit),
    y: transform.position.y - convertUnit(best.solid.ny * measured.side * move, "m", unit),
  } };
  const checked = resolveFurniturePlacement({ ...input, transform, correct: false });
  return checked.ok ? { transform: checked.transform, wallId: best.solid.id } : null;
}

/** Une face REGARDE la pièce quand le point situé 30 cm devant elle est dans son contour. Le centre
 *  de l'objet ne suffit pas : le contour réel d'une pièce est souvent en retrait de quelques
 *  centimètres par rapport à la face finie du mur, et un miroir bien posé a son centre juste dehors. */
const ROOM_FACING_PROBE_M = 0.3;
function facesRoom(centre: Coordinate, normal: Coordinate, polygon: Coordinate[]): boolean {
  return pointInPolygon({ x: centre.x + normal.x * ROOM_FACING_PROBE_M, y: centre.y + normal.y * ROOM_FACING_PROBE_M }, polygon);
}

/** OÙ POSER UN OBJET MURAL : sur la face finie du mur le plus proche de `near`, là où il tient sans
 *  chevaucher une porte ou une fenêtre, tourné vers la pièce. La hauteur n'est pas touchée. Rend
 *  `null` quand aucun mur du niveau ne peut le recevoir. */
export function mountOnNearestWall(input: {
  near: Coordinate;
  dimensions: FurnitureNominalDimensions;
  scale: { x: number; y: number; z: number };
  walls: Wall[];
  openings?: Opening[];
  levelId?: string;
  unit: PlanUnit;
  /** La pièce ouverte : l'objet n'est posé que sur une face qui REGARDE cette pièce. Sans elle, un
   *  point lâché de l'autre côté d'une cloison accrochait le miroir dans la pièce voisine, ou sur la
   *  face arrière du mur — il « disparaissait ». */
  room?: { polygon: Coordinate[] } | null;
  /** Le mur et la face que l'objet occupe déjà : sur CE mur, il ne change jamais de face. */
  keep?: { wallId: string; side: 1 | -1 } | null;
}): { position: Coordinate; rotationZ: number; wallId: string } | null {
  const { unit } = input;
  const px = toMeters(input.near.x, unit), py = toMeters(input.near.y, unit);
  const roomPolygon = input.room?.polygon && input.room.polygon.length >= 3 ? input.room.polygon.map((point) => ({ x: toMeters(point.x, unit), y: toMeters(point.y, unit) })) : null;
  const halfWidth = (input.dimensions.width * input.scale.x) / 2, halfDepth = (input.dimensions.depth * input.scale.y) / 2;
  let best: { distance: number; position: Coordinate; rotationZ: number; wallId: string } | null = null;
  for (const wall of input.walls.filter((candidate) => onLevel(candidate, input.levelId))) {
    const solid = wallSolid(wall, unit);
    if (!solid || solid.length < 2 * halfWidth + 0.02) continue;
    // Les baies de CE mur : l'objet ne se pose pas devant une ouverture.
    const blocked = (input.openings ?? []).filter((opening) => opening.hostWallId === wall.id).map((opening) => {
      const along = (toMeters(opening.position.x, unit) - solid.sx) * solid.ax + (toMeters(opening.position.y, unit) - solid.sy) * solid.ay;
      const half = toMeters(opening.width ?? opening.estimatedWidth ?? 0, unit) / 2;
      return [along - half, along + half] as const;
    });
    const rx = px - solid.sx, ry = py - solid.sy;
    const signed = rx * solid.nx + ry * solid.ny;
    let along = Math.min(Math.max(rx * solid.ax + ry * solid.ay, halfWidth + 0.01), solid.length - halfWidth - 0.01);
    // Glisser hors d'une ouverture, du côté le plus proche, si le mur le permet.
    for (const [from, to] of blocked) {
      if (along + halfWidth <= from || along - halfWidth >= to) continue;
      const left = from - halfWidth - 0.02, right = to + halfWidth + 0.02;
      const candidates = [left, right].filter((value) => value >= halfWidth + 0.01 && value <= solid.length - halfWidth - 0.01
        && blocked.every(([a, b]) => value + halfWidth <= a || value - halfWidth >= b));
      if (candidates.length === 0) { along = Number.NaN; break; }
      along = candidates.sort((a, b) => Math.abs(a - along) - Math.abs(b - along))[0];
    }
    if (!Number.isFinite(along)) continue;
    const offset = solid.half + halfDepth + REST_CLEARANCE_M;
    let side: 1 | -1 = input.keep?.wallId === wall.id ? input.keep.side : signed >= 0 ? 1 : -1;
    let cx = solid.sx + solid.ax * along + solid.nx * side * offset;
    let cy = solid.sy + solid.ay * along + solid.ny * side * offset;
    if (roomPolygon && !facesRoom({ x: cx, y: cy }, { x: solid.nx * side, y: solid.ny * side }, roomPolygon)) {
      // Mauvaise face pour cette pièce : l'autre face, si ELLE regarde la pièce ; sinon ce mur
      // n'appartient pas à la pièce et ne reçoit rien.
      side = side === 1 ? -1 : 1;
      cx = solid.sx + solid.ax * along + solid.nx * side * offset;
      cy = solid.sy + solid.ay * along + solid.ny * side * offset;
      if (!facesRoom({ x: cx, y: cy }, { x: solid.nx * side, y: solid.ny * side }, roomPolygon)) continue;
    }
    const distance = Math.hypot(cx - px, cy - py);
    if (best && distance >= best.distance) continue;
    // L'avant de l'objet (son axe local +Y) regarde la pièce : v = (-sin r, cos r) = côté du mur.
    const nx = solid.nx * side, ny = solid.ny * side;
    best = { distance, position: { x: convertUnit(cx, "m", unit), y: convertUnit(cy, "m", unit) }, rotationZ: Math.atan2(-nx, ny), wallId: wall.id };
  }
  return best ? { position: best.position, rotationZ: best.rotationZ, wallId: best.wallId } : null;
}

/** LE RAIL D'UN OBJET MURAL : le mur qui le porte, la face qu'il occupe, et l'intervalle utile le
 *  long de ce mur. Un miroir n'est pas un objet libre en X/Y/Z : pendant un geste, il ne quitte ni
 *  son mur ni sa face, et s'arrête aux extrémités. Toutes les longueurs sont en mètres. */
export interface WallMountRail {
  wallId: string;
  side: 1 | -1;
  along: number;
  minAlong: number;
  maxAlong: number;
  start: Coordinate;
  axis: Coordinate;
  /** Normale de la face occupée, tournée vers la pièce. */
  normal: Coordinate;
  offset: number;
  blocked: Array<readonly [number, number]>;
  halfWidth: number;
}

/** Le mur qui porte DÉJÀ l'objet : celui dont une face est la plus proche de son centre. `null` quand
 *  aucun mur du niveau n'est à moins de 60 cm — l'objet n'est alors pas accroché. */
export function wallMountRail(input: { position: Coordinate; dimensions: FurnitureNominalDimensions; scale: { x: number; y: number; z: number }; walls: Wall[]; openings?: Opening[]; levelId?: string; unit: PlanUnit }): WallMountRail | null {
  const { unit } = input;
  const px = toMeters(input.position.x, unit), py = toMeters(input.position.y, unit);
  const halfWidth = (input.dimensions.width * input.scale.x) / 2, halfDepth = (input.dimensions.depth * input.scale.y) / 2;
  let best: { gap: number; rail: WallMountRail } | null = null;
  for (const wall of input.walls.filter((candidate) => onLevel(candidate, input.levelId))) {
    const solid = wallSolid(wall, unit);
    if (!solid || solid.length < 2 * halfWidth + 0.02) continue;
    const rx = px - solid.sx, ry = py - solid.sy;
    const along = rx * solid.ax + ry * solid.ay;
    if (along < -0.05 || along > solid.length + 0.05) continue;
    const signed = rx * solid.nx + ry * solid.ny;
    const offset = solid.half + halfDepth + REST_CLEARANCE_M;
    const gap = Math.abs(Math.abs(signed) - offset);
    if (gap > 0.6 || (best && gap >= best.gap)) continue;
    const side: 1 | -1 = signed >= 0 ? 1 : -1;
    // UN MUR DESSINÉ EN PLUSIEURS SEGMENTS ALIGNÉS reste un seul mur pour l'objet : les segments de
    // même axe et de même épaisseur qui se touchent prolongent le rail (et apportent leurs baies).
    let low = 0, high = solid.length;
    const merged = new Set<string>([wall.id]);
    const others = input.walls.filter((candidate) => candidate.id !== wall.id && onLevel(candidate, input.levelId)).map((candidate) => ({ wall: candidate, solid: wallSolid(candidate, unit) })).filter((item): item is { wall: Wall; solid: WallSolid } => item.solid !== null);
    for (let grown = true; grown;) {
      grown = false;
      for (const item of others) {
        if (merged.has(item.wall.id) || Math.abs(item.solid.half - solid.half) > 0.03) continue;
        const ends = [[item.solid.sx, item.solid.sy], [item.solid.sx + item.solid.ax * item.solid.length, item.solid.sy + item.solid.ay * item.solid.length]].map(([x, y]) => ({ u: (x - solid.sx) * solid.ax + (y - solid.sy) * solid.ay, v: (x - solid.sx) * solid.nx + (y - solid.sy) * solid.ny }));
        if (ends.some((end) => Math.abs(end.v) > 0.03)) continue;
        const from = Math.min(ends[0].u, ends[1].u), to = Math.max(ends[0].u, ends[1].u);
        if (from > high + 0.05 || to < low - 0.05) continue;
        low = Math.min(low, from); high = Math.max(high, to); merged.add(item.wall.id); grown = true;
      }
    }
    const blocked = (input.openings ?? []).filter((opening) => opening.hostWallId !== undefined && merged.has(opening.hostWallId)).map((opening) => {
      const centre = (toMeters(opening.position.x, unit) - solid.sx) * solid.ax + (toMeters(opening.position.y, unit) - solid.sy) * solid.ay;
      const half = toMeters(opening.width ?? opening.estimatedWidth ?? 0, unit) / 2;
      return [centre - half, centre + half] as const;
    });
    // LES EXTRÉMITÉS UTILES : le bout du mur, mais aussi tout autre mur qui vient buter sur cette face
    // (angle de pièce, cloison en T). Le miroir s'arrête contre lui — au-delà, c'est une autre pièce.
    let minAlong = low + halfWidth + 0.01, maxAlong = high - halfWidth - 0.01;
    const clampedAlong = Math.min(Math.max(along, minAlong), maxAlong);
    for (const { wall: other, solid: otherSolid } of others) {
      if (merged.has(other.id)) continue;
      const corners = [[0, -1], [0, 1], [1, -1], [1, 1]].map(([t, n]) => {
        const x = otherSolid.sx + otherSolid.ax * otherSolid.length * t + otherSolid.nx * otherSolid.half * n - solid.sx;
        const y = otherSolid.sy + otherSolid.ay * otherSolid.length * t + otherSolid.ny * otherSolid.half * n - solid.sy;
        return { u: x * solid.ax + y * solid.ay, v: (x * solid.nx + y * solid.ny) * side };
      });
      const vMin = Math.min(...corners.map((corner) => corner.v)), vMax = Math.max(...corners.map((corner) => corner.v));
      // Ne gêne que s'il traverse la bande occupée par l'objet devant la face.
      if (vMax <= offset - halfDepth + CONTACT_TOLERANCE_M || vMin >= offset + halfDepth - CONTACT_TOLERANCE_M) continue;
      const near = corners.filter((corner) => corner.v <= offset + halfDepth + Math.max(otherSolid.half * 2, 0.05));
      const band = near.length > 0 ? near : corners;
      const from = Math.min(...band.map((corner) => corner.u)) - halfWidth - REST_CLEARANCE_M;
      const to = Math.max(...band.map((corner) => corner.u)) + halfWidth + REST_CLEARANCE_M;
      if (to <= clampedAlong) minAlong = Math.max(minAlong, to);
      else if (from >= clampedAlong) maxAlong = Math.min(maxAlong, from);
    }
    if (minAlong > maxAlong) continue;
    best = { gap, rail: { wallId: wall.id, side, along, minAlong, maxAlong, start: { x: solid.sx, y: solid.sy }, axis: { x: solid.ax, y: solid.ay }, normal: { x: solid.nx * side, y: solid.ny * side }, offset, blocked, halfWidth } };
  }
  return best?.rail ?? null;
}

/** L'abscisse d'un point (mètres) le long du rail. */
export function alongWallRail(rail: WallMountRail, point: Coordinate): number {
  return (point.x - rail.start.x) * rail.axis.x + (point.y - rail.start.y) * rail.axis.y;
}

/** La position sur le rail pour l'abscisse demandée, BORNÉE aux extrémités utiles du mur. `null`
 *  quand elle recouvrirait une porte ou une fenêtre : l'objet reste alors à sa dernière position
 *  valide. Rend des mètres ; `rotationZ` regarde la pièce. */
export function placeOnWallRail(rail: WallMountRail, requestedAlong: number): { position: Coordinate; rotationZ: number; along: number } | null {
  if (!Number.isFinite(requestedAlong)) return null;
  let along = Math.min(Math.max(requestedAlong, rail.minAlong), rail.maxAlong);
  const free = (value: number) => value >= rail.minAlong - 1e-9 && value <= rail.maxAlong + 1e-9 && rail.blocked.every(([from, to]) => value + rail.halfWidth <= from + 1e-9 || value - rail.halfWidth >= to - 1e-9);
  if (!free(along)) {
    // Devant une baie : il s'arrête contre le tableau le plus proche du doigt, et passe de l'autre
    // côté quand le doigt a franchi le milieu de la baie. Aucun côté libre : dernière position valide.
    const sides = rail.blocked.filter(([from, to]) => along + rail.halfWidth > from && along - rail.halfWidth < to)
      .flatMap(([from, to]) => [from - rail.halfWidth - 0.02, to + rail.halfWidth + 0.02]).filter(free)
      .sort((a, b) => Math.abs(a - requestedAlong) - Math.abs(b - requestedAlong));
    if (sides.length === 0) return null;
    along = sides[0];
  }
  return {
    position: { x: rail.start.x + rail.axis.x * along + rail.normal.x * rail.offset, y: rail.start.y + rail.axis.y * along + rail.normal.y * rail.offset },
    rotationZ: Math.atan2(-rail.normal.x, rail.normal.y),
    along,
  };
}

/** Au-delà de cet écart à la face de son mur, le point demandé désigne clairement un AUTRE mur. */
export const WALL_REHANG_DISTANCE_M = 0.75;

/** DÉPLACER UN OBJET MURAL — le seul chemin, pour le doigt, les flèches, les champs et le gizmo.
 *  Tant que le point demandé reste près de son mur, l'objet GLISSE sur ce mur, sur la même face,
 *  borné aux extrémités ; une flèche « gauche » qui pointe à travers la cloison ne le fait donc plus
 *  passer sur la face arrière (il « disparaissait »). Un point franchement ailleurs le raccroche sur
 *  le mur le plus proche — mais seulement sur une face qui regarde la pièce ouverte. `null` : rien
 *  de valide, l'objet garde sa dernière position. */
export function moveWallMounted(input: {
  current: Coordinate;
  requested: Coordinate;
  dimensions: FurnitureNominalDimensions;
  scale: { x: number; y: number; z: number };
  walls: Wall[];
  openings?: Opening[];
  levelId?: string;
  unit: PlanUnit;
  room?: { polygon: Coordinate[] } | null;
}): { position: Coordinate; rotationZ: number; wallId: string } | null {
  const { unit } = input;
  const rail = wallMountRail({ position: input.current, dimensions: input.dimensions, scale: input.scale, walls: input.walls, openings: input.openings, levelId: input.levelId, unit });
  if (![input.requested.x, input.requested.y].every(Number.isFinite)) return null;
  const requested = { x: toMeters(input.requested.x, unit), y: toMeters(input.requested.y, unit) };
  // Un objet déjà PERDU (accroché hors de la pièce ouverte par l'ancien comportement) n'a pas de rail
  // à respecter : le premier déplacement le ramène sur un mur de la pièce.
  const roomPolygon = input.room?.polygon && input.room.polygon.length >= 3 ? input.room.polygon.map((point) => ({ x: toMeters(point.x, unit), y: toMeters(point.y, unit) })) : null;
  const lost = roomPolygon !== null && rail !== null && !facesRoom({ x: toMeters(input.current.x, unit), y: toMeters(input.current.y, unit) }, rail.normal, roomPolygon);
  if (rail && !lost) {
    const fromFace = Math.abs((requested.x - rail.start.x) * rail.normal.x + (requested.y - rail.start.y) * rail.normal.y - rail.offset);
    if (fromFace <= WALL_REHANG_DISTANCE_M) {
      const wanted = alongWallRail(rail, requested);
      const placed = placeOnWallRail(rail, wanted);
      return placed ? { position: { x: convertUnit(placed.position.x, "m", unit), y: convertUnit(placed.position.y, "m", unit) }, rotationZ: placed.rotationZ, wallId: rail.wallId } : null;
    }
  }
  return mountOnNearestWall({ near: input.requested, dimensions: input.dimensions, scale: input.scale, walls: input.walls, openings: input.openings, levelId: input.levelId, unit, room: input.room, keep: rail && !lost ? { wallId: rail.wallId, side: rail.side } : null });
}
