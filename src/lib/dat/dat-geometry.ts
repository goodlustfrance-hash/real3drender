// Géométrie du DAT (ticket « COUPES / FAÇADES + DAT PDF », point 6).
//
// Tout ce qui est dessiné dans le DAT vient du VRAI projet : le ProjectPlan analysé plus la couche
// d'éditions du Studio (murs ajoutés/supprimés, toiture, extérieur). Aucun bâtiment de
// démonstration, aucune cote décorative. Ce module ne dessine rien : il produit, en MÈTRES, les
// figures que dat-draw.ts trace ensuite.
//
// Les coupes et les façades produites ici sont DÉRIVÉES DU MODÈLE — c'est-à-dire du bâtiment que
// les plans, puis les coupes importées, ont réellement construit. Elles ne sont donc jamais une
// invention : si le modèle n'a qu'un niveau, la coupe montre un niveau.
import type { Level, Opening, ProjectPlan } from "../../types";
import type { ExteriorObject, RoofDefinition, SceneEdits } from "../3d/types";
import { applyOpeningEdits, applyWallEdits } from "../3d/scene-edits.ts";
import { resolveLevels } from "../3d/levels.ts";
import { toMeters } from "../3d/coordinates.ts";
import { polygonArea } from "../plan-analysis.ts";

export interface Pt { x: number; y: number }
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export interface DatWall { id: string; a: Pt; b: Pt; thickness: number }
export interface DatOpening { id: string; kind: Opening["type"]; center: Pt; width: number; angle: number; elevationZ: number; height: number }
export interface DatRoom { id: string; name: string; area: number; polygon: Pt[] | null; center: Pt; dimensions: { width: number; height: number } | null }
export interface DatLevel { id: string; name: string; elevationZ: number; height: number; heightKnown: boolean; walls: DatWall[]; openings: DatOpening[]; rooms: DatRoom[]; area: number; bounds: Bounds | null }

export interface DatBuilding {
  levels: DatLevel[];
  bounds: Bounds | null;
  roof: RoofDefinition | null;
  exterior: ExteriorObject[];
  /** Altitude du terrain par rapport au 0.00, quand une coupe l'a donnée. 0 sinon — jamais un
   *  décaissement inventé. */
  terrainOffset: number;
  totalArea: number;
  /** Hauteur du bâtiment, du terrain au point le plus haut RÉELLEMENT modélisé. */
  totalHeight: number;
}

const EMPTY_BOUNDS = (): Bounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
const extend = (bounds: Bounds, point: Pt): void => { bounds.minX = Math.min(bounds.minX, point.x); bounds.minY = Math.min(bounds.minY, point.y); bounds.maxX = Math.max(bounds.maxX, point.x); bounds.maxY = Math.max(bounds.maxY, point.y); };
const valid = (bounds: Bounds): Bounds | null => (Number.isFinite(bounds.minX) && bounds.maxX > bounds.minX ? bounds : null);

export const boundsWidth = (bounds: Bounds): number => bounds.maxX - bounds.minX;
export const boundsHeight = (bounds: Bounds): number => bounds.maxY - bounds.minY;

/** Épaisseur de mur retenue pour le dessin : la mesure quand elle existe, l'estimation sinon, et en
 *  dernier recours 0,20 m — une valeur de TRACÉ, jamais présentée comme une cote du projet. */
export const DEFAULT_WALL_THICKNESS_M = 0.2;

