// Logique de /api/admin/platform-settings (ticket « SUPER ADMIN CONFIGURATION ÉDITABLE ») — même
// principe que provider-config-handler.ts : aucune dépendance next/headers, testable en Node nu.
//
// Cette route ne manipule AUCUN secret. Les clés API restent exclusivement sur
// /api/admin/providers (statut + remplacer + tester + supprimer, valeur jamais relue) : mélanger
// les deux ferait transiter un secret dans un formulaire de réglages généraux.
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import type { ProviderCapability, ProviderConfigStatus } from "../ai-guard/provider-config-store.ts";
import { PROVIDER_CAPABILITIES } from "../ai-guard/provider-config-store.ts";
import { providersForCapability, type CompatibleModel } from "../ai-guard/provider-catalog.ts";
import { OPENAI_COMPATIBLE_PROVIDERS } from "../ai-guard/openai-compatible.ts";
import { QUOTA_CAPABILITIES, QUOTA_CAPABILITY_LABELS, QUOTA_LIMIT_DEFAULTS, type QuotaCapability } from "../quota/quota-types.ts";
import { capabilityModel, clearCapabilityModel, ENV_ONLY_SETTINGS, isCapabilityEnabled, QUOTA_BOUNDS, resolveCreditPrices, resolveQuotaLimit, sanitizePlatformSettings, type PlatformSettings } from "./platform-settings.ts";
import { CREDIT_PRICE_BOUNDS, estimateCredits, formatCreditEstimate, type CreditEstimate } from "../credits/credit-pricing.ts";

export interface PlatformSettingsDependencies {
  requireAdmin: () => Promise<AuthenticatedUser>;
  getSettings: () => PlatformSettings;
  saveSettings: (patch: PlatformSettings, actor: string, options?: { replace?: boolean; detail?: string }) => PlatformSettings;
  getStatuses: (userId: string) => ProviderConfigStatus[];
  /** Modèles réellement disponibles chez CE fournisseur (catalogue public ou API du fournisseur,
   *  voir provider-catalog.ts). Jamais une liste écrite à la main dans l'UI. */
  listModels: (provider: string, capability: ProviderCapability) => Promise<CompatibleModel[]>;
  /** Modèle qu'appliquerait RÉELLEMENT un appel maintenant, tel que le calcule le resolveur de
   *  cette capacité — c'est ce que l'écran affiche, jamais une reconstitution approchée. */
  effectiveModel: (capability: ProviderCapability) => string | null;
}

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

export const PLATFORM_CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  "plan-analysis": "Analyse de plan",
  "design-suggestion": "Imagine",
  "image-render": "Rendu photoréaliste",
  "photo-redesign": "Photo Studio",
  "video-generation": "Vidéo",
  email: "Envoi d'emails",
};

/** Ordre d'affichage EXACT demandé par le ticket, l'envoi d'emails ensuite (il est réel, mais ce
 *  n'est pas une capacité de génération). */
export const PLATFORM_CAPABILITY_ORDER: ProviderCapability[] = ["plan-analysis", "design-suggestion", "image-render", "photo-redesign", "video-generation", "email"];

export interface CapabilityConfigView {
  capability: ProviderCapability;
  label: string;
  enabled: boolean;
  /** « Source plateforme » : d'où vient RÉELLEMENT la clé qu'utiliserait un appel maintenant. */
  source: "admin" | "env" | "none";
  provider: string | null;
  providers: Array<{ id: string; name: string }>;
  /** Surcharge enregistrée depuis cet écran (vide = valeur par défaut du code/.env). */
  modelOverride: string | null;
  /** Modèle réellement appliqué, surcharge comprise. */
  effectiveModel: string | null;
  configured: boolean;
  maskedKey: string | null;
  updatedAt: string | null;
  /** Fournisseur compatible API OpenAI : base URL et nom enregistrés (ticket « PROVIDERS IA
   *  OUVERTS »). Ce ne sont pas des secrets — ils sont renvoyés pour être corrigés, contrairement
   *  à la clé, qui n'est jamais réaffichée. */
  baseUrl: string | null;
  providerLabel: string | null;
  /** Fournisseurs de cette capacité qui exigent une base URL et/ou un nom, décrits par le
   *  catalogue serveur : le formulaire n'a aucune liste en dur. */
  openAiCompatible: Array<{ id: string; name: string; defaultBaseUrl: string; requiresBaseUrl: boolean; requiresLabel: boolean }>;
}

