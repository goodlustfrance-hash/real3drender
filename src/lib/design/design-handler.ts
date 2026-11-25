import { resolveConfiguredApiKey } from '../ai-guard/provider-config-store.ts';
import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
// Logique de la route POST /api/projects/[id]/design-variants, même principe que
// render-handler.ts/plan-analyze-handler.ts : aucune dépendance à next/headers, testable en Node
// nu. route.ts se contente d'assembler les implémentations réelles.
import { DesignSuggestionError, DesignSuggestionService } from "./design-suggestion-service.ts";
import type { DesignSuggestionInput, DesignSuggestionProvider } from "./types";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { RateLimitDecision, RateLimitParams } from "../ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "../ai-guard/http.ts";
import type { AiCallSink } from "../ai-guard/ai-call-log.ts";
import type { ProjectPlan } from "../../types";
import type { ConsumeQuotaParams, QuotaConsumeResult } from "../quota/quota-store.ts";
import { quotaLimit } from "../quota/quota-store.ts";
import { quotaExceededResponse } from "../quota/quota-http.ts";

// Interface minimale consommée par ce handler (même principe que ProjectRenderReader dans
// render-handler.ts) : seule getForUser() est nécessaire pour vérifier la propriété du projet et
// qu'il a bien un plan analysé (donc de vraies pièces) — jamais create()/list()/les setters.
export interface ProjectDesignReader { getForUser(id: string, userId: string): Promise<{ plan: ProjectPlan | null } | null>; }

const AI_CAPABILITY = "design-suggestion";

// Quota anti-abus (même principe que IMAGE_RENDER_LIMIT) : une proposition d'ambiance appellera un
// jour un fournisseur LLM payant (aucun aujourd'hui, voir design-suggestion-provider.ts) — ces
// valeurs restent volontairement prudentes tant qu'aucun palier d'abonnement n'existe.
export const DESIGN_SUGGESTION_LIMIT = 10;
export const DESIGN_SUGGESTION_WINDOW_MS = 60 * 60 * 1000;
export const DESIGN_SUGGESTION_MAX_CONCURRENT = 1;

const statuses = { DESIGN_INVALID_INPUT: 400, DESIGN_PROVIDER_NOT_CONFIGURED: 503, DESIGN_INVALID_RESULT: 502, DESIGN_PROVIDER_TIMEOUT: 504, DESIGN_PROVIDER_FAILED: 502 } as const;

export interface DesignVariantsRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  consumeQuota: (params: ConsumeQuotaParams) => Promise<QuotaConsumeResult>;
  providerFactory: () => DesignSuggestionProvider | null;
  log: AiCallSink;
  projects: ProjectDesignReader;
}

interface DesignVariantsRequestBody { room?: unknown; catalog?: unknown; prompt?: unknown; count?: unknown; }

const DEFAULT_COUNT = 3;

export function createDesignVariantsHandler(deps: DesignVariantsRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      // Un projet inexistant ou appartenant à un autre utilisateur reçoit exactement la même
      // réponse (voir project-store.ts, getForUser) : jamais de révélation d'existence.
      const project = await deps.projects.getForUser(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      if (!project.plan) return Response.json({ error: "Ce projet n'a pas encore de scène 3D à imaginer.", code: "PROJECT_HAS_NO_PLAN" }, { status: 400 });

      const decision = deps.rateLimit({ userId: user.userId, key: AI_CAPABILITY, limit: DESIGN_SUGGESTION_LIMIT, window: DESIGN_SUGGESTION_WINDOW_MS, maxConcurrent: DESIGN_SUGGESTION_MAX_CONCURRENT });
      if (!decision.allowed) return rateLimitResponse(decision);
      try {
        const body = (await request.json().catch(() => null)) as DesignVariantsRequestBody | null;
        if (!body) return Response.json({ error: "Les données transmises pour Imagine sont invalides.", code: "DESIGN_INVALID_INPUT" }, { status: 400 });
        const count = typeof body.count === "number" && Number.isInteger(body.count) ? body.count : DEFAULT_COUNT;
        const input = { room: body.room, catalog: body.catalog, prompt: typeof body.prompt === "string" ? body.prompt : "", count } as DesignSuggestionInput;

        // Quota mensuel (étape "FINAL LAUNCH BLOCKERS") : voir plan-analyze-handler.ts pour le
        // même principe — consommé juste avant le déclenchement réel de l'appel, jamais avant.
        const accessDenied = clientAiAccessResponse(user.userId, resolveConfiguredApiKey('design-suggestion')?.source ?? 'platform');
        if (accessDenied) return accessDenied;
        const quotaDecision = await deps.consumeQuota({ userId: user.userId, capability: "imagine", limit: quotaLimit("imagine", user.userId) });
        if (!quotaDecision.allowed) return quotaExceededResponse(quotaDecision);
        const provider = deps.providerFactory();
        const startedAt = Date.now();
        try {
          const variants = await new DesignSuggestionService(() => provider).generate(input);
          // Journalisation serveur uniquement : provider/modèle/durée/succès — jamais le prompt de
          // l'utilisateur, la pièce ciblée ou le contenu des propositions (même liste blanche
          // stricte que AiCallLogEntry, voir ai-call-log.ts).
          deps.log({ capability: AI_CAPABILITY, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: true });
          return Response.json({ variants }, { headers: rateLimitHeaders(decision) });
        } catch (error) {
          const errorCode = error instanceof DesignSuggestionError ? error.code : "UNKNOWN_ERROR";
          deps.log({ capability: AI_CAPABILITY, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: false, errorCode });
          throw error;
        }
      } finally {
        decision.release();
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      if (error instanceof DesignSuggestionError) return Response.json({ error: error.message, code: error.code }, { status: statuses[error.code] });
      return Response.json({ error: "La demande Imagine a échoué.", code: "DESIGN_FAILED" }, { status: 500 });
    }
  };
}