export function buildDatBuilding(plan: ProjectPlan, edits: SceneEdits, options: { terrainOffset?: number } = {}): DatBuilding {
  const unit = plan.unit;
  const m = (value: number) => toMeters(value, unit);
  const point = (coordinate: { x: number; y: number }): Pt => ({ x: m(coordinate.x), y: m(coordinate.y) });

  const levels = resolveLevels(plan.levels, edits).filter((level) => !level.hidden);
  const walls = applyWallEdits(plan.walls, edits);
  const openings = applyOpeningEdits([...plan.doors, ...plan.windows, ...plan.openings], edits);
  const wallById = new Map(walls.map((wall) => [wall.id, wall] as const));

  // Un plan sans niveau explicite reste un bâtiment : il est traité comme un unique niveau, comme
  // partout ailleurs dans le produit (voir LevelGroup). Ne jamais refuser de dessiner un projet
  // valide sous prétexte que son analyse n'a pas nommé de niveau.
  const levelList: Array<Pick<Level, "id" | "name" | "elevationZ" | "height" | "heightStatus">> = levels.length > 0
    ? levels
    : [{ id: "level-unique", name: "Niveau", elevationZ: 0, height: 2.7, heightStatus: "preview-default" }];

  const datLevels: DatLevel[] = levelList.map((level) => {
    const levelWalls = walls.filter((wall) => (wall.levelId ?? levelList[0].id) === level.id);
    const bounds = EMPTY_BOUNDS();
    const datWalls: DatWall[] = levelWalls.map((wall) => {
      const a = point(wall.start);
      const b = point(wall.end);
      extend(bounds, a); extend(bounds, b);
      return { id: wall.id, a, b, thickness: m(wall.thickness ?? wall.estimatedThickness ?? 0) || DEFAULT_WALL_THICKNESS_M };
    });
    const datOpenings: DatOpening[] = openings.filter((opening) => (opening.levelId ?? levelList[0].id) === level.id).map((opening) => {
      const host = opening.hostWallId ? wallById.get(opening.hostWallId) : undefined;
      const angle = host ? Math.atan2(m(host.end.y) - m(host.start.y), m(host.end.x) - m(host.start.x)) : 0;
      return {
        id: opening.id,
        kind: opening.type,
        center: point(opening.position),
        width: m(opening.width ?? opening.estimatedWidth ?? 0.9),
        angle,
        elevationZ: opening.elevationZ ?? (opening.type === "window" ? 0.9 : 0),
        height: opening.height ?? (opening.type === "window" ? 1.2 : 2.1),
      };
    });
    const datRooms: DatRoom[] = plan.rooms.filter((room) => (room.levelId ?? levelList[0].id) === level.id).map((room) => {
      const polygon = room.polygon ? room.polygon.map(point) : null;
      // Surface : le polygone quand il existe (mesure réelle du contour), sinon la surface estimée
      // par l'analyse, sinon largeur × hauteur. Jamais une moyenne des trois.
      const area = polygon && polygon.length >= 3
        ? polygonArea(polygon)
        : room.estimatedArea !== undefined
          ? m(1) * m(1) * room.estimatedArea
          : room.dimensions ? m(room.dimensions.width) * m(room.dimensions.height) : 0;
      return {
        id: room.id,
        name: room.name,
        area,
        polygon,
        center: polygon && polygon.length >= 3 ? centroid(polygon) : point(room.position),
        dimensions: room.dimensions ? { width: m(room.dimensions.width), height: m(room.dimensions.height) } : null,
      };
    });
    return {
      id: level.id,
      name: level.name,
      elevationZ: level.elevationZ,
      height: level.height,
      heightKnown: level.heightStatus === "known",
      walls: datWalls,
      openings: datOpenings,
      rooms: datRooms,
      area: datRooms.reduce((total, room) => total + room.area, 0),
      bounds: valid(bounds),
    };
  });

  const global = EMPTY_BOUNDS();
  for (const level of datLevels) {
    if (!level.bounds) continue;
    extend(global, { x: level.bounds.minX, y: level.bounds.minY });
    extend(global, { x: level.bounds.maxX, y: level.bounds.maxY });
  }
  const top = datLevels.reduce((highest, level) => Math.max(highest, level.elevationZ + level.height), 0);
  const roof = edits.roof;
  const terrainOffset = options.terrainOffset ?? 0;
  return {
    levels: datLevels,
    bounds: valid(global),
    roof,
    exterior: edits.exterior,
    terrainOffset,
    totalArea: datLevels.reduce((total, level) => total + level.area, 0),
    totalHeight: top + (roof ? (roof.kind === "flat" ? roof.thickness : roof.ridgeHeight) : 0) - Math.min(0, terrainOffset),
  };
}

function centroid(polygon: Pt[]): Pt {
  const sum = polygon.reduce((accumulator, current) => ({ x: accumulator.x + current.x, y: accumulator.y + current.y }), { x: 0, y: 0 });
  return { x: sum.x / polygon.length, y: sum.y / polygon.length };
}

// --- Coupes -------------------------------------------------------------------------------------

export type SectionAxis = "AA" | "BB";

export interface SectionCut { x: number; thickness: number; from: number; to: number }
export interface SectionOpening { x: number; width: number; bottom: number; top: number; kind: Opening["type"] }
export interface SectionLevelBand { name: string; elevation: number; height: number; heightKnown: boolean; slab: number; from: number; to: number }
export interface SectionFigure {
  axis: SectionAxis;
  label: string;
  /** Axe horizontal réel de la coupe : "x" pour une coupe A-A (le regard va vers +y). */
  horizontal: "x" | "y";
  span: { min: number; max: number };
  terrain: number;
  levels: SectionLevelBand[];
  /** Murs COUPÉS par le plan de coupe, à leur position horizontale réelle. */
  cuts: SectionCut[];
  /** Murs situés DANS le plan de coupe : ils ne sont pas tranchés, ils sont vus de face. Dessinés
   *  en arrière-plan clair — les représenter comme des murs coupés produisait un aplat noir de la
   *  largeur du bâtiment, qui masquait la coupe entière. */
  faces: Array<{ from: number; to: number; base: number; top: number }>;
  /** Ouvertures vues en arrière-plan, à leur altitude réelle. */
  openings: SectionOpening[];
  roof: RoofProfile | null;
  totalHeight: number;
}

