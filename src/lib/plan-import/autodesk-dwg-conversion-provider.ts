import { createHash, randomUUID } from "node:crypto";
import type { DwgConversionProvider } from "./dwg-conversion-provider.ts";

// Provider DWG RÉEL (étape "DWG EST MAINTENANT UNE PRIORITÉ PRODUIT BLOQUANTE") — Autodesk
// Platform Services (APS), Design Automation API v3 pour AutoCAD : un vrai moteur AutoCAD tourne
// dans le cloud Autodesk et exécute la commande native DXFOUT sur le DWG fourni, produisant un
// DXF réel que dxfImportAdapter.convert() (déjà en place) traite ensuite exactement comme un DXF
// upload direct — AUCUNE seconde logique de géométrie n'est dupliquée ici.
//
// Endpoints/formes de requête vérifiés le 2026-08-30 directement sur la documentation officielle
// APS (aps.autodesk.com/en/docs/..., rendue via un navigateur headless car le site est une SPA) —
// jamais reconstruits de mémoire : authentication v2, OSS v2 (buckets + upload/download signés
// S3), Design Automation v3 (forgeapps/activities/workitems). Voir chaque fonction ci-dessous pour
// la page source exacte consultée.
//
// Un SEUL point n'a PU être vérifié par une vraie exécution (aucun compte APS disponible dans cet
// environnement) : la syntaxe exacte du script AutoCAD (DXFOUT_SCRIPT ci-dessous) qui pilote
// accoreconsole.exe. Elle suit le pattern officiel documenté (Task 4 du tutoriel Design Automation
// pour AutoCAD : script inline via `settings.script`, AUCUN AppBundle requis pour une commande
// native comme DXFOUT — contrairement à LISTLAYERS qui nécessite un plugin custom dans l'exemple
// officiel, "appbundles": [] est un usage documenté et valide). C'est le point à vérifier en
// premier si le premier test réel échoue — voir DXFOUT_SCRIPT.

export interface ConfiguredAutodeskDwgProvider { provider: "autodesk"; clientId: string; clientSecret: string; nickname: string; }

const DEFAULT_ENGINE = "Autodesk.AutoCAD+24_3";
const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_POLL_INTERVAL_MS = 4_000;
const ACTIVITY_ID = "DwgToDxfActivity";
const ACTIVITY_ALIAS = "production";
const AUTH_BASE = "https://developer.api.autodesk.com/authentication/v2/token";
const OSS_BASE = "https://developer.api.autodesk.com/oss/v2";
const DA_BASE = "https://developer.api.autodesk.com/da/us-east/v3";
// Scopes requis (vérifiés sur la page "Task 1 – Obtain an Access Token" du tutoriel officiel
// Design Automation pour AutoCAD) : code:all pour Design Automation, le reste pour OSS.
const OAUTH_SCOPE = "code:all bucket:create bucket:read data:create data:write data:read";

// Script AutoCAD (exécuté par accoreconsole.exe via /s, voir buildActivitySpec) : DXFOUT en
// commande "classique" (pas de dialogue fichier, FILEDIA 0 le désactive — indispensable en
// environnement headless), précision maximale (16), sur la totalité du dessin (aucune sélection =
// tout exporter). Nom de fichier "output.dxf" : DOIT correspondre exactement à
// parameters.OutputDxf.localName dans buildActivitySpec ci-dessous.
const DXFOUT_SCRIPT = "FILEDIA 0\nDXFOUT\noutput.dxf\n16\n\n";

export class AutodeskDwgProviderError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = "AutodeskDwgProviderError"; this.code = code; }
}

function resolvePositiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function sleep(ms: number): Promise<void> { return new Promise((resolve) => setTimeout(resolve, ms)); }

// Nickname par défaut dérivé de manière stable (jamais aléatoire) pour que deux instances du
// service retombent sur le MÊME nickname sans coordination — l'utilisateur peut le remplacer via
// AUTODESK_NICKNAME si "real3drender" est déjà pris par une autre app APS (les nicknames sont
// globalement uniques sur toute la plateforme Autodesk, voir Task 2 du tutoriel).
const DEFAULT_NICKNAME = "real3drender";

