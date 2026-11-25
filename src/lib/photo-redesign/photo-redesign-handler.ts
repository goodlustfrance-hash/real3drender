import { clientAiAccessResponse } from '../ai-guard/client-ai-policy.ts';
import { parsePhotoEdits, photoEditsTask } from "./photo-edits.ts";
import { photoFramingIssue } from "./photo-redesign-history.ts";
import { isPhotoDesignBrief, copyPhotoDesignBrief } from "./photo-design-brief.ts";
import { createHash } from "node:crypto";
import { photoTaskFor } from "./photo-redesign-actions.ts";
import { validateGlbReference } from "./product-glb-reference.ts";
// Logique de la route POST /api/projects/[id]/photo-redesign, même principe que
// render-handler.ts/design-handler.ts : aucune dépendance à next/headers, testable en Node nu.
// route.ts se contente d'assembler les implémentations réelles.
import { PhotoRedesignError, PhotoRedesignService } from "./photo-redesign-service.ts";
import type { PhotoProductReference, PhotoRedesignProvider, PhotoRedesignResult } from "./types";
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { RateLimitDecision, RateLimitParams } from "../ai-guard/rate-limiter.ts";
import { rateLimitHeaders, rateLimitResponse } from "../ai-guard/http.ts";
import type { AiCallSink } from "../ai-guard/ai-call-log.ts";
import type { PhotoRedesignProposal } from "../projects/project-types.ts";
import type { PhotoZone, PhotoZoneAction } from "./photo-zone.ts";
import type { PhotoProductSelection } from "./photo-product-selection.ts";
import { isRenderSelectionError, parseAiKeySelection, type RenderKeySelection } from "../render/render-key-selection.ts";
import { PHOTO_ZONE_ACTION_LABELS } from "./photo-zone.ts";
import { parsePhotoProductSelections } from "./photo-product-selection.ts";
import type { PhotoReferenceRequest } from "./photo-references.ts";
import { MAX_PHOTO_REFERENCES, isValidPhotoReferenceList, parsePhotoReferences } from "./photo-references.ts";
import type { ConsumeQuotaParams, QuotaConsumeResult } from "../quota/quota-store.ts";
import { quotaLimit, STORAGE_QUOTA_BYTES } from "../quota/quota-store.ts";
import { quotaExceededResponse, storageQuotaExceededResponse } from "../quota/quota-http.ts";
import type { CreditGate } from "../credits/credit-gate.ts";
import { creditsBusyResponse, insufficientCreditsResponse } from "../credits/credit-gate.ts";

// Interface minimale consommée par ce handler (même principe que ProjectRenderReader/
// ProjectDesignReader) : vérifie la propriété ET le sourceType du projet (jamais un plan-analysis,
// voir l'étape : un projet "photo" est un parcours entièrement distinct), puis persiste la
// proposition via appendPhotoProposal — jamais create()/list()/savePlanIfOwned.
export interface ProjectPhotoRedesignReader { getForUser(id: string, userId: string): Promise<{ sourceType: string; photoProposals?: PhotoRedesignProposal[] } | null>; }
export interface ProjectPhotoRedesignWriter { appendPhotoProposal(id: string, userId: string, params: { photo: string; proposal: PhotoRedesignProposal }): Promise<{ photo: string | null; photoProposals: PhotoRedesignProposal[] }>; }

const AI_CAPABILITY = "photo-redesign";

// Quota anti-abus (même principe que IMAGE_RENDER_LIMIT) : un redesign photo appelle la même
// famille de modèle de génération d'image qu'un rendu 3D, donc le même ordre de coût réel.
export const PHOTO_REDESIGN_LIMIT = 10;
export const PHOTO_REDESIGN_WINDOW_MS = 60 * 60 * 1000;
export const PHOTO_REDESIGN_MAX_CONCURRENT = 1;

// Même plafond que MAX_REFERENCE_IMAGE_BYTES (render-handler.ts) : une photo dépasse rarement
// quelques mégaoctets, plafonnée ici par prudence indépendamment de toute limite de proxy.
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

