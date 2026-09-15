import { requireUser } from "../../../../../../lib/auth/session.ts";
import { createRenderFileHandler, createRenderDeleteHandler } from "../../../../../../lib/render/render-handler.ts";
import { renderStore } from "../../../../../../lib/render/render-store.ts";

// Même principe que .../renders/route.ts : la logique vit dans render-handler.ts, ce fichier ne
// fait qu'assembler les implémentations réelles.
export const GET = createRenderFileHandler({ requireUser, renders: renderStore });
export const DELETE = createRenderDeleteHandler({ requireUser, renders: renderStore });

import { createRenderReviewHandler } from "../../../../../../lib/render/render-review-handler.ts";
import { renderEvidenceStore } from "../../../../../../lib/render/render-store.ts";
export const PATCH = createRenderReviewHandler({requireUser,renders:renderStore,evidence:renderEvidenceStore});
