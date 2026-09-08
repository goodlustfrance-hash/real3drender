import type { GeometryComparison } from "./geometry-validation.ts";

export interface ArchitectureValidation {
  mode: "shadow";
  potentialVerdict: "ACCEPTED" | "REJECTED" | null;
  calibrated: false;
  status: "measured" | "unavailable";
  comparison?: GeometryComparison;
  archiveErrors: Array<"source" | "output" | "metrics">;
}
export function shadowValidation(comparison?: GeometryComparison): ArchitectureValidation {
  return { mode: "shadow", potentialVerdict: comparison ? comparison.status === "rejected" ? "REJECTED" : "ACCEPTED" : null, calibrated: false, status: comparison ? "measured" : "unavailable", ...(comparison ? { comparison } : {}), archiveErrors: [] };
}