const statuses = { PHOTO_REDESIGN_CANCELLED: 499, PHOTO_REDESIGN_INVALID_INPUT: 400, PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED: 503, PHOTO_REDESIGN_INVALID_RESULT: 502, PHOTO_REDESIGN_PROVIDER_TIMEOUT: 504, PHOTO_REDESIGN_PROVIDER_FAILED: 502 } as const;

/** Résolution du fournisseur pour CETTE génération, quand le client a choisi une IA (ticket
 *  « CHOIX DE L'IA »). Même forme que RenderProviderResolution (render-handler.ts) — et même règle :
 *  un échec est un échec, jamais un repli silencieux sur un autre fournisseur ou une autre clé. */
export type PhotoProviderResolution = { provider: PhotoRedesignProvider; source: "personal" | "platform" } | { error: "PERSONAL_KEY_MISSING" | "NOT_CONFIGURED" };

export interface PhotoRedesignRouteDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  rateLimit: (params: RateLimitParams) => RateLimitDecision;
  consumeQuota: (params: ConsumeQuotaParams) => Promise<QuotaConsumeResult>;
  /** Ledger de crédits (ticket « CRÉDITS »), FACULTATIF : sans lui, rien ne change. */
  credits?: CreditGate;
  getStorageBytes: (userId: string) => Promise<number>;
  providerFactory: () => PhotoRedesignProvider | null;
  /** Fabrique tenant compte du choix « Source IA / Provider / Modèle » du client. FACULTATIVE : sans
   *  elle, `providerFactory` reprend la main et le comportement est strictement celui d'avant. */
  providerFactoryFor?: (selection: RenderKeySelection, userId: string) => PhotoProviderResolution;
  log: AiCallSink;
  projects: ProjectPhotoRedesignReader & ProjectPhotoRedesignWriter;
  /** Résolution SERVEUR des produits catalogue sélectionnés (étape "CONSOLIDATION PRODUIT", point
   *  12) — injectée pour que ce handler reste testable en Node nu, sans accès disque. */
  resolveProducts?: (selections: PhotoProductSelection[], userId: string) => Promise<PhotoProductReference[]>;
}

interface PhotoRedesignRequestBody { edits?: unknown; designBrief?: unknown; timeoutMs?: unknown; glbReferences?: unknown; photo?: unknown; prompt?: unknown; basedOnVersionId?: unknown; zone?: unknown; zoneAction?: unknown; product?: unknown; productSelections?: unknown; references?: unknown; requestId?: unknown; source?: unknown; provider?: unknown; model?: unknown; }

/** Clé d'idempotence du clic (ticket « CRÉDITS ») — même rôle que dans render-handler.ts et
 *  video-handler.ts : un rejeu technique ne peut pas débiter deux fois la même génération. */
const MAX_REQUEST_ID_LENGTH = 100;

function photoTooLarge(photo: unknown): boolean {
  return typeof photo === "string" && photo.length * 0.75 > MAX_PHOTO_BYTES;
}

const OPTIONAL_PRODUCT_STRING_FIELDS = ["brandId", "productId", "variantId", "sku"] as const;

// Coercition de forme uniquement (étape "Produit → Pièce") — même principe que parseZone : `image`
// doit être une chaîne (validée plus strictement par le service, voir isValidPhotoRedesignInput),
// les identifiants catalogue facultatifs sont retenus seulement s'ils sont bien des chaînes. Une
// valeur qui n'a MÊME PAS la forme d'un produit (pas un objet, `image` absente) est traitée comme
// "aucun produit fourni".
function parseProduct(raw: unknown): PhotoProductReference | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.image !== "string") return undefined;
  const product: PhotoProductReference = { image: candidate.image };
  for (const field of OPTIONAL_PRODUCT_STRING_FIELDS) { if (typeof candidate[field] === "string") product[field] = candidate[field] as string; }
  return product;
}