export function describeConfiguredAutodeskDwgProvider(env: NodeJS.ProcessEnv = process.env): ConfiguredAutodeskDwgProvider | null {
  if (env.DWG_CONVERSION_PROVIDER !== "autodesk") return null;
  if (!env.AUTODESK_CLIENT_ID || !env.AUTODESK_CLIENT_SECRET) return null;
  return { provider: "autodesk", clientId: env.AUTODESK_CLIENT_ID, clientSecret: env.AUTODESK_CLIENT_SECRET, nickname: env.AUTODESK_NICKNAME || DEFAULT_NICKNAME };
}

// Cache mémoire du token 2-legged (process-local, jamais persisté sur disque — voir la note de
// sécurité en tête de fichier) : évite de ré-authentifier à chaque conversion. Rafraîchi avec une
// marge de 60s avant expiration réelle. Clé par clientId (jamais un slot global unique) : un
// changement d'identifiants (ex. AUTODESK_CLIENT_ID différent entre deux appels) ne doit jamais
// réutiliser un token émis pour un AUTRE client.
const tokenCache = new Map<string, { value: string; expiresAt: number }>();

// Page vérifiée : "Task 1 – Obtain an Access Token" (tutoriel Design Automation AutoCAD).
async function getAccessToken(config: ConfiguredAutodeskDwgProvider): Promise<string> {
  const cached = tokenCache.get(config.clientId);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
  const response = await fetch(AUTH_BASE, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", scope: OAUTH_SCOPE }),
  });
  if (!response.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_AUTH_FAILED", `Authentification Autodesk échouée (HTTP ${response.status}).`);
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new AutodeskDwgProviderError("DWG_PROVIDER_AUTH_FAILED", "Réponse d'authentification Autodesk invalide (access_token manquant).");
  const entry = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
  tokenCache.set(config.clientId, entry);
  return entry.value;
}

function authHeaders(token: string, extra?: Record<string, string>): Record<string, string> { return { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...extra }; }

// Nom de bucket dérivé (stable, jamais aléatoire) du Client ID — jamais le Client ID en clair dans
// un identifiant qui transite dans des URLs/logs. `[-_.a-z0-9]{3,128}` requis par OSS (voir "POST
// Create Bucket").
function bucketKeyFor(config: ConfiguredAutodeskDwgProvider): string {
  const hash = createHash("sha256").update(config.clientId).digest("hex").slice(0, 20);
  return `real3drender-dwg-${hash}`;
}

// Page vérifiée : "POST Create Bucket" (Data Management API v2 reference). policyKey "transient" :
// filet de sécurité de 24h si le nettoyage explicite (voir cleanupObjects) échouait pour une
// raison quelconque — jamais un stockage permanent des fichiers d'un utilisateur.
async function ensureBucket(token: string, bucketKey: string): Promise<void> {
  const response = await fetch(`${OSS_BASE}/buckets`, { method: "POST", headers: authHeaders(token), body: JSON.stringify({ bucketKey, policyKey: "transient" }) });
  if (response.ok || response.status === 409) return;
  throw new AutodeskDwgProviderError("DWG_PROVIDER_SETUP_FAILED", `Création du bucket OSS échouée (HTTP ${response.status}).`);
}

// Page vérifiée : "Task 2 – Create a Nickname for the app". Best-effort : si l'app a déjà un
// nickname différent (409, ou déjà des données associées), on suppose que c'est déjà le bon
// nickname configuré lors d'une exécution précédente — jamais bloquant.
async function ensureNickname(token: string, nickname: string): Promise<void> {
  const response = await fetch(`${DA_BASE}/forgeapps/me`, { method: "PATCH", headers: authHeaders(token), body: JSON.stringify({ nickname }) });
  if (response.ok || response.status === 409) return;
  throw new AutodeskDwgProviderError("DWG_PROVIDER_SETUP_FAILED", `Configuration du nickname Autodesk échouée (HTTP ${response.status}).`);
}

