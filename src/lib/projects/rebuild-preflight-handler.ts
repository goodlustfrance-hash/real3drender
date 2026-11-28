import type { ArchitectureAnalysis } from "../architecture/architecture-analysis.ts";
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProjectDocument } from "./project-document.ts";
import { inspectRebuildAiUsage, type RebuildPreflight, type RebuildPreflightDeps, type RebuildPreflightProgress } from "./rebuild-preflight.ts";
import type { PreflightCheck, PreflightChecks } from "./rebuild-preflight-checks.ts";

// « Le bâtiment sera recalculé à partir des documents du dossier » : cette route est ce que le
// Studio interroge AVANT d'afficher cette phrase, pour que la confirmation dise la vérité sur ce
// que le clic va déclencher — y compris une éventuelle dépense (ticket « STUDIO : RELANCER LA
// RECONSTRUCTION DU DOSSIER », points 4 et 5).
//
// Lecture seule : rien n'est enregistré, aucun plan n'est touché, aucun appel payant n'est fait.

export interface RebuildPreflightHandlerDeps extends Omit<RebuildPreflightDeps, "documents" | "getFile" | "documentReadingConfigured" | "onProgress"> {
  requireUser: () => Promise<AuthenticatedUser>;
  getProject: (id: string, userId: string) => Promise<{ id: string; documents: ProjectDocument[]; architecture?: ArchitectureAnalysis | null } | null>;
  getFile: (params: { userId: string; projectId: string; documentId: string }) => Promise<Buffer | null>;
  /** Résolu à CHAQUE requête, jamais au chargement du module : une clé configurée depuis l'admin
   *  change la réponse sans redémarrage. Pour le propriétaire du projet, comme la reconstruction. */
  documentReadingConfigured: (userId: string) => boolean;
  /** DIAGNOSTIC SÉCURISÉ de la configuration d'analyse que la reconstruction utilisera pour ce
   *  propriétaire : fournisseur, capacité, provenance de la clé — jamais la clé, ni un fragment. */
  analysisProvider?: (userId: string) => { capability: "plan-analysis"; provider: string | null; keySource: "personal" | "platform" | "none" };
}

/** Ce que la vérification répond : son bilan, et la configuration d'analyse qui servirait. */
export type RebuildPreflightAnswer = RebuildPreflight & { analysisProvider?: { capability: "plan-analysis"; provider: string | null; keySource: "personal" | "platform" | "none" } };
type PreflightProject = { id: string; documents: ProjectDocument[]; architecture?: ArchitectureAnalysis | null };

/** La vérification elle-même, pour un projet déjà chargé : mêmes lectures que la reconstruction. */
async function inspect(deps: RebuildPreflightHandlerDeps, user: AuthenticatedUser, project: PreflightProject, onProgress?: (progress: RebuildPreflightProgress) => void): Promise<RebuildPreflightAnswer> {
  const preflight: RebuildPreflight = await inspectRebuildAiUsage({
    documents: project.documents,
    architecture: project.architecture,
    getFile: async (documentId) => {
      const bytes = await deps.getFile({ userId: user.userId, projectId: project.id, documentId });
      return bytes ? (new Uint8Array(bytes).buffer as ArrayBuffer) : null;
    },
    ...(deps.readPdfVector ? { readPdfVector: deps.readPdfVector } : {}),
    ...(deps.readPageMarks ? { readPageMarks: deps.readPageMarks } : {}),
    ...(deps.isCad ? { isCad: deps.isCad } : {}),
    ...(deps.readRasterImage ? { readRasterImage: deps.readRasterImage } : {}),
    documentReadingConfigured: deps.documentReadingConfigured(user.userId),
    ...(onProgress ? { onProgress } : {}),
  });
  return { ...preflight, ...(deps.analysisProvider ? { analysisProvider: deps.analysisProvider(user.userId) } : {}) };
}

/** Ce que le navigateur voit d'une vérification en cours : où elle en est, puis ce qu'elle a trouvé. */
export interface RebuildPreflightCheckView {
  id: string;
  status: "processing" | "completed" | "failed";
  done: number;
  total: number;
  label: string | null;
  createdAt: string;
  result?: RebuildPreflightAnswer;
  error?: string;
}

const checkView = (check: PreflightCheck<RebuildPreflightAnswer>): RebuildPreflightCheckView => ({
  id: check.id, status: check.status, done: check.done, total: check.total, label: check.label, createdAt: check.createdAt,
  ...(check.result ? { result: check.result } : {}),
  ...(check.error ? { error: check.error } : {}),
});

/** DÉMARRE la vérification et rend la main tout de suite (202) : la lecture du dossier se poursuit
 *  dans le processus serveur, et le navigateur la suit avec `?check=…`. */
export function createRebuildPreflightStartHandler(deps: RebuildPreflightHandlerDeps & { checks: PreflightChecks<RebuildPreflightAnswer> }) {
  return async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      const { check, started } = deps.checks.start({ userId: user.userId, projectId: id, run: (onProgress) => inspect(deps, user, project, onProgress) });
      // Quelques millisecondes : la vérification a déjà nommé son premier document, et la réponse
      // le porte — l'écran l'affiche dès le clic, sans attendre le premier suivi.
      if (started) await new Promise<void>((resolve) => setTimeout(resolve, 10));
      return Response.json({ check: checkView(check), started }, { status: 202 });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Vérification du dossier impossible.", code: "PREFLIGHT_FAILED" }, { status: 500 });
    }
  };
}

export function createRebuildPreflightHandler(deps: RebuildPreflightHandlerDeps & { checks?: PreflightChecks<RebuildPreflightAnswer> }) {
  return async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      // LE SUIVI d'une vérification démarrée : une réponse immédiate, quelle que soit la durée de
      // la lecture du dossier. Une vérification inconnue (serveur redémarré) répond 404 — le
      // navigateur le dit, il n'attend pas indéfiniment.
      const checkId = deps.checks ? new URL(request.url).searchParams.get("check") : null;
      if (deps.checks && checkId) {
        const check = deps.checks.get({ userId: user.userId, projectId: id, id: checkId });
        if (!check) return Response.json({ error: "Vérification introuvable : relancez-la.", code: "PREFLIGHT_CHECK_NOT_FOUND" }, { status: 404 });
        return Response.json({ check: checkView(check) });
      }
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      return Response.json(await inspect(deps, user, project));
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Vérification du dossier impossible.", code: "PREFLIGHT_FAILED" }, { status: 500 });
    }
  };
}
