// Logique de /api/admin/providers (étape "PASSE PRODUIT MAJEURE", point 1A/1B) — même principe que
// admin-users-handler.ts : aucune dépendance next/headers, testable en Node nu. La clé API en clair
// ne transite JAMAIS dans une réponse GET (voir ProviderConfigStatus, provider-config-store.ts) —
// seulement lors d'un PUT (écriture, jamais relue) ou d'un test de connexion (jamais persisté).
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { PROVIDER_CAPABILITIES, type ProviderCapability, type ProviderConfigStatus, type ProviderAuditEntry } from "../ai-guard/provider-config-store.ts";
import { isProviderAllowedFor, PROVIDER_CHOICES, providersForCapability } from "../ai-guard/provider-catalog.ts";
import { OPENAI_COMPATIBLE_PROVIDERS, sanitizeBaseUrl } from "../ai-guard/openai-compatible.ts";

export type ProviderConfigScope = "platform" | "personal";

export interface ProviderConfigDependencies {
  requireAdmin: () => Promise<AuthenticatedUser>;
  getStatuses: (userId: string) => ProviderConfigStatus[];
  listAudit: (limit?: number) => ProviderAuditEntry[];
  setPlatform: (capability: ProviderCapability, provider: string, apiKey: string, actor: string, extras?: { model?: string; baseUrl?: string; label?: string }) => void;
  clearPlatform: (capability: ProviderCapability, actor: string) => void;
  setPersonal: (userId: string, capability: ProviderCapability, provider: string, apiKey: string, extras?: { model?: string; baseUrl?: string; label?: string }) => void;
  clearPersonal: (userId: string, capability: ProviderCapability) => void;
  testConnection: (provider: string, apiKey: string, baseUrl?: string) => Promise<{ ok: boolean; message: string }>;
}

function unauthorized(error: unknown) {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

function isProviderCapability(value: string): value is ProviderCapability { return (PROVIDER_CAPABILITIES as string[]).includes(value); }

export function createProviderConfigListHandler(deps: Pick<ProviderConfigDependencies, "requireAdmin" | "getStatuses" | "listAudit">) {
  return async function GET() {
    try {
      const admin = await deps.requireAdmin();
      // Le catalogue réel accompagne les statuts : c'est ce qui empêche l'UI de recopier une liste
      // de fournisseurs à la main (voir isProviderAllowedFor plus bas — la liste recopiée était
      // précisément la cause du refus des clés Google/Replicate/fal.ai côté admin).
      return Response.json({
        statuses: deps.getStatuses(admin.userId).map((status) => ({ ...status, providers: providersForCapability(status.capability) })),
        audit: deps.listAudit(50),
      });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "PROVIDER_CONFIG_LIST_FAILED" }, { status: 500 });
    }
  };
}

interface ProviderConfigPutBody { scope?: ProviderConfigScope; provider?: string; apiKey?: string; model?: string; baseUrl?: string; label?: string }

const MAX_MODEL_LENGTH = 120;

// La liste des fournisseurs autorisés vient désormais du CATALOGUE (provider-catalog.ts), seule
// autorité du projet sur « quel fournisseur ce code sait réellement appeler, pour quelle capacité ».
// Elle était jusqu'ici recopiée à la main ici, figée à openrouter/openai/resend : les trois
// fournisseurs directs ajoutés depuis (Google, Replicate, fal.ai) étaient donc proposés côté
// utilisateur (/parametres, qui utilise déjà le catalogue) mais REFUSÉS en 400 côté admin — une clé
// plateforme Google, Replicate ou fal.ai était impossible à enregistrer.
function isKnownProvider(provider: string): boolean { return Object.hasOwn(PROVIDER_CHOICES, provider); }

