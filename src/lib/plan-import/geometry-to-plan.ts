import type { ProjectPlan, Coordinate } from "../../types";
import { normalizeProjectPlan } from "../plan-analysis.ts";
import { roomsFromWalls } from "./rooms-from-walls.ts";

export interface LineSegment2D { start: { x: number; y: number }; end: { x: number; y: number }; layer?: string; }

const DEFAULT_WALL_HEIGHT = 2.5;
const DEFAULT_WALL_THICKNESS = 0.15;
const MIN_SEGMENT_LENGTH = 0.02;

// Conversion géométrique DÉTERMINISTE, partagée par les adapters SVG et DXF (étape "LAST
// FUNCTIONAL GAP", point 4) : un segment de ligne devient un Wall dont l'épaisseur/hauteur ne sont
// JAMAIS marquées "known" (aucun format vectoriel 2D ne les fournit sans plan coté) — confidence
// modérée (0.5) et provenance "imported", jamais confondu avec une analyse IA (confidence propre à
// chaque plan analysé). Segments quasi nuls (< 2cm, bruit de conversion/duplication de tracé)
// ignorés plutôt que transformés en mur invisible.
export function segmentsToWalls(segments: LineSegment2D[], unitScale: number): ProjectPlan["walls"] {
  const walls: ProjectPlan["walls"] = [];
  segments.forEach((segment, index) => {
    const start: Coordinate = { x: segment.start.x * unitScale, y: segment.start.y * unitScale, space: "plan" };
    const end: Coordinate = { x: segment.end.x * unitScale, y: segment.end.y * unitScale, space: "plan" };
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < MIN_SEGMENT_LENGTH) return;
    walls.push({
      id: `wall-imported-${index}`,
      start,
      end,
      estimatedThickness: DEFAULT_WALL_THICKNESS,
      thicknessStatus: "unknown",
      height: DEFAULT_WALL_HEIGHT,
      heightStatus: "preview-default",
      baseElevationZ: 0,
      confidence: 0.5,
      provenance: { source: "imported" },
    });
  });
  return walls;
}

// Construit un ProjectPlan complet et valide à partir des seuls murs extraits (aucune pièce/
// ouverture détectée par une conversion géométrique déterministe — jamais inventées pour paraître
// plus complet). normalizeProjectPlan() (déjà utilisé par le pipeline IA) comble le reste
// (coordinateSystem par défaut, niveau unique "preview-default") : une seule fonction de mise en
// forme finale du ProjectPlan, jamais une seconde logique dupliquée ici.
export function buildImportedPlan(walls: ProjectPlan["walls"], source: { filename: string; mimeType: string }): ProjectPlan {
  // Pièces déduites des boucles fermées de murs (voir rooms-from-walls.ts) : sans elles, un plan
  // importé n'aurait aucune surface de sol, et aucun matériau de sol ne pourrait lui être appliqué.
  const raw = {
    unit: "m",
    rooms: roomsFromWalls(walls),
    walls,
    doors: [],
    windows: [],
    openings: [],
    stairs: [],
    detectedElements: [],
    confidence: 0.5,
    provenance: { source: "imported" },
    source: { filename: source.filename, mimeType: source.mimeType, page: 1, pdfFirstPageOnly: false },
  };
  const plan = normalizeProjectPlan(raw);
  if (!plan) throw new Error("GEOMETRY_TO_PLAN_FAILED");
  return plan;
}