export interface RoofProfile { kind: RoofDefinition["kind"]; base: number; ridge: number; from: number; to: number; ridgeAt: number; thickness: number }

const DEFAULT_SLAB_DRAW_M = 0.25;

/** Construit une coupe RÉELLE du modèle : le plan de coupe passe au milieu du bâtiment, dans l'axe
 *  demandé, et l'on ne dessine que ce qu'il rencontre. Aucun élément n'est ajouté « pour faire
 *  joli » : un bâtiment sans toiture définie produit une coupe sans toiture. */
export function buildSection(building: DatBuilding, axis: SectionAxis, slabByLevel: Record<string, number> = {}): SectionFigure | null {
  if (!building.bounds) return null;
  const horizontal = axis === "AA" ? "x" : "y";
  const bounds = building.bounds;
  const span = horizontal === "x" ? { min: bounds.minX, max: bounds.maxX } : { min: bounds.minY, max: bounds.maxY };
  const cutAt = horizontal === "x" ? (bounds.minY + bounds.maxY) / 2 : (bounds.minX + bounds.maxX) / 2;

  const levels: SectionLevelBand[] = [];
  const cuts: SectionCut[] = [];
  const faces: SectionFigure["faces"] = [];
  const openings: SectionOpening[] = [];

  for (const level of building.levels) {
    const slab = slabByLevel[level.id] ?? DEFAULT_SLAB_DRAW_M;
    levels.push({ name: level.name, elevation: level.elevationZ, height: level.height, heightKnown: level.heightKnown, slab, from: span.min, to: span.max });
    for (const wall of level.walls) {
      const across = horizontal === "x" ? [wall.a.y, wall.b.y] : [wall.a.x, wall.b.x];
      const along = horizontal === "x" ? [wall.a.x, wall.b.x] : [wall.a.y, wall.b.y];
      const crosses = Math.min(across[0], across[1]) <= cutAt && Math.max(across[0], across[1]) >= cutAt;
      if (crosses && Math.abs(across[0] - across[1]) > wall.thickness) {
        // Mur perpendiculaire au plan de coupe : il est réellement tranché -> trait plein épais.
        const position = along[0] + ((cutAt - across[0]) / (across[1] - across[0] || 1)) * (along[1] - along[0]);
        cuts.push({ x: position, thickness: wall.thickness, from: level.elevationZ, to: level.elevationZ + level.height });
        continue;
      }
      if (crosses) {
        // Mur parallèle au plan de coupe : vu de face, jamais tranché.
        faces.push({ from: Math.min(along[0], along[1]), to: Math.max(along[0], along[1]), base: level.elevationZ, top: level.elevationZ + level.height });
      }
    }
    for (const opening of level.openings) {
      const across = horizontal === "x" ? opening.center.y : opening.center.x;
      const along = horizontal === "x" ? opening.center.x : opening.center.y;
      if (Math.abs(across - cutAt) > Math.max(1.5, (span.max - span.min) / 4)) continue;
      openings.push({ x: along - opening.width / 2, width: opening.width, bottom: level.elevationZ + opening.elevationZ, top: level.elevationZ + opening.elevationZ + opening.height, kind: opening.kind });
    }
  }

  const top = building.levels.reduce((highest, level) => Math.max(highest, level.elevationZ + level.height), 0);
  const roof = building.roof
    ? { kind: building.roof.kind, base: top, ridge: top + (building.roof.kind === "flat" ? building.roof.thickness : building.roof.ridgeHeight), from: span.min - building.roof.overhang, to: span.max + building.roof.overhang, ridgeAt: (span.min + span.max) / 2, thickness: building.roof.thickness }
    : null;

  return { axis, label: axis === "AA" ? "Coupe A-A" : "Coupe B-B", horizontal, span, terrain: building.terrainOffset, levels, cuts, faces, openings, roof, totalHeight: building.totalHeight };
}

// --- Façades ------------------------------------------------------------------------------------

export type FacadeSide = "nord" | "sud" | "est" | "ouest";
export const FACADE_SIDES: FacadeSide[] = ["nord", "sud", "est", "ouest"];
export const FACADE_LABELS: Record<FacadeSide, string> = { nord: "Façade Nord", sud: "Façade Sud", est: "Façade Est", ouest: "Façade Ouest" };

export interface FacadeFigure {
  side: FacadeSide;
  label: string;
  span: { min: number; max: number };
  terrain: number;
  levels: Array<{ name: string; elevation: number; height: number }>;
  openings: SectionOpening[];
  roof: RoofProfile | null;
  totalHeight: number;
  /** Nombre de murs de façade réellement identifiés : 0 -> la façade n'est PAS produite. */
  wallCount: number;
}

