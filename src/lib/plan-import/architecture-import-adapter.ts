import type { ProjectPlan } from "../../types";

// Interface unique demandée (étape "LAST FUNCTIONAL GAP", point 4) : chaque format réellement
// exploité (SVG, DXF...) implémente cet adapter, jamais un couplage direct entre le reste de
// l'app et un format précis. `convert()` ne fait JAMAIS d'appel IA — une conversion géométrique
// déterministe, contrairement à plan-analysis-service.ts (vision IA sur PDF/PNG/JPG/WEBP).
export interface ArchitectureImportInput { bytes: ArrayBuffer; filename: string; }
export interface ArchitectureImportResult { plan: ProjectPlan; warnings: string[]; }
export interface ArchitectureImportAdapter {
  readonly formatId: string;
  supports(input: { mimeType: string; filename: string }): boolean;
  convert(input: ArchitectureImportInput): Promise<ArchitectureImportResult>;
}

export class ArchitectureImportError extends Error {
  readonly code: "UNSUPPORTED_FORMAT" | "EMPTY_GEOMETRY" | "PARSE_FAILED";
  constructor(code: "UNSUPPORTED_FORMAT" | "EMPTY_GEOMETRY" | "PARSE_FAILED", message: string) {
    super(message);
    this.name = "ArchitectureImportError";
    this.code = code;
  }
}