export function buildCapabilityViews(deps: Pick<PlatformSettingsDependencies, "getSettings" | "getStatuses" | "effectiveModel">, userId: string, envConfigured: (capability: ProviderCapability) => boolean): CapabilityConfigView[] {
  const settings = deps.getSettings();
  const statuses = new Map(deps.getStatuses(userId).map((status) => [status.capability, status]));
  return PLATFORM_CAPABILITY_ORDER.filter((capability) => PROVIDER_CAPABILITIES.includes(capability)).map((capability) => {
    const platform = statuses.get(capability)?.platform;
    const fromAdmin = Boolean(platform?.configured);
    const fromEnv = envConfigured(capability);
    const effective = deps.effectiveModel(capability);
    return {
      capability,
      label: PLATFORM_CAPABILITY_LABELS[capability],
      enabled: isCapabilityEnabled(settings, capability),
      source: fromAdmin ? "admin" : fromEnv ? "env" : "none",
      provider: platform?.provider ?? null,
      providers: providersForCapability(capability).map((choice) => ({ id: choice.id, name: choice.name })),
      modelOverride: capabilityModel(settings, capability) ?? null,
      effectiveModel: effective,
      configured: fromAdmin || fromEnv,
      maskedKey: platform?.maskedKey ?? null,
      updatedAt: platform?.updatedAt ?? null,
      baseUrl: platform?.baseUrl ?? null,
      providerLabel: platform?.label ?? null,
      openAiCompatible: providersForCapability(capability)
        .filter((choice) => OPENAI_COMPATIBLE_PROVIDERS[choice.id])
        .map((choice) => {
          const definition = OPENAI_COMPATIBLE_PROVIDERS[choice.id];
          return { id: definition.id, name: definition.name, defaultBaseUrl: definition.defaultBaseUrl ?? "", requiresBaseUrl: definition.requiresBaseUrl, requiresLabel: definition.requiresLabel };
        }),
    };
  });
}

export interface QuotaConfigView { capability: QuotaCapability; label: string; limit: number; defaultLimit: number; overridden: boolean }

/** Grille de prix en crédits, telle que l'écran Système la montre (ticket « CRÉDITS ») : le prix
 *  enregistré pour la capacité, les prix par modèle, et l'estimation RÉELLE qui en découle — celle
 *  que verra l'utilisateur avant de cliquer. Aucun prix par défaut : `configured: false` signifie
 *  « Coût non disponible », et rien n'est débité tant que la case n'est pas remplie. */
export interface CreditPriceView {
  capability: QuotaCapability;
  label: string;
  credits: number | null;
  models: Array<{ model: string; credits: number }>;
  configured: boolean;
  estimate: CreditEstimate;
  estimateLabel: string;
}

export function buildCreditPriceViews(settings: PlatformSettings, effectiveModel: (capability: QuotaCapability) => string | null): CreditPriceView[] {
  const prices = resolveCreditPrices(settings);
  return QUOTA_CAPABILITIES.map((capability) => {
    const entry = prices[capability];
    const estimate = estimateCredits(prices, capability, { model: effectiveModel(capability) });
    return {
      capability,
      label: QUOTA_CAPABILITY_LABELS[capability],
      credits: entry?.credits ?? null,
      models: Object.entries(entry?.models ?? {}).map(([model, credits]) => ({ model, credits })),
      configured: estimate.kind !== "unavailable",
      estimate,
      estimateLabel: formatCreditEstimate(estimate),
    };
  });
}

export function buildQuotaViews(settings: PlatformSettings): QuotaConfigView[] {
  return QUOTA_CAPABILITIES.map((capability) => ({
    capability,
    label: QUOTA_CAPABILITY_LABELS[capability],
    limit: resolveQuotaLimit(settings, capability),
    defaultLimit: QUOTA_LIMIT_DEFAULTS[capability],
    overridden: settings.quotas[capability] !== undefined,
  }));
}

