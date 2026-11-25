import { headers } from "next/headers";
import { authClientKey, checkAuthForm, consumeAuthAttempt, issueAuthForm, verifyTurnstile, type AuthPurpose } from "./auth-abuse.ts";
import { authSecurityStore } from "./security-config.ts";
import { resolveAppUrl } from "../app-url.ts";

export async function authFormToken(purpose: AuthPurpose) {
  return issueAuthForm(purpose, authClientKey(await headers()), process.env.AUTH_SESSION_SECRET || "");
}
export async function guardAuthForm(form: FormData, purpose: AuthPurpose, email = ""): Promise<"RATE_LIMITED" | "SECURITY" | null> {
  const client = authClientKey(await headers());
  if (!consumeAuthAttempt(purpose, client, email)) return "RATE_LIMITED";
  if (String(form.get("website") ?? "") || !checkAuthForm(String(form.get("authToken") ?? ""), purpose, client, process.env.AUTH_SESSION_SECRET || "")) return "SECURITY";
  const valid = await verifyTurnstile(String(form.get("cf-turnstile-response") ?? ""), purpose, authSecurityStore.read(), new URL(resolveAppUrl()).hostname);
  return valid ? null : "SECURITY";
}
