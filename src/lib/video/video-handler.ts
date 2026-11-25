import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import { isValidVideoGenerationRequest } from "./video-service.ts";
import { validVideoDuration } from "./video-models.ts";
import type { VideoPreparation } from "./video-preflight";
import { videoResponse } from "./video-response.ts";
import { usableFaithfulRender } from "../render/render-review.ts";
// Logique des routes /api/projects/[id]/videos (POST : générer ; GET : lister), même principe que
// photo-redesign-handler.ts/render-handler.ts : aucune dépendance à next/headers, testable en Node
// nu. route.ts se contente d'assembler les implémentations réelles.
import type { VideoDuration, VideoFormat, VideoGenerationProvider, VideoMode, VideoSource, VideoStyle } from "./types";
import type { VideoMetadata, VideoSaver, VideoReader, VideoFileReader } from "./video-store.ts";
import type { VideoJobStore } from "./video-job-store.ts";
import type { VideoJobInput, VideoJobProcessDeps } from "./video-job-processor.ts";
import type { RenderReader } from "../render/render-store.ts";
import type { PhotoRedesignProposal } from "../projects/project-types.ts";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { RateLimitDecision, RateLimitParams } from "../ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "../ai-guard/http.ts";
import type { AiCallSink } from "../ai-guard/ai-call-log.ts";
import type { ConsumeQuotaParams, QuotaConsumeResult } from "../quota/quota-store.ts";
import { quotaLimit, STORAGE_QUOTA_BYTES } from "../quota/quota-store.ts";
import { quotaExceededResponse, storageQuotaExceededResponse } from "../quota/quota-http.ts";
import { findVideoMotionPreset } from "./motion-catalog.ts";
import type { CreditGate } from "../credits/credit-gate.ts";
import { creditsBusyResponse, insufficientCreditsResponse } from "../credits/credit-gate.ts";

const AI_CAPABILITY = "video-generation";

// Quota anti-abus (même principe que IMAGE_RENDER_LIMIT/PHOTO_REDESIGN_LIMIT) : une génération
// vidéo coûte réellement plus cher et prend plus longtemps qu'une image (voir l'audit, le rapport
// d'étape) — plafond plus bas, fenêtre inchangée.
export const VIDEO_GENERATION_LIMIT = 5;
export const VIDEO_GENERATION_WINDOW_MS = 60 * 60 * 1000;
export const VIDEO_GENERATION_MAX_CONCURRENT = 1;

// Visite = animation d’images du bien, pas déplacement libre dans un modèle 3D.
// Les routes de production vérifient les durées contre le catalogue du modèle choisi.
// Les durées V1 restent le repli des intégrations sans prévalidation de catalogue.
export const V1_ALLOWED_MODES: readonly VideoMode[] = ["produit", "avant-apres", "visite"];
export const V1_ALLOWED_DURATIONS: readonly VideoDuration[] = [5, 10];

// Interface minimale consommée par ce handler (même principe que ProjectPhotoRedesignReader) :
// juste assez pour résoudre une source "photo" (l'originale ou une version déjà générée) — jamais
// create()/list()/les setters d'un ProjectStore complet.
export interface ProjectVideoSourceReader { getForUser(id: string, userId: string): Promise<{ sourceType: string; photo: string | null; photoProposals: PhotoRedesignProposal[] } | null>; }

export interface VideoRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  consumeQuota: (params: ConsumeQuotaParams) => Promise<QuotaConsumeResult>;
  /** Ledger de crédits (ticket « CRÉDITS »), FACULTATIF : sans lui, rien ne change. Les crédits
   *  sont RETENUS ici, avant que le job ne parte, et débités/restitués par le processeur — jamais
   *  débités à la création d'un job dont on ne sait pas encore s'il produira une vidéo. */
  credits?: CreditGate;
  getStorageBytes: (userId: string) => Promise<number>;
  providerFactory: () => VideoGenerationProvider | null;
  prepare?: (selection: unknown, input: VideoJobInput, userId: string) => Promise<VideoPreparation>;
  log: AiCallSink;
  projects: ProjectVideoSourceReader;
  renders: RenderReader;
  videos: VideoSaver & VideoReader;
  jobs: VideoJobStore;
  /** Déclenche le traitement RÉEL du job (voir video-job-processor.ts, processVideoJob) — jamais
   *  attendu par ce handler (c'est exactement ce qui supprime le délai HTTP/504). Injectable
   *  uniquement pour que les tests de CE handler observent l'appel (input résolu, jobId) sans
   *  exécuter un vrai appel fournisseur : le comportement réel de traitement (appel provider,
   *  sauvegarde, mise à jour de statut) est testé séparément dans video-job-processor.test.ts.
   *  route.ts assemble toujours la vraie implémentation (processVideoJob). */
  processJob: (job: { id: string; userId: string; projectId: string }, input: VideoJobInput, procDeps: VideoJobProcessDeps) => Promise<void>;
}