export function createProviderConfigSetHandler(deps: Pick<ProviderConfigDependencies, "requireAdmin" | "setPlatform" | "setPersonal">) {
  return async function PUT(request: Request, context: { params: Promise<{ capability: string }> }) {
    try {
      const admin = await deps.requireAdmin();
      const { capability } = await context.params;
      if (!isProviderCapability(capability)) return Response.json({ error: "Capacité inconnue.", code: "UNKNOWN_CAPABILITY" }, { status: 404 });
      const body = (await request.json().catch(() => null)) as ProviderConfigPutBody | null;
      if (!body || typeof body.provider !== "string" || typeof body.apiKey !== "string" || body.apiKey.trim().length === 0) {
        return Response.json({ error: "Fournisseur ou clé API invalide.", code: "PROVIDER_CONFIG_INVALID" }, { status: 400 });
      }
      // Le fournisseur doit être autorisé POUR CETTE CAPACITÉ : enregistrer une clé fal.ai sur
      // « Analyse de plan » produirait une configuration qu'aucun code n'appellera jamais.
      if (!isProviderAllowedFor(capability, body.provider)) {
        return Response.json({ error: "Ce fournisseur n'est pas disponible pour cette fonctionnalité.", code: "PROVIDER_NOT_ALLOWED", field: "provider" }, { status: 400 });
      }
      const model = typeof body.model === "string" && body.model.trim().length > 0 ? body.model.trim().slice(0, MAX_MODEL_LENGTH) : undefined;
      // Fournisseur compatible API OpenAI : mêmes règles que côté utilisateur — base URL validée
      // (HTTPS, aucune adresse interne), obligatoire pour une passerelle ou un fournisseur
      // personnalisé, nom obligatoire pour ce dernier.
      const definition = OPENAI_COMPATIBLE_PROVIDERS[body.provider];
      let baseUrl: string | undefined;
      let label: string | undefined;
      if (definition) {
        const raw = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
        if (raw.length > 0) {
          const checked = sanitizeBaseUrl(raw);
          if (!checked.ok) return Response.json({ error: checked.message, code: `BASE_URL_${checked.problem}`, field: "baseUrl" }, { status: 400 });
          baseUrl = checked.baseUrl;
        } else if (definition.requiresBaseUrl) {
          return Response.json({ error: `${definition.name} exige une base URL.`, code: "BASE_URL_REQUIRED", field: "baseUrl" }, { status: 400 });
        }
        if (definition.requiresLabel) {
          const rawLabel = typeof body.label === "string" ? body.label.trim().slice(0, 60) : "";
          if (rawLabel.length === 0) return Response.json({ error: "Donnez un nom à ce fournisseur.", code: "LABEL_REQUIRED", field: "label" }, { status: 400 });
          label = rawLabel;
        }
      }
      const extras = { model, baseUrl, label };
      const scope: ProviderConfigScope = body.scope === "personal" ? "personal" : "platform";
      if (scope === "platform") deps.setPlatform(capability, body.provider, body.apiKey.trim(), admin.userId, extras);
      else deps.setPersonal(admin.userId, capability, body.provider, body.apiKey.trim(), extras);
      return Response.json({ ok: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Impossible d'enregistrer cette configuration.", code: "PROVIDER_CONFIG_SET_FAILED" }, { status: 500 });
    }
  };
}

export function createProviderConfigClearHandler(deps: Pick<ProviderConfigDependencies, "requireAdmin" | "clearPlatform" | "clearPersonal">) {
  return async function DELETE(request: Request, context: { params: Promise<{ capability: string }> }) {
    try {
      const admin = await deps.requireAdmin();
      const { capability } = await context.params;
      if (!isProviderCapability(capability)) return Response.json({ error: "Capacité inconnue.", code: "UNKNOWN_CAPABILITY" }, { status: 404 });
      const url = new URL(request.url);
      const scope: ProviderConfigScope = url.searchParams.get("scope") === "personal" ? "personal" : "platform";
      if (scope === "platform") deps.clearPlatform(capability, admin.userId);
      else deps.clearPersonal(admin.userId, capability);
      return Response.json({ ok: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Impossible de supprimer cette configuration.", code: "PROVIDER_CONFIG_CLEAR_FAILED" }, { status: 500 });
    }
  };
}

interface ProviderConfigTestBody { provider?: string; apiKey?: string; baseUrl?: string }

// Test de connexion (étape "PASSE PRODUIT MAJEURE", point 1B) : un appel réel MAIS minimal (lecture
// seule côté fournisseur, jamais une génération payante) — la clé testée n'est JAMAIS persistée par
// cette route, qu'elle soit valide ou non ; seul un PUT explicite enregistre une configuration.
export function createProviderConfigTestHandler(deps: Pick<ProviderConfigDependencies, "requireAdmin" | "testConnection">) {
  return async function POST(request: Request) {
    try {
      await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as ProviderConfigTestBody | null;
      if (!body || typeof body.provider !== "string" || !isKnownProvider(body.provider) || typeof body.apiKey !== "string" || body.apiKey.trim().length === 0) {
        return Response.json({ error: "Fournisseur ou clé API invalide.", code: "PROVIDER_CONFIG_INVALID" }, { status: 400 });
      }
      const rawBaseUrl = typeof body.baseUrl === "string" ? body.baseUrl.trim() : "";
      let baseUrl: string | undefined;
      if (rawBaseUrl.length > 0) {
        const checked = sanitizeBaseUrl(rawBaseUrl);
        if (!checked.ok) return Response.json({ ok: false, message: checked.message });
        baseUrl = checked.baseUrl;
      }
      const result = await deps.testConnection(body.provider, body.apiKey.trim(), baseUrl);
      return Response.json(result);
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Le test de connexion a échoué.", code: "PROVIDER_CONFIG_TEST_FAILED" }, { status: 500 });
    }
  };
}
