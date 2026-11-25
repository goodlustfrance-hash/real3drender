"use server";
import { guardAuthForm } from "@/lib/auth/auth-form.ts";
import { redirect } from "next/navigation";
import { isEmailVerified, verifyCredentials } from "@/lib/auth/users.ts";
import { createSession } from "@/lib/auth/session.ts";

export async function login(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const blocked = await guardAuthForm(formData, "login", email);
  if (blocked) redirect(`/connexion?error=${blocked}`);
  const user = email && password ? await verifyCredentials(email, password) : null;
  if (!user) redirect("/connexion?error=invalid");
  await createSession(user);
  // Un compte non vérifié est envoyé DIRECTEMENT à l'écran de vérification (ticket « FINITION
  // PRODUIT »). Le middleware le renverrait de toute façon depuis /dashboard, mais la redirection
  // d'une Server Action se poursuit côté client : la barre d'adresse affichait alors /dashboard
  // pendant que la page de connexion restait à l'écran (constaté en production). La règle reste
  // appliquée par le middleware — ceci ne fait que viser juste du premier coup.
  if (!(await isEmailVerified(user))) redirect("/verification-requise");
  redirect("/dashboard");
}
