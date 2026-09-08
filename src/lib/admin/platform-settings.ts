// Réglages PLATEFORME modifiables par le super_admin depuis /admin/systeme (ticket « SUPER ADMIN
// CONFIGURATION ÉDITABLE ») — module PUR : aucune E/S, aucune dépendance next, entièrement testable
// en Node nu. La persistance vit dans provider-config-store.ts, c'est-à-dire dans le MÊME fichier
// et le MÊME cache mémoire que les clés API : pas un second système de configuration parallèle.
//
// Ce module ne décrit QUE des réglages que le serveur applique réellement :
//   - `enabled`  : une capacité désactivée fait renvoyer null à son describeConfigured*(), donc le
//                  parcours échoue proprement (…_PROVIDER_NOT_CONFIGURED) au lieu d'appeler l'IA ;
//   - `model`    : identifiant de modèle appliqué chez le fournisseur, prioritaire sur la variable
//                  d'environnement et sur le défaut du code ;
//   - `quotas`   : les limites mensuelles RÉELLEMENT consommées par consumeQuota (quota-store.ts).
// Le FOURNISSEUR n'est délibérément pas dupliqué ici : il est déjà stocké avec la clé plateforme
// (StoredKeyEntry.provider). Le changer, c'est enregistrer la clé du nouveau fournisseur — un
// fournisseur sans sa clé ne serait qu'un réglage décoratif.
import type { ProviderCapability } from "../ai-guard/provider-capabilities.ts";
import { PROVIDER_CAPABILITIES } from "../ai-guard/provider-capabilities.ts";
import type { QuotaCapability } from "../quota/quota-types.ts";
import { QUOTA_CAPABILITIES, QUOTA_LIMIT_DEFAULTS } from "../quota/quota-types.ts";
import { sanitizeCreditPrices, type CreditPrices } from "../credits/credit-pricing.ts";

export interface CapabilitySetting { enabled?: boolean; model?: string }
export interface PlatformSettings {
  capabilities: Partial<Record<ProviderCapability, CapabilitySetting>>;
  quotas: Partial<Record<QuotaCapability, number>>;
  /** Grille de prix en CRÉDITS (ticket « CRÉDITS + ESTIMATION DU COÛT IA »). Vide par défaut, et
   *  c'est voulu : « ne jamais inventer des prix » — tant qu'elle n'est pas renseignée, l'interface
   *  affiche « Coût non disponible » et rien n'est débité (voir credit-pricing.ts). Elle vit avec
   *  les quotas parce qu'elle répond à la même question — combien un compte peut consommer — mais
   *  reste STRICTEMENT distincte : le quota est un frein anti-abus mensuel, le crédit est un solde. */
  creditPrices: CreditPrices;
}

export const EMPTY_PLATFORM_SETTINGS: PlatformSettings = { capabilities: {}, quotas: {}, creditPrices: {} };

export const MAX_MODEL_LENGTH = 120;
/** Bornes d'un quota mensuel. 0 est autorisé et signifie « capacité fermée aux utilisateurs » —
 *  c'est un réglage volontaire, pas une valeur invalide (consumeQuota refuse alors dès le premier
 *  appel). Le plafond évite une saisie accidentelle qui reviendrait à supprimer toute limite. */
export const QUOTA_BOUNDS = { min: 0, max: 100_000 } as const;

function sanitizeCapabilitySetting(raw: unknown): CapabilitySetting | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const setting: CapabilitySetting = {};
  if (typeof candidate.enabled === "boolean") setting.enabled = candidate.enabled;
  if (typeof candidate.model === "string") {
    const model = candidate.model.trim().slice(0, MAX_MODEL_LENGTH);
    // Une chaîne vide EFFACE la surcharge (retour au défaut du code/.env) plutôt que d'enregistrer
    // un identifiant de modèle vide, qui ferait échouer tous les appels.
    if (model.length > 0) setting.model = model;
  }
  return setting;
}

/** Normalise une valeur venue du disque OU du réseau — même fonction pour les deux : une donnée
 *  relue d'un fichier écrit par une version antérieure n'est pas plus fiable qu'un corps de
 *  requête. Toute clé inconnue, capacité inconnue ou valeur hors bornes est écartée, jamais
 *  conservée « au cas où ». */
export function sanitizePlatformSettings(raw: unknown): PlatformSettings {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawCapabilities = (source.capabilities && typeof source.capabilities === "object" ? source.capabilities : {}) as Record<string, unknown>;
  const rawQuotas = (source.quotas && typeof source.quotas === "object" ? source.quotas : {}) as Record<string, unknown>;
  const capabilities: PlatformSettings["capabilities"] = {};
  for (const capability of PROVIDER_CAPABILITIES) {
    const setting = sanitizeCapabilitySetting(rawCapabilities[capability]);
    if (setting && (setting.enabled !== undefined || setting.model !== undefined)) capabilities[capability] = setting;
  }
  const quotas: PlatformSettings["quotas"] = {};
  for (const capability of QUOTA_CAPABILITIES) {
    const value = rawQuotas[capability];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const limit = Math.round(value);
    if (limit < QUOTA_BOUNDS.min || limit > QUOTA_BOUNDS.max) continue;
    quotas[capability] = limit;
  }
  return { capabilities, quotas, creditPrices: sanitizeCreditPrices(source.creditPrices, QUOTA_CAPABILITIES) };
}

