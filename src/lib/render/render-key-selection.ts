// Choix « Source IA / Provider / Modèle » du Render Studio (étape "FINITION RENDU + CLÉS API
// UTILISATEURS", point 2) — module PUR : il ne lit aucune clé, ne fait aucun appel réseau, il ne
// fait qu'interpréter et valider ce que le client a demandé.
//
// Deux sources, et deux seulement :
//   "credits"  -> clé PLATEFORME + quotas mensuels existants (comportement historique) ;
//   "personal" -> clé de l'utilisateur, enregistrée dans Paramètres → IA.
//
// Règle non négociable du point 2 : quand la source est "personal" et que la clé manque ou échoue,
// l'appel ÉCHOUE en le disant. Il n'existe volontairement aucun chemin de repli vers la clé
// plateforme — voir resolveImageRenderCredentials (image-render-provider.ts), qui matérialise ce
// choix en renvoyant une erreur plutôt qu'une autre clé.
import { isProviderAllowedFor } from "../ai-guard/provider-catalog.ts";

export type RenderSource = "credits" | "personal";

export interface RenderKeySelection { source: RenderSource; provider: string; model?: string }

export const DEFAULT_RENDER_PROVIDER = "openrouter";
const MAX_MODEL_LENGTH = 120;

// Contrôle de forme minimal AVANT toute vérification catalogue, pour rejeter immédiatement une
// valeur manifestement fabriquée sans dépendre du réseau.
//
// Ticket « PROVIDERS IA » : la forme dépend du fournisseur, et la supposer unique refusait des
// modèles parfaitement valides.
//   OpenRouter -> "google/gemini-3.1-flash-image"   (un segment / un segment)
//   Replicate  -> "google/nano-banana"              (idem)
//   fal.ai     -> "fal-ai/nano-banana/edit"         (trois segments)
//   Google     -> "gemini-3-pro-image-preview"      (aucun séparateur)
// D'où : de un à trois segments. Ce contrôle ne remplace pas la vérification catalogue, il
// l'précède — la liste réelle du fournisseur reste l'autorité (voir render-handler.ts).
const MODEL_SEGMENT = "[a-z0-9][a-z0-9._-]*";
const MODEL_ID_PATTERN = new RegExp(`^${MODEL_SEGMENT}(?:/${MODEL_SEGMENT}){0,2}$`, "i");

export function isValidModelId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_MODEL_LENGTH && MODEL_ID_PATTERN.test(value);
}

export interface RenderSelectionError { code: "RENDER_PROVIDER_NOT_ALLOWED" | "RENDER_MODEL_INVALID"; message: string }

/** Interprète les champs `source`/`provider`/`model` d'une requête de rendu. Absents (client
 *  antérieur à cette étape, appel API direct) : on retombe exactement sur le comportement
 *  historique — crédits plateforme, provider par défaut, modèle par défaut du code. */
export function parseRenderKeySelection(body: { source?: unknown; provider?: unknown; model?: unknown } | null | undefined): RenderKeySelection | RenderSelectionError {
  const source: RenderSource = body?.source === "personal" ? "personal" : "credits";
  const provider = typeof body?.provider === "string" && body.provider.length > 0 ? body.provider : DEFAULT_RENDER_PROVIDER;
  if (!isProviderAllowedFor("image-render", provider)) {
    return { code: "RENDER_PROVIDER_NOT_ALLOWED", message: "Ce fournisseur ne sait pas produire de rendu photoréaliste." };
  }
  if (body?.model === undefined || body?.model === null || body?.model === "") return { source, provider };
  if (!isValidModelId(body.model)) return { code: "RENDER_MODEL_INVALID", message: "Le modèle demandé est invalide." };
  return { source, provider, model: body.model };
}

export function isRenderSelectionError(value: RenderKeySelection | RenderSelectionError): value is RenderSelectionError {
  return "code" in value;
}
