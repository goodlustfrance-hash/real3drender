import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import { validateSelectionMask } from "./selection-inpainting.ts";
import { capabilitiesFor } from "../ai-guard/model-capabilities.ts";
import { usableFaithfulRender } from "./render-review.ts";
import { inspectRenderFraming, validateGeometrySource } from "./geometry-validation.ts";
import { inputFromEvidence, type RenderEvidenceStore, type RenderJobScope } from "./render-evidence-store.ts";
// Logique de la route POST /api/projects/[id]/renders, même principe que
// plan-analyze-handler.ts/save-edits-handler.ts : aucune dépendance à next/headers, testable en
// Node nu. route.ts se contente d'assembler les implémentations réelles.
import { randomUUID } from "node:crypto";
import { RenderError, ImageRenderService } from "./image-render-service.ts";
import type { ImageRenderProvider, RenderQuality } from "./types";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { RateLimitDecision, RateLimitParams } from "../ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "../ai-guard/http.ts";
import type { AiCallSink } from "../ai-guard/ai-call-log.ts";
import type { RenderFileReader, RenderLister, RenderSaver, RenderSingleDeleter } from "./render-store.ts";
import type { RenderSnapshot } from "../3d/types";
import type { ProjectPlan } from "../../types";
import type { ConsumeQuotaParams, QuotaConsumeResult } from "../quota/quota-store.ts";
import { quotaLimit, STORAGE_QUOTA_BYTES } from "../quota/quota-store.ts";
import { quotaExceededResponse, storageQuotaExceededResponse } from "../quota/quota-http.ts";
import { isRenderSelectionError, parseRenderKeySelection, type RenderKeySelection } from "./render-key-selection.ts";
import type { CreditGate } from "../credits/credit-gate.ts";
import { creditsBusyResponse, insufficientCreditsResponse } from "../credits/credit-gate.ts";
import { findStagingPreset } from "./staging-catalog.ts";

// Interface minimale consommée par ce handler (même principe que ProjectPlanSaver/
// ProjectEditsSaver dans project-store.ts) : seule getForUser() est nécessaire pour vérifier la
// propriété du projet et savoir s'il a déjà un plan analysé — jamais create()/list()/les setters.
export interface ProjectRenderReader { getForUser(id: string, userId: string): Promise<{ plan: ProjectPlan | null } | null>; }

const AI_CAPABILITY = "image-render";

// Quota anti-abus (même principe que PLAN_ANALYSIS_LIMIT, ai-guard/rate-limiter.ts) : un rendu
// photoréaliste coûte réellement de l'argent, ces valeurs restent volontairement prudentes tant
// qu'aucun palier d'abonnement n'existe.
export const IMAGE_RENDER_LIMIT = 10;
export const IMAGE_RENDER_WINDOW_MS = 60 * 60 * 1000;
export const IMAGE_RENDER_MAX_CONCURRENT = 1;

// Capture en JPEG (voir SceneCapture.tsx) : une image de référence dépasse rarement quelques
// centaines de kilo-octets, mais reste plafonnée ici par prudence, indépendamment de toute limite
// de proxy — voir le rapport d'étape pour l'audit de client_max_body_size (Nginx).
export const MAX_REFERENCE_IMAGE_BYTES = 8 * 1024 * 1024;

const statuses = { RENDER_GEOMETRY_REJECTED: 422, RENDER_GEOMETRY_UNVERIFIED: 422, RENDER_INVALID_INPUT: 400, RENDER_PROVIDER_NOT_CONFIGURED: 503, RENDER_INVALID_RESULT: 502, RENDER_PROVIDER_TIMEOUT: 504, RENDER_PROVIDER_FAILED: 502, RENDER_PERSONAL_KEY_MISSING: 400 } as const;

