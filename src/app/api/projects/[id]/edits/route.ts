import { requireUser } from "../../../../../lib/auth/session.ts";
import { createSaveEditsHandler } from "../../../../../lib/projects/save-edits-handler.ts";
import { projectStore } from "../../../../../lib/projects/project-store.ts";

// La logique elle-même vit dans save-edits-handler.ts (testable en Node nu) : ce fichier ne fait
// qu'assembler la session cookie réelle et le store fichier réel, même principe que
// src/app/api/projects/route.ts et src/app/api/plans/analyze/route.ts.
export const PUT = createSaveEditsHandler({ requireUser, store: projectStore });
