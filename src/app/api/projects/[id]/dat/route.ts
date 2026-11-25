import { requireArchitect as requireUser } from "@/lib/auth/require-architect";
import { projectStore } from "@/lib/projects/project-store";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { renderStore } from "@/lib/render/render-store";
import { cabinetStore } from "@/lib/cabinet/cabinet-store";
import { datStore } from "@/lib/dat/dat-store";
import { createDatGenerateHandler, createDatListHandler } from "@/lib/dat/dat-handler";

const deps = {
  requireUser,
  getProject: async (id: string, userId: string) => {
    const project = await projectStore.getForUser(id, userId);
    return project ? { id: project.id, name: project.name, updatedAt: project.updatedAt, plan: project.plan, edits: project.edits, documents: project.documents, architecture: project.architecture } : null;
  },
  getCabinet: (userId: string) => cabinetStore.get(userId),
  getCabinetLogo: (userId: string) => cabinetStore.getLogo(userId),
  listRenders: async (params: { userId: string; projectId: string }) => (await renderStore.list(params)).map((render) => ({ id: render.id, createdAt: render.createdAt })),
  getRenderFile: async (params: { userId: string; projectId: string; renderId: string }) => {
    const file = await renderStore.getFile(params);
    return file ? { bytes: file.bytes, mimeType: file.metadata.mimeType } : null;
  },
  getDocumentFile: projectDocumentFileStore.get,
  nextVersion: (params: { userId: string; projectId: string }) => datStore.nextVersion(params),
  saveDat: (params: Parameters<typeof datStore.save>[0]) => datStore.save(params),
  listDat: (params: { userId: string; projectId: string }) => datStore.list(params),
  readDat: (params: { userId: string; projectId: string; version: number }) => datStore.read(params),
  authorLabel: (user: { email: string }) => user.email,
};

export const POST = createDatGenerateHandler(deps);
export const GET = createDatListHandler(deps);
