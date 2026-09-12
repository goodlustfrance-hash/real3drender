import { requireUser } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { projectStore } from "@/lib/projects/project-store";
import { buildArchitecturalCompleteness } from "@/lib/architecture/completeness";
import { applyAssistedDecision, assistedQuestions, storedDecisions, undoLastAssistedDecision, type AssistedAnswer } from "@/lib/architecture/assisted-review";

// PARCOURS ASSISTÉ — ENREGISTRER UNE DÉCISION, OU ANNULER LA DERNIÈRE.
//
// Même forme que la route de résolution architecturale voisine, volontairement : session exigée,
// projet lu POUR CET UTILISATEUR (jamais par identifiant seul), plan recalculé, complétude
// reconstruite, sauvegarde vérifiée propriétaire. Ce qui change est la question posée, pas la
// sécurité.
//
// Le serveur ne fait JAMAIS confiance à la question envoyée par le navigateur : il la recalcule à
// partir du plan qu'il vient de lire et ne retient que celle dont l'identifiant correspond. Sans
// cela, une requête forgée pourrait désigner des murs arbitraires à supprimer.
const ERRORS = ["ANSWER_NOT_ALLOWED_FOR_QUESTION", "ALREADY_DECIDED", "ACTOR_REQUIRED"];

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const project = await projectStore.getForUser(id, user.userId);
    if (!project?.plan) return Response.json({ error: "Projet introuvable." }, { status: 404 });

    const body = await request.json() as { action?: string; questionId?: string; answer?: string };
    let plan = project.plan;

    if (body.action === "undo") {
      // Annuler ne peut jamais échouer sur « rien à annuler » : le plan revient tel quel (§5).
      plan = undoLastAssistedDecision(plan);
    } else {
      const question = assistedQuestions(plan, storedDecisions(plan)).find((candidate) => candidate.id === body.questionId);
      if (!question) return Response.json({ error: "QUESTION_UNKNOWN" }, { status: 409 });
      plan = applyAssistedDecision(plan, question, body.answer as AssistedAnswer, user.userId, new Date().toISOString());
    }

    // La couverture doit BOUGER après une correction (§10) : elle est relue du rapport, qui est donc
    // reconstruit ici, jamais laissé dans son état d'avant la décision.
    plan.architecturalCompleteness = buildArchitecturalCompleteness(plan, plan.architecturalCompleteness?.entries ?? [], plan.architecturalCompleteness?.coverage ?? []);
    await projectStore.savePlanIfOwned(id, user.userId, plan);
    return Response.json({ plan, remaining: assistedQuestions(plan, storedDecisions(plan)).length });
  } catch (error) {
    const known = error instanceof Error && ERRORS.includes(error.message);
    return Response.json(
      { error: error instanceof AuthError ? "Authentification requise." : known ? (error as Error).message : "Correction non enregistrée." },
      { status: error instanceof AuthError ? 401 : 409 },
    );
  }
}