// Page vérifiée : "Task 4 – Publish an Activity". `appbundles: []` + le script DXFOUT
// (DXFOUT_SCRIPT) : DXFOUT est une commande AutoCAD NATIVE, aucun plugin/AppBundle compilé requis
// — un tableau appbundles vide + un commandLine sans référence $(appbundles[...].path) est un
// usage documenté et valide de l'Automation API.
function buildActivitySpec(nickname: string, engine: string) {
  return {
    id: ACTIVITY_ID,
    commandLine: [`$(engine.path)\\accoreconsole.exe /i \"$(args[InputDwg].path)\" /s \"$(settings[script].path)\"`],
    parameters: {
      InputDwg: { verb: "get", description: "Fichier DWG d'entrée", localName: "input.dwg", required: true, zip: false, ondemand: false },
      OutputDxf: { verb: "put", description: "Fichier DXF de sortie", localName: "output.dxf", required: true, zip: false, ondemand: false },
    },
    engine,
    appbundles: [] as string[],
    settings: { script: DXFOUT_SCRIPT },
    description: "Convertit un DWG en DXF via la commande native AutoCAD DXFOUT (Real3DRender).",
  };
}

async function ensureActivity(token: string, nickname: string, engine: string): Promise<void> {
  const createResponse = await fetch(`${DA_BASE}/activities`, { method: "POST", headers: authHeaders(token), body: JSON.stringify(buildActivitySpec(nickname, engine)) });
  if (!createResponse.ok && createResponse.status !== 409) throw new AutodeskDwgProviderError("DWG_PROVIDER_SETUP_FAILED", `Création de l'Activity Autodesk échouée (HTTP ${createResponse.status}).`);
  const aliasResponse = await fetch(`${DA_BASE}/activities/${ACTIVITY_ID}/aliases`, { method: "POST", headers: authHeaders(token), body: JSON.stringify({ version: 1, id: ACTIVITY_ALIAS }) });
  if (!aliasResponse.ok && aliasResponse.status !== 409) throw new AutodeskDwgProviderError("DWG_PROVIDER_SETUP_FAILED", `Création de l'alias Autodesk échouée (HTTP ${aliasResponse.status}).`);
}

// Provisionnement idempotent (bucket + nickname + activity + alias) : appelé à chaque conversion,
// chaque étape gère déjà le cas "existe déjà" (409) — aucune étape manuelle requise une fois les
// credentials renseignés (voir le rapport : la seule action humaine reste la création du compte/
// app APS lui-même, impossible à automatiser sans identifiants préalables).
async function ensureAutodeskSetup(token: string, config: ConfiguredAutodeskDwgProvider, bucketKey: string, engine: string): Promise<void> {
  await ensureBucket(token, bucketKey);
  await ensureNickname(token, config.nickname);
  await ensureActivity(token, config.nickname, engine);
}