interface VideoRequestBody { source?: unknown; mode?: unknown; style?: unknown; duration?: unknown; format?: unknown; prompt?: unknown; motionId?: unknown; viewName?: unknown; requestId?: unknown; ai?: unknown; startImage?: unknown; endImage?: unknown; endSource?: unknown; confirmed?: unknown; }

/** Longueur maximale d'une clé d'idempotence : un UUID en fait 36 (voir useVideoGeneration).
 *  Bornée comme toute donnée venant du client — elle est écrite dans le job persisté. */
const MAX_REQUEST_ID_LENGTH = 100;
async function readVideoBody(request:Request):Promise<VideoRequestBody|null>{
  const max=24_000_000;
  if(Number(request.headers.get('content-length'))>max)return null;
  const reader=request.body?.getReader();if(!reader)return null;
  let size=0;const chunks:Uint8Array[]=[];
  try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>max){await reader.cancel();return null;}chunks.push(part.value);}const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));return body&&typeof body==='object'&&!Array.isArray(body)?body:null;}
  catch{return null;}finally{reader.releaseLock();}
}

interface ResolvedVideoSource { source: VideoSource; referenceImage: string; product?: VideoMetadata["product"]; }

// Résout un VideoSource (identifiants seuls, voir video/types.ts) en une image RÉELLE — TOUJOURS
// bornée au projet `projectId` de l'URL (jamais un `projectId` fourni par le client dans le corps de
// la requête : la source appartient nécessairement au MÊME projet que la vidéo générée, aucune
// raison de laisser un client en désigner un autre). Renvoie `null` si la source n'a pas cette forme
// ou n'existe pas pour ce projet/cet utilisateur — jamais une exception.
async function resolveVideoSource(projectId: string, userId: string, rawSource: unknown, deps: Pick<VideoRouteDependencies, "projects" | "renders">): Promise<ResolvedVideoSource | null> {
  if (!rawSource || typeof rawSource !== "object") return null;
  const raw = rawSource as Record<string, unknown>;

  if (raw.kind === "photo") {
    const project = await deps.projects.getForUser(projectId, userId);
    if (!project || project.sourceType !== "photo") return null;
    const versionId = typeof raw.versionId === "string" ? raw.versionId : null;
    if (versionId === null) {
      if (!project.photo) return null;
      return { source: { kind: "photo", projectId, versionId: null }, referenceImage: project.photo };
    }
    const proposal = project.photoProposals.find((item) => item.id === versionId);
    if (!proposal) return null;
    return { source: { kind: "photo", projectId, versionId }, referenceImage: proposal.image, ...(proposal.product ? { product: proposal.product } : {}) };
  }

  if (raw.kind === "render" && typeof raw.renderId === "string") {
    const render = await deps.renders.get({ userId, projectId, renderId: raw.renderId });
    if (!render || !usableFaithfulRender(render.metadata)) return null;
    return { source: { kind: "render", projectId, renderId: raw.renderId }, referenceImage: render.image };
  }

  // "scene" (visite libre) et "catalog-product" (catalogue vendeur autonome, hors de tout projet) :
  // types VALIDÉS par video-service.ts (formes structurelles connues) mais dont la RÉSOLUTION n'est
  // pas encore implémentée en V1 (voir V1_ALLOWED_MODES ci-dessus) — traités comme une source
  // introuvable plutôt que simulés.
  return null;
}

