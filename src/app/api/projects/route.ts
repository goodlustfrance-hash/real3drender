import { requireUser } from "../../../lib/auth/session.ts";
import { createCreateProjectHandler } from "../../../lib/projects/create-project-handler.ts";
import { projectStore } from "../../../lib/projects/project-store.ts";

// La logique elle-même vit dans create-project-handler.ts (testable en Node nu) : ce fichier ne
// fait qu'assembler la session cookie réelle et le store fichier réel attendus par Next.js pour
// une route App Router (même principe que src/app/api/plans/analyze/route.ts).
export const POST = createCreateProjectHandler({ requireUser, store: projectStore });