// Page vérifiée : "GET Generate Signed S3 Upload URL" + "POST Complete Upload to S3 Signed URL"
// (upload en une seule partie — un DWG de plan reste largement sous la limite de taille utile
// d'une seule partie pour ce cas d'usage).
async function uploadToOss(token: string, bucketKey: string, objectKey: string, bytes: ArrayBuffer): Promise<void> {
  const signResponse = await fetch(`${OSS_BASE}/buckets/${bucketKey}/objects/${encodeURIComponent(objectKey)}/signeds3upload?parts=1`, { headers: authHeaders(token) });
  if (!signResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_UPLOAD_FAILED", `Obtention de l'URL d'upload signée échouée (HTTP ${signResponse.status}).`);
  const signed = await signResponse.json() as { uploadKey?: string; urls?: string[] };
  const uploadUrl = signed.urls?.[0];
  if (!signed.uploadKey || !uploadUrl) throw new AutodeskDwgProviderError("DWG_PROVIDER_UPLOAD_FAILED", "Réponse d'upload signé Autodesk invalide.");
  const putResponse = await fetch(uploadUrl, { method: "PUT", body: bytes });
  if (!putResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_UPLOAD_FAILED", `Envoi du fichier vers S3 échoué (HTTP ${putResponse.status}).`);
  const completeResponse = await fetch(`${OSS_BASE}/buckets/${bucketKey}/objects/${encodeURIComponent(objectKey)}/signeds3upload`, { method: "POST", headers: authHeaders(token), body: JSON.stringify({ uploadKey: signed.uploadKey }) });
  if (!completeResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_UPLOAD_FAILED", `Finalisation de l'upload Autodesk échouée (HTTP ${completeResponse.status}).`);
}

// Page vérifiée : "GET Generate Signed S3 Download URL".
async function downloadFromOss(token: string, bucketKey: string, objectKey: string): Promise<ArrayBuffer> {
  const signResponse = await fetch(`${OSS_BASE}/buckets/${bucketKey}/objects/${encodeURIComponent(objectKey)}/signeds3download`, { headers: authHeaders(token) });
  if (!signResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_INVALID_RESULT", `Obtention de l'URL de téléchargement signée échouée (HTTP ${signResponse.status}).`);
  const signed = await signResponse.json() as { url?: string };
  if (!signed.url) throw new AutodeskDwgProviderError("DWG_PROVIDER_INVALID_RESULT", "Réponse de téléchargement signé Autodesk invalide.");
  const fileResponse = await fetch(signed.url);
  if (!fileResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_INVALID_RESULT", `Téléchargement du DXF résultat échoué (HTTP ${fileResponse.status}).`);
  return fileResponse.arrayBuffer();
}

// Best-effort, jamais bloquant (même principe que le nettoyage renders/videos dans
// project-mutations-handler.ts) : un échec de suppression ne doit jamais faire croire à un échec
// de la conversion elle-même, qui est déjà terminée à ce stade.
async function cleanupObjects(token: string, bucketKey: string, objectKeys: string[]): Promise<void> {
  await Promise.allSettled(objectKeys.map((key) => fetch(`${OSS_BASE}/buckets/${bucketKey}/objects/${encodeURIComponent(key)}`, { method: "DELETE", headers: authHeaders(token) })));
}

interface WorkItemSubmitResponse { id?: string; status?: string; }
interface WorkItemStatusResponse { id: string; status: "pending" | "inprogress" | "success" | "failed" | "cancelled"; reportUrl?: string; }

// Page vérifiée : "Task 6 – Submit a WorkItem" (arguments.*.url au format
// "urn:adsk.objects:os.object:{bucketKey}/{objectKey}", PAS l'URL S3 signée elle-même — Design
// Automation résout cet URN via son propre accès à OSS) + "GET workitems/:id" (statuts
// pending/inprogress/success/failed/cancelled).
async function runWorkItem(token: string, config: ConfiguredAutodeskDwgProvider, bucketKey: string, inputKey: string, outputKey: string, timeoutMs: number, pollIntervalMs: number): Promise<void> {
  const submitResponse = await fetch(`${DA_BASE}/workitems`, {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({
      activityId: `${config.nickname}.${ACTIVITY_ID}+${ACTIVITY_ALIAS}`,
      arguments: {
        InputDwg: { url: `urn:adsk.objects:os.object:${bucketKey}/${inputKey}`, verb: "get", headers: { Authorization: `Bearer ${token}` } },
        OutputDxf: { url: `urn:adsk.objects:os.object:${bucketKey}/${outputKey}`, verb: "put", headers: { Authorization: `Bearer ${token}` } },
      },
    }),
  });
  if (!submitResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_WORKITEM_FAILED", `Soumission du WorkItem Autodesk échouée (HTTP ${submitResponse.status}).`);
  const submitted = await submitResponse.json() as WorkItemSubmitResponse;
  if (!submitted.id) throw new AutodeskDwgProviderError("DWG_PROVIDER_WORKITEM_FAILED", "Réponse de soumission WorkItem Autodesk invalide (id manquant).");

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(pollIntervalMs);
    const statusResponse = await fetch(`${DA_BASE}/workitems/${submitted.id}`, { headers: authHeaders(token) });
    if (!statusResponse.ok) throw new AutodeskDwgProviderError("DWG_PROVIDER_WORKITEM_FAILED", `Sondage du WorkItem Autodesk échoué (HTTP ${statusResponse.status}).`);
    const status = await statusResponse.json() as WorkItemStatusResponse;
    if (status.status === "success") return;
    if (status.status === "failed" || status.status === "cancelled") throw new AutodeskDwgProviderError("DWG_PROVIDER_CONVERSION_FAILED", `La conversion DWG→DXF a échoué côté Autodesk (statut ${status.status}${status.reportUrl ? `, log : ${status.reportUrl}` : ""}).`);
  }
  throw new AutodeskDwgProviderError("DWG_PROVIDER_TIMEOUT", "La conversion DWG→DXF a dépassé le délai imparti.");
}

/** Implémentation RÉELLE, activée UNIQUEMENT si describeConfiguredAutodeskDwgProvider() renvoie une
 *  configuration (DWG_CONVERSION_PROVIDER=autodesk + AUTODESK_CLIENT_ID/SECRET) — jamais par
 *  défaut, même principe d'activation explicite que les autres providers IA du projet. Chaque
 *  conversion : upload -> WorkItem (accoreconsole + DXFOUT) -> téléchargement -> nettoyage —
 *  jamais de fichier utilisateur conservé au-delà d'une conversion (voir cleanupObjects,
 *  + policyKey "transient" du bucket en filet de sécurité). */
export class AutodeskDwgConversionProvider implements DwgConversionProvider {
  get configured(): boolean { return describeConfiguredAutodeskDwgProvider() !== null; }

  async convertToDxf(input: { bytes: ArrayBuffer; filename: string }): Promise<{ dxfText: string }> {
    const config = describeConfiguredAutodeskDwgProvider();
    if (!config) throw new AutodeskDwgProviderError("DWG_PROVIDER_NOT_CONFIGURED", "Aucun convertisseur DWG->DXF n'est configuré (DWG_CONVERSION_PROVIDER/AUTODESK_CLIENT_ID/AUTODESK_CLIENT_SECRET).");
    const engine = process.env.AUTODESK_AUTOCAD_ENGINE || DEFAULT_ENGINE;
    const timeoutMs = resolvePositiveInt(process.env.AUTODESK_DWG_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
    const pollIntervalMs = resolvePositiveInt(process.env.AUTODESK_DWG_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS);

    const token = await getAccessToken(config);
    const bucketKey = bucketKeyFor(config);
    await ensureAutodeskSetup(token, config, bucketKey, engine);

    const jobId = randomUUID();
    const inputKey = `input-${jobId}.dwg`;
    const outputKey = `output-${jobId}.dxf`;
    try {
      await uploadToOss(token, bucketKey, inputKey, input.bytes);
      await runWorkItem(token, config, bucketKey, inputKey, outputKey, timeoutMs, pollIntervalMs);
      const dxfBytes = await downloadFromOss(token, bucketKey, outputKey);
      const dxfText = new TextDecoder().decode(dxfBytes);
      if (!dxfText.trim()) throw new AutodeskDwgProviderError("DWG_PROVIDER_INVALID_RESULT", "Le DXF produit par Autodesk est vide.");
      return { dxfText };
    } finally {
      await cleanupObjects(token, bucketKey, [inputKey, outputKey]);
    }
  }
}

export function getAutodeskDwgConversionProvider(): DwgConversionProvider | null {
  return describeConfiguredAutodeskDwgProvider() ? new AutodeskDwgConversionProvider() : null;
}
