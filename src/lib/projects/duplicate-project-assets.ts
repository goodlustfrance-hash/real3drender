import type { SavedProject } from "./project-store.ts";
import type { MediaStorage } from "../media/media-storage.ts";
import type { ProjectDocumentFileStore } from "./project-document-store.ts";
import type { ProjectIdeaStore } from "./project-idea-store.ts";

/** Copies only files referenced by the project, before publishing its JSON. Render history is
 * independent and is not duplicated. A missing source aborts rather than creating a broken copy. */
export function createProjectAssetDuplicator(media: MediaStorage, documents: ProjectDocumentFileStore, ideas?: Pick<ProjectIdeaStore, "copy" | "removeProject">) {
  return async (source: SavedProject, duplicate: SavedProject): Promise<() => Promise<void>> => {
    const keys: string[] = [];
    const cleanup = async () => {
      await Promise.allSettled(keys.map(key => media.delete(key)));
      await documents.removeProject({ userId: source.userId, projectId: duplicate.id });
      await ideas?.removeProject({ userId: source.userId, projectId: duplicate.id });
    };
    try {
      const copied = new Map<string, string>();
      for (const point of duplicate.edits?.edits.tour ?? []) {
        if (!point.panoramaUrl?.startsWith("/api/projects/")) continue;
        const match = /^\/api\/projects\/([A-Za-z0-9_-]+)\/panoramas\/([a-f0-9-]{36}\.jpg)$/.exec(point.panoramaUrl);
        if (!match || match[1] !== source.id) throw new Error("PANORAMA_SOURCE_INVALID");
        const [, , file] = match;
        if (!copied.has(file)) {
          const image = await media.read(`${source.userId}/${source.id}/panoramas/${file}`);
          if (!image) throw new Error("PANORAMA_SOURCE_MISSING");
          const key = `${source.userId}/${duplicate.id}/panoramas/${file}`;
          keys.push(key);
          await media.put(key, image);
          copied.set(file, `/api/projects/${duplicate.id}/panoramas/${file}`);
        }
        point.panoramaUrl = copied.get(file)!;
      }
      const documentIds = new Set(duplicate.documents.map(doc => doc.sourceDocumentId ?? doc.id));
      for (const documentId of documentIds) {
        const bytes = await documents.get({ userId: source.userId, projectId: source.id, documentId });
        if (!bytes) throw new Error("DOCUMENT_SOURCE_MISSING");
        await documents.put({ userId: source.userId, projectId: duplicate.id, documentId, bytes });
      }
      duplicate.documents = duplicate.documents.map(doc => ({ ...doc, projectId: duplicate.id }));
      await ideas?.copy({ userId: source.userId, projectId: source.id }, duplicate.id);
      return cleanup;
    } catch (error) { await cleanup(); throw error; }
  };
}