/** Fusion CHAMP PAR CHAMP : un PUT partiel ne doit jamais effacer un réglage qu'il ne mentionne
 *  pas — l'écran Système enregistre une ligne à la fois. */
export function mergePlatformSettings(current: PlatformSettings, patch: PlatformSettings): PlatformSettings {
  const capabilities = { ...current.capabilities };
  for (const [capability, setting] of Object.entries(patch.capabilities) as Array<[ProviderCapability, CapabilitySetting]>) {
    capabilities[capability] = { ...capabilities[capability], ...setting };
  }
  // Grille de prix : fusion par CAPACITÉ (le formulaire enregistre une ligne à la fois), et les
  // prix par modèle d'une capacité sont remplacés en bloc — c'est la seule façon d'en retirer un.
  const creditPrices = { ...current.creditPrices };
  for (const [capability, price] of Object.entries(patch.creditPrices) as Array<[QuotaCapability, CreditPrices[QuotaCapability]]>) {
    creditPrices[capability] = price;
  }
  return { capabilities, quotas: { ...current.quotas, ...patch.quotas }, creditPrices };
}

/** Efface la surcharge de modèle d'une capacité (retour explicite au défaut). Une propriété
 *  absente ne pouvant pas être exprimée par mergePlatformSettings, c'est le seul chemin. */
export function clearCapabilityModel(current: PlatformSettings, capability: ProviderCapability): PlatformSettings {
  const setting = { ...current.capabilities[capability] };
  delete setting.model;
  return { ...current, capabilities: { ...current.capabilities, [capability]: setting } };
}

/** Activée par DÉFAUT : un déploiement qui n'a jamais ouvert cet écran se comporte exactement comme
 *  avant ce ticket. Seule une désactivation explicite ferme une capacité. */
export function isCapabilityEnabled(settings: PlatformSettings, capability: ProviderCapability): boolean {
  return settings.capabilities[capability]?.enabled !== false;
}

export function capabilityModel(settings: PlatformSettings, capability: ProviderCapability): string | undefined {
  return settings.capabilities[capability]?.model;
}

export function resolveQuotaLimit(settings: PlatformSettings, capability: QuotaCapability): number {
  const override = settings.quotas[capability];
  return typeof override === "number" ? override : QUOTA_LIMIT_DEFAULTS[capability];
}

/** Grille de prix en crédits réellement appliquée. Toujours définie (objet vide = aucun prix
 *  configuré), jamais `undefined` : un réglage absent d'un fichier écrit avant ce ticket ne doit
 *  pas faire échouer une estimation, seulement la rendre indisponible. */
export function resolveCreditPrices(settings: PlatformSettings): CreditPrices {
  return settings.creditPrices ?? {};
}

// --- Réglages qui viennent OBLIGATOIREMENT du .env ----------------------------------------------
//
// « Si une valeur vient obligatoirement de .env et ne peut pas être modifiée proprement depuis
// l'UI, l'indiquer clairement au lieu de faire semblant. » Ces valeurs sont lues au DÉMARRAGE du
// process (chemins de données) ou sont des secrets d'infrastructure : les rendre modifiables depuis
// un formulaire supposerait un redémarrage serveur ou déplacerait un secret dans un fichier de
// configuration applicatif. On les AFFICHE en lecture seule, avec la raison.
export interface EnvOnlySetting { key: string; label: string; reason: string }

export const ENV_ONLY_SETTINGS: EnvOnlySetting[] = [
  { key: "AUTH_SESSION_SECRET", label: "Secret de session", reason: "Secret d'infrastructure : il chiffre aussi les clés API stockées. Le changer depuis l'UI rendrait illisibles toutes les clés déjà enregistrées." },
  { key: "EMAIL_FROM", label: "Adresse d'expédition des emails", reason: "Doit correspondre à un domaine vérifié chez Resend : une valeur saisie ici serait refusée à l'envoi." },
  { key: "APP_DATA_DIR", label: "Répertoire de données", reason: "Lu une seule fois au démarrage du process : le modifier à chaud laisserait les fichiers déjà ouverts sur l'ancien chemin." },
  { key: "PLAN_ANALYSIS_TIMEOUT_MS", label: "Délai maximal — analyse de plan", reason: "Délai réseau serveur, réglé par déploiement." },
  { key: "IMAGE_RENDER_TIMEOUT_MS", label: "Délai maximal — rendu", reason: "Délai réseau serveur, réglé par déploiement." },
  { key: "PHOTO_REDESIGN_TIMEOUT_MS", label: "Délai maximal — Photo Studio", reason: "Délai réseau serveur, réglé par déploiement." },
  { key: "VIDEO_GENERATION_TIMEOUT_MS", label: "Délai maximal — vidéo", reason: "Délai réseau serveur, réglé par déploiement." },
];
