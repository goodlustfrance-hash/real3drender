// Jetons signés à usage unique pour la vérification d'email et la réinitialisation de mot de passe
// (étape "LAUNCH READY — bloqueurs publics"). Même mécanisme HMAC que session-token.ts (aucune
// dépendance externe), mais volontairement séparé : ces jetons portent un `purpose` qui empêche
// qu'un jeton de vérification d'email soit rejouable comme jeton de réinitialisation (et
// inversement), même signés avec le même secret (AUTH_SESSION_SECRET, réutilisé — aucune nouvelle
// variable d'environnement nécessaire).
//
// Contrairement à verifySessionToken (session-token.ts), la vérification de l'expiration N'EST PAS
// faite ici : les appelants (user-store.ts) doivent distinguer explicitement "jeton invalide/falsifié"
// de "jeton valide mais expiré" (catégories de test requises séparément), ce qui exige de lire
// `expiresAt` même sur un jeton expiré plutôt que de recevoir `null` dans les deux cas.
import { createHmac, timingSafeEqual, randomBytes, createHash } from "node:crypto";

export type ActionTokenPurpose = "verify-email" | "reset-password";

export interface ActionTokenPayload {
  userId: string;
  purpose: ActionTokenPurpose;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

export function signActionToken(payload: ActionTokenPayload, secret: string): string {
  const body = base64UrlEncode(JSON.stringify(payload));
  return `${body}.${sign(body, secret)}`;
}

export function createActionToken(userId: string, purpose: ActionTokenPurpose, ttlMs: number, secret: string, now: number = Date.now()): string {
  const payload: ActionTokenPayload = { userId, purpose, nonce: randomBytes(16).toString("hex"), issuedAt: now, expiresAt: now + ttlMs };
  return signActionToken(payload, secret);
}

function isActionTokenPayload(value: unknown, purpose: ActionTokenPurpose): value is ActionTokenPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.userId === "string" && candidate.purpose === purpose && typeof candidate.nonce === "string" && typeof candidate.issuedAt === "number" && typeof candidate.expiresAt === "number";
}

// Vérifie uniquement la signature, la forme et le `purpose` — jamais l'expiration (voir
// commentaire de fichier). Un jeton falsifié, malformé, signé avec un autre secret, ou dont le
// `purpose` ne correspond pas, renvoie `null` sans jamais lever d'exception (même principe que
// verifySessionToken).
export function verifyActionToken(token: string, secret: string, purpose: ActionTokenPurpose): ActionTokenPayload | null {
  const separatorIndex = token.indexOf(".");
  if (separatorIndex <= 0) return null;
  const body = token.slice(0, separatorIndex);
  const signature = token.slice(separatorIndex + 1);
  const expectedSignature = sign(body, secret);
  const expectedBuffer = Buffer.from(expectedSignature, "base64url");
  const signatureBuffer = Buffer.from(signature, "base64url");
  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) return null;
  let payload: unknown;
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch { return null; }
  return isActionTokenPayload(payload, purpose) ? payload : null;
}

// Empreinte stockée côté serveur (data/users/by-id/<userId>.json) pour rendre le jeton à usage
// unique : jamais le jeton en clair n'est persisté, seul son hachage permet de vérifier qu'il
// s'agit bien du DERNIER jeton émis, et de le révoquer après consommation.
export function hashActionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashesEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "hex");
  const bufferB = Buffer.from(b, "hex");
  return bufferA.length === bufferB.length && bufferA.length > 0 && timingSafeEqual(bufferA, bufferB);
}