export interface RenderRouteDependencies {
  evidence?: RenderEvidenceStore;
  requireUser: () => Promise<AuthenticatedUser>;
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  consumeQuota: (params: ConsumeQuotaParams) => Promise<QuotaConsumeResult>;
  /** Ledger de crédits (ticket « CRÉDITS + ESTIMATION DU COÛT IA »), FACULTATIF : sans lui, cette
   *  route se comporte exactement comme avant — aucune réservation, aucun débit. Le quota mensuel
   *  ci-dessus reste appliqué dans les deux cas : c'est un frein anti-abus, pas un solde. */
  credits?: CreditGate;
  // Lecture seule, jamais un compteur consommé/relâché comme QuotaStore (voir quota-store.ts) : le
  // stockage déjà écrit sur disque EST le fait accompli, jamais "réservé" à l'avance.
  getStorageBytes: (userId: string) => Promise<number>;
  // Fabrique du provider POUR CETTE REQUÊTE (étape "FINITION RENDU + CLÉS API UTILISATEURS",
  // point 2) : reçoit le choix « Source IA / Provider / Modèle » explicite de l'utilisateur et
  // renvoie soit un provider aux identifiants déjà figés, soit un échec nommé. C'est cette
  // signature qui rend structurellement impossible le repli silencieux d'une clé personnelle vers
  // la clé plateforme : le handler ne rappelle JAMAIS cette fabrique avec une autre source.
  providerFactory: (selection: RenderKeySelection, userId: string) => RenderProviderResolution;
  log: AiCallSink;
  projects: ProjectRenderReader;
  renders: RenderSaver;
  // Modèles image réellement compatibles (voir provider-catalog.ts) : le serveur revérifie le
  // modèle demandé, l'interface n'est jamais la seule garde. Absent en test unitaire -> aucune
  // vérification catalogue, la validation de forme (isValidModelId) reste appliquée.
  /** Modèles réellement disponibles POUR CE FOURNISSEUR (ticket « PROVIDERS IA ») : la liste
   *  d'OpenRouter ne dit rien de ce que fal.ai ou Google acceptent. */
  listCompatibleModels?: (provider: string, userId: string) => Promise<Array<{ id: string }>>;
  /** Lecture d'un rendu DÉJÀ produit, pour le reprendre comme point de départ (« Modifier ce
   *  rendu », points 18 et 19). Absent en test unitaire : la fonctionnalité se désactive alors
   *  proprement plutôt que d'inventer une image. */
  readRender?: (params: { userId: string; projectId: string; renderId: string }) => Promise<{ metadata: { mimeType: string; review?: import("./render-review").RenderReview; architectureValidation?: import("./render-store").RenderMetadata["architectureValidation"] }; bytes: Buffer } | null>;
}

export type RenderProviderResolution = { provider: ImageRenderProvider; source: "personal" | "platform" } | { error: "PERSONAL_KEY_MISSING" | "NOT_CONFIGURED" };

interface RenderRequestBody { selectionMask?: unknown; timeoutMs?: unknown; geometryGuides?: unknown; referenceImage?: unknown; snapshot?: unknown; quality?: unknown; width?: unknown; height?: unknown; finalPrompt?: unknown; instruction?: unknown; stagingId?: unknown; source?: unknown; provider?: unknown; model?: unknown; baseRenderId?: unknown; requestId?: unknown; }

/** Clé d'IDEMPOTENCE du clic (ticket « CRÉDITS ») : stable si la requête est rejouée, ce qui rend
 *  un retry technique incapable de débiter deux fois. Absente (client antérieur, appel direct) :
 *  une clé unique est tirée pour CETTE requête — aucune déduplication possible, mais aucun risque
 *  de confondre deux générations réellement distinctes. */
const MAX_REQUEST_ID_LENGTH = 100;

// Vérification structurelle minimale de la taille de l'image AVANT tout parsing/traitement plus
// coûteux : le payload base64 est ~4/3 de la taille des octets réels, une estimation suffit ici,
// une revalidation stricte de la forme complète a lieu ensuite dans isValidImageRenderInput.
function referenceImageTooLarge(referenceImage: unknown): boolean {
  return typeof referenceImage === "string" && referenceImage.length * 0.75 > MAX_REFERENCE_IMAGE_BYTES;
}

