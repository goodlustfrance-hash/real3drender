"use server";
import { redirect } from "next/navigation";
import { authSecurityStore } from "@/lib/auth/security-config.ts";
import { guardAuthForm } from "@/lib/auth/auth-form.ts";
import { createGoogleTransaction, googleAuthorizationUrl } from "@/lib/auth/google-oauth.ts";
import { clearGoogleCookie, writeGoogleCookie } from "@/lib/auth/google-cookies.ts";
import { requireVerifiedUser } from "@/lib/auth/session.ts";

export async function startGoogle(form: FormData) {
  const error = await guardAuthForm(form, "google");
  if (error) redirect(`/connexion?error=${error}`);
  const config = authSecurityStore.read();
  if (!config.googleEnabled) redirect("/connexion?error=GOOGLE_UNAVAILABLE");
  const user = form.get("link") === "1" ? await requireVerifiedUser() : null;
  const tx = createGoogleTransaction(user?.userId);
  await clearGoogleCookie("identity");
  await writeGoogleCookie("transaction", tx);
  redirect(googleAuthorizationUrl(config, tx));
}
