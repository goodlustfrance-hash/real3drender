import { requireVerifiedUser } from "../../../../../../lib/auth/session.ts";
import { projectStore } from "../../../../../../lib/projects/project-store.ts";
import { projectAssetStore } from "../../../../../../lib/projects/project-asset-store.ts";
import { createProjectAssetReadHandler } from "../../../../../../lib/projects/project-asset-handler.ts";

export const GET = createProjectAssetReadHandler({ requireUser: requireVerifiedUser, projects: projectStore, assets: projectAssetStore });
