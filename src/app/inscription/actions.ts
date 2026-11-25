"use server";
import { redirect } from "next/navigation";
import { randomBytes } from "node:crypto";
import { registerUser, sendEmailVerification } from "@/lib/auth/users.ts";
import { createSession } from "@/lib/auth/session.ts";
import { userStore } from "@/lib/auth/user-store.ts";
import { registrationProfile } from "@/lib/auth/registration-profile.ts";
import { notifyClientSignup } from "@/lib/auth/signup-notification.ts";
import { guardAuthForm } from "@/lib/auth/auth-form.ts";
import { clearGoogleCookie, readGoogleCookie } from "@/lib/auth/google-cookies.ts";
import { resolveGoogleAccount } from "@/lib/auth/google-oauth.ts";
import { authSecurityStore } from "@/lib/auth/security-config.ts";

export async function register(formData: FormData): Promise<void> {
  const googleRequested = formData.get("googleSignup") === "1";
  const google = googleRequested && authSecurityStore.read().googleEnabled ? await readGoogleCookie("identity") : null;
  const errorPath = google ? "/inscription?google=1&error=" : "/inscription?error=";
  const email = google?.email ?? String(formData.get("email") ?? "").trim();
  const blocked = await guardAuthForm(formData, "signup", email);
  if (blocked) redirect(`${errorPath}${blocked}`);
  if (googleRequested && !google) redirect("/inscription?error=SECURITY");
  const profile = registrationProfile(formData);
  if (!profile) redirect(`${errorPath}IDENTITY_REQUIRED`);
  const password = String(formData.get("password") ?? "");
  if (!google && !password) redirect(`${errorPath}invalid`);
  if (!google && password !== String(formData.get("passwordConfirm") ?? "")) redirect(`${errorPath}MISMATCH`);
  if (google) {
    const resolution = await resolveGoogleAccount(google, userStore, process.env.AUTH_USER_EMAIL);
    if (resolution.kind !== "signup") redirect("/connexion?error=GOOGLE_LINK_REQUIRED");
  }
  // Initial identity and preferences are written together with the account. No public role input.
  const outcome = google
    ? await userStore.register(google.email, randomBytes(32).toString("hex"), profile, google.sub)
    : await registerUser(email, password, process.env, userStore, profile);
  if (!outcome.ok) redirect(`${errorPath}${outcome.reason}`);
  if (google) await clearGoogleCookie("identity");
  // Email outages must not turn a successfully created account into a second signup attempt.
  const deliveries = await Promise.allSettled([
    google ? Promise.resolve() : sendEmailVerification(outcome.userId, outcome.email),
    notifyClientSignup(outcome.email, profile, Boolean(google)),
  ]);
  if (deliveries.some(result => result.status === "rejected")) console.warn("[signup] Un envoi email a échoué après création du compte.");
  await createSession({ userId: outcome.userId, email: outcome.email });
  if (google) redirect("/dashboard");
  redirect("/verification-requise");
}
