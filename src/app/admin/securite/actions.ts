"use server";
import { AuthError } from "@/lib/auth/errors.ts";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth/session.ts";
import { authSecurityStore } from "@/lib/auth/security-config.ts";

export async function saveAuthSecurity(form: FormData) {
  try { await requireSuperAdmin(); } catch (error) { if (error instanceof AuthError) redirect("/dashboard"); throw error; }
  let error = false;
  try {
    const previous = authSecurityStore.read();
    const value = (name: string) => String(form.get(name) ?? "").trim();
    // Never return or render existing secrets. An empty field means keep the existing secret.
    authSecurityStore.save({
      googleEnabled: form.get("googleEnabled") === "on",
      googleClientId: value("googleClientId"), googleClientSecret: value("googleClientSecret") || previous.googleClientSecret,
      turnstileEnabled: form.get("turnstileEnabled") === "on",
      turnstileSiteKey: value("turnstileSiteKey"), turnstileSecretKey: value("turnstileSecretKey") || previous.turnstileSecretKey,
    });
  } catch { error = true; }
  redirect(error ? "/admin/securite?error=1" : "/admin/securite?saved=1");
}
