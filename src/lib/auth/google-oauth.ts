import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { AuthSecurityConfig } from "./security-config.ts";
import { resolveAppUrl } from "../app-url.ts";
import type { UserStore } from "./user-store.ts";

export interface GoogleIdentity { sub: string; email: string; firstName: string; lastName: string; expires: number; }
export interface GoogleTransaction { state: string; nonce: string; verifier: string; expires: number; linkUserId?: string; }
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
export function googleCallbackUrl() { return `${resolveAppUrl()}/api/auth/google/callback`; }
export function createGoogleTransaction(linkUserId?: string): GoogleTransaction {
  return { state: randomBytes(32).toString("base64url"), nonce: randomBytes(32).toString("base64url"), verifier: randomBytes(48).toString("base64url"), expires: Date.now() + 10 * 60_000, ...(linkUserId ? { linkUserId } : {}) };
}
export function googleAuthorizationUrl(config: AuthSecurityConfig, tx: GoogleTransaction) {
  const params = new URLSearchParams({ client_id: config.googleClientId, redirect_uri: googleCallbackUrl(), response_type: "code", scope: "openid email profile", state: tx.state, nonce: tx.nonce, code_challenge: createHash("sha256").update(tx.verifier).digest("base64url"), code_challenge_method: "S256", prompt: "select_account" });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}
export function validGoogleTransaction(tx: GoogleTransaction | null, state: string | null, now = Date.now()): tx is GoogleTransaction {
  return Boolean(tx && state && tx.state === state && tx.expires > now && tx.expires <= now + 10 * 60_000 && tx.nonce && tx.verifier);
}
export async function verifyGoogleIdToken(token: string, clientId: string, nonce: string, keys: JWTVerifyGetKey = googleKeys): Promise<GoogleIdentity> {
  const { payload } = await jwtVerify(token, keys, { algorithms: ["RS256"], issuer: ["https://accounts.google.com", "accounts.google.com"], audience: clientId, requiredClaims: ["exp", "iat", "sub", "nonce", "email", "email_verified"], maxTokenAge: "10m" });
  if (payload.nonce !== nonce || payload.email_verified !== true || typeof payload.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) || payload.email.length > 254 || !payload.sub || payload.sub.length > 255 || (payload.azp && payload.azp !== clientId)) throw new Error("GOOGLE_IDENTITY_INVALID");
  return { sub: payload.sub, email: payload.email.toLowerCase(), firstName: typeof payload.given_name === "string" ? payload.given_name.slice(0, 120) : "", lastName: typeof payload.family_name === "string" ? payload.family_name.slice(0, 120) : "", expires: Date.now() + 10 * 60_000 };
}
export async function exchangeGoogleCode(code: string, tx: GoogleTransaction, config: AuthSecurityConfig): Promise<GoogleIdentity> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", body: new URLSearchParams({ code, client_id: config.googleClientId, client_secret: config.googleClientSecret, redirect_uri: googleCallbackUrl(), grant_type: "authorization_code", code_verifier: tx.verifier }), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("GOOGLE_EXCHANGE_FAILED");
  const payload = await response.json() as { id_token?: unknown };
  if (typeof payload.id_token !== "string") throw new Error("GOOGLE_EXCHANGE_FAILED");
  return verifyGoogleIdToken(payload.id_token, config.googleClientId, tx.nonce);
}
// Never auto-link by matching email. A pre-registered password account or an admin account
// must be authenticated first via its existing method before linking Google in Settings.
export async function resolveGoogleAccount(identity: GoogleIdentity, users: UserStore, reservedEmail = "") {
  const account = await users.findByGoogleSubject(identity.sub);
  if (account) return account.suspended ? { kind: "denied" as const } : { kind: "login" as const, account };
  if (identity.email === reservedEmail.trim().toLowerCase() || await users.findByEmail(identity.email)) return { kind: "link-required" as const };
  return { kind: "signup" as const };
}
