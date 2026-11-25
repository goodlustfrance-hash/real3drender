import { readFileSync, writeFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { currentUserId } from "../auth/request-context.ts";
import type { ProviderCapability } from "./provider-capabilities.ts";
import { PROVIDER_CAPABILITIES } from "./provider-capabilities.ts";
import { EMPTY_PLATFORM_SETTINGS, mergePlatformSettings, sanitizePlatformSettings, type PlatformSettings } from "../admin/platform-settings.ts";
import { isOpenAICompatibleProvider, resolveBaseUrl } from "./openai-compatible.ts";
import { testOpenAICompatibleConnection } from "./openai-compatible-net.ts";

// Configuration des fournisseurs IA depuis l'admin (étape "PASSE PRODUIT MAJEURE", point 1A/1B) :
// une clé PLATEFORME (super_admin, s'applique à tout le monde par défaut) et une clé PERSONNELLE
// par utilisateur (n'importe quel compte, mais exposée dans l'UI uniquement à /admin/providers —
// voir provider-config-handler.ts) — jamais un troisième niveau "organisation" : ce produit n'a
// aucune notion d'organisation dans son modèle de données actuel (comptes individuels uniquement),
// en inventer une ici serait une fonctionnalité fantôme. Priorité de résolution (resolveProviderKey
// ci-dessous) : clé personnelle de l'utilisateur courant > clé plateforme > repli sur les variables
// d'environnement existantes (.env, inchangé) — purement ADDITIF, aucune régression pour un
// déploiement qui n'utilise jamais cette configuration.
//
// Stockage : un seul fichier JSON (mêmes principes atomiques que project-store.ts — fichier
// temporaire puis renommage), chargé UNE FOIS en mémoire au démarrage du process (voir `cache`
// ci-dessous) puis tenu à jour en mémoire à chaque écriture — les résolutions de clé (appelées sur
// le chemin chaud de CHAQUE appel IA) restent donc SYNCHRONES, condition nécessaire pour ne changer
// la signature d'aucune des 5 factories `providerFactory: () => Provider | null` déjà câblées et
// testées (render-handler.ts, video-handler.ts, photo-redesign-handler.ts, plan-analyze-handler.ts,
// design-suggestion-handler.ts).
//
// Chiffrement : AES-256-GCM, clé dérivée de AUTH_SESSION_SECRET (déjà un secret serveur réel de ce
// déploiement, voir session.ts) via scrypt avec un sel FIXE dédié à cet usage ("provider-config-v1"
// — un sel fixe est acceptable ici car la clé maîtresse (AUTH_SESSION_SECRET) est déjà unique et
// secrète par déploiement ; il ne s'agit pas d'un stockage de mots de passe utilisateurs). Jamais un
// nouveau secret obligatoire à ajouter au .env pour cette fonctionnalité. La clé API en clair n'est
// JAMAIS journalisée, JAMAIS renvoyée par une route admin (voir provider-config-handler.ts, qui ne
// renvoie qu'un masque "sk-••••1234").

// Ré-exportés depuis provider-capabilities.ts (voir son en-tête : rupture du cycle d'import avec
// platform-settings.ts). Tous les imports existants de ce module restent valides.
export type { ProviderCapability } from "./provider-capabilities.ts";
export { PROVIDER_CAPABILITIES } from "./provider-capabilities.ts";

// `model` (facultatif) : ajouté à l'étape "FINITION RENDU + CLÉS API UTILISATEURS" (point 2) pour
// que l'utilisateur choisisse le modèle appliqué à SA clé. Facultatif et rétro-compatible : une
// entrée enregistrée avant cette étape n'en a pas, la valeur par défaut du code s'applique alors
// exactement comme avant (voir image-render-provider.ts).
/** `baseUrl` et `label` (ticket « PROVIDERS IA OUVERTS ») : un fournisseur compatible OpenAI est
 *  décrit par SA base URL — Mistral, NVIDIA, une passerelle, un endpoint privé. `label` est le nom
 *  que l'utilisateur donne à un fournisseur personnalisé. Ni l'un ni l'autre n'est un secret : seule
 *  `apiKeyEncrypted` l'est, et elle n'est jamais relue en clair hors de ce module. */
interface StoredKeyEntry { provider: string; apiKeyEncrypted: string; updatedAt: string; updatedBy: string; model?: string; baseUrl?: string; label?: string; }
// `scope: "settings"` (ticket « SUPER ADMIN CONFIGURATION ÉDITABLE ») : les réglages plateforme
// non secrets passent par le MÊME journal que les clés — un changement de modèle ou de quota est
// une décision d'administration au même titre. `capability` devient facultative : un changement de
// quota ne concerne pas une capacité de fournisseur, et `detail` porte alors le libellé humain de
// ce qui a changé (jamais une valeur secrète, ce scope n'en manipule aucune).
export interface ProviderAuditEntry { id: string; scope: "platform" | "personal" | "settings"; capability?: ProviderCapability; action: "set" | "clear"; provider?: string; detail?: string; actor: string; at: string; }

interface ProviderConfigFile {
  platform: Partial<Record<ProviderCapability, StoredKeyEntry>>;
  personal: Record<string, Partial<Record<ProviderCapability, StoredKeyEntry>>>;
  audit: ProviderAuditEntry[];
  /** Réglages plateforme NON secrets (activation, modèle par défaut, quotas). Dans le même fichier
   *  et le même cache mémoire que les clés, pour la même raison : ils sont lus sur le chemin chaud
   *  de chaque appel IA et doivent l'être SYNCHRONEMENT. */
  settings: PlatformSettings;
}

const MAX_AUDIT_ENTRIES = 200;
const EMPTY_FILE: ProviderConfigFile = { platform: {}, personal: {}, audit: [], settings: EMPTY_PLATFORM_SETTINGS };

function resolveDataPath(): string {
  return process.env.PROVIDER_CONFIG_PATH || join(process.cwd(), "data", "provider-config.json");
}

function loadSync(path: string): ProviderConfigFile {
  try {
    const raw = readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<ProviderConfigFile>;
    // Les réglages relus du disque repassent par sanitizePlatformSettings : un fichier écrit par
    // une version antérieure (ou édité à la main) n'est pas plus digne de confiance qu'un corps de
    // requête, et une valeur hors bornes appliquée en production serait invisible.
    return { platform: parsed.platform ?? {}, personal: parsed.personal ?? {}, audit: parsed.audit ?? [], settings: sanitizePlatformSettings(parsed.settings) };
  } catch {
    return { platform: {}, personal: {}, audit: [], settings: sanitizePlatformSettings(null) };
  }
}

function persistSync(path: string, data: ProviderConfigFile): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmpPath = `${path}.${randomUUID()}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data));
  renameSync(tmpPath, path);
  // On vient d'écrire : le cache EST le fichier, inutile de le relire au prochain accès.
  try { cacheMtimeMs = statSync(path).mtimeMs; } catch { cacheMtimeMs = -1; }
}

// État réel du process (voir le commentaire d'en-tête) : chargé une fois, tenu à jour à chaque
// écriture. `resetProviderConfigStoreForTests` (ci-dessous) permet aux tests de repartir d'un état
// propre sans jamais dépendre du disque de développement.
let dataPath = resolveDataPath();
let cache: ProviderConfigFile = existsSync(dataPath) ? loadSync(dataPath) : { ...EMPTY_FILE };
let cacheMtimeMs = existsSync(dataPath) ? statSync(dataPath).mtimeMs : -1;

/** Recharge le cache si le FICHIER a changé depuis la dernière lecture (comparaison de mtime, un
 *  seul appel stat — négligeable devant un appel réseau à un fournisseur IA).
 *
 *  Nécessaire, et pas seulement prudent : Next construit un bundle par route et par page, si bien
 *  que ce module peut exister en PLUSIEURS instances dans le même process — chacune ayant chargé le
 *  fichier à son propre démarrage. Sans cette revalidation, une écriture faite par une route API
 *  restait invisible d'une page serveur (constaté en production : un modèle enregistré depuis
 *  /admin/systeme était bien renvoyé par /api/admin/platform-settings mais la page continuait
 *  d'afficher l'ancienne valeur après rechargement). Le fichier étant écrit atomiquement
 *  (tmp + rename, voir persistSync), une relecture ne peut jamais observer un état partiel. */
function refreshIfStale(): void {
  try {
    const mtimeMs = statSync(dataPath).mtimeMs;
    if (mtimeMs === cacheMtimeMs) return;
    cache = loadSync(dataPath);
    cacheMtimeMs = mtimeMs;
  } catch {
    // Fichier absent (aucune configuration enregistrée) : le cache en mémoire fait foi.
  }
}

function deriveKey(): Buffer {
  const secret = process.env.AUTH_SESSION_SECRET;
  if (!secret) throw new Error("AUTH_SESSION_SECRET manquant : impossible de chiffrer/déchiffrer une clé de fournisseur.");
  return scryptSync(secret, "provider-config-v1", 32);
}

function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64"), authTag.toString("base64"), ciphertext.toString("base64")].join(":");
}

function decrypt(payload: string): string | null {
  try {
    const [ivB64, tagB64, ciphertextB64] = payload.split(":");
    if (!ivB64 || !tagB64 || !ciphertextB64) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64")), decipher.final()]).toString("utf8");
  } catch {
    // Clé de déchiffrement changée (AUTH_SESSION_SECRET tourné) ou donnée corrompue : traité comme
    // "non configuré" plutôt qu'une exception qui casserait tout appel IA.
    return null;
  }
}

function maskKey(plaintext: string): string {
  const visible = plaintext.slice(-4);
  return `••••${visible}`;
}

function pushAudit(entry: Omit<ProviderAuditEntry, "id" | "at">): void {
  cache.audit = [{ ...entry, id: randomUUID(), at: new Date().toISOString() }, ...cache.audit].slice(0, MAX_AUDIT_ENTRIES);
}

export interface ResolvedProviderKey { provider: string; apiKey: string; source: "personal" | "platform"; model?: string; baseUrl?: string; label?: string; }

/** Résolution EXPLICITE d'une clé personnelle — jamais de repli sur la clé plateforme (étape
 *  "FINITION RENDU + CLÉS API UTILISATEURS", point 2 : « si elle échoue, ne jamais basculer
 *  silencieusement sur la clé plateforme »). Renvoie null si l'utilisateur n'a pas configuré cette
 *  capacité : l'appelant doit alors le DIRE, jamais consommer une autre clé à sa place. */
export function resolvePersonalProviderKey(capability: ProviderCapability, userId: string | undefined): ResolvedProviderKey | null { refreshIfStale();
  if (!userId) return null;
  const personal = cache.personal[userId]?.[capability];
  if (!personal) return null;
  const apiKey = decrypt(personal.apiKeyEncrypted);
  return apiKey ? { provider: personal.provider, apiKey, source: "personal", ...(personal.model ? { model: personal.model } : {}), ...(personal.baseUrl ? { baseUrl: personal.baseUrl } : {}), ...(personal.label ? { label: personal.label } : {}) } : null;
}

/** Résolution EXPLICITE de la clé plateforme (mode « Crédits Real3DRender »), sans jamais regarder
 *  les clés personnelles. */
export function resolvePlatformProviderKey(capability: ProviderCapability): ResolvedProviderKey | null { refreshIfStale();
  const platform = cache.platform[capability];
  if (!platform) return null;
  const apiKey = decrypt(platform.apiKeyEncrypted);
  return apiKey ? { provider: platform.provider, apiKey, source: "platform", ...(platform.model ? { model: platform.model } : {}), ...(platform.baseUrl ? { baseUrl: platform.baseUrl } : {}), ...(platform.label ? { label: platform.label } : {}) } : null;
}

/** Résolution RÉELLE utilisée par les 5 fichiers provider (image-render-provider.ts,
 *  video-generation-provider.ts, etc.) — synchrone, jamais d'E/S disque sur le chemin chaud (le
 *  fichier est déjà en mémoire, voir `cache`). `userId` vient de request-context.ts (voir son
 *  commentaire d'en-tête) : `undefined` dans un test qui appelle un handler directement (sans passer
 *  par requireUser() réel) — se comporte alors exactement comme avant cette fonctionnalité (repli
 *  sur la clé plateforme puis sur .env), aucune régression pour les tests existants. */
export function resolveProviderKey(capability: ProviderCapability, userId: string | undefined): ResolvedProviderKey | null { refreshIfStale();
  // `model` est propagé ici depuis le ticket « SUPER ADMIN CONFIGURATION ÉDITABLE » : il était
  // stocké avec la clé (StoredKeyEntry.model) mais jamais renvoyé par cette fonction, donc jamais
  // appliqué par les describeConfigured*() qui l'appellent — un modèle enregistré à côté d'une clé
  // restait sans effet.
  // `baseUrl`/`label` le sont depuis le ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : ils
  // étaient bien enregistrés et bien réaffichés (getProviderConfigStatuses les renvoyait), mais
  // cette fonction — la seule que les describeConfigured*() consultent — les perdait. Une passerelle
  // ou un endpoint personnalisé, qui n'a AUCUNE base URL par défaut, restait donc « non configuré »
  // au moment de l'appel réel.
  if (userId) {
    const personal = cache.personal[userId]?.[capability];
    if (personal) {
      const apiKey = decrypt(personal.apiKeyEncrypted);
      if (apiKey) return { provider: personal.provider, apiKey, source: "personal", ...(personal.model ? { model: personal.model } : {}), ...(personal.baseUrl ? { baseUrl: personal.baseUrl } : {}), ...(personal.label ? { label: personal.label } : {}) };
    }
  }
  const platform = cache.platform[capability];
  if (platform) {
    const apiKey = decrypt(platform.apiKeyEncrypted);
    if (apiKey) return { provider: platform.provider, apiKey, source: "platform", ...(platform.model ? { model: platform.model } : {}), ...(platform.baseUrl ? { baseUrl: platform.baseUrl } : {}), ...(platform.label ? { label: platform.label } : {}) };
  }
  return null;
}

/** Point d'entrée utilisé PAR les 5 fichiers provider (image-render-provider.ts,
 *  video-generation-provider.ts, photo-redesign-provider.ts, design-suggestion-provider.ts,
 *  plan-analysis-provider.ts) — lit le userId de la requête en cours via request-context.ts, jamais
 *  un paramètre supplémentaire à faire transiter dans leurs signatures publiques déjà testées. */
export function resolveConfiguredApiKey(capability: ProviderCapability): ResolvedProviderKey | null {
  return resolveProviderKey(capability, currentUserId());
}

export interface ProviderConfigStatusEntry { configured: boolean; provider?: string; maskedKey?: string; updatedAt?: string; updatedBy?: string; model?: string; baseUrl?: string; label?: string }
export interface ProviderConfigStatus { capability: ProviderCapability; platform: ProviderConfigStatusEntry; personal: ProviderConfigStatusEntry }

function statusFromEntry(entry: StoredKeyEntry | undefined): ProviderConfigStatusEntry {
  if (!entry) return { configured: false };
  const apiKey = decrypt(entry.apiKeyEncrypted);
  // La base URL et le nom du fournisseur sont RENVOYÉS (ce ne sont pas des secrets, l'utilisateur
  // doit les revoir pour les corriger) ; la clé, elle, ne sort jamais autrement que masquée.
  return { configured: apiKey !== null, provider: entry.provider, maskedKey: apiKey ? maskKey(apiKey) : undefined, updatedAt: entry.updatedAt, updatedBy: entry.updatedBy, ...(entry.model ? { model: entry.model } : {}), ...(entry.baseUrl ? { baseUrl: entry.baseUrl } : {}), ...(entry.label ? { label: entry.label } : {}) };
}

/** Vue destinée à un utilisateur NON administrateur (étape "FINITION RENDU + CLÉS API
 *  UTILISATEURS", point 1) : STRICTEMENT ses propres clés. La clé plateforme n'est jamais décrite
 *  ici, pas même par son masque — un masque révèle les 4 derniers caractères d'un secret partagé,
 *  ce qu'aucun compte particulier n'a de raison de voir. Seule l'information « le mode Crédits
 *  Real3DRender est disponible » remonte, sous forme de booléen. */
export function getPersonalProviderStatuses(userId: string): Array<{ capability: ProviderCapability; personal: ProviderConfigStatusEntry; platformAvailable: boolean }> {
  refreshIfStale();
  return PROVIDER_CAPABILITIES.map((capability) => ({
    capability,
    personal: statusFromEntry(cache.personal[userId]?.[capability]),
    platformAvailable: statusFromEntry(cache.platform[capability]).configured,
  }));
}

/** Vue destinée à l'UI admin (voir provider-config-handler.ts) — NE renvoie JAMAIS la clé en clair,
 *  uniquement un masque (4 derniers caractères). */
export function getProviderConfigStatuses(userId: string): ProviderConfigStatus[] { refreshIfStale();
  return PROVIDER_CAPABILITIES.map((capability) => ({ capability, platform: statusFromEntry(cache.platform[capability]), personal: statusFromEntry(cache.personal[userId]?.[capability]) }));
}

export interface ProviderConfigExtras { model?: string; baseUrl?: string; label?: string }

export function setPlatformProviderConfig(capability: ProviderCapability, provider: string, apiKey: string, actorUserId: string, extras: string | ProviderConfigExtras = {}): void { refreshIfStale();
  const { model, baseUrl, label } = typeof extras === "string" ? { model: extras, baseUrl: undefined, label: undefined } : extras;
  cache.platform[capability] = { provider, apiKeyEncrypted: encrypt(apiKey), updatedAt: new Date().toISOString(), updatedBy: actorUserId, ...(model ? { model } : {}), ...(baseUrl ? { baseUrl } : {}), ...(label ? { label } : {}) };
  pushAudit({ scope: "platform", capability, action: "set", provider, actor: actorUserId });
  persistSync(dataPath, cache);
}

export function clearPlatformProviderConfig(capability: ProviderCapability, actorUserId: string): void { refreshIfStale();
  delete cache.platform[capability];
  pushAudit({ scope: "platform", capability, action: "clear", actor: actorUserId });
  persistSync(dataPath, cache);
}

export function setPersonalProviderConfig(userId: string, capability: ProviderCapability, provider: string, apiKey: string, extras: string | ProviderConfigExtras = {}): void { refreshIfStale();
  const { model, baseUrl, label } = typeof extras === "string" ? { model: extras, baseUrl: undefined, label: undefined } : extras;
  const existing = cache.personal[userId] ?? {};
  cache.personal[userId] = { ...existing, [capability]: { provider, apiKeyEncrypted: encrypt(apiKey), updatedAt: new Date().toISOString(), updatedBy: userId, ...(model ? { model } : {}), ...(baseUrl ? { baseUrl } : {}), ...(label ? { label } : {}) } };
  pushAudit({ scope: "personal", capability, action: "set", provider, actor: userId });
  persistSync(dataPath, cache);
}

export function clearPersonalProviderConfig(userId: string, capability: ProviderCapability): void { refreshIfStale();
  const existing = cache.personal[userId];
  if (existing) { delete existing[capability]; }
  pushAudit({ scope: "personal", capability, action: "clear", actor: userId });
  persistSync(dataPath, cache);
}

// --- Réglages plateforme (ticket « SUPER ADMIN CONFIGURATION ÉDITABLE ») ------------------------
//
// Lecture SYNCHRONE, depuis le cache mémoire : ces fonctions sont appelées par les 5 resolveurs de
// fournisseur (describeConfigured*) et par quota-store, donc sur le chemin chaud de chaque appel IA.

export function getPlatformSettings(): PlatformSettings { refreshIfStale(); return cache.settings; }

/** Réglage effectif d'une capacité, tel que l'appliquent les 5 describeConfigured*() :
 *  `enabled: false` FERME la capacité (le resolveur renvoie null, le parcours échoue proprement
 *  sur son code …_PROVIDER_NOT_CONFIGURED existant, jamais sur un appel payant) ; `model` prime
 *  sur la variable d'environnement et sur le défaut du code. */
export function platformCapabilityOverride(capability: ProviderCapability): { enabled: boolean; model?: string } {
  refreshIfStale();
  const setting = cache.settings.capabilities[capability];
  return { enabled: setting?.enabled !== false, ...(setting?.model ? { model: setting.model } : {}) };
}

/** Applique un patch PARTIEL (voir mergePlatformSettings) et le persiste. `replace` remplace au lieu
 *  de fusionner — utilisé pour effacer une surcharge de modèle, qu'une fusion ne pourrait pas
 *  exprimer (une propriété absente d'un patch signifie « inchangée », pas « supprimée »). */
export function savePlatformSettings(patch: PlatformSettings, actorUserId: string, options: { replace?: boolean; detail?: string } = {}): PlatformSettings { refreshIfStale();
  cache.settings = options.replace ? sanitizePlatformSettings(patch) : mergePlatformSettings(cache.settings, sanitizePlatformSettings(patch));
  pushAudit({ scope: "settings", action: "set", actor: actorUserId, ...(options.detail ? { detail: options.detail } : {}) });
  persistSync(dataPath, cache);
  return cache.settings;
}

export function listProviderAudit(limit = 50): ProviderAuditEntry[] { refreshIfStale(); return cache.audit.slice(0, limit); }

const CONNECTION_TEST_TIMEOUT_MS = 8000;

// Test de connexion RÉEL mais strictement en LECTURE SEULE côté fournisseur (jamais une génération
// payante) : l'endpoint le plus léger connu de chaque fournisseur pour valider qu'une clé est
// acceptée. Le message renvoyé à l'admin reste toujours générique — jamais le détail brut d'une
// réponse fournisseur (même principe que le reste de l'application, voir AiCallLogEntry).
export async function testProviderConnection(provider: string, apiKey: string, baseUrl?: string): Promise<{ ok: boolean; message: string }> {
  try {
    // Fournisseurs compatibles API OpenAI (ticket « PROVIDERS IA OUVERTS ») : le test est un GET
    // /models sur LEUR base URL — lecture pure, et il valide du même coup que l'endpoint répond.
    if (isOpenAICompatibleProvider(provider)) {
      return await testOpenAICompatibleConnection(provider, resolveBaseUrl(provider, baseUrl), apiKey);
    }
    if (provider === "openrouter") {
      const response = await fetch("https://openrouter.ai/api/v1/auth/key", { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS) });
      return response.ok ? { ok: true, message: "Connexion réussie : clé OpenRouter valide." } : { ok: false, message: "Clé refusée par OpenRouter." };
    }
    if (provider === "openai") {
      const response = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS) });
      return response.ok ? { ok: true, message: "Connexion réussie : clé OpenAI valide." } : { ok: false, message: "Clé refusée par OpenAI." };
    }
    if (provider === "resend") {
      const response = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS) });
      return response.ok ? { ok: true, message: "Connexion réussie : clé Resend valide." } : { ok: false, message: "Clé refusée par Resend." };
    }
    // Ticket « PROVIDERS IA ». Chaque test est un appel de LECTURE, jamais une génération payante :
    //   Google    -> liste des modèles accessibles à la clé ;
    //   Replicate -> compte associé au jeton ;
    //   fal.ai    -> même endpoint que la génération, mais sans corps : fal.run distingue la clé
    //                refusée (401/403) d'une requête mal formée (422), ce qui suffit à valider la
    //                clé sans lancer le moindre calcul facturé.
    if (provider === "google") {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": apiKey }, signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS) });
      return response.ok ? { ok: true, message: "Connexion réussie : clé Google AI valide." } : { ok: false, message: "Clé refusée par Google AI." };
    }
    if (provider === "replicate") {
      const response = await fetch("https://api.replicate.com/v1/account", { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS) });
      return response.ok ? { ok: true, message: "Connexion réussie : jeton Replicate valide." } : { ok: false, message: "Jeton refusé par Replicate." };
    }
    if (provider === "fal") {
      const response = await fetch("https://fal.run/fal-ai/nano-banana/edit", {
        method: "POST",
        headers: { Authorization: `Key ${apiKey}`, "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(CONNECTION_TEST_TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return { ok: false, message: "Clé refusée par fal.ai." };
      // 422 = clé acceptée, corps incomplet : c'est exactement le résultat attendu ici.
      if (response.status === 422) return { ok: true, message: "Connexion fal.ai acceptée. Aucune génération lancée ; l’accès au modèle vidéo et le solde restent à vérifier." };
      return { ok: false, message: "La clé fal.ai n’a pas pu être vérifiée. Réessayez lorsque le service est disponible." };
    }
    return { ok: false, message: "Fournisseur inconnu." };
  } catch {
    return { ok: false, message: "Impossible de joindre ce fournisseur pour le moment." };
  }
}

// Réservé aux tests (même principe que createRateLimiter/createGeometryCache — état isolé) : force
// un chemin de données temporaire ET vide le cache en mémoire, pour ne jamais dépendre ni polluer le
// disque de développement réel.
export function resetProviderConfigStoreForTests(path: string): void {
  dataPath = path;
  cacheMtimeMs = -1;
  cache = { platform: {}, personal: {}, audit: [], settings: sanitizePlatformSettings(null) };
}
