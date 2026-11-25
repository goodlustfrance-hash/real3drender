import { randomUUID } from "node:crypto";
import type { ProjectStore } from "../projects/project-store.ts";
import type { ProjectDocumentFileStore } from "../projects/project-document-store.ts";
import type { PremiumAnalysisDeps } from "./analysis-handler.ts";

/** Only creates a new proposal. Existing projects and their corrections cannot be overwritten. */
export function createPremiumAnalysisSaver(projects: ProjectStore, files: ProjectDocumentFileStore): PremiumAnalysisDeps["save"] {
  return async ({ userId, name, file, page, plan }) => {
    const source = { ...plan.source, filename: file.name, mimeType: file.type, page, pdfFirstPageOnly: plan.source?.pdfFirstPageOnly ?? false };
    const project = await projects.create({ userId, name, sourceType: "plan-analysis", plan: { ...plan, source } });
    const documentId = randomUUID();
    try {
      await files.put({ userId, projectId: project.id, documentId, bytes: Buffer.from(await file.arrayBuffer()) });
      await projects.saveDocumentsIfOwned(project.id, userId, [{
        id: documentId, projectId: project.id, filename: file.name, mimeType: file.type,
        byteSize: file.size, type: "floor_plan", level: plan.levels?.length === 1 ? plan.levels[0].index : null,
        confirmedByUser: false, confidence: plan.confidence, source: "ai", order: 0,
        analysisStatus: "analyzed", createdAt: new Date().toISOString(),
        ...(file.type === "application/pdf" ? { viewId: `p${page}`, viewName: `Page ${page}` } : {}),
      }]);
      return project.id;
    } catch {
      await files.removeProject({ userId, projectId: project.id });
      await projects.deleteIfOwned(project.id, userId);
      throw new Error("PREMIUM_SAVE_FAILED");
    }
  };
}
