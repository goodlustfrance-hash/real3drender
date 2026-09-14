// Logique de /api/account/api-keys (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 1) :
// « Chaque utilisateur authentifié doit pouvoir ajouter sa propre clé API » — particulier,
// professionnel, admin, super_admin, sans distinction. Même principe que provider-config-handler.ts
// (aucune dépendance next/headers, testable en Node nu), avec DEUX différences de fond :
//
//  1. requireUser, pas requireAdmin : ces routes sont ouvertes à tout compte authentifié.
//  2. PROPRIÉTÉ STRICTE : l'identifiant utilisateur vient TOUJOURS de la session
//     (`user.userId`), jamais du corps de la requête ni d'un paramètre d'URL. Il n'existe
//     structurellement aucun chemin par lequel un compte — administrateur compris — pourrait lire,
//     modifier ou supprimer la clé d'un autre compte via ces routes : le userId n'y est pas un
//     paramètre. Le `scope` "platform" de l'admin n'est pas non plus accessible ici (voir
//     setPersonal/clearPersonal uniquement dans les dépendances ci-dessous) — un particulier ne
//     peut pas écraser la clé plateforme.
//
// Une clé en clair ne sort JAMAIS de ces routes : la lecture ne renvoie qu'un masque "••••1234"
// (voir getPersonalProviderStatuses, provider-config-store.ts). Le chiffrement est celui déjà en
// place pour /admin/providers (AES-256-GCM, clé dérivée d'AUTH_SESSION_SECRET) — réutilisé tel
// quel, jamais un second mécanisme.
import { AuthError, EmailNotVerifiedError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { PROVIDER_CAPABILITIES, type ProviderCapability, type ProviderConfigStatusEntry } from "../ai-guard/provider-config-store.ts";
import { isProviderAllowedFor, listModelsForProvider, providersForCapability, type CompatibleModel } from "../ai-guard/provider-catalog.ts";
import { OPENAI_COMPATIBLE_PROVIDERS, sanitizeBaseUrl } from "../ai-guard/openai-compatible.ts";

export interface UserApiKeyDependencies {
  requireUser: () => Promise<AuthenticatedUser>;
  getPersonalStatuses: (userId: string) => Array<{ capability: ProviderCapability; personal: ProviderConfigStatusEntry; platformAvailable: boolean }>;
  setPersonal: (userId: string, capability: ProviderCapability, provider: string, apiKey: string, extras?: { model?: string; baseUrl?: string; label?: string }) => void;
  clearPersonal: (userId: string, capability: ProviderCapability) => void;
  testConnection: (provider: string, apiKey: string, baseUrl?: string) => Promise<{ ok: boolean; message: string }>;
  /** Modèles réellement disponibles pour UN fournisseur donné, avec la clé de cet utilisateur
   *  quand le fournisseur en exige une (ticket « PROVIDERS IA »). */
  listModels?: (provider: string, userId: string, capability: ProviderCapability) => Promise<CompatibleModel[]>;
  providerAvailability?: (capability: ProviderCapability, provider: string, userId: string) => { credits: boolean; personal: boolean } | undefined;
  /** Le modèle que la plateforme appelle par défaut pour cette capacité chez ce fournisseur — il
   *  départage les modèles de même score (voir rankModelsForTask). Un identifiant, jamais une clé. */
  configuredModel?: (capability: ProviderCapability, provider: string) => string | null | undefined;
}

function unauthenticated(error: unknown) {
  if (error instanceof EmailNotVerifiedError) return Response.json({ error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

function isProviderCapability(value: string): value is ProviderCapability { return (PROVIDER_CAPABILITIES as string[]).includes(value); }

// Capacités réellement proposées à un utilisateur final dans Paramètres → IA. "email" en est exclu
// à dessein : l'envoi d'emails transactionnels part TOUJOURS du domaine de la plateforme (voir
// email-sender.ts, EMAIL_FROM) — une clé Resend personnelle n'y serait jamais utilisée, la proposer
// serait une fausse fonctionnalité.
export const USER_CONFIGURABLE_CAPABILITIES: ProviderCapability[] = ["image-render", "photo-redesign", "plan-analysis", "design-suggestion", "video-generation"];

export const CAPABILITY_LABELS: Record<ProviderCapability, string> = {
  "image-render": "Rendu photoréaliste",
  "photo-redesign": "Photo Studio",
  "plan-analysis": "Analyse de plan",
  "design-suggestion": "Imagine",
  "video-generation": "Vidéo",
  email: "Emails transactionnels",
};

/** GET /api/account/api-keys : l'état des clés DE L'UTILISATEUR COURANT, plus le catalogue réel des
 *  fournisseurs et des modèles image compatibles (voir provider-catalog.ts). */
export function createUserApiKeyListHandler(deps: Pick<UserApiKeyDependencies, "requireUser" | "getPersonalStatuses" | "listModels" | "providerAvailability" | "configuredModel">) {
  return async function GET(request: Request) {
    try {
      const user = await deps.requireUser();
      const statuses = deps.getPersonalStatuses(user.userId).filter((entry) => USER_CONFIGURABLE_CAPABILITIES.includes(entry.capability));
      // ?provider=… : le Render Studio redemande la liste à CHAQUE changement de fournisseur. Un
      // fournisseur inconnu de la capacité renvoie une liste vide plutôt que celle d'un autre —
      // afficher les modèles OpenRouter sous l'étiquette « fal.ai » serait un faux menu.
      // ?capability=&provider=… : les modèles sont demandés POUR une capacité précise (ticket
      // « PROVIDERS IA OUVERTS » : Mistral ou NVIDIA existent pour l'analyse de plan, jamais pour
      // le rendu). Un couple incohérent renvoie une liste vide plutôt que celle d'un autre.
      const params = request ? new URL(request.url).searchParams : null;
      const requestedCapability = params?.get("capability") ?? "";
      const capability: ProviderCapability = isProviderCapability(requestedCapability) && USER_CONFIGURABLE_CAPABILITIES.includes(requestedCapability) ? requestedCapability : "image-render";
      const requested = params?.get("provider") ?? null;
      const provider = requested && isProviderAllowedFor(capability, requested) ? requested : (capability === "image-render" ? "openrouter" : "");
      const models = params?.get("statusOnly") === "1" ? [] : provider ? await (deps.listModels ?? ((id: string, _userId: string, forCapability: ProviderCapability) => listModelsForProvider(id, null, fetch, forCapability)))(provider, user.userId, capability) : [];
      return Response.json({
        keys: statuses.map((entry) => ({ ...entry, label: CAPABILITY_LABELS[entry.capability], providers: providersForCapability(entry.capability).map(choice => ({ ...choice, availability: deps.providerAvailability?.(entry.capability, choice.id, user.userId) })), openAiCompatible: entry.personal.provider ? Boolean(OPENAI_COMPATIBLE_PROVIDERS[entry.personal.provider]) : false })),
        imageModels: models,
        imageModelProvider: provider,
        imageModelCapability: capability,
        imageModelConfigured: (provider ? deps.configuredModel?.(capability, provider) : null) ?? null,
        // Le formulaire doit savoir QUELS fournisseurs réclament une base URL ou un nom : cette
        // information vient du catalogue, jamais d'une liste recopiée côté client.
        openAiCompatible: Object.values(OPENAI_COMPATIBLE_PROVIDERS).map((provider) => ({ id: provider.id, name: provider.name, defaultBaseUrl: provider.defaultBaseUrl ?? "", requiresBaseUrl: provider.requiresBaseUrl, requiresLabel: provider.requiresLabel, hint: provider.hint })),
      });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Chargement impossible.", code: "USER_API_KEY_LIST_FAILED" }, { status: 500 });
    }
  };
}

interface UserApiKeyPutBody { provider?: unknown; apiKey?: unknown; model?: unknown; baseUrl?: unknown; label?: unknown }

const MAX_API_KEY_LENGTH = 400;
const MAX_MODEL_LENGTH = 120;

/** PUT /api/account/api-keys/[capability] : ajoute OU remplace la clé de l'utilisateur courant pour
 *  cette capacité (« Ajouter ; Remplacer »). Un remplacement écrase simplement l'entrée — la clé
 *  précédente n'est jamais conservée en clair ni en historique. */
export function createUserApiKeySetHandler(deps: Pick<UserApiKeyDependencies, "requireUser" | "setPersonal">) {
  return async function PUT(request: Request, context: { params: Promise<{ capability: string }> }) {
    try {
      const user = await deps.requireUser();
      const { capability } = await context.params;
      if (!isProviderCapability(capability) || !USER_CONFIGURABLE_CAPABILITIES.includes(capability)) {
        return Response.json({ error: "Capacité inconnue.", code: "UNKNOWN_CAPABILITY" }, { status: 404 });
      }
      const body = (await request.json().catch(() => null)) as UserApiKeyPutBody | null;
      const provider = typeof body?.provider === "string" ? body.provider : "";
      const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
      if (!isProviderAllowedFor(capability, provider)) return Response.json({ error: "Ce fournisseur n'est pas disponible pour cette fonctionnalité.", code: "PROVIDER_NOT_ALLOWED", field: "provider" }, { status: 400 });
      if (apiKey.length === 0) return Response.json({ error: "La clé API est obligatoire.", code: "API_KEY_REQUIRED", field: "apiKey" }, { status: 400 });
      if (apiKey.length > MAX_API_KEY_LENGTH) return Response.json({ error: "Cette clé API est anormalement longue.", code: "API_KEY_TOO_LONG", field: "apiKey" }, { status: 400 });
      const model = typeof body?.model === "string" && body.model.trim().length > 0 ? body.model.trim().slice(0, MAX_MODEL_LENGTH) : undefined;
      // Fournisseurs compatibles API OpenAI (ticket « PROVIDERS IA OUVERTS ») : la base URL est
      // VALIDÉE ici — HTTPS, aucune adresse interne, aucun identifiant dans l'URL (voir
      // sanitizeBaseUrl). Une passerelle ou un fournisseur personnalisé sans base URL est refusé :
      // on ne devine jamais un endpoint.
      const definition = OPENAI_COMPATIBLE_PROVIDERS[provider];
      let baseUrl: string | undefined;
      let label: string | undefined;
      if (definition) {
        const raw = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
        if (raw.length > 0) {
          const checked = sanitizeBaseUrl(raw);
          if (!checked.ok) return Response.json({ error: checked.message, code: `BASE_URL_${checked.problem}`, field: "baseUrl" }, { status: 400 });
          baseUrl = checked.baseUrl;
        } else if (definition.requiresBaseUrl) {
          return Response.json({ error: `${definition.name} exige une base URL (par exemple https://api.exemple.com/v1).`, code: "BASE_URL_REQUIRED", field: "baseUrl" }, { status: 400 });
        }
        if (definition.requiresLabel) {
          const raw = typeof body?.label === "string" ? body.label.trim().slice(0, 60) : "";
          if (raw.length === 0) return Response.json({ error: "Donnez un nom à ce fournisseur.", code: "LABEL_REQUIRED", field: "label" }, { status: 400 });
          label = raw;
        }
      }
      deps.setPersonal(user.userId, capability, provider, apiKey, { model, baseUrl, label });
      return Response.json({ ok: true });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Impossible d'enregistrer cette clé.", code: "USER_API_KEY_SET_FAILED" }, { status: 500 });
    }
  };
}

/** DELETE /api/account/api-keys/[capability] : supprime la clé de l'utilisateur courant. */
export function createUserApiKeyClearHandler(deps: Pick<UserApiKeyDependencies, "requireUser" | "clearPersonal">) {
  return async function DELETE(_request: Request, context: { params: Promise<{ capability: string }> }) {
    try {
      const user = await deps.requireUser();
      const { capability } = await context.params;
      if (!isProviderCapability(capability) || !USER_CONFIGURABLE_CAPABILITIES.includes(capability)) {
        return Response.json({ error: "Capacité inconnue.", code: "UNKNOWN_CAPABILITY" }, { status: 404 });
      }
      deps.clearPersonal(user.userId, capability);
      return Response.json({ ok: true });
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Impossible de supprimer cette clé.", code: "USER_API_KEY_CLEAR_FAILED" }, { status: 500 });
    }
  };
}

interface UserApiKeyTestBody { provider?: unknown; apiKey?: unknown; baseUrl?: unknown }

/** POST /api/account/api-keys/test : « Tester ». Appel RÉEL mais en lecture seule côté fournisseur
 *  (voir testProviderConnection) — jamais une génération payante, et la clé testée n'est jamais
 *  persistée par cette route. */
export function createUserApiKeyTestHandler(deps: Pick<UserApiKeyDependencies, "requireUser" | "testConnection">) {
  return async function POST(request: Request) {
    try {
      await deps.requireUser();
      const body = (await request.json().catch(() => null)) as UserApiKeyTestBody | null;
      const provider = typeof body?.provider === "string" ? body.provider : "";
      const apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
      if (!PROVIDER_CAPABILITIES.some((capability) => isProviderAllowedFor(capability, provider))) return Response.json({ error: "Fournisseur inconnu.", code: "PROVIDER_NOT_ALLOWED" }, { status: 400 });
      if (apiKey.length === 0 || apiKey.length > MAX_API_KEY_LENGTH) return Response.json({ error: "Clé API invalide.", code: "API_KEY_INVALID" }, { status: 400 });
      // La base URL testée est validée comme à l'enregistrement : un test ne doit pas devenir un
      // moyen détourné de faire appeler une adresse interne par le serveur.
      const rawBaseUrl = typeof body?.baseUrl === "string" ? body.baseUrl.trim() : "";
      let baseUrl: string | undefined;
      if (rawBaseUrl.length > 0) {
        const checked = sanitizeBaseUrl(rawBaseUrl);
        if (!checked.ok) return Response.json({ ok: false, message: checked.message });
        baseUrl = checked.baseUrl;
      }
      return Response.json(await deps.testConnection(provider, apiKey, baseUrl));
    } catch (error) {
      return unauthenticated(error) ?? Response.json({ error: "Le test de connexion a échoué.", code: "USER_API_KEY_TEST_FAILED" }, { status: 500 });
    }
  };
}
