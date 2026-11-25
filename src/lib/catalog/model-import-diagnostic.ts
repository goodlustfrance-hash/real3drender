/** Local support information only: no filename, URI, model contents, token or user data. */
export interface ModelImportDiagnostic {
  revision: "2026-10-27.2";
  format: "glb" | "gltf" | "unknown";
  bytes: number;
  code: string;
  path: string;
  expected?: number;
  actual?: number;
  counts?: Partial<Record<"buffers" | "bufferViews" | "images" | "meshes" | "nodes" | "scenes" | "accessors", number>>;
}

export interface ModelValidationFailure { error: string; diagnostic: ModelImportDiagnostic }

export class ModelImportValidationError extends Error {
  readonly diagnostic: ModelImportDiagnostic;
  constructor(failure: ModelValidationFailure) {
    super(failure.error);
    this.name = "ModelImportValidationError";
    this.diagnostic = failure.diagnostic;
  }
}

export function formatModelImportDiagnostic(value: ModelImportDiagnostic): string {
  // Explicit fields prevent future additions to an Error or source document being copied.
  const counts: ModelImportDiagnostic["counts"] = {};
  for (const key of ["buffers", "bufferViews", "images", "meshes", "nodes", "scenes", "accessors"] as const) {
    const count = value.counts?.[key];
    if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) counts[key] = count;
  }
  return JSON.stringify({
    diagnostic: value.revision, format: value.format, bytes: value.bytes,
    code: value.code, path: value.path,
    ...(Number.isFinite(value.expected) ? { expected: value.expected } : {}),
    ...(Number.isFinite(value.actual) ? { actual: value.actual } : {}),
    ...(Object.keys(counts).length ? { counts } : {}),
  }, null, 2);
}
