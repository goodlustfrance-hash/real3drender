import { requireUser } from "../../../../lib/auth/session.ts";
import { createImportGeometryHandler } from "../../../../lib/plan-import/import-geometry-handler.ts";
import { projectStore } from "../../../../lib/projects/project-store.ts";

// requireUser (pas requireVerifiedUser) : contrairement à /api/plans/analyze, cette route ne
// déclenche jamais de fournisseur IA à coût réel (conversion géométrique déterministe SVG/DXF) —
// la vérification d'email ne bloque que les capacités IA (voir session.ts), jamais la connexion
// elle-même ni un import géométrique gratuit.
export const POST = createImportGeometryHandler({ requireUser, projects: projectStore });