// Coercition de forme uniquement (étape "édition ciblée par zone") — jamais de validation de plage
// ici : une zone dont les coordonnées sont numériques mais hors cadre est transmise telle quelle au
// service, qui la refuse explicitement (PHOTO_REDESIGN_INVALID_INPUT, voir isValidPhotoZone). Seule
// une valeur qui n'a MÊME PAS la forme d'une zone (pas un objet, coordonnées non numériques) est
// traitée ici comme "aucune zone demandée", au même principe déjà appliqué à `prompt`/`photo`.
function parseZone(raw: unknown): PhotoZone | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Record<string, unknown>;
  const { x, y, width, height } = candidate;
  if (![x, y, width, height].every((value) => typeof value === "number" && Number.isFinite(value))) return undefined;
  return { x: x as number, y: y as number, width: width as number, height: height as number };
}

function parseZoneAction(raw: unknown): PhotoZoneAction | undefined {
  return typeof raw === "string" && raw in PHOTO_ZONE_ACTION_LABELS ? raw as PhotoZoneAction : undefined;
}

/** Recompose la liste finale dans l'ORDRE demandé par l'utilisateur. Les produits catalogue sont
 *  appariés aux références résolues côté serveur par leur identifiant ; les imports sont repris tels
 *  quels, avec leur nom d'origine. La zone propre de chaque référence est reportée sur l'entrée
 *  correspondante — jamais partagée avec ses voisines. Fonction pure. */
export function buildOrderedReferences(references: PhotoReferenceRequest[], resolved: PhotoProductReference[]): PhotoProductReference[] {
  const byId = new Map<string, PhotoProductReference[]>();
  for (const item of resolved) {
    const key = `${item.source ?? "common"}:${item.productId ?? ""}`;
    const bucket = byId.get(key);
    if (bucket) bucket.push(item); else byId.set(key, [item]);
  }
  const ordered: PhotoProductReference[] = [];
  for (const reference of references) {
    if (reference.origin === "upload") {
      ordered.push({ image: reference.image, source: "upload", ...(reference.name ? { name: reference.name } : {}), ...(reference.zone ? { zone: reference.zone } : {}) });
      continue;
    }
    const match = byId.get(`${reference.origin}:${reference.id}`)?.shift();
    if (!match) continue;
    ordered.push({ ...match, ...(reference.zone ? { zone: reference.zone } : {}) });
  }
  return ordered.slice(0, MAX_PHOTO_REFERENCES);
}

