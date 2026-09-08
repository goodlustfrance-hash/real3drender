// Fournisseurs « compatibles API OpenAI » (ticket « PROVIDERS IA OUVERTS »).
//
// Mistral, NVIDIA NIM, OmniRoute et tout fournisseur personnalisé exposent la MÊME API que
// OpenAI : POST {base}/chat/completions, GET {base}/models, en-tête Authorization: Bearer. Le
// produit n'a donc pas besoin d'un client par fournisseur — il a besoin d'un seul client, et d'une
// base URL. C'est ce que décrit ce module.
//
// Ce fichier est PUR (aucun import Node, aucun réseau) : il décrit les fournisseurs et VALIDE une
// base URL. Tout ce qui appelle réellement le réseau — résolution DNS anti-SSRF, liste des modèles,
// test de connexion — vit dans openai-compatible-net.ts, pour qu'aucun bundle navigateur ne puisse
// embarquer node:dns.
//
// Il ne contient aucune liste de modèles écrite à la main : les modèles viennent de l'API du
// fournisseur, avec sa clé. Et il ne déclare un fournisseur compatible avec une capacité que si le
// code sait réellement l'exécuter — un fournisseur de texte/vision n'apparaîtra jamais comme moteur
// de rendu d'image parce qu'il en héberge dans son catalogue.
export interface OpenAICompatibleProvider {
  id: string;
  name: string;
  /** Base URL par défaut, quand le fournisseur en a une officielle et stable. */
  defaultBaseUrl?: string;
  /** `true` si l'utilisateur DOIT fournir sa propre base URL (passerelle, endpoint privé). */
  requiresBaseUrl: boolean;
  /** `true` si l'utilisateur nomme lui-même le fournisseur (fournisseur personnalisé). */
  requiresLabel: boolean;
  hint: string;
  keyUrl: string;
}

export const OPENAI_COMPATIBLE_PROVIDERS: Record<string, OpenAICompatibleProvider> = {
  mistral: {
    id: "mistral", name: "Mistral", defaultBaseUrl: "https://api.mistral.ai/v1", requiresBaseUrl: false, requiresLabel: false,
    hint: "Clé Mistral. Modèles vision (Pixtral, Mistral Medium) pour la lecture de plans, coupes et façades.",
    keyUrl: "https://console.mistral.ai/api-keys",
  },
  nvidia: {
    id: "nvidia", name: "NVIDIA NIM", defaultBaseUrl: "https://integrate.api.nvidia.com/v1", requiresBaseUrl: false, requiresLabel: false,
    hint: "Clé NVIDIA (API catalog ou NIM auto-hébergé). Base URL modifiable selon l'endpoint utilisé. Modèles VLM uniquement — NVIDIA n'est pas proposé comme moteur de rendu image.",
    keyUrl: "https://build.nvidia.com/",
  },
  omniroute: {
    id: "omniroute", name: "OmniRoute", requiresBaseUrl: true, requiresLabel: false,
    hint: "Passerelle compatible OpenAI. Renseignez la base URL de votre instance ; les modèles proposés sont ceux que son API renvoie réellement.",
    keyUrl: "https://omniroute.ai/",
  },
  custom: {
    id: "custom", name: "API compatible OpenAI", requiresBaseUrl: true, requiresLabel: true,
    hint: "Tout fournisseur exposant /v1/chat/completions et /v1/models : nommez-le, donnez sa base URL et sa clé.",
    keyUrl: "",
  },
};

export function isOpenAICompatibleProvider(provider: string): boolean {
  return Object.hasOwn(OPENAI_COMPATIBLE_PROVIDERS, provider);
}

// --- Base URL : validation et protection SSRF ---------------------------------------------------
//
// Une base URL est saisie librement par l'utilisateur et le serveur va s'y connecter : c'est
// exactement le schéma d'une SSRF. Trois barrières :
//   1. schéma HTTPS obligatoire en production (http toléré uniquement hors production, pour un NIM
//      lancé en local pendant un développement) ;
//   2. aucune adresse interne : boucle locale, réseaux privés RFC 1918, lien-local, et surtout
//      169.254.169.254 (métadonnées cloud) ;
//   3. la vérification est refaite au moment de l'APPEL, sur l'adresse réellement résolue — un nom
//      public peut pointer vers une IP privée (DNS rebinding), et seule la résolution le révèle.
export type BaseUrlProblem = "INVALID_URL" | "SCHEME" | "CREDENTIALS" | "PRIVATE_HOST" | "TOO_LONG";

const MAX_BASE_URL_LENGTH = 300;

const PRIVATE_V4 = [
  /^127\./, /^10\./, /^192\.168\./, /^169\.254\./, /^0\./,
  /^172\.(1[6-9]|2[0-9]|3[01])\./,
  // Partage d'adresses opérateur (RFC 6598) : tout aussi interne du point de vue du serveur.
  /^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\./,
];

