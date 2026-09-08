// POST /api/demo/[slug]/dupliquer (ticket « MES PROJETS ≠ PROJETS DÉMO »).
//
// Un projet démo n'appartient à personne : il n'existe dans aucun store, il n'est donc compté dans
// aucune statistique et ne peut pas être modifié. Ce handler est le SEUL pont entre une démo et un
// compte : il crée un projet personnel ORDINAIRE — même store, même type, même cycle de vie qu'un
// projet importé — et y recopie la géométrie du modèle. Le modèle d'origine, lui, n'est jamais
// modifié : il est reconstruit à chaque fois depuis le code (voir sample-projects.ts).
//
// Aucune dépendance à next/headers : testable en Node nu, la route se contente d'assembler
// requireUser et le vrai projectStore (même principe que project-mutations-handler.ts).
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { SceneEdits } from "../3d/types.ts";
import type { ProjectPlan } from "../../types";
import type { ProjectSourceType } from "../projects/project-types.ts";
import { buildSampleEdits, buildSamplePlan, getSampleProject, type SampleProject } from "./sample-projects.ts";

export interface AdoptSampleStore {
  create(params: { userId: string; name: string; sourceType: ProjectSourceType }): Promise<{ id: string }>;
  savePlanIfOwned(id: string, userId: string, plan: ProjectPlan): Promise<unknown>;
  saveEditsIfOwned(id: string, userId: string, edits: SceneEdits): Promise<unknown>;
}

export interface AdoptSampleDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  store: AdoptSampleStore;
  /** Injectable pour les tests ; en production, c'est toujours le catalogue réel. */
  findSample?: (slug: string) => SampleProject | undefined;
}

/** Nom de la copie : il DIT que ce projet vient d'une démonstration, pour que personne ne le
 *  confonde plus tard avec un dossier client. L'utilisateur reste libre de le renommer. */
export function sampleCopyName(sample: SampleProject): string {
  return `${sample.title} (copie démo)`;
}

export function createAdoptSampleHandler(deps: AdoptSampleDependencies): (request: Request, context: { params: Promise<{ slug: string }> }) => Promise<Response> {
  const findSample = deps.findSample ?? getSampleProject;
  return async function POST(_request: Request, context: { params: Promise<{ slug: string }> }) {
    try {
      const user = await deps.requireUser();
      const { slug } = await context.params;
      const sample = findSample(slug);
      if (!sample) return Response.json({ error: "Projet démo introuvable.", code: "SAMPLE_NOT_FOUND" }, { status: 404 });

      const project = await deps.store.create({ userId: user.userId, name: sampleCopyName(sample), sourceType: "plan-analysis" });
      await deps.store.savePlanIfOwned(project.id, user.userId, buildSamplePlan(sample));
      const edits = buildSampleEdits(sample);
      if (edits) await deps.store.saveEditsIfOwned(project.id, user.userId, edits);
      return Response.json({ projectId: project.id, name: sampleCopyName(sample) }, { status: 201 });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La copie du projet démo a échoué.", code: "SAMPLE_COPY_FAILED" }, { status: 500 });
    }
  };
}
