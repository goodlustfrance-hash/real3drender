import type { Coordinate, Opening, ProjectPlan, Provenance, Wall } from "./index.ts";
import type { VectorPlanGeometry, VectorSegment } from "../lib/plan-import/pdf-vector-walls.ts";

/** Evidence stays in the original PDF coordinate system, before level registration. */
export interface PdfArchitectureEvidence {
  /** Ouvrages lus sur ce plan qui ne sont pas des murs : garde-corps de terrasse, pergola, bassin
   *  d'agrément (voir lib/plan-import/terrace-works.ts). Dans le repère de la page, en mètres. */
  works?: import('../lib/plan-import/terrace-works.ts').PlanWorks;
  /** A companion's explicit masonry fill, registered and checked against the primary sheet. */
  filledMasonry?: { page: number; registration: import('../lib/plan-import/raster-symbol-registration.ts').RasterRegistration; faceSupport: number };
  roofTrace?: import('../lib/plan-import/roof-traces.ts').PlanRoofTrace;
  /** Classification amont raster, y compris les faces ambiguës non converties en murs. */
  rasterJoineryDecisions?: import("../lib/plan-import/raster-vectorize.ts").RasterJoineryDecision[];
  /** CLASSIFICATION SÉMANTIQUE DES PRIMITIVES, quand la plume ne triait pas : ce qui a été écarté
   *  de l'appariement des faces de murs et pourquoi, les gammes d'épaisseur que la planche s'est
   *  révélée porter, et les ambiguïtés structurantes restées à trancher par l'utilisateur. Les
   *  primitives elles-mêmes ne sont pas conservées — `segments` les porte déjà. */
  primitiveClassification?: {
    primitives: number;
    structuralSegments: number;
    excluded: Array<{ classification: string; count: number; lengthM: number }>;
    thicknessModes: Array<{ thicknessM: number; lengthM: number }>;
    requiresUserResolution: Array<{ axis: "h" | "v"; fixed: number; lo: number; hi: number; reason: string }>;
  };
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
