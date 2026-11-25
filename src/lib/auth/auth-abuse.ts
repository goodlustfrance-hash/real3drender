import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { authRateLimiter, type RateLimiter } from "../ai-guard/rate-limiter.ts";
import type { AuthSecurityConfig } from "./security-config.ts";

export type AuthPurpose = "signup" | "login" | "reset" | "google";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
// Only X-Real-IP set/overwritten by the application's trusted reverse proxy. Never trust the
// user-controlled first address in X-Forwarded-For. Missing proxy metadata shares one bucket.
export function authClientKey(headers: Pick<Headers, "get">): string {
  const ip = headers.get("x-real-ip") || "";
  return hash(isIP(ip) ? ip : "unknown-proxy-client");
}
export function consumeAuthAttempt(purpose: AuthPurpose, client: string, email = "", limiter: RateLimiter = authRateLimiter): boolean {
  const limits = purpose === "login" ? [30, 10] : purpose === "google" ? [20, 10] : [8, 3];
  const take = (key: string, limit: number) => {
    const result = limiter.rateLimit({ userId: key, key: `auth-${purpose}`, limit, window: 15 * 60_000 });
    if (result.allowed) result.release();
    return result.allowed;
  };
  if (!take(`ip:${client}`, limits[0])) return false;
  return !email || take(`email:${hash(email.trim().toLowerCase())}`, limits[1]);
}
export function issueAuthForm(purpose: AuthPurpose, client: string, secret: string, now = Date.now()): string {
  if (!secret) throw new Error("AUTH_SECRET_REQUIRED");
  const value = `${now}.${randomBytes(16).toString("hex")}`;
  return `${value}.${createHmac("sha256", secret).update(`${purpose}:${client}:${value}`).digest("hex")}`;
}
export function checkAuthForm(token: string, purpose: AuthPurpose, client: string, secret: string, now = Date.now()): boolean {
  if (!secret || !/^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)) return false;
  const [time, nonce, signature] = token.split(".");
  const age = now - Number(time);
  if (age < 0 || age > 2 * 60 * 60_000) return false;
  const expected = createHmac("sha256", secret).update(`${purpose}:${client}:${time}.${nonce}`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
export async function verifyTurnstile(token: string, purpose: AuthPurpose, config: AuthSecurityConfig, hostname: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!config.turnstileEnabled) return true;
  if (!config.turnstileSecretKey || !token || token.length > 2048) return false;
  try {
    const response = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", body: new URLSearchParams({ secret: config.turnstileSecretKey, response: token }), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    const result = await response.json() as { success?: boolean; hostname?: string; action?: string };
    return result.success === true && result.hostname === hostname && result.action === purpose;
  } catch { return false; }
}
