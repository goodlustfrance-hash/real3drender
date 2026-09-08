// Appels RÉSEAU des fournisseurs compatibles API OpenAI (ticket « PROVIDERS IA OUVERTS »).
//
// Séparé de openai-compatible.ts, qui reste pur : ce module importe node:dns et ne doit jamais
// partir dans un bundle navigateur. Il porte les trois opérations qui sortent de la machine :
// vérifier que l'hôte visé est public (anti-SSRF), lister les modèles, tester une clé.
import { lookup } from "node:dns/promises";
import { isPrivateAddress, OPENAI_COMPATIBLE_PROVIDERS, selectVisionCapableModels, selectCompatibleModels, type CompatibleModelEntry } from "./openai-compatible.ts";

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);

export class SsrfBlockedError extends Error {
  constructor(host: string) { super(`SSRF_BLOCKED:${host}`); this.name = "SsrfBlockedError"; }
}

/** Vérifie, AU MOMENT DE L'APPEL, que l'hôte résout vers une adresse publique. C'est la seule
 *  barrière qui résiste à un nom de domaine public pointant vers une IP interne. */
export async function assertPublicHost(baseUrl: string, env: NodeJS.ProcessEnv = process.env, resolver: typeof lookup = lookup): Promise<void> {
  const host = new URL(baseUrl).hostname;
  if ((env.NODE_ENV ?? "") !== "production" && LOCAL_HOSTNAMES.has(host)) return;
  let addresses: Array<{ address: string }>;
  try { addresses = await resolver(host, { all: true }); }
  catch { throw new SsrfBlockedError(host); }
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) throw new SsrfBlockedError(host);
}

const REQUEST_TIMEOUT_MS = 8000;

/** Liste RÉELLE des modèles d'un fournisseur compatible OpenAI, avec la clé de l'utilisateur.
 *  Sans clé ou sans base URL : liste vide — jamais de modèles inventés. */
export async function listOpenAICompatibleModels(baseUrl: string | null, apiKey: string | null, fetchImpl: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env, requireVision = true): Promise<CompatibleModelEntry[]> {
  if (!baseUrl || !apiKey) return [];
  try {
    await assertPublicHost(baseUrl, env);
    const response = await fetchImpl(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) return [];
    const payload = await response.json();
    // Imagine n'envoie AUCUNE image : filtrer sur la vision y écarterait des modèles texte valides.
    return requireVision ? selectVisionCapableModels(payload) : selectCompatibleModels(payload);
  } catch { return []; }
}

/** Test de connexion : une lecture, jamais une génération facturée. */
export async function testOpenAICompatibleConnection(provider: string, baseUrl: string | null, apiKey: string, fetchImpl: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean; message: string }> {
  const name = OPENAI_COMPATIBLE_PROVIDERS[provider]?.name ?? provider;
  if (!baseUrl) return { ok: false, message: `Base URL manquante ou refusée pour ${name}.` };
  try {
    await assertPublicHost(baseUrl, env);
    const response = await fetchImpl(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (response.ok) return { ok: true, message: `Connexion réussie : clé ${name} valide (${baseUrl}).` };
    if (response.status === 401 || response.status === 403) return { ok: false, message: `Clé refusée par ${name}.` };
    return { ok: false, message: `${name} a répondu ${response.status} sur /models.` };
  } catch (error) {
    if (error instanceof SsrfBlockedError) return { ok: false, message: "Adresse refusée : la base URL doit désigner un service public." };
    return { ok: false, message: `Impossible de joindre ${name} à cette base URL.` };
  }
}
