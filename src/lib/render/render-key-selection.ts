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
import type { ProviderCapability } from "../ai-guard/provider-capabilities.ts";
import { missingCapabilities, MODEL_CAPABILITY_LABELS, TASK_PROFILES, type AiTaskType } from "../ai-guard/model-capabilities.ts";

export type RenderSource = "credits" | "personal";

export interface RenderKeySelection { source: RenderSource; provider: string; model?: string; taskType?: AiTaskType }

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
const MODEL_ID_PATTERN = new RegExp(`^${MODEL_SEGMENT}(?:/${MODEL_SEGMENT}){0,6}$`, "i");

export function isValidModelId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_MODEL_LENGTH && MODEL_ID_PATTERN.test(value);
}

export interface RenderSelectionError { code: string; message: string }

/** Interprète les champs `source`/`provider`/`model` d'une requête. Absents (client antérieur à
 *  cette étape, appel API direct) : on retombe exactement sur le comportement historique — crédits
 *  plateforme, provider par défaut, modèle par défaut du code.
 *
 *  Ticket « CHOIX DE L'IA » : la capacité est un PARAMÈTRE. Photo Studio pose littéralement la même
 *  question que le Render Studio (quelle source, quel fournisseur, quel modèle) — un second module
 *  de lecture, avec ses propres règles, finirait par diverger de celui-ci. Seule la capacité change,
 *  donc seule la liste des fournisseurs autorisés change. */
export function parseAiKeySelection(
  body: { source?: unknown; provider?: unknown; model?: unknown; taskType?: unknown } | null | undefined,
  capability: ProviderCapability,
  errorPrefix: string,
): RenderKeySelection | RenderSelectionError {
  const source: RenderSource = body?.source === "personal" ? "personal" : "credits";
  const provider = typeof body?.provider === "string" && body.provider.length > 0 ? body.provider : DEFAULT_RENDER_PROVIDER;
  if (!isProviderAllowedFor(capability, provider)) {
    return { code: `${errorPrefix}_PROVIDER_NOT_ALLOWED`, message: "Ce fournisseur ne sait pas exécuter cette tâche." };
  }
  // `taskType` : la tâche que le client déclare vouloir exécuter (ticket « CHOIX DE L'IA », points 9
  // et 13). Elle sert à DEUX choses, et à rien d'autre : refuser un modèle incapable, et journaliser
  // ce qui a été demandé. Une valeur inconnue est simplement ignorée — un client plus ancien qui ne
  // l'envoie pas conserve exactement le comportement d'avant.
  const requested = typeof body?.taskType === "string" && body.taskType in TASK_PROFILES ? (body.taskType as AiTaskType) : undefined;
  const task = requested ? { taskType: requested } : {};
  if (body?.model === undefined || body?.model === null || body?.model === "") return { source, provider, ...task };
  if (!isValidModelId(body.model)) return { code: `${errorPrefix}_MODEL_INVALID`, message: "Le modèle demandé est invalide." };
  // Un modèle explicitement demandé mais incapable de la tâche est REFUSÉ, pas remplacé. Le point 11
  // interdit le repli silencieux : « Si le modèle échoue, ne pas basculer silencieusement vers un
  // autre modèle. » La même règle vaut avant l'appel — substituer ici reviendrait à facturer une
  // génération faite par un modèle que l'utilisateur n'a pas choisi.
  if (requested) {
    const gaps = missingCapabilities(provider, body.model, requested);
    if (gaps.length > 0) {
      return { code: `${errorPrefix}_MODEL_INCAPABLE`, message: `Ce modèle ne sait pas ${gaps.map((entry) => MODEL_CAPABILITY_LABELS[entry].toLowerCase()).join(", ")} — nécessaire pour « ${TASK_PROFILES[requested].label} ». Choisissez-en un autre : aucun modèle n'est substitué automatiquement.` };
    }
  }
  return { source, provider, model: body.model, ...task };
}

export function parseRenderKeySelection(body: { source?: unknown; provider?: unknown; model?: unknown; taskType?: unknown } | null | undefined): RenderKeySelection | RenderSelectionError {
  const parsed = parseAiKeySelection(body, "image-render", "RENDER");
  if (isRenderSelectionError(parsed) && parsed.code === "RENDER_PROVIDER_NOT_ALLOWED") {
    return { code: parsed.code, message: "Ce fournisseur ne sait pas produire de rendu photoréaliste." };
  }
  return parsed;
}

export function isRenderSelectionError(value: RenderKeySelection | RenderSelectionError): value is RenderSelectionError {
  return "code" in value;
}
