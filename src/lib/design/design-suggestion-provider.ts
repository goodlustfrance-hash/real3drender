import type { DesignVariant } from "../3d/types";
import type { DesignSuggestionInput, DesignSuggestionProvider } from "./types";
import { buildDesignSuggestionInstruction } from "./design-suggestion-instruction.ts";
import { platformCapabilityOverride, resolveConfiguredApiKey } from "../ai-guard/provider-config-store.ts";
import { OPENAI_COMPATIBLE_PROVIDERS, resolveBaseUrl } from "../ai-guard/openai-compatible.ts";
import { assertPublicHost } from "../ai-guard/openai-compatible-net.ts";

// Résolution du fournisseur Imagine — même rôle et même principe d'activation EXPLICITE que
// describeConfiguredImageRenderProvider (image-render-provider.ts) : réutiliser une
// OPENROUTER_API_KEY déjà configurée pour l'analyse de plan ou le rendu photoréaliste ne doit
// JAMAIS suffire, à elle seule, à déclencher un appel payant pour Imagine. Tant que
// DESIGN_SUGGESTION_PROVIDER n'est pas explicitement définie, describeConfiguredDesignSuggestionProvider()
// renvoie `null` — le panneau "Imagine" reste fonctionnel dans l'interface mais échoue proprement
// (DESIGN_PROVIDER_NOT_CONFIGURED, voir design-suggestion-service.ts), jamais une proposition
// simulée.
// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : Imagine ne demande AUCUNE image au
// fournisseur — c'est une tâche de texte structuré (choisir, dans un catalogue fermé, des matériaux
// et du mobilier, et répondre en JSON). C'est exactement ce que le client compatible API OpenAI déjà
// en place sait exécuter : `provider` accepte donc aussi Mistral, NVIDIA, OmniRoute et un endpoint
// personnalisé, avec la base URL enregistrée pour CETTE capacité.
export interface ConfiguredDesignSuggestionProvider { provider: string; model: string; baseUrl?: string }

// google/gemini-3.1-flash-lite (OpenRouter) : même famille que Nano Banana 2/Gemini 3.1 Flash
// Image déjà retenu pour le rendu photoréaliste (image-render-provider.ts) — réutilise donc
// OPENROUTER_API_KEY, aucune nouvelle clé. Choisi pour cette capacité précise (texte structuré
// court, pas d'image) pour son faible coût ($0.25/M entrée, $1.50/M sortie), sa latence basse
// (~0.5s de premier jeton, voir le rapport d'étape) et son support confirmé des Structured Outputs
// (response_format: json_schema, strict) — largement suffisant pour choisir parmi une liste fermée
// d'identifiants déjà validés, une tâche qui ne demande pas un modèle de raisonnement plus coûteux.
export const DEFAULT_OPENROUTER_DESIGN_MODEL = "google/gemini-3.1-flash-lite";

export function describeOpenRouterDesignProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredDesignSuggestionProvider | null {
  if (env.DESIGN_SUGGESTION_PROVIDER !== "openrouter") return null;
  return env.OPENROUTER_API_KEY ? { provider: "openrouter", model: env.DESIGN_SUGGESTION_MODEL || DEFAULT_OPENROUTER_DESIGN_MODEL } : null;
}

// Étape "PASSE PRODUIT MAJEURE", point 1A/1B : une clé configurée depuis /admin/providers prime sur
// DESIGN_SUGGESTION_PROVIDER/OPENROUTER_API_KEY — voir image-render-provider.ts pour le même principe.
/** Fournisseur compatible API OpenAI configuré pour Imagine. AUCUN modèle par défaut n'est deviné
 *  ici : contrairement à OpenRouter, dont le modèle par défaut est vérifié et documenté, le
 *  catalogue d'une passerelle ou d'un endpoint privé n'est connu que de son API. Sans modèle choisi
 *  (liste réelle du fournisseur, voir provider-models-server.ts), la capacité reste NON configurée —
 *  jamais un identifiant inventé qui échouerait au premier appel. */
export function describeOpenAICompatibleDesignProvider(): ConfiguredDesignSuggestionProvider | null {
  const stored = resolveConfiguredApiKey("design-suggestion");
  if (!stored || !OPENAI_COMPATIBLE_PROVIDERS[stored.provider]) return null;
  const baseUrl = resolveBaseUrl(stored.provider, stored.baseUrl);
  if (!baseUrl || !stored.model) return null;
  return { provider: stored.provider, model: stored.model, baseUrl };
}

export function describeConfiguredDesignSuggestionProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredDesignSuggestionProvider | null {
  const override = platformCapabilityOverride("design-suggestion");
  if (!override.enabled) return null;
  const stored = resolveConfiguredApiKey("design-suggestion");
  if (stored && stored.provider === "openrouter") return { provider: "openrouter", model: override.model || stored.model || env.DESIGN_SUGGESTION_MODEL || DEFAULT_OPENROUTER_DESIGN_MODEL };
  const compatible = describeOpenAICompatibleDesignProvider();
  if (compatible) return override.model ? { ...compatible, model: override.model } : compatible;
  const fromEnv = describeOpenRouterDesignProvider(env);
  return fromEnv && override.model ? { ...fromEnv, model: override.model } : fromEnv;
}

function resolveDesignApiKey(): string { return resolveConfiguredApiKey("design-suggestion")?.apiKey ?? process.env.OPENROUTER_API_KEY as string; }

// Forme "sur le fil" demandée au modèle (voir buildDesignSuggestionInstruction) : DÉLIBÉRÉMENT
// PLUS PAUVRE que DesignVariant (types.ts) — id/roomId/sourcePrompt/createdAt ne sont JAMAIS
// demandés au modèle, le serveur les fixe lui-même juste après (voir toDesignVariant) : un modèle
// ne peut donc structurellement jamais inventer un id, cibler une autre pièce que celle demandée,
// falsifier le prompt d'origine ou une date. wallMaterials/furnitureVariants sont des TABLEAUX de
// paires (jamais un objet à clés dynamiques) : un schéma JSON strict (additionalProperties: false)
// ne peut pas exprimer un dictionnaire à clés arbitraires, voir designVariantJsonSchema ci-dessous.
interface WireMaterialEntry { wallId?: unknown; materialId?: unknown; }
interface WireFurnitureSuggestion { assetId?: unknown; variantId?: unknown; }
interface WireFurnitureVariantEntry { entityId?: unknown; variantId?: unknown; }
interface WireVariant { name?: unknown; summary?: unknown; wallMaterials?: unknown; roomMaterial?: unknown; furnitureSuggestions?: unknown; furnitureVariants?: unknown; lightingPresetId?: unknown; environmentId?: unknown; }
interface OpenRouterChatResult { choices?: Array<{ message?: { content?: string } }>; }

const SCHEMA_NAME = "design_variants";

function designVariantJsonSchema(count: number): Record<string, unknown> {
  const variant = {
    type: "object", additionalProperties: false,
    properties: {
      name: { type: "string" },
      summary: { type: "string" },
      wallMaterials: { type: "array", items: { type: "object", additionalProperties: false, properties: { wallId: { type: "string" }, materialId: { type: "string" } }, required: ["wallId", "materialId"] } },
      roomMaterial: { type: ["string", "null"] },
      furnitureSuggestions: { type: "array", items: { type: "object", additionalProperties: false, properties: { assetId: { type: "string" }, variantId: { type: ["string", "null"] } }, required: ["assetId", "variantId"] } },
      furnitureVariants: { type: "array", items: { type: "object", additionalProperties: false, properties: { entityId: { type: "string" }, variantId: { type: "string" } }, required: ["entityId", "variantId"] } },
      lightingPresetId: { type: ["string", "null"] },
      environmentId: { type: ["string", "null"] },
    },
    required: ["name", "summary", "wallMaterials", "roomMaterial", "furnitureSuggestions", "furnitureVariants", "lightingPresetId", "environmentId"],
  };
  return { type: "object", additionalProperties: false, properties: { variants: { type: "array", minItems: count, maxItems: count, items: variant } }, required: ["variants"] };
}

const asString = (value: unknown): string | null => typeof value === "string" ? value : null;
const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

/** Convertit une entrée "sur le fil" en DesignVariant complète — jamais un accès direct non gardé
 *  à un champ, quelle que soit la conformité réelle de la réponse (response_format strict est une
 *  promesse du fournisseur, pas une garantie absolue, même principe que plan-analysis-provider.ts) :
 *  tout champ mal formé retombe sur une valeur vide/neutre plutôt que de faire planter l'appel —
 *  c'est ensuite isDesignVariantShape/validateDesignVariantAgainstCatalog (design-variant.ts,
 *  appelés par DesignSuggestionService juste après) qui rejette proprement une variante devenue
 *  invalide de ce fait, jamais un crash serveur. id/roomId/sourcePrompt/createdAt sont fixés ICI,
 *  jamais lus depuis `wire` (voir le commentaire sur WireVariant ci-dessus). */
