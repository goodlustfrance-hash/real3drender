import { requireVerifiedUser } from "../../../../../lib/auth/session.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";
import { projectAssetStore } from "../../../../../lib/projects/project-asset-store.ts";
import { createProjectAssetUploadHandler } from "../../../../../lib/projects/project-asset-handler.ts";

// Même principe que les autres routes de projet : la logique vit dans le handler (testable en Node
// nu), ce fichier n'assemble que les implémentations réelles.
export const POST = createProjectAssetUploadHandler({ requireUser: requireVerifiedUser, projects: projectStore, assets: projectAssetStore });
