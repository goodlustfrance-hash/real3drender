"use server";
import { redirect } from "next/navigation";
import { resetPassword } from "@/lib/auth/users.ts";

export async function submitReset(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!token) redirect("/reinitialiser-mot-de-passe?error=INVALID");

  const outcome = await resetPassword(token, password);
  if (!outcome.ok) redirect(`/reinitialiser-mot-de-passe?token=${encodeURIComponent(token)}&error=${outcome.reason}`);

  redirect("/connexion?reset=ok");
}
