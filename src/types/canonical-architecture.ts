import type { Coordinate, Opening, ProjectPlan, Provenance, Wall } from "./index.ts";
import type { VectorPlanGeometry, VectorSegment } from "../lib/plan-import/pdf-vector-walls.ts";

/** Evidence stays in the original PDF coordinate system, before level registration. */
export interface PdfArchitectureEvidence {
  /** Classification amont raster, y compris les faces ambiguës non converties en murs. */
  rasterJoineryDecisions?: import("../lib/plan-import/raster-vectorize.ts").RasterJoineryDecision[];
  page: number;
  metresPerPoint: number;
  segments: VectorSegment[];
  geometry: VectorPlanGeometry;
  marks?: Array<{ reference: string; position: Coordinate }>;
}
export interface CanonicalMapping {
  sourceWallIds: string[];
  sourceOpeningIds: string[];
  provenance: Provenance[];
  mergeEvidence: Array<{ reason: string; sourceIds: string[]; tracePairs?: string[][]; jambs?: import("../lib/architecture/opening-void-evidence.ts").VoidEvidence["jambs"] }>;
  physicalStatus?: "confirmed" | "strong-unlabelled" | "duplicate" | "ambiguous";
  printedReference?: string;
  canonicalizationStatus: "unique" | "corroborated" | "ambiguous";
  ambiguousWith: string[];
}
export interface CanonicalWall extends Wall { canonical: CanonicalMapping }
export interface CanonicalOpening extends Opening { canonical: CanonicalMapping }
export interface OpeningHostBinding {
  wallLength: number;
  hostWallId: string;
  position: Coordinate;
  positionOnWall?: number;
  width?: number;
}
export interface ArchitecturalSources {
  version: 1;
  /** The exact registered model, before canonicalization. Never used to re-register levels. */
  registered: Pick<ProjectPlan, "walls" | "doors" | "windows" | "openings">;
  levels: Array<{ levelId: string; offset: Coordinate; plan: ProjectPlan }>;
}
