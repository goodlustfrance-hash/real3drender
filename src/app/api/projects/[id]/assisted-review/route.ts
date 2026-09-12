import { requireUser } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { projectStore } from "@/lib/projects/project-store";
import { buildArchitecturalCompleteness } from "@/lib/architecture/completeness";
import { addUserWall, applyAssistedDecision, assistedQuestions, storedDecisions, undoLastAssistedDecision, type AssistedAnswer } from "@/lib/architecture/assisted-review";
import { recomputeRoomTopology } from "@/lib/architecture/room-topology";
import type { ProjectPlan } from "@/types";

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
const ERRORS = ["ANSWER_NOT_ALLOWED_FOR_QUESTION", "ALREADY_DECIDED", "ACTOR_REQUIRED", "WALL_TOO_SHORT", "INVALID_GEOMETRY"];

/** RECALCUL DES PIÈCES APRÈS MODIFICATION DU GRAPHE — avec la garde qui protège les données.
 *
 *  Le recalcul lui-même vit dans room-topology.ts : il relit les pièces avec le moteur de l'import
 *  (parcours de faces exact, puis inondation) et rend à chaque nouvelle face l'identité de l'ancienne
 *  pièce qu'elle recouvre. Ce qui reste ici est la seule décision qui appartienne à la route : ne
 *  jamais écrire un recalcul qui PERD une pièce. Le mur, lui, est conservé dans tous les cas.
 *
 *  Cette garde n'est plus le mécanisme : elle est le filet. Tant qu'elle en tenait lieu, ajouter un
 *  mur ne pouvait rien séparer du tout. */
function withRecomputedRooms(plan: ProjectPlan): ProjectPlan {
  const topology = recomputeRoomTopology(plan);
  if (topology.lost > 0) return plan;
  return { ...plan, rooms: topology.rooms };
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await context.params;
    const project = await projectStore.getForUser(id, user.userId);
    if (!project?.plan) return Response.json({ error: "Projet introuvable." }, { status: 404 });

    const body = await request.json() as { action?: string; questionId?: string; answer?: string; start?: { x: number; y: number }; end?: { x: number; y: number } };
    let plan = project.plan;

    if (body.action === "add-wall") {
      // AJOUTER CE QUE LE MOTEUR N'A JAMAIS TRACÉ (§6). Le mur entre dans le plan comme les autres,
      // avec une provenance utilisateur — puis les PIÈCES SONT RECALCULÉES sur-le-champ : c'est le
      // seul moyen qu'un mur ajouté sépare réellement deux espaces, plutôt que de flotter dans la
      // scène. Aucun réimport, aucune relance de l'analyse.
      if (!body.start || !body.end) return Response.json({ error: "INVALID_GEOMETRY" }, { status: 409 });
      plan = addUserWall(plan, body.start, body.end, user.userId, new Date().toISOString());

      plan = withRecomputedRooms(plan);
    } else if (body.action === "undo") {
      // Annuler ne peut jamais échouer sur « rien à annuler » : le plan revient tel quel (§5).
      plan = undoLastAssistedDecision(plan);
      // ANNULER UN MUR DOIT REFERMER CE QU'IL AVAIT SÉPARÉ. Sans ce recalcul, le mur disparaissait
      // de la scène mais les deux pièces qu'il avait créées restaient : la topologie ne revenait pas
      // à son état d'avant, elle gardait la trace d'une correction annulée.
      plan = withRecomputedRooms(plan);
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