export function createVideoGenerationHandler(deps: VideoRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  const pending = new Map<string, Promise<void>>();
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    let releaseRequest: (()=>void) | undefined;
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;

      // Corps lu AVANT toute autre décision : c'est lui qui porte la clé d'idempotence, et une
      // requête simplement REJOUÉE ne doit consommer ni jeton de fréquence, ni quota, ni appel
      // fournisseur — elle doit retrouver le job déjà créé (ticket « BUG VIDÉO EN DOUBLE » :
      // « 1 clic → 1 VideoJob → 1 génération → 1 entrée finale »).
      const body = await readVideoBody(request);
      if (!body) return Response.json({ error: "La demande de vidéo transmise est invalide.", code: "VIDEO_INVALID_INPUT" }, { status: 400 });

      const requestId = typeof body.requestId === "string" && body.requestId.trim().length > 0 && body.requestId.length <= MAX_REQUEST_ID_LENGTH ? body.requestId.trim() : null;
      if (requestId) {
        const key = `${user.userId}:${id}:${requestId}`, previous = pending.get(key);
        let unlock!:()=>void;
        const current = new Promise<void>(resolve=>{unlock=resolve;});pending.set(key,current);
        releaseRequest=()=>{unlock();if(pending.get(key)===current)pending.delete(key);};
        if(previous)await previous;
        // Déduplication par IDENTIFIANT STABLE, jamais par comparaison de paramètres : deux vidéos
        // volontairement identiques restent deux vidéos, seule une requête rejouée est reconnue.
        const existing = await deps.jobs.findByRequestId({ userId: user.userId, projectId: id, requestId });
        if (existing) return Response.json({ job: { id: existing.id, status: existing.status, createdAt: existing.createdAt }, deduplicated: true }, { status: 202 });
      }

      const decision = deps.rateLimit({ userId: user.userId, key: AI_CAPABILITY, limit: VIDEO_GENERATION_LIMIT, window: VIDEO_GENERATION_WINDOW_MS, maxConcurrent: VIDEO_GENERATION_MAX_CONCURRENT });
      if (!decision.allowed) return rateLimitResponse(decision);
      // `releaseHandedOff` : le jeton de concurrence (decision.release) n'est PAS relâché dans le
      // `finally` ci-dessous une fois qu'un job a réellement été créé et confié à processJob — il ne
      // l'est alors qu'à la toute fin du traitement asynchrone réel (voir video-job-processor.ts,
      // VideoJobProcessDeps.release), sinon une seconde génération concurrente pourrait démarrer
      // pendant que la première tourne encore.
      let releaseHandedOff = false;
      try {
        const mode = body.mode as VideoMode;
        const duration = body.duration as VideoDuration;
        if (!V1_ALLOWED_MODES.includes(mode)) return Response.json({ error: "Ce mode de vidéo n'est pas encore disponible.", code: "VIDEO_INVALID_INPUT" }, { status: 400 });
        if (!(deps.prepare ? validVideoDuration(duration) : V1_ALLOWED_DURATIONS.includes(duration))) return Response.json({ error: "Cette durée n'est pas encore disponible.", code: "VIDEO_INVALID_INPUT" }, { status: 400 });

        // Un projet inexistant ou appartenant à un autre utilisateur reçoit exactement la même
        // réponse (voir project-store.ts, getForUser) : jamais de révélation d'existence — la
        // résolution de la source (ci-dessous) effectue déjà cette vérification pour "photo"/
        // "render", jamais besoin d'un second appel getForUser séparé ici.
        let resolved: ResolvedVideoSource | null;
        if (body.startImage !== undefined) {
          const project=await deps.projects.getForUser(id,user.userId);
          if(!project)return Response.json({error:"Projet introuvable.",code:"PROJECT_NOT_FOUND"},{status:404});
          if(typeof body.startImage!=="string"||body.startImage.length>11_000_000)return Response.json({error:"Image de départ trop volumineuse.",code:"VIDEO_INVALID_INPUT"},{status:400});
          resolved={source:{kind:"upload",projectId:id,name:"Image importée"},referenceImage:body.startImage};
        } else resolved = await resolveVideoSource(id, user.userId, body.source, deps);
        if (!resolved) return Response.json({ error: "La source choisie est introuvable pour ce projet.", code: "VIDEO_SOURCE_NOT_FOUND" }, { status: 404 });

        let endImage:string|undefined;
        if(body.endSource!==undefined){
          const end=await resolveVideoSource(id,user.userId,body.endSource,deps);
          if(!end)return Response.json({error:"L’image de fin est introuvable dans ce projet.",code:"VIDEO_SOURCE_NOT_FOUND"},{status:404});
          endImage=end.referenceImage;
        }else if(body.endImage!==undefined){
          if(typeof body.endImage!=="string"||body.endImage.length>11_000_000)return Response.json({error:"Image de fin invalide ou trop volumineuse.",code:"VIDEO_INVALID_INPUT"},{status:400});
          endImage=body.endImage;
        }
        const input: VideoJobInput = {
          source: resolved.source,
          referenceImage: resolved.referenceImage,
          ...(endImage?{endImage}:{}),
          mode,
          style: body.style as VideoStyle,
          duration,
          format: body.format as VideoFormat,
          prompt: typeof body.prompt === "string" ? body.prompt.trim() : "",
          // Preset de mouvement et nom de la vue (étape "PASSE CIBLÉE STUDIO 3D", point 5) :
          // validés contre le catalogue réel — un identifiant inconnu est simplement IGNORÉ
          // (aucun mouvement imposé), jamais transmis tel quel au fournisseur.
          ...(typeof body.motionId === "string" && findVideoMotionPreset(body.motionId) ? { motionId: body.motionId } : {}),
          ...(typeof body.viewName === "string" && body.viewName.trim().length > 0 && body.viewName.length <= 80 ? { viewName: body.viewName.trim() } : {}),
          ...(resolved.product ? { product: resolved.product } : {}),
        };

        if (!isValidVideoGenerationRequest(input)) return Response.json({error:"Vérifiez les images, la durée, le format et la consigne.",code:"VIDEO_INVALID_INPUT"},{status:400});
        if(deps.prepare && body.confirmed!==true)return Response.json({error:"Confirmez le fournisseur et le coût avant de générer.",code:"VIDEO_CONFIRMATION_REQUIRED"},{status:400});
        const prepared=deps.prepare?await deps.prepare(body.ai,input,user.userId):null;
        if(prepared&&'error'in prepared)return Response.json({error:prepared.error,code:prepared.code},{status:409});
        const provider=prepared?.provider??deps.providerFactory();
        if(!provider)return Response.json({error:"La génération vidéo n’est pas configurée.",code:"VIDEO_PROVIDER_NOT_CONFIGURED"},{status:503});
        const personalKey=prepared?.keySource==='personal';

        // Quota de stockage puis quota mensuel d'appels (étape "FINAL LAUNCH BLOCKERS") : même
        // principe que render-handler.ts/photo-redesign-handler.ts — une vidéo est le média le
        // plus volumineux généré par l'application, le quota de stockage compte donc double ici.
        if ((await deps.getStorageBytes(user.userId)) >= STORAGE_QUOTA_BYTES) return storageQuotaExceededResponse();
        const accessDenied = clientAiAccessResponse(user.userId, personalKey ? 'personal' : 'platform');
        if (accessDenied) return accessDenied;
        const quotaDecision = await deps.consumeQuota({ userId: user.userId, capability: "video", limit: quotaLimit("video", user.userId) });
        if (!quotaDecision.allowed) return quotaExceededResponse(quotaDecision as QuotaConsumeResult);

        // Provider absent : échec immédiat et clair (même principe que render-handler.ts) — jamais
        // un job créé pour échouer aussitôt derrière un statut "queued" trompeur.


        // CRÉDITS : la retenue porte la clé du CLIC (la même que la déduplication de job), donc un
        // rejeu ne peut ni créer un second job, ni retenir un second montant.
        const hold = deps.credits ? await deps.credits.reserve({ userId: user.userId, capability: "video", reference: requestId ?? `video:${id}:${Date.now()}`, ...(prepared?{personalKey,model:provider.model}:{}) }) : null;
        if (hold?.status === "insufficient") return insufficientCreditsResponse(hold.required, hold.balance);
        if (hold?.status === "busy") return creditsBusyResponse();

        const job = await deps.jobs.create({ userId: user.userId, projectId: id, mode, style: input.style, duration, format: input.format, source: resolved.source, providerName:provider.providerName, model:provider.model, ...(prepared?{keySource:prepared.keySource}:{}), ...(requestId ? { requestId } : {}), ...(hold?.status === "reserved" ? { creditReservationId: hold.reservationId } : {}) });
        releaseHandedOff = true;
        // JAMAIS attendu ici (pas de `await`) : c'est exactement ce qui supprime le délai HTTP/504
        // — la réponse 202 ci-dessous part immédiatement, le traitement réel continue en arrière-plan
        // dans ce process PM2 persistant (voir video-job-processor.ts).
        void deps.processJob({ id: job.id, userId: user.userId, projectId: id }, input, { jobs: deps.jobs, videos: deps.videos, providerFactory: () => provider, ...(prepared?{keySource:prepared.keySource}:{}), log: deps.log, release: decision.release, ...(hold?.status === "reserved" && deps.credits ? { credits: { gate: deps.credits, reservationId: hold.reservationId, userId: user.userId } } : {}) });
        return Response.json({ job: { id: job.id, status: job.status, createdAt: job.createdAt } }, { status: 202, headers: rateLimitHeaders(decision) });
      } finally {
        if (!releaseHandedOff) decision.release();
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "La demande de vidéo a échoué.", code: "VIDEO_FAILED" }, { status: 500 });
    } finally {releaseRequest?.();}
  };
}