function toDesignVariant(wire: WireVariant, input: DesignSuggestionInput): DesignVariant {
  const wallMaterials = asArray(wire?.wallMaterials) as WireMaterialEntry[];
  const furnitureSuggestions = asArray(wire?.furnitureSuggestions) as WireFurnitureSuggestion[];
  const furnitureVariants = asArray(wire?.furnitureVariants) as WireFurnitureVariantEntry[];
  return {
    id: `design-variant-${crypto.randomUUID()}`,
    name: asString(wire?.name) ?? "",
    summary: asString(wire?.summary) ?? "",
    roomId: input.room.roomId,
    sourcePrompt: input.prompt,
    wallMaterials: Object.fromEntries(wallMaterials.map((entry) => [asString(entry?.wallId), asString(entry?.materialId)]).filter((pair): pair is [string, string] => pair[0] !== null && pair[1] !== null)),
    roomMaterial: asString(wire?.roomMaterial),
    furnitureSuggestions: furnitureSuggestions.map((entry) => { const assetId = asString(entry?.assetId); if (!assetId) return null; const variantId = asString(entry?.variantId); return variantId ? { assetId, variantId } : { assetId }; }).filter((item): item is { assetId: string; variantId?: string } => item !== null),
    furnitureVariants: Object.fromEntries(furnitureVariants.map((entry) => [asString(entry?.entityId), asString(entry?.variantId)]).filter((pair): pair is [string, string] => pair[0] !== null && pair[1] !== null)),
    lightingPresetId: asString(wire?.lightingPresetId),
    environmentId: asString(wire?.environmentId),
    createdAt: new Date().toISOString(),
  };
}

// Même API "chat completions" OpenRouter, mêmes en-têtes/Structured Outputs que
// OpenRouterImageRenderProvider (image-render-provider.ts) et OpenRouterPlanAnalysisProvider
// (plan-analysis-provider.ts) — texte uniquement ici, aucune image envoyée ni reçue.
export class OpenRouterDesignSuggestionProvider implements DesignSuggestionProvider {
  readonly providerName: string;
  readonly model: string | undefined;

  constructor() {
    const configured = describeConfiguredDesignSuggestionProvider();
    this.providerName = configured?.provider ?? "openrouter";
    this.model = configured?.model;
  }

  async generate(input: DesignSuggestionInput): Promise<DesignVariant[]> {
    const configured = describeConfiguredDesignSuggestionProvider();
    if (!configured) throw new Error("DESIGN_PROVIDER_NOT_CONFIGURED");
    const apiKey = resolveDesignApiKey();
    const configuredTimeout = Number(process.env.DESIGN_SUGGESTION_TIMEOUT_MS || 30_000);
    const timeout = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 30_000;
    // Fournisseur compatible API OpenAI : même protocole, même corps de requête — seule l'URL
    // change. Protection SSRF vérifiée à CHAQUE appel sur l'adresse réellement résolue, pas
    // seulement à l'enregistrement de la base URL (un nom public peut pointer vers une IP interne).
    const url = configured.baseUrl ? `${configured.baseUrl}/chat/completions` : "https://openrouter.ai/api/v1/chat/completions";
    if (configured.baseUrl) await assertPublicHost(configured.baseUrl);
    const body: Record<string, unknown> = {
      model: configured.model,
      messages: [{ role: "user", content: buildDesignSuggestionInstruction(input) }],
      response_format: { type: "json_schema", json_schema: { name: SCHEMA_NAME, strict: true, schema: designVariantJsonSchema(input.count) } },
    };
    const send = (payload: Record<string, unknown>) => fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(timeout),
      body: JSON.stringify(payload),
    });
    let response = await send(body);
    // Repli JSON : tous les fournisseurs compatibles n'implémentent pas `json_schema`. Quand
    // l'endpoint le refuse (400/422), on retente UNE fois en `json_object`. La réponse passe ensuite
    // par EXACTEMENT la même lecture et la même validation catalogue (design-variant.ts) : un
    // fournisseur plus permissif ne peut pas faire entrer une variante invalide.
    if (!response.ok && (response.status === 400 || response.status === 422) && configured.baseUrl) {
      response = await send({ ...body, response_format: { type: "json_object" } });
    }
    if (!response.ok) throw new Error(`DESIGN_PROVIDER_FAILED_${response.status}`);
    const result = await response.json() as OpenRouterChatResult;
    const text = result.choices?.[0]?.message?.content;
    if (!text) throw new Error("DESIGN_INVALID_RESULT");
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { throw new Error("DESIGN_INVALID_RESULT"); }
    if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { variants?: unknown }).variants)) throw new Error("DESIGN_INVALID_RESULT");
    return ((parsed as { variants: unknown[] }).variants).map((wire) => toDesignVariant(wire as WireVariant, input));
  }
}

export function getDesignSuggestionProvider(): DesignSuggestionProvider | null {
  const configured = describeConfiguredDesignSuggestionProvider();
  if (!configured) return null;
  return new OpenRouterDesignSuggestionProvider();
}