/** Une façade est dérivée du modèle en projetant les murs EXTÉRIEURS de ce côté et leurs
 *  ouvertures. La sélection est explicite : un mur compte comme mur de façade s'il est à peu près
 *  parallèle à la façade ET s'il se trouve sur le bord du bâtiment de ce côté. Quand aucun mur ne
 *  répond à ces deux conditions, la façade n'est pas fabriquée — le DAT dit alors qu'elle n'est pas
 *  dérivable, plutôt que de dessiner un mur qui n'existe pas. */
export function buildFacade(building: DatBuilding, side: FacadeSide, options: { edgeTolerance?: number } = {}): FacadeFigure | null {
  if (!building.bounds) return null;
  const bounds = building.bounds;
  const horizontal: "x" | "y" = side === "nord" || side === "sud" ? "x" : "y";
  const depthAxis: "x" | "y" = horizontal === "x" ? "y" : "x";
  const span = horizontal === "x" ? { min: bounds.minX, max: bounds.maxX } : { min: bounds.minY, max: bounds.maxY };
  const depth = depthAxis === "x" ? { min: bounds.minX, max: bounds.maxX } : { min: bounds.minY, max: bounds.maxY };
  // « Nord » = le haut du plan (y minimal), convention du plan d'architecte avec le nord en haut.
  const edge = side === "nord" || side === "ouest" ? depth.min : depth.max;
  const tolerance = options.edgeTolerance ?? Math.max(0.6, (depth.max - depth.min) * 0.15);

  const levels: FacadeFigure["levels"] = [];
  const openings: SectionOpening[] = [];
  let wallCount = 0;

  for (const level of building.levels) {
    levels.push({ name: level.name, elevation: level.elevationZ, height: level.height });
    const facadeWalls = new Set<string>();
    for (const wall of level.walls) {
      const alongDelta = Math.abs((horizontal === "x" ? wall.b.x - wall.a.x : wall.b.y - wall.a.y));
      const acrossDelta = Math.abs((depthAxis === "x" ? wall.b.x - wall.a.x : wall.b.y - wall.a.y));
      if (alongDelta <= acrossDelta) continue; // mur perpendiculaire à cette façade
      const middle = depthAxis === "x" ? (wall.a.x + wall.b.x) / 2 : (wall.a.y + wall.b.y) / 2;
      if (Math.abs(middle - edge) > tolerance) continue; // mur intérieur, pas un mur de façade
      facadeWalls.add(wall.id);
      wallCount += 1;
    }
    for (const opening of level.openings) {
      const middle = depthAxis === "x" ? opening.center.x : opening.center.y;
      if (Math.abs(middle - edge) > tolerance) continue;
      const along = horizontal === "x" ? opening.center.x : opening.center.y;
      openings.push({ x: along - opening.width / 2, width: opening.width, bottom: level.elevationZ + opening.elevationZ, top: level.elevationZ + opening.elevationZ + opening.height, kind: opening.kind });
    }
  }
  if (wallCount === 0) return null;

  const top = building.levels.reduce((highest, level) => Math.max(highest, level.elevationZ + level.height), 0);
  const roof = building.roof
    ? { kind: building.roof.kind, base: top, ridge: top + (building.roof.kind === "flat" ? building.roof.thickness : building.roof.ridgeHeight), from: span.min - building.roof.overhang, to: span.max + building.roof.overhang, ridgeAt: (span.min + span.max) / 2, thickness: building.roof.thickness }
    : null;

  return { side, label: FACADE_LABELS[side], span, terrain: building.terrainOffset, levels, openings, roof, totalHeight: building.totalHeight, wallCount };
}

/** Échelles normalisées d'un dossier d'architecte. Le DAT choisit toujours la plus GRANDE qui
 *  laisse la figure entière tenir dans son cadre : jamais une échelle arbitraire du type 1:137,
 *  jamais une figure tronquée. */
export const STANDARD_SCALES = [20, 25, 50, 75, 100, 150, 200, 250, 500, 1000, 2000] as const;

export function chooseScale(sizeMeters: { width: number; height: number }, box: { width: number; height: number }): number {
  const pointsPerMeter = pointsPerMeterAt(1); // 1 m à l'échelle 1:1, en points PostScript
  for (const scale of STANDARD_SCALES) {
    if ((sizeMeters.width * pointsPerMeter) / scale <= box.width && (sizeMeters.height * pointsPerMeter) / scale <= box.height) return scale;
  }
  return STANDARD_SCALES[STANDARD_SCALES.length - 1];
}

/** Points par mètre à une échelle donnée : c'est ce qui fait qu'une cote « 1:100 » écrite dans le
 *  cartouche est VRAIE une fois le PDF imprimé au format nominal. */
export function pointsPerMeterAt(scale: number): number { return (1000 * 72 / 25.4) / scale; }