export function isPrivateAddress(address: string): boolean {
  const value = address.trim().toLowerCase();
  if (value === "::1" || value === "::" || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80")) return true;
  // IPv6 encapsulant de l'IPv4 (::ffff:127.0.0.1) : la partie IPv4 décide.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
  const candidate = mapped ? mapped[1] : value;
  return PRIVATE_V4.some((pattern) => pattern.test(candidate));
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

export type BaseUrlCheck = { ok: true; baseUrl: string } | { ok: false; problem: BaseUrlProblem; message: string };

/** Normalise et VALIDE une base URL saisie par l'utilisateur. Ne fait aucun appel réseau : la
 *  résolution DNS est vérifiée séparément, au moment de l'appel (voir assertPublicHost). */
export function sanitizeBaseUrl(raw: string, env: NodeJS.ProcessEnv = process.env): BaseUrlCheck {
  const value = (raw ?? "").trim();
  if (value.length === 0 || value.length > MAX_BASE_URL_LENGTH) return { ok: false, problem: value.length > MAX_BASE_URL_LENGTH ? "TOO_LONG" : "INVALID_URL", message: "Base URL absente ou trop longue." };
  let url: URL;
  try { url = new URL(value); } catch { return { ok: false, problem: "INVALID_URL", message: "Base URL invalide : indiquez une adresse complète, par exemple https://api.exemple.com/v1." }; }
  if (url.username || url.password) return { ok: false, problem: "CREDENTIALS", message: "La base URL ne doit pas contenir d'identifiants : la clé API se renseigne dans son propre champ." };
  const production = (env.NODE_ENV ?? "") === "production";
  const local = LOCAL_HOSTNAMES.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && !production && local)) {
    return { ok: false, problem: "SCHEME", message: "HTTPS obligatoire pour une base URL de fournisseur." };
  }
  if (production && (local || isPrivateAddress(url.hostname))) {
    return { ok: false, problem: "PRIVATE_HOST", message: "Adresse interne refusée : la base URL doit désigner un service accessible publiquement." };
  }
  // Chemin normalisé sans barre finale : l'appelant ajoute toujours "/chat/completions".
  const normalized = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return { ok: true, baseUrl: normalized };
}

/** Base URL effective d'une configuration : celle enregistrée, sinon celle du fournisseur. */
export function resolveBaseUrl(provider: string, stored: string | undefined): string | null {
  const definition = OPENAI_COMPATIBLE_PROVIDERS[provider];
  if (!definition) return null;
  const candidate = stored?.trim() || definition.defaultBaseUrl || "";
  if (!candidate) return null;
  const checked = sanitizeBaseUrl(candidate);
  return checked.ok ? checked.baseUrl : null;
}

// --- Modèles réellement annoncés par le fournisseur ---------------------------------------------

export interface CompatibleModelEntry { id: string; name: string; /** `false` quand l'API ne déclare aucune information de modalité : le modèle est proposé, mais sa compatibilité vision n'est pas confirmée par le fournisseur. */ visionConfirmed: boolean }

interface RawModel { id?: unknown; name?: unknown; capabilities?: { vision?: unknown }; architecture?: { input_modalities?: unknown } }

/** Filtre PUR de la réponse GET {base}/models.
 *
 *  Mistral déclare explicitement `capabilities.vision` : on ne garde alors QUE les modèles vision,
 *  puisque c'est la seule capacité que Real3DRender leur confie. Quand l'API ne déclare aucune
 *  modalité (NVIDIA, passerelles, fournisseurs personnalisés), on ne peut pas deviner : les modèles
 *  sont proposés mais marqués comme non confirmés, et l'interface le dit — plutôt qu'un filtre
 *  inventé qui masquerait des modèles valides ou en promettrait des incompatibles. */
/** Liste COMPLÈTE des modèles déclarés par un endpoint compatible OpenAI, sans filtre de modalité.
 *  Utilisée pour les tâches de TEXTE (Imagine : choisir dans un catalogue fermé et répondre en JSON)
 *  — y appliquer le filtre vision écarterait à tort des modèles texte parfaitement adaptés. */
export function selectCompatibleModels(payload: unknown): CompatibleModelEntry[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  const models: CompatibleModelEntry[] = [];
  for (const entry of entries as RawModel[]) {
    if (!entry || typeof entry.id !== "string" || entry.id.length === 0) continue;
    models.push({ id: entry.id, name: typeof entry.name === "string" && entry.name.length > 0 ? entry.name : entry.id, visionConfirmed: false });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export function selectVisionCapableModels(payload: unknown): CompatibleModelEntry[] {
  const entries = (payload as { data?: unknown })?.data;
  if (!Array.isArray(entries)) return [];
  const raw = entries as RawModel[];
  const declares = raw.some((entry) => entry && (typeof entry.capabilities?.vision === "boolean" || Array.isArray(entry.architecture?.input_modalities)));
  const models: CompatibleModelEntry[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry.id !== "string" || entry.id.length === 0) continue;
    const vision = entry.capabilities?.vision === true || (Array.isArray(entry.architecture?.input_modalities) && (entry.architecture.input_modalities as unknown[]).includes("image"));
    if (declares && !vision) continue;
    models.push({ id: entry.id, name: typeof entry.name === "string" && entry.name.length > 0 ? entry.name : entry.id, visionConfirmed: declares && vision });
  }
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
