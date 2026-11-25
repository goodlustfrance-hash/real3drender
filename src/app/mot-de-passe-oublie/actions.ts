"use server";
import { guardAuthForm } from "@/lib/auth/auth-form.ts";
import { redirect } from "next/navigation";
import { requestPasswordReset } from "@/lib/auth/users.ts";

// Anti-énumération : TOUJOURS la même redirection, que l'adresse corresponde ou non à un compte
// réel (requestPasswordReset elle-même ne fait rien en interne si l'adresse est inconnue, voir
// users.ts) — jamais de branche qui distinguerait les deux cas ici.
export async function requestReset(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim();
  const blocked = await guardAuthForm(formData, "reset", email);
  if (blocked) redirect(`/mot-de-passe-oublie?error=${blocked}`);
  if (email) await requestPasswordReset(email);
  redirect("/mot-de-passe-oublie?sent=1");
}
