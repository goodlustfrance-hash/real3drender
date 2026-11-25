import { clientAiAccessResponse } from './ai-guard/client-ai-policy.ts';
import { describePlanAnalysisKeySource } from './plan-analysis-provider.ts';
// Logique de la route POST /api/plans/analyze, extraite de src/app/api/plans/analyze/route.ts
// pour rester testable en Node nu : route.ts importe next/headers (via auth/session.ts) de
// façon incontournable pour la vraie session, et next/headers n'est résolvable que par le
// bundler de Next.js — pas par `node --test`. Ce module n'importe donc que des dépendances pures
// (aucune valeur en provenance de session.ts) ; route.ts se contente d'assembler les
// implémentations réelles et de les injecter ici.
import { PlanAnalysisError, PlanAnalysisService } from "./plan-analysis-service.ts";
import type { PlanAnalysisProvider } from "./plan-analysis-provider.ts";
import { AuthError, EmailNotVerifiedError } from "./auth/errors.ts";
import type { AuthenticatedUser } from "./auth/users.ts";
import type { RateLimitDecision, RateLimitParams } from "./ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "./ai-guard/http.ts";
import type { AiCallSink } from "./ai-guard/ai-call-log.ts";
import type { ProjectPlanSaver } from "./projects/project-store.ts";
import type { ProjectPlan } from "../types";
import type { ConsumeQuotaParams, QuotaConsumeResult } from "./quota/quota-store.ts";
import { quotaLimit } from "./quota/quota-store.ts";
import { quotaExceededResponse } from "./quota/quota-http.ts";

const AI_CAPABILITY = "plan-analysis";

const statuses = { MISSING_FILE: 400, UNSUPPORTED_TYPE: 415, FILE_TOO_LARGE: 413, INVALID_SIGNATURE: 415, PROVIDER_NOT_CONFIGURED: 503, INVALID_RESULT: 502, PROVIDER_TIMEOUT: 504, PROVIDER_FAILED: 502 } as const;

// Un fichier absent/invalide n'atteint jamais le provider : ce n'est pas "un appel IA" au sens de
// l'observabilité demandée (10e), seulement une erreur de requête client. On ne journalise donc
// que les issues qui représentent une tentative réelle d'appeler la capacité IA.
const CLIENT_VALIDATION_CODES = new Set(["MISSING_FILE", "UNSUPPORTED_TYPE", "FILE_TOO_LARGE", "INVALID_SIGNATURE"]);

// Quota anti-abus (voir src/lib/ai-guard/rate-limiter.ts, étape 10b) : un appel au provider
// vision coûte réellement de l'argent, ces valeurs restent volontairement prudentes tant
// qu'aucun palier d'abonnement n'existe.
export const PLAN_ANALYSIS_LIMIT = 5;
export const PLAN_ANALYSIS_WINDOW_MS = 60 * 60 * 1000;
export const PLAN_ANALYSIS_MAX_CONCURRENT = 1;

// Toutes les dépendances sont obligatoires et sans valeur par défaut : un défaut pointant vers
// l'implémentation réelle de requireUser réintroduirait l'import de next/headers dans ce module
// pur. Le câblage réel n'existe que dans route.ts, jamais importé par les tests.
export interface AnalyzeRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  consumeQuota: (params: ConsumeQuotaParams) => Promise<QuotaConsumeResult>;
  /** Reçoit l'utilisateur authentifié : sa configuration « plan-analysis » est résolue pour lui,
   *  explicitement, comme dans la reconstruction — une seule règle de clés. */
  providerFactory: (userId?: string) => PlanAnalysisProvider | null;
  log: AiCallSink;
  // Optionnel (contrairement aux autres dépendances) : de nombreux tests existants exercent
  // l'analyse elle-même sans se soucier de persistance. Omis, aucune sauvegarde n'est tentée —
  // l'assemblage réel (route.ts) fournit toujours le store réel.
  projects?: ProjectPlanSaver;
}

/** Le plan tel qu'il a été ENREGISTRÉ — c'est-à-dire reconstruit en bâtiment par le store — ou
 *  `null` quand la sauvegarde a échoué. L'interface affiche ainsi exactement ce qui sera relu. */
