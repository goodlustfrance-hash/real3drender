import type { GeometryComparison } from "./geometry-validation.ts";

export interface ArchitectureValidation {
  mode: "shadow" | "enforced";
  potentialVerdict: "ACCEPTED" | "REJECTED" | null;
  calibrated: false;
  status: "measured" | "unavailable";
  comparison?: GeometryComparison;
  archiveErrors: Array<"source" | "output" | "metrics">;
}
export function shadowValidation(comparison?: GeometryComparison, mode: ArchitectureValidation["mode"] = "shadow"): ArchitectureValidation {
  return { mode, potentialVerdict: comparison?.status === "rejected" ? "REJECTED" : null, calibrated: false, status: comparison ? "measured" : "unavailable", ...(comparison ? { comparison } : {}), archiveErrors: [] };
}