export function createPhotoRedesignHandler(deps: PhotoRedesignRouteDependencies): (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response> {
  return async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
    const requestAt = Date.now();
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      // Un projet inexistant ou appartenant à un autre utilisateur reçoit exactement la même
      // réponse (voir project-store.ts, getForUser) : jamais de révélation d'existence.
      const project = await deps.projects.getForUser(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      // Un projet "plan-analysis" (ou tout futur import) n'est PAS un projet photo : jamais de
      // redesign photo dessus, même principe que PROJECT_HAS_NO_PLAN côté rendu 3D — chaque
      // parcours reste strictement le sien (voir l'étape : "ne pas appeler plan-analysis pour une
      // photo", réciproquement ici).
      if (project.sourceType !== "photo") return Response.json({ error: "Ce projet n'est pas un projet photo.", code: "PROJECT_NOT_PHOTO" }, { status: 400 });

      const decision = deps.rateLimit({ userId: user.userId, key: AI_CAPABILITY, limit: PHOTO_REDESIGN_LIMIT, window: PHOTO_REDESIGN_WINDOW_MS, maxConcurrent: PHOTO_REDESIGN_MAX_CONCURRENT });
      if (!decision.allowed) return rateLimitResponse(decision);
      try {
        const body = (await request.json().catch(() => null)) as PhotoRedesignRequestBody | null;
        const rawProductImage = body && typeof body.product === "object" && body.product !== null ? (body.product as Record<string, unknown>).image : undefined;
        if (!body || photoTooLarge(body.photo) || photoTooLarge(rawProductImage)) return Response.json({ error: "La photo transmise est invalide ou trop volumineuse.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        if (body.designBrief !== undefined && !isPhotoDesignBrief(body.designBrief)) return Response.json({ error: "Le brief de conception est invalide. Vérifiez les réglages choisis.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        const designBrief = body.designBrief === undefined ? undefined : copyPhotoDesignBrief(body.designBrief);
        if (designBrief && (body.zone != null || body.product != null || (Array.isArray(body.references) && body.references.length) || (Array.isArray(body.productSelections) && body.productSelections.length))) return Response.json({ error: "Le parcours global et la retouche ciblée doivent être réalisés dans deux versions séparées.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        // zone/zoneAction (étape "édition ciblée par zone") : FACULTATIFS — une action sans zone
        // est ignorée (jamais transmise seule, sans signification), une zone sans action retombe
        // sur "change" (comportement par défaut le plus naturel d'une sélection).
        const zone = parseZone(body.zone);
        let zoneAction = zone ? (parseZoneAction(body.zoneAction) ?? "change") : undefined;
        // product (étape "Produit → Pièce") : FACULTATIF — une consigne (`prompt`) vide n'est
        // refusée par le service QUE si aucun produit n'est fourni (voir isValidPhotoRedesignInput).
        const product = parseProduct(body.product);
        // productSelections (étape "CONSOLIDATION PRODUIT", points 11-12) : de simples RÉFÉRENCES
        // catalogue. Leurs images réelles sont lues côté serveur — un client ne peut donc jamais
        // faire passer une image quelconque pour un produit du catalogue, et l'image envoyée au
        // fournisseur est toujours celle réellement enregistrée pour ce produit.
        // `references` (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : la liste UNIFIÉE — photos
        // importées et produits des deux bibliothèques, dans l'ordre choisi par l'utilisateur, avec
        // la zone propre de chacun. `productSelections` reste accepté pour les clients antérieurs.
        const references = parsePhotoReferences(body.references);
        if (!isValidPhotoReferenceList(references)) return Response.json({ error: "Une zone de référence est hors du cadre de la photo.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        if (references.some((reference) => reference.origin === "upload" && photoTooLarge(reference.image))) {
          return Response.json({ error: "Une image de référence est trop volumineuse.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        }
        const legacySelections = parsePhotoProductSelections(body.productSelections);
        const selections = references.length > 0
          ? references.filter((reference): reference is Extract<PhotoReferenceRequest, { id: string }> => reference.origin !== "upload").map((reference) => ({ source: reference.origin, id: reference.id }))
          : legacySelections;
        const referencesAt = Date.now();
        const resolved = selections.length > 0 && deps.resolveProducts ? await deps.resolveProducts(selections, user.userId) : [];
        const referencesMs = Date.now() - referencesAt;
        // L'ORDRE de la liste finale est celui choisi par l'utilisateur, imports et produits
        // mélangés : c'est lui que voient l'instruction (« Image 2, Image 3… ») et les blocs
        // image_url du fournisseur, et c'est lui qui est rejoué dans l'historique. Un produit que le
        // serveur n'a pas pu résoudre (asset supprimé, produit d'un autre compte non publié) est
        // simplement absent — jamais un produit fantôme sans image.
        const products = references.length > 0 ? buildOrderedReferences(references, resolved) : resolved;
        if (body.edits === undefined && !zoneAction && products.some(item => item.zone)) zoneAction = parseZoneAction(body.zoneAction) ?? "change";
        if (resolved.length !== selections.length) return Response.json({ error: "Un produit sélectionné n'est plus disponible.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        let edits: ReturnType<typeof parsePhotoEdits> | undefined;
        if (body.edits !== undefined) {
          try {
            if (designBrief || body.zone != null || body.zoneAction != null || body.product != null || body.productSelections != null) throw new Error('Utilisez uniquement les retouches numérotées pour cette génération.');
            if (body.references !== undefined && (!Array.isArray(body.references) || body.references.length !== references.length)) throw new Error('La sélection de produits est invalide ou trop longue.');
            edits = parsePhotoEdits(body.edits, products.length);
            for (const edit of edits) if (edit.referenceIndex !== undefined) products[edit.referenceIndex].zone = edit.zone;
          } catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'Retouches invalides.', code: 'PHOTO_REDESIGN_INVALID_INPUT' }, { status: 400 }); }
        }
        if (zoneAction === "remove" && (product || products.length)) return Response.json({ error: "Pour supprimer un objet, retirez les références produit : aucun nouveau produit ne doit être ajouté.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        if (zoneAction === "material" && products.some(p => p.modelUrl)) return Response.json({ error: "Pour intégrer ce modèle 3D, choisissez Changer ou Ajouter.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
        for (const item of products) {
          if (!item.modelUrl) continue;
          try {
            const artifacts = body.glbReferences && typeof body.glbReferences === "object" ? body.glbReferences as Record<string, unknown> : {};
            if (!item.zone && !zone) throw new Error("Sélectionnez une zone de destination pour chaque produit 3D avant de générer.");
            item.glb = validateGlbReference(artifacts[`${item.source}:${item.productId}`], item.modelUrl, item.dimensions);
          } catch (error) {
            return Response.json({ error: error instanceof Error ? error.message : "Référence GLB invalide.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });
          }
        }
        const input = { ...(edits ? { edits } : {}), ...(designBrief ? { designBrief } : {}), signal: request.signal, ...(typeof body.timeoutMs === "number" && Number.isFinite(body.timeoutMs) && body.timeoutMs > 0 ? { timeoutMs: Math.min(body.timeoutMs, 110_000) } : {}), photo: body.photo as string, prompt: typeof body.prompt === "string" ? body.prompt : "", zone, zoneAction, product, ...(products.length > 0 ? { products } : {}) };
        // basedOnVersionId (étape "Photo Studio V1") : l'id de la version ACTIVE côté client au
        // moment de la génération, uniquement une métadonnée de lignage pour l'historique (voir
        // PhotoRedesignProposal.basedOn) — jamais revalidé contre l'historique réellement persisté
        // (aucune décision de sécurité ni de persistance n'en dépend, seul `input.photo` détermine
        // ce qui est réellement envoyé au fournisseur).
        const basedOn = typeof body.basedOnVersionId === "string" ? body.basedOnVersionId : null;
        if (photoFramingIssue(project.photoProposals ?? [], basedOn)) return Response.json({ error: "Cette version a changé de cadrage. Revenez à la photo originale avant de générer.", code: "PHOTO_REDESIGN_INVALID_INPUT" }, { status: 400 });

        // Quota de stockage puis quota mensuel d'appels (étape "FINAL LAUNCH BLOCKERS") : même
        // principe et même ordre que render-handler.ts.
        if ((await deps.getStorageBytes(user.userId)) >= STORAGE_QUOTA_BYTES) return storageQuotaExceededResponse();
        // CHOIX DE L'IA (points 7, 11 et 13). `selection` est ce que l'utilisateur a demandé ;
        // `resolution` est ce que le serveur peut réellement honorer. Quand les deux divergent, on
        // le DIT — on ne substitue jamais un autre fournisseur en silence.
        const selection = parseAiKeySelection({ ...body, taskType: edits ? photoEditsTask(edits, products.length) : photoTaskFor({ zone: !!zone || products.some(item => !!item.zone), zoneAction: zoneAction ?? "change", hasProduct: !!product || products.length > 0 }) }, "photo-redesign", "PHOTO_REDESIGN");
        if (isRenderSelectionError(selection)) return Response.json({ error: selection.message, code: selection.code }, { status: 400 });
        const resolution: PhotoProviderResolution | null = deps.providerFactoryFor ? deps.providerFactoryFor(selection, user.userId) : null;
        if (resolution && "error" in resolution) {
          if (resolution.error === "PERSONAL_KEY_MISSING") {
            return Response.json({ error: "Aucune clé API personnelle n'est enregistrée pour Photo Studio chez ce fournisseur. Ajoutez-la dans Paramètres → IA, ou choisissez « Crédits Real3DRender ».", code: "PHOTO_REDESIGN_PERSONAL_KEY_MISSING" }, { status: 400 });
          }
          return Response.json({ error: "Cette IA n'est pas disponible pour Photo Studio.", code: "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED" }, { status: 503 });
        }
        const provider = resolution ? resolution.provider : deps.providerFactory();
        if (provider?.model) {
          const effective = parseAiKeySelection({ ...selection, provider: provider.providerName ?? selection.provider, model: provider.model }, "photo-redesign", "PHOTO_REDESIGN");
          if (isRenderSelectionError(effective)) return Response.json({ error: effective.message, code: effective.code }, { status: 400 });
        }

        const accessDenied = clientAiAccessResponse(user.userId, resolution?.source ?? 'platform');
        if (accessDenied) return accessDenied;
        const quotaDecision = await deps.consumeQuota({ userId: user.userId, capability: "photo-redesign", limit: quotaLimit("photo-redesign", user.userId) });
        if (!quotaDecision.allowed) return quotaExceededResponse(quotaDecision);

        // CRÉDITS : estimate → reserve → generate → commit, release si la génération échoue.
        const photoReference = typeof body.requestId === "string" && body.requestId.trim().length > 0 && body.requestId.length <= MAX_REQUEST_ID_LENGTH ? body.requestId.trim() : crypto.randomUUID();
        const loggedRequestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(photoReference) ? photoReference : createHash("sha256").update(photoReference).digest("hex");
        // La clé réellement résolue et le modèle choisi déterminent la réservation.
        // Posséder une autre clé personnelle ne rend pas gratuit un appel plateforme.
        const hold = deps.credits ? await deps.credits.reserve({ userId: user.userId, capability: "photo-redesign", reference: photoReference, ...(resolution ? { personalKey: resolution.source === "personal" } : {}), model: provider?.model }) : null;
        if (hold?.status === "insufficient") return insufficientCreditsResponse(hold.required, hold.balance);
        if (hold?.status === "busy") return creditsBusyResponse();

        if (input.timeoutMs !== undefined) input.timeoutMs = Math.max(1, input.timeoutMs - (Date.now() - requestAt));
        const startedAt = Date.now();
        let paidResult: PhotoRedesignResult | undefined;
        let charged = false;
        try {
          const result = paidResult = await new PhotoRedesignService(() => provider).redesign(input);
          if (result.validationFailure) throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_RESULT", result.validationFailure);
          if (hold?.status === "reserved" && deps.credits) {
            await deps.credits.commit({ userId: user.userId, reservationId: hold.reservationId, capability: "photo-redesign", provider: result.providerName, ...(result.model ? { model: result.model } : {}) });
            charged = true;
          }
          // Journalisation serveur uniquement : provider/modèle/durée/succès/coût — jamais la
          // photo, le prompt de l'utilisateur ou l'image générée (même liste blanche stricte que
          // AiCallLogEntry, voir ai-call-log.ts).

          // `product` persisté = seulement les identifiants catalogue facultatifs (jamais
          // `product.image` : l'image du produit fourni n'est JAMAIS conservée après l'appel au
          // fournisseur, voir le rapport d'étape) — la simple présence de la clé (même `{}`) sert
          // de badge d'historique "généré à partir d'un produit".
          const productMeta = product ? { ...(product.brandId ? { brandId: product.brandId } : {}), ...(product.productId ? { productId: product.productId } : {}), ...(product.variantId ? { variantId: product.variantId } : {}), ...(product.sku ? { sku: product.sku } : {}) } : undefined;
          // Historique (étape "CONSOLIDATION PRODUIT", point 15) : identifiants, origine, nom et
          // catégorie des produits catalogue RÉELLEMENT utilisés — jamais leur image (voir
          // PhotoRedesignProposal). En revenant sur une version, l'utilisateur voit donc
          // exactement quels produits ont servi à la produire.
          // Historique : identité, origine, ordre et zone de chaque référence RÉELLEMENT utilisée —
          // jamais son image. Une photo importée y figure donc par son nom et sa zone, et son
          // contenu binaire n'est conservé nulle part après l'appel au fournisseur.
          const productsMeta = products.map((item) => ({
            id: item.productId ?? "",
            source: (item.source === "user" ? "user" : item.source === "upload" ? "upload" : "common") as "common" | "user" | "upload",
            name: item.name ?? (item.source === "upload" ? "Photo de référence" : "Produit"),
            ...(item.category ? { category: item.category } : {}),
            ...(item.zone ? { zone: item.zone } : {}),
          }));
          const proposal: PhotoRedesignProposal = { ...(edits ? { edits } : {}), ...(designBrief ? { designBrief } : {}), ...(result.resolution ? { resolution: result.resolution } : {}), ...(result.framingChanged ? { framingChanged: result.framingChanged } : {}), ...(result.referenceImageCount !== undefined ? { referenceImageCount: result.referenceImageCount } : {}), requestId: loggedRequestId, ...(result.productIntegration ? { productIntegration: result.productIntegration } : {}), ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}), durationMs: Date.now() - requestAt, taskType: selection.taskType, id: crypto.randomUUID(), prompt: input.prompt.trim(), image: result.image, createdAt: new Date().toISOString(), basedOn, ...(zone ? { zone, zoneAction } : {}), ...(product ? { product: productMeta } : {}), ...(productsMeta.length > 0 ? { products: productsMeta } : {}), ...(result.providerName ? { providerName: result.providerName } : {}), ...(result.model ? { model: result.model } : {}) };
          // Une proposition générée avec succès est renvoyée à l'utilisateur même si sa
          // PERSISTANCE échoue (disque indisponible) : même principe que trySavePlan
          // (plan-analyze-handler.ts) — un échec d'écriture ne doit jamais transformer une
          // génération réussie en échec affiché.
          const storageAt = Date.now();
          const saved = await deps.projects.appendPhotoProposal(id, user.userId, { photo: input.photo, proposal }).catch(() => null);
          const timings = { ...result.timings, preparation: (result.timings?.preparation ?? 0) + startedAt - requestAt - referencesMs, references: referencesMs, glb: products.reduce((sum, p) => sum + (p.glb?.renderMs ?? 0), 0), storage: Date.now() - storageAt, total: Date.now() - requestAt };
          deps.log({ requestId: loggedRequestId, capability: AI_CAPABILITY, taskType: selection.taskType, provider: result.providerName, model: result.model, durationMs: Date.now() - startedAt, success: true, timings, ...(result.resolution ? { resolution: result.resolution } : {}), ...(result.referenceImageCount !== undefined ? { referenceImageCount: result.referenceImageCount } : {}), ...(resolution ? { keySource: resolution.source } : {}), ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}) });
          // Point 13 : « Généré avec : Provider — Model », et l'origine RÉELLE de la clé utilisée.
          return Response.json({ proposal, timings, ...(result.costUsd !== undefined ? { costUsd: result.costUsd } : {}), photo: saved?.photo ?? input.photo, saved: saved !== null, ...(resolution ? { resultSource: resolution.source } : {}) }, { headers: rateLimitHeaders(decision) });
        } catch (error) {
          const errorCode = error instanceof PhotoRedesignError ? error.code : "UNKNOWN_ERROR";
          deps.log({ requestId: loggedRequestId, capability: AI_CAPABILITY, taskType: selection.taskType, provider: provider?.providerName, model: provider?.model, durationMs: Date.now() - startedAt, success: false, errorCode, ...(paidResult?.costUsd !== undefined ? { costUsd: paidResult.costUsd } : {}), ...(paidResult?.timings ? { timings: paidResult.timings } : {}), ...(resolution ? { keySource: resolution.source } : {}) });
          if (!charged && hold?.status === "reserved" && deps.credits) await deps.credits.release({ userId: user.userId, reservationId: hold.reservationId, note: "Génération Photo Studio échouée — crédits restitués" });
          throw error;
        }
      } finally {
        decision.release();
      }
    } catch (error) {
      if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      if (error instanceof PhotoRedesignError) return Response.json({ error: error.message, code: error.code }, { status: statuses[error.code] });
      return Response.json({ error: "La demande de redesign a échoué.", code: "PHOTO_REDESIGN_FAILED" }, { status: 500 });
    }
  };
}
