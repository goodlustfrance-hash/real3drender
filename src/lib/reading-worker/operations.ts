// CE QUE LE PROCESSUS DE LECTURE SAIT FAIRE. Une seule table, lue des deux côtés : le site y trouve
// la lecture « sur place » (quand le processus à part ne peut pas démarrer), le processus à part y
// trouve la même lecture à exécuter. Les deux ne peuvent donc pas diverger.
import { readRasterImageEvidence, readRasterImagePlan, readVectorPlanPage, VectorPlanError } from "../plan-import/pdf-vector-plan.ts";
import { readSitePlanPage } from "../plan-import/pdf-site-reader.ts";
import { readPageEnrichment } from "../architecture/dossier-marks-reader.ts";
import { extractPdfVectorPage } from "../plan-import/pdf-vector-extract.ts";
import { readFacadeFinishNotes } from "../architecture/facade-finish-reader.ts";
import { readFacadeScreens } from "../architecture/facade-screens.ts";
import type { DocumentaryReference } from "../architecture/documented-presentation.ts";
import type { WorkerFailure } from "./pool.ts";

type Understand = NonNullable<Parameters<typeof readVectorPlanPage>[0]["understand"]>;
export type PdfPageInput = Omit<Parameters<typeof readVectorPlanPage>[0], "understand">;
export type ImagePlanInput = Omit<Parameters<typeof readRasterImagePlan>[0], "loaded">;

export const READING_OPERATIONS = {
  // Une page qui ne se lit pas comme un PDF (pas d'échelle, scan sans traits) est lue comme une image.
  "pdf-page": (input: PdfPageInput, understand?: Understand) => readVectorPlanPage({ ...input, imageFallback: true, ...(understand ? { understand } : {}) }),
  "image-plan": (input: ImagePlanInput) => readRasterImagePlan(input),
  "image-evidence": (input: Parameters<typeof readRasterImageEvidence>[0]) => readRasterImageEvidence(input),
  "page-marks": (input: Parameters<typeof readPageEnrichment>[0]) => readPageEnrichment(input),
  "site-plan": (input: Parameters<typeof readSitePlanPage>[0]) => readSitePlanPage(input),
  // Les matières écrites sur une façade : mentions, flèches, cotes d'altitude (facade-finish-reader.ts).
  "facade-finishes": async (input: { bytes: ArrayBuffer; pageNumber: number; source: DocumentaryReference }) =>
    readFacadeFinishNotes(await extractPdfVectorPage(input.bytes, input.pageNumber), input.source),
  // Lamelles et brise-soleil d'une façade, avec ses arêtes pour la recaler sur le plan (facade-screens.ts).
  "facade-screens": async (input: { bytes: ArrayBuffer; pageNumber: number; source: DocumentaryReference }) =>
    readFacadeScreens(await extractPdfVectorPage(input.bytes, input.pageNumber), input.source),
} as const;

export type ReadingOperation = keyof typeof READING_OPERATIONS;

/** Un refus, réduit à ce qui traverse entre deux processus. */
export function describeFailure(error: unknown): WorkerFailure {
  if (error instanceof VectorPlanError) return { name: "VectorPlanError", message: error.message, code: error.code, detail: error.detail, sourceKind: error.sourceKind };
  return error instanceof Error ? { name: error.name, message: error.message } : { name: "Error", message: String(error) };
}

/** Et le même refus, rendu à sa classe : « Aucune échelle lisible » reste un constat sur la page. */
export function reviveFailure(failure: WorkerFailure): unknown {
  if (failure.name === "VectorPlanError" && failure.code) {
    return new VectorPlanError(failure.code as VectorPlanError["code"], failure.detail ?? failure.message, failure.sourceKind as VectorPlanError["sourceKind"]);
  }
  return Object.assign(new Error(failure.message), { name: failure.name });
}