export function createRenderHandler(deps: RenderRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    let evidenceIdentity: { renderJobId: string; sourceHash: string } | undefined;
    try {
      const requestAt = Date.now();
      const user = await deps.requireUser();
      const { id } = await context.params;
      // Un projet inexistant ou appartenant à un autre utilisateur reçoit exactement la même
      // réponse (voir project-store.ts, getForUser) : jamais de révélation d'existence.
      const project = await deps.projects.getForUser(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      if (!project.plan) return Response.json({ error: "Ce projet n'a pas encore de scène 3D à rendre.", code: "PROJECT_HAS_NO_PLAN" }, { status: 400 });

      const decision = deps.rateLimit({ userId: user.userId, key: AI_CAPABILITY, limit: IMAGE_RENDER_LIMIT, window: IMAGE_RENDER_WINDOW_MS, maxConcurrent: IMAGE_RENDER_MAX_CONCURRENT });
      if (!decision.allowed) return rateLimitResponse(decision);
      try {
        const body = (await request.json().catch(() => null)) as RenderRequestBody | null;
        if (!body || referenceImageTooLarge(body.referenceImage)) return Response.json({ error: "L'image de référence transmise est invalide ou trop volumineuse.", code: "RENDER_INVALID_INPUT" }, { status: 400 });
        // Le client construit déjà l'ImageRenderInput complet via buildImageRenderInput() (voir
        // render-input.ts), width/height inclus — calculés là-bas à partir du ratio RÉEL de la
        // capture (voir SceneCapture.tsx). Le serveur ne fait que revalider la forme structurelle
        // (isValidImageRenderInput, dans ImageRenderService.render), jamais ne les recalcule : un
        // écart de ratio ne serait qu'esthétique, jamais un risque de sécurité.
        const quality: RenderQuality = body.quality === "high" ? "high" : "preview";
        if (body.finalPrompt !== undefined && (typeof body.finalPrompt !== "string" || body.finalPrompt.length > 30000)) return Response.json({error:"Prompt invalide.",code:"RENDER_INVALID_INPUT"},{status:400});
        const instruction = typeof body.instruction === "string" ? body.instruction : undefined;
        // Mise en situation (point 4) : un identifiant inconnu est ignoré plutôt que refusé — il ne
        // change alors rien à l'instruction (voir buildRenderInstruction), jamais un rendu bloqué
        // parce qu'un preset a été renommé entre deux déploiements.
        const staging = findStagingPreset(typeof body.stagingId === "string" ? body.stagingId : undefined);
        const renderReference = typeof body.requestId === "string" && body.requestId.trim().length > 0 && body.requestId.length <= MAX_REQUEST_ID_LENGTH ? body.requestId.trim() : randomUUID();

        // Source IA / Provider / Modèle (point 2) : validés AVANT toute consommation de quota et
        // avant tout appel fournisseur.
        const selection = parseRenderKeySelection(body);
        if (isRenderSelectionError(selection)) return Response.json({ error: selection.message, code: selection.code }, { status: 400 });
        if (selection.model && deps.listCompatibleModels) {
          const compatible = await deps.listCompatibleModels(selection.provider, user.userId).catch(() => null);
          // Catalogue injoignable : on n'invente pas un refus (la validation de forme a déjà eu
          // lieu) — mais s'il a répondu, un modèle absent de la liste est refusé, jamais envoyé.
          if (compatible && !compatible.some((model) => model.id === selection.model)) {
            return Response.json({ error: "Ce modèle ne sait pas produire d'image à partir d'une image de référence.", code: "RENDER_MODEL_NOT_COMPATIBLE" }, { status: 400 });
          }
        }

        // Le lignage est vérifié, mais une image IA ne remplace jamais la capture Studio.
        const referenceImage = body.referenceImage as string;
        let basedOn: string | undefined;
        if (typeof body.baseRenderId === "string" && body.baseRenderId.length > 0) {
          if (!deps.readRender) return Response.json({ error: "La reprise d'un rendu n'est pas disponible.", code: "RENDER_BASE_UNSUPPORTED" }, { status: 400 });
          const base = await deps.readRender({ userId: user.userId, projectId: id, renderId: body.baseRenderId });
          if (!base) return Response.json({ error: "Le rendu à modifier est introuvable.", code: "RENDER_BASE_NOT_FOUND" }, { status: 404 });
          if(!usableFaithfulRender(base.metadata)) return Response.json({error:"Ce rendu attend une validation ou a été rejeté.",code:"RENDER_BASE_NOT_APPROVED"},{status:409});
          // A previous generated image must never replace the current Studio geometry source.
          basedOn = body.baseRenderId;
        }
        let input = { ...(body.selectionMask !== undefined ? {selectionMask: body.selectionMask as import("./selection-mask-types.ts").SelectionMask} : {}), ...(typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) && body.timeoutMs > 0 ? { timeoutMs: Math.min(body.timeoutMs, 110_000) } : {}), ...(typeof body.finalPrompt === "string" ? {finalPrompt:body.finalPrompt} : {}), geometryGuides: body.geometryGuides as import("./geometry-lock.ts").GeometryGuides, referenceImage, snapshot: body.snapshot as RenderSnapshot, quality, width: body.width as number, height: body.height as number, ...(instruction ? { instruction } : {}), ...(staging ? { stagingId: staging.id } : {}) };

        {
          try { await validateGeometrySource(input); }
          catch { throw new RenderError("RENDER_GEOMETRY_UNVERIFIED", "Guides Studio absents ou invalides — génération annulée avant appel IA."); }
        }

        const framing = await inspectRenderFraming(input);
        if (framing.tooSmall) return Response.json({ code: "RENDER_FRAMING_TOO_WIDE", error: "Le bâtiment est trop petit dans la vue. Rapprochez-le, puis choisissez « Mon cadrage actuel ». Aucun appel IA lancé, aucun crédit consommé.", framing }, { status: 422 });

        if (input.selectionMask) {
          if (selection.provider !== "openrouter") return Response.json({ error: "La retouche de sélection nécessite OpenRouter.", code: "RENDER_INVALID_INPUT" }, { status: 400 });
          try { await validateSelectionMask(input); }
          catch { return Response.json({ error: "Le masque de sélection est invalide ou ne correspond pas à la capture.", code: "RENDER_INVALID_INPUT" }, { status: 400 }); }
        }
        if (input.snapshot?.projectId !== id) return Response.json({ error: "Projet de capture invalide.", code: "RENDER_INVALID_INPUT" }, { status: 400 });

        // Quota de STOCKAGE vérifié avant le quota d'appel (moins coûteux à vérifier, et un
        // dépassement de stockage est indépendant du nombre d'appels restants) — jamais consommé
        // ici (lecture seule, voir account-usage.ts), un rendu réussi grossit le disque de lui-même.
        if ((await deps.getStorageBytes(user.userId)) >= STORAGE_QUOTA_BYTES) return storageQuotaExceededResponse();

        // Résolution de la clé AVANT la consommation du quota : une source « Ma clé API » sans clé
        // enregistrée ne doit jamais coûter un crédit à l'utilisateur pour un appel qui n'aura pas
        // lieu.
        const resolution = deps.providerFactory(selection, user.userId);
        if ("error" in resolution) {
          if (resolution.error === "PERSONAL_KEY_MISSING") {
            return Response.json({ error: "Aucune clé API personnelle n'est enregistrée pour le rendu chez ce fournisseur. Ajoutez-la dans Paramètres → IA, ou choisissez « Crédits Real3DRender ».", code: "RENDER_PERSONAL_KEY_MISSING" }, { status: 400 });
          }
          return Response.json({ error: "Le rendu photoréaliste n'est pas encore configuré.", code: "RENDER_PROVIDER_NOT_CONFIGURED" }, { status: 503 });
        }
        const provider = resolution.provider;
        if (input.selectionMask) {
          const profile = capabilitiesFor("openrouter", selection.model ?? provider.model ?? "");
          if (profile.maxReferenceImages < 2 || !profile.capabilities.includes("image_edit") || !profile.capabilities.includes("inpainting")) return Response.json({ error: "Choisissez un modèle compatible avec la retouche et deux images de référence.", code: "RENDER_MODEL_NOT_COMPATIBLE" }, { status: 400 });
        }

        let jobScope: RenderJobScope | undefined;
        let sourceArchiveFailed = false;
        try {
          if (!deps.evidence) throw new Error("SOURCE_ARCHIVE_UNAVAILABLE");
          const job = await deps.evidence.begin({ userId: user.userId, projectId: id }, renderReference, input, selection);
          jobScope = { userId: user.userId, projectId: id, jobId: job.source.jobId };
          const persisted = await deps.evidence.read(jobScope);
          evidenceIdentity = { renderJobId: persisted.source.jobId, sourceHash: persisted.sourceHash };
          // The provider and comparison receive the persisted source, never a later frame.
          input = inputFromEvidence(persisted) as typeof input;
        } catch (error) {
          const duplicate = (error as NodeJS.ErrnoException).code === "EEXIST";
          if (duplicate) return Response.json({ error: "Cette demande de rendu possède déjà une frame source.", code: "RENDER_JOB_EXISTS" }, { status: 409 });
          jobScope = undefined;
          sourceArchiveFailed = true; // Collection failures are observable, never a geometric rejection.
        }

        // Quota mensuel d'appels (étape "FINAL LAUNCH BLOCKERS") : voir plan-analyze-handler.ts
        // pour le même principe — consommé juste avant le déclenchement réel de l'appel. Il ne
        // s'applique qu'au mode « Crédits Real3DRender » : quand l'utilisateur fournit SA clé, il
        // paie lui-même son appel chez son fournisseur, décompter en plus un crédit de la
        // plateforme lui ferait payer deux fois. Le limiteur anti-abus (rateLimit, plus haut) et le
        // quota de STOCKAGE restent appliqués dans les deux modes : ils protègent le serveur, pas
        // la facture de la plateforme.
        const accessDenied = clientAiAccessResponse(user.userId, resolution.source);
        if (accessDenied) return accessDenied;
        {
          const quotaDecision = await deps.consumeQuota({ userId: user.userId, capability: "image-render", limit: quotaLimit("image-render", user.userId) });
          if (!quotaDecision.allowed) return quotaExceededResponse(quotaDecision);
        }
        // CRÉDITS : estimate → reserve → generate → commit (release en cas d'échec). La clé
        // `requestId` vient du clic et reste stable si la requête est rejouée : un retry technique
        // ne peut donc pas débiter deux fois la même génération. Une clé personnelle ne consomme
        // aucun crédit Real3DRender (vérifié côté serveur, jamais sur la foi du client).
        const hold = deps.credits
          ? await deps.credits.reserve({ userId: user.userId, capability: "image-render", reference: renderReference, personalKey: resolution.source === "personal", model: provider.model })
          : null;
        if (hold?.status === "insufficient") return insufficientCreditsResponse(hold.required, hold.balance);
        if (hold?.status === "busy") return creditsBusyResponse();
        if (hold?.status === "skipped" && hold.reason === "already-paid") return Response.json({ code: "RENDER_JOB_EXISTS", error: "Cette génération a déjà été traitée. Consultez vos rendus." }, { status: 409 });

        if (input.timeoutMs !== undefined) input.timeoutMs = Math.max(1, input.timeoutMs - (Date.now() - requestAt));
        const startedAt = Date.now();
        try {
          const result = await new ImageRenderService(() => provider).render(input, jobScope && deps.evidence ? {
            output: result => deps.evidence!.output(jobScope!, result),
            comparison: result => deps.evidence!.comparison(jobScope!, result),
          } : undefined);
          if (sourceArchiveFailed) result.architectureValidation?.archiveErrors.push("source");
          // Provider completed exactly once. Archive rejected proposals as evidence only,
          // never as usable renders (history, edits or video). Record the paid call's real cost.
          if (result.architectureValidation &&
              (result.architectureValidation.potentialVerdict === "REJECTED" || result.architectureValidation.status === "unavailable")) {
            // The provider expense remains real, but an automatically rejected result is
            // not a billable Real3DRender delivery. Release BEFORE saving its review record.
            if (hold?.status === "reserved" && deps.credits) await deps.credits.release({ userId: user.userId, reservationId: hold.reservationId, note: "Rendu rejeté automatiquement — crédits Real3DRender restitués" });
            // Keep the rejected proposal in the separate review history; normal use remains forbidden.
            const rejectedMetadata = await deps.renders.save({userId:user.userId,projectId:id,image:result.image,quality,providerName:result.providerName,model:result.model,...evidenceIdentity,architectureValidation:{mode:result.architectureValidation.mode,potentialVerdict:result.architectureValidation.potentialVerdict,calibrated:result.architectureValidation.calibrated,status:result.architectureValidation.status,archiveErrors:result.architectureValidation.archiveErrors}}).catch(()=>null);
            const code = result.architectureValidation.potentialVerdict === "REJECTED" ? "RENDER_GEOMETRY_REJECTED" : "RENDER_GEOMETRY_UNVERIFIED";
            const timings = { ...result.timings, preparation: startedAt - requestAt, total: Date.now() - requestAt };
            const { comparison, ...validationSummary } = result.architectureValidation;
            deps.log({ requestId: renderReference, ...(evidenceIdentity ? { renderJobId: evidenceIdentity.renderJobId } : {}), capability: AI_CAPABILITY, provider: result.providerName, model: result.model, durationMs: Date.now() - startedAt, success: false, errorCode: code, costUsd: result.costUsd, timings, keySource: resolution.source, taskType: selection.taskType, architectureValidation: validationSummary });
            return Response.json({ billing: { platformCredits: "not-charged", source: resolution.source, providerMayCharge: true }, rejectedRenderId:rejectedMetadata?.id??null, code, error: code === "RENDER_GEOMETRY_REJECTED" ? "Architecture modifiée — résultat rejeté" : "Rendu non validé — fidélité architecturale non démontrée", ...evidenceIdentity, comparison, architectureValidation: result.architectureValidation, timings, costUsd: result.costUsd }, { status: 422, headers: rateLimitHeaders(decision) });
          }
          if (hold?.status === "reserved" && deps.credits) {
            await deps.credits.commit({ userId: user.userId, reservationId: hold.reservationId, capability: "image-render", provider: result.providerName, ...(result.model ? { model: result.model } : {}) });
          }
          // Journalisation serveur uniquement : provider/modèle/durée/résolution/succès, et le
          // coût EXACT si le fournisseur le renvoie (voir image-render-provider.ts,
          // response.usage.cost) — jamais l'image de référence, le base64 généré, le prompt
          // complet ou une clé API (voir AiCallLogEntry, liste blanche stricte).

          // Un rendu réussi est retourné à l'utilisateur même si sa PERSISTANCE échoue (disque
          // indisponible) : même principe que trySavePlan dans plan-analyze-handler.ts — un échec
          // d'écriture ne doit jamais transformer un rendu réussi en échec affiché au particulier.
          const storageAt = Date.now();
          const metadata = await deps.renders.save({ userId: user.userId, projectId: id, image: result.image, quality, providerName: result.providerName, model: result.model, ...(basedOn ? { basedOn } : {}), ...evidenceIdentity, ...(result.architectureValidation ? { architectureValidation: { mode: result.architectureValidation.mode, potentialVerdict: result.architectureValidation.potentialVerdict, calibrated: result.architectureValidation.calibrated, status: result.architectureValidation.status, archiveErrors: result.architectureValidation.archiveErrors } } : {}) }).catch(() => null);
          const timings = { ...result.timings, preparation: startedAt - requestAt, storage: Date.now() - storageAt, total: Date.now() - requestAt };
          deps.log({ requestId: renderReference, ...(evidenceIdentity ? { renderJobId: evidenceIdentity.renderJobId } : {}), capability: AI_CAPABILITY, provider: result.providerName, model: result.model, durationMs: Date.now() - startedAt, success: true, timings, resolution: `${input.width}x${input.height}`, keySource: resolution.source, ...(selection.taskType ? { taskType: selection.taskType } : {}), ...(result.architectureValidation ? { architectureValidation: { mode: result.architectureValidation.mode, potentialVerdict: result.architectureValidation.potentialVerdict, status: result.architectureValidation.status, archiveErrors: result.architectureValidation.archiveErrors } } : {}), ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) });
          // `source`/`model` renvoyés au client : le Render Studio affiche noir sur blanc quelle
          // clé a produit l'image (point 2, « vérifier que la clé utilisateur est utilisée ») —
          // jamais la clé, seulement son origine.
          return Response.json({ timings, ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}), render: { providerName: result.providerName, id: metadata?.id ?? null, image: result.image, quality, createdAt: metadata?.createdAt ?? new Date().toISOString(), saved: metadata !== null, source: resolution.source, model: result.model ?? null, basedOn: basedOn ?? null, ...evidenceIdentity, architectureValidation: result.architectureValidation } }, { headers: rateLimitHeaders(decision) });
        } catch (error) {
          const errorCode = error instanceof RenderError ? error.code : "UNKNOWN_ERROR";
          deps.log({ requestId: renderReference, ...(evidenceIdentity ? { renderJobId: evidenceIdentity.renderJobId } : {}), capability: AI_CAPABILITY, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: false, errorCode, resolution: `${input.width}x${input.height}`, keySource: resolution.source, ...(selection.taskType ? { taskType: selection.taskType } : {}) });
          // Échec : les crédits retenus reviennent au solde, et l'historique le dit.
          if (hold?.status === "reserved" && deps.credits) await deps.credits.release({ userId: user.userId, reservationId: hold.reservationId, note: "Rendu échoué — crédits restitués" });
          throw error;
        }
      } finally {
        decision.release();
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      if (error instanceof RenderError) return Response.json({ error: error.message, code: error.code, ...evidenceIdentity, ...(error.comparison ? { comparison: error.comparison } : {}) }, { status: statuses[error.code] });
      return Response.json({ error: "La demande de rendu a échoué.", code: "RENDER_FAILED" }, { status: 500 });
    }
  };
}

