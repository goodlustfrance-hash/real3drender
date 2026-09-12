import { requireUser } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { projectStore } from "@/lib/projects/project-store";
import { buildArchitecturalCompleteness } from "@/lib/architecture/completeness";
import { addUserWall, applyAssistedDecision, assistedQuestions, storedDecisions, undoLastAssistedDecision, type AssistedAnswer } from "@/lib/architecture/assisted-review";
import { roomsFromWalls } from "@/lib/plan-import/rooms-from-walls";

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

      // RECALCUL DES PIÈCES — SOUS CONDITION DE NE RIEN PERDRE.
      //
      // Ajouter un mur doit pouvoir séparer deux espaces : c'est tout l'objet du geste. Mais
      // `roomsFromWalls` repart des seuls murs, alors que les pièces de ce plan peuvent venir d'une
      // autre lecture du dossier. Mesuré au navigateur sur Nighty Nine : le recalcul ramenait 0
      // pièce là où le plan en portait 5 — un mur ajouté effaçait cinq espaces documentés.
      //
      // La règle est donc : on ne remplace que si le recalcul en trouve AU MOINS autant. Un
      // recalcul qui en trouve moins n'est pas une amélioration, et effacer un espace documenté est
      // précisément ce que ce produit s'interdit. Le mur, lui, est conservé dans tous les cas : il
      // sépare la géométrie même si la détection de pièces ne sait pas encore le traduire.
      const recomputed = roomsFromWalls(plan.walls, plan.levels[0]?.id);
      if (recomputed.length >= plan.rooms.length) plan = { ...plan, rooms: recomputed };
    } else if (body.action === "undo") {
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