/** GET : l'état complet de la configuration plateforme. `?models=<provider>` renvoie en plus les
 *  modèles réellement disponibles chez ce fournisseur — l'écran les redemande à chaque changement
 *  de fournisseur plutôt que d'afficher ceux d'un autre. */
export function createPlatformSettingsListHandler(deps: PlatformSettingsDependencies & { envConfigured: (capability: ProviderCapability) => boolean; creditModel?: (capability: QuotaCapability) => string | null }) {
  return async function GET(request?: Request) {
    try {
      const admin = await deps.requireAdmin();
      const settings = deps.getSettings();
      const params = request ? new URL(request.url).searchParams : null;
      const requested = params?.get("models") ?? null;
      // La capacité en cours d'édition fait partie de la question : les modèles vidéo de fal.ai et
      // ses modèles d'édition d'image ne sont pas les mêmes listes (ticket « MULTI-PROVIDER »).
      const rawCapability = params?.get("modelsCapability") ?? "";
      const modelsCapability = (PROVIDER_CAPABILITIES as string[]).includes(rawCapability) ? rawCapability as ProviderCapability : "image-render";
      const models = requested ? await deps.listModels(requested, modelsCapability) : [];
      return Response.json({
        capabilities: buildCapabilityViews(deps, admin.userId, deps.envConfigured),
        quotas: buildQuotaViews(settings),
        quotaBounds: QUOTA_BOUNDS,
        creditPrices: buildCreditPriceViews(settings, deps.creditModel ?? (() => null)),
        creditPriceBounds: CREDIT_PRICE_BOUNDS,
        envOnly: ENV_ONLY_SETTINGS,
        models,
        modelsProvider: requested,
      });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "PLATFORM_SETTINGS_LIST_FAILED" }, { status: 500 });
    }
  };
}

interface PlatformSettingsPutBody { capabilities?: unknown; quotas?: unknown; creditPrices?: unknown; clearModel?: unknown; detail?: unknown }

/** PUT : applique un patch PARTIEL. Un corps qui, après normalisation, ne contient RIEN d'applicable
 *  est refusé (400) plutôt qu'enregistré comme un no-op : l'écran afficherait « enregistré » sans
 *  qu'aucun réglage n'ait changé. */
export function createPlatformSettingsSetHandler(deps: Pick<PlatformSettingsDependencies, "requireAdmin" | "getSettings" | "saveSettings">) {
  return async function PUT(request: Request) {
    try {
      const admin = await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as PlatformSettingsPutBody | null;
      if (!body) return Response.json({ error: "Requête invalide.", code: "PLATFORM_SETTINGS_INVALID" }, { status: 400 });

      // Effacer une surcharge de modèle : une fusion ne peut pas l'exprimer (une propriété absente
      // d'un patch signifie « inchangée »), d'où ce chemin explicite.
      const clearModel = typeof body.clearModel === "string" && (PROVIDER_CAPABILITIES as string[]).includes(body.clearModel) ? body.clearModel as ProviderCapability : null;
      if (clearModel) {
        const next = clearCapabilityModel(deps.getSettings(), clearModel);
        deps.saveSettings(next, admin.userId, { replace: true, detail: `modèle par défaut réinitialisé (${PLATFORM_CAPABILITY_LABELS[clearModel]})` });
        return Response.json({ ok: true });
      }

      const patch = sanitizePlatformSettings({ capabilities: body.capabilities, quotas: body.quotas, creditPrices: body.creditPrices });
      const touchesCapabilities = Object.keys(patch.capabilities).length > 0;
      const touchesQuotas = Object.keys(patch.quotas).length > 0;
      const touchesPrices = Object.keys(patch.creditPrices).length > 0;
      if (!touchesCapabilities && !touchesQuotas && !touchesPrices) {
        return Response.json({ error: "Aucun réglage valide dans cette requête.", code: "PLATFORM_SETTINGS_EMPTY" }, { status: 400 });
      }
      const detail = typeof body.detail === "string" ? body.detail.slice(0, 160) : undefined;
      deps.saveSettings(patch, admin.userId, detail ? { detail } : {});
      return Response.json({ ok: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Impossible d'enregistrer ces réglages.", code: "PLATFORM_SETTINGS_SET_FAILED" }, { status: 500 });
    }
  };
}