const EXTENSION_BY_MIME: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

// GET /api/projects/[id]/renders : historique "Rendus" du projet (étape "FINITION DU WORKFLOW
// CORE", point 2) — métadonnées seules (voir RenderMetadata), jamais l'image encodée : chaque
// miniature est chargée séparément par createRenderFileHandler ci-dessous, comme un <img src>
// classique, jamais un gros payload JSON base64 pour toute la liste.
export function createRenderListHandler(deps: { requireUser: () => Promise<AuthenticatedUser>; renders: RenderLister }): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const renders = await deps.renders.list({ userId: user.userId, projectId: id });
      // The owner's review gallery must include paid proposals even when geometry differs.
      // Default consumers (notably video pickers) retain the existing exclusion.
      const review = new URL(_request.url).searchParams.get("review") === "1";
      return Response.json({ renders: review ? renders : renders.filter(render => render.architectureValidation?.potentialVerdict !== "REJECTED" && render.architectureValidation?.status !== "unavailable") });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lister les rendus.", code: "RENDER_LIST_FAILED" }, { status: 500 });
    }
  };
}

// GET /api/projects/[id]/renders/[renderId] : sert les octets bruts d'UN rendu (miniature,
// ouverture en grand, téléchargement) — jamais un JSON base64, pour rester utilisable directement
// comme <img src> et permettre un vrai téléchargement via le navigateur (Content-Disposition).
// userId/projectId font déjà partie du chemin lu par getFile() : un renderId d'un autre
// utilisateur/projet renvoie structurellement 404, jamais une image d'un tiers.
export function createRenderFileHandler(deps: { requireUser: () => Promise<AuthenticatedUser>; renders: RenderFileReader }): (request: Request, context: { params: Promise<{ id: string; renderId: string }> }) => Promise<Response> {
  return async function GET(_request: Request, context: { params: Promise<{ id: string; renderId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, renderId } = await context.params;
      const found = await deps.renders.getFile({ userId: user.userId, projectId: id, renderId });
      if (!found) return Response.json({ error: "Rendu introuvable.", code: "RENDER_NOT_FOUND" }, { status: 404 });
      const query = new URL(_request.url).searchParams;
      if(!usableFaithfulRender(found.metadata)&&query.get("review")!=="1") return Response.json({error:"Cette image est réservée à la comparaison : validation en attente ou rejetée.",code:"RENDER_NOT_APPROVED"},{status:409});
      const extension = EXTENSION_BY_MIME[found.metadata.mimeType] ?? "png";
      const illustration = query.get("review") === "1" && query.get("download") === "illustration";
      return new Response(new Uint8Array(found.bytes), { headers: { "Content-Type": found.metadata.mimeType, "Content-Disposition": illustration ? `attachment; filename="illustration-non-validee-real3drender-${renderId}.${extension}"` : `inline; filename="rendu-real3drender-${renderId}.${extension}"`, "Cache-Control": "private, no-store", "X-Render-Validation": usableFaithfulRender(found.metadata) ? "user-reviewed" : "unverified" } });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lire ce rendu.", code: "RENDER_READ_FAILED" }, { status: 500 });
    }
  };
}

// DELETE /api/projects/[id]/renders/[renderId] : supprime UN rendu (jamais tout le projet, voir
// deleteForProject) — même principe d'isolation que ci-dessus.
export function createRenderDeleteHandler(deps: { requireUser: () => Promise<AuthenticatedUser>; renders: RenderSingleDeleter }): (request: Request, context: { params: Promise<{ id: string; renderId: string }> }) => Promise<Response> {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string; renderId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, renderId } = await context.params;
      const deleted = await deps.renders.deleteOne({ userId: user.userId, projectId: id, renderId });
      if (!deleted) return Response.json({ error: "Rendu introuvable.", code: "RENDER_NOT_FOUND" }, { status: 404 });
      return Response.json({ ok: true });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de supprimer ce rendu.", code: "RENDER_DELETE_FAILED" }, { status: 500 });
    }
  };
}
