"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Html } from "@react-three/drei";
import { planToWorldCoordinate, toMeters } from "@/lib/3d/coordinates";
import { segmentMidpoint, wallExtrusionDimensions } from "@/lib/3d/geometry";
import { isLevelVisible } from "@/lib/3d/level-visibility";
import { selectionWallId } from "@/lib/3d/selection";
import type { LevelVisibility, SceneSelection } from "@/lib/3d/types";
import type { SceneEditMode } from "@/lib/3d/entity-panel-view";
import type { Opening, PlanUnit, ProjectPlan, Room, Wall } from "@/types";

const LENGTH_FORMATTERS = { fr: new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), en: new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) };
const AREA_FORMATTERS = { fr: new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), en: new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };

function formatMeters(value: number, locale: "fr" | "en"): string { return `${LENGTH_FORMATTERS[locale].format(value)} m`; }

/** Étiquette de longueur d'un mur, à son milieu, légèrement au-dessus de sa tête (étape "FINITION
 *  DU WORKFLOW CORE", point 4) — jamais superposée à la géométrie du mur elle-même. Un "≈" indique
 *  une épaisseur estimée (thicknessStatus === "unknown", même critère que EntityPropertiesPanel,
 *  qui affiche déjà "(estimée)" dans ce cas) : la LONGUEUR reste toujours une valeur mesurée, seule
 *  l'épaisseur peut être une preview — jamais présentée comme confirmée. */
function WallLabel({ wall, unit }: { wall: Wall; unit: PlanUnit }) {
  const ui = useTranslations();

  const dimensions = wallExtrusionDimensions(wall, unit);
  const midpoint = segmentMidpoint(wall.start, wall.end);
  const position = planToWorldCoordinate(midpoint, unit, toMeters(wall.baseElevationZ, unit) + dimensions.height + 0.12);
  const estimated = wall.thicknessStatus === "unknown";
  return <group position={[position.x, position.y, position.z]}><Html center zIndexRange={[10, 0]}><span className={`dimension-label${estimated ? " is-estimated" : ""}`}>{ui(formatMeters(dimensions.length, ui.locale))}{estimated && <span className="dimension-badge" title={ui("Épaisseur du mur estimée, à confirmer")}>≈</span>}</span></Html></group>;
}

function OpeningLabel({ opening, unit }: { opening: Opening; unit: PlanUnit }) {
  const ui = useTranslations();

  const width = opening.width ?? opening.estimatedWidth;
  if (width === undefined) return null;
  const estimated = opening.width === undefined;
  const position = planToWorldCoordinate(opening.position, unit, toMeters(opening.elevationZ ?? 0, unit) + toMeters(opening.height ?? 0, unit) + 0.18);
  return <group position={[position.x, position.y, position.z]}><Html center zIndexRange={[10, 0]}><span className={`dimension-label dimension-label-opening${estimated ? " is-estimated" : ""}`}>{ui(formatMeters(toMeters(width, unit), ui.locale))}{estimated && <span className="dimension-badge" title={ui("Largeur estimée, à confirmer")}>≈</span>}</span></Html></group>;
}

/** Dimensions principales d'une pièce (Mode Simple ET Pro, voir le rapport d'étape) : largeur ×
 *  profondeur quand connues (Room.dimensions), sinon la surface estimée déjà calculée ailleurs
 *  (PlanAnalysisResult/planSummary) — jamais une valeur inventée quand aucune des deux n'est
 *  disponible. */
function RoomLabel({ room, unit }: { room: Room; unit: PlanUnit }) {
  const ui = useTranslations();

  const position = planToWorldCoordinate(room.position, unit, 0.08);
  const label = room.dimensions ? `${formatMeters(toMeters(room.dimensions.width, unit), ui.locale)} × ${formatMeters(toMeters(room.dimensions.height, unit), ui.locale)}` : room.estimatedArea !== undefined ? `≈ ${AREA_FORMATTERS[ui.locale].format(room.estimatedArea)} m²` : null;
  if (!label) return null;
  return <group position={[position.x, position.y, position.z]}><Html center zIndexRange={[10, 0]}><span className="dimension-label dimension-label-room">{room.name} · {ui(label)}</span></Html></group>;
}

/** "Afficher les cotes" (étape "FINITION DU WORKFLOW CORE", point 4) : Mode Simple = uniquement les
 *  dimensions des pièces + le mur/l'ouverture actuellement SÉLECTIONNÉ (jamais tous les murs à la
 *  fois, pour ne jamais surcharger l'écran) ; Mode Pro = tous les murs et toutes les ouvertures, en
 *  plus des pièces. Ne modifie jamais la géométrie ni la sélection : purement un calque d'affichage. */
export function DimensionsOverlay({ plan, walls, openings, mode, selection, activeLevelId }: { plan: ProjectPlan; walls: Wall[]; openings: Opening[]; mode: SceneEditMode; selection: SceneSelection | null; activeLevelId: LevelVisibility }) {
  const unit = plan.unit;
  const visibleWalls = walls.filter((wall) => isLevelVisible(wall.levelId, activeLevelId));
  const visibleOpenings = openings.filter((opening) => isLevelVisible(opening.levelId, activeLevelId));
  const visibleRooms = plan.rooms.filter((room) => isLevelVisible(room.levelId, activeLevelId));

  if (mode === "pro") {
    return <group name="dimensions-overlay">
      {visibleWalls.map((wall) => <WallLabel key={wall.id} wall={wall} unit={unit} />)}
      {visibleOpenings.map((opening) => <OpeningLabel key={opening.id} opening={opening} unit={unit} />)}
      {visibleRooms.map((room) => <RoomLabel key={room.id} room={room} unit={unit} />)}
    </group>;
  }

  // Mode Simple : seul le mur/l'ouverture sélectionné affiche sa cote (en plus des pièces, toujours
  // affichées) — voir selectionWallId, qui résout une sélection de SEGMENT de mur vers son mur
  // source (même mur, jamais une longueur de segment tronquée par une ouverture).
  const selectedWallId = selectionWallId(plan, selection);
  const selectedWall = selectedWallId ? visibleWalls.find((wall) => wall.id === selectedWallId) : undefined;
  const selectedOpening = selection && (selection.entityType === "door" || selection.entityType === "window") ? visibleOpenings.find((opening) => opening.id === selection.entityId) : undefined;
  return <group name="dimensions-overlay">
    {selectedWall && <WallLabel wall={selectedWall} unit={unit} />}
    {selectedOpening && <OpeningLabel opening={selectedOpening} unit={unit} />}
    {visibleRooms.map((room) => <RoomLabel key={room.id} room={room} unit={unit} />)}
  </group>;
}