async function trySavePlan(projects: ProjectPlanSaver, projectId: string, userId: string, plan: ProjectPlan): Promise<ProjectPlan | null> {
  try {
    const saved = await projects.savePlanIfOwned(projectId, userId, plan);
    return saved?.plan ?? plan;
  } catch {
    // Projet introuvable, plus le vôtre, ou écriture disque en échec : jamais remonté au client
    // comme une erreur d'analyse (voir le commentaire d'appel ci-dessus).
    return null;
  }
}

export function createAnalyzeHandler(deps: AnalyzeRouteDependencies): (request: Request) => Promise<Response> {
  return async function POST(request: Request) {
    try {
      const user = await deps.requireUser();
      // Le quota est vérifié avant toute lecture du fichier et avant tout appel au provider.
      const decision = deps.rateLimit({ userId: user.userId, key: "plan-analysis", limit: PLAN_ANALYSIS_LIMIT, window: PLAN_ANALYSIS_WINDOW_MS, maxConcurrent: PLAN_ANALYSIS_MAX_CONCURRENT });
      if (!decision.allowed) return rateLimitResponse(decision);
      try {
        const form = await request.formData();
        const file = form.get("file");
        const projectIdField = form.get("projectId");
        const projectId = typeof projectIdField === "string" && projectIdField.trim() ? projectIdField.trim() : null;
        // Quota mensuel (étape "FINAL LAUNCH BLOCKERS") : vérifié/consommé ICI, juste avant le
        // véritable déclenchement de l'appel IA — jamais avant (une requête rejetée par
        // l'authentification ou le rate-limit ci-dessus n'a jamais consommé de quota). Un fichier
        // de forme invalide découvert par PlanAnalysisService ci-dessous consomme tout de même 1
        // unité : l'opération a RÉELLEMENT été déclenchée, même si son résultat échoue ensuite.
        const accessDenied = clientAiAccessResponse(user.userId, describePlanAnalysisKeySource(user.userId).keySource === 'personal' ? 'personal' : 'platform');
        if (accessDenied) return accessDenied;
        const quotaDecision = await deps.consumeQuota({ userId: user.userId, capability: "plan-analysis", limit: quotaLimit("plan-analysis", user.userId) });
        if (!quotaDecision.allowed) return quotaExceededResponse(quotaDecision);
        // Un seul appel à providerFactory() : l'instance sert à la fois à l'analyse et à
        // l'identité (providerName/model) journalisée ci-dessous, pour qu'elles ne puissent
        // jamais diverger.
        const provider = deps.providerFactory(user.userId);
        const startedAt = Date.now();
        try {
          const plan = await new PlanAnalysisService(() => provider).analyze({ file: file instanceof File ? file : null as unknown as File });
          deps.log({ capability: AI_CAPABILITY, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: true });
          // La sauvegarde n'a lieu qu'après un VALID_RESULT réel : un échec d'analyse (ci-dessous,
          // catch) ne tente jamais d'écrire quoi que ce soit, donc ne remplace jamais un projet
          // valide déjà sauvegardé. Un échec de SAUVEGARDE (projet inexistant/plus le vôtre, disque
          // indisponible) ne fait jamais échouer la réponse d'analyse elle-même : `saved` porte ce
          // statut séparément, pour que l'UI distingue "analyse échouée" de "analyse réussie mais
          // non conservée".
          const savedPlan = projectId !== null && deps.projects !== undefined ? await trySavePlan(deps.projects, projectId, user.userId, plan) : null;
          return Response.json({ plan: savedPlan ?? plan, saved: savedPlan !== null }, { headers: rateLimitHeaders(decision) });
        } catch (error) {
          const errorCode = error instanceof PlanAnalysisError ? error.code : "UNKNOWN_ERROR";
          if (!CLIENT_VALIDATION_CODES.has(errorCode)) deps.log({ capability: AI_CAPABILITY, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: false, errorCode });
          throw error;
        }
      } finally {
        decision.release();
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      if (error instanceof PlanAnalysisError) return Response.json({ error: error.message, code: error.code }, { status: statuses[error.code] });
      return Response.json({ error: "La demande d'analyse a échoué.", code: "ANALYSIS_FAILED" }, { status: 500 });
    }
  };
}