// GET /api/projects/[id]/videos : historique "Mes vidéos" (voir video-store.ts, VideoReader.list)
// — jamais une donnée de SavedProject, jamais un projet d'un autre utilisateur (userId fait partie
// du chemin lu par le store, voir VideoStore.list).
export function createVideoListHandler(deps: Pick<VideoRouteDependencies, "requireUser" | "videos">): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const videos = await deps.videos.list({ userId: user.userId, projectId: id });
      return Response.json({ videos });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lister les vidéos.", code: "VIDEO_LIST_FAILED" }, { status: 500 });
    }
  };
}

// GET /api/projects/[id]/videos/jobs : suivi des générations en cours/récentes (étape "FINITION DU
// WORKFLOW CORE", point 1) — le client interroge cette liste (jamais un WebSocket, une simple
// interrogation périodique suffit pour ce volume) pour afficher "En file d'attente"/"Génération…"/
// "Terminée"/"Échec", y compris après avoir quitté puis rechargé la page (voir video-job-store.ts :
// le job persiste sur disque, indépendamment de tout état en mémoire du navigateur).
export function createVideoJobListHandler(deps: Pick<VideoRouteDependencies, "requireUser" | "jobs">): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const jobs = await deps.jobs.list({ userId: user.userId, projectId: id });
      return Response.json({ jobs });
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lister les générations.", code: "VIDEO_JOB_LIST_FAILED" }, { status: 500 });
    }
  };
}

// GET /api/projects/[id]/videos/[videoId] : sert les octets bruts d'UNE vidéo déjà générée
// (lecture/téléchargement) — jamais un JSON base64, pour rester utilisable directement comme
// <video src>. userId/projectId font déjà partie du chemin lu par getFile() : une vidéo d'un autre
// utilisateur/projet renvoie structurellement 404.
export function createVideoFileHandler(deps: Pick<VideoRouteDependencies, "requireUser"> & { videos: VideoFileReader }): (request: Request, context: { params: Promise<{ id: string; videoId: string }> }) => Promise<Response> {
  return async function GET(request: Request, context: { params: Promise<{ id: string; videoId: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id, videoId } = await context.params;
      const found = await deps.videos.getFile({ userId: user.userId, projectId: id, videoId });
      if (!found) return Response.json({ error: "Vidéo introuvable.", code: "VIDEO_NOT_FOUND" }, { status: 404 });
      return videoResponse(request, found.bytes, videoId);
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Impossible de lire cette vidéo.", code: "VIDEO_READ_FAILED" }, { status: 500 });
    }
  };
}
