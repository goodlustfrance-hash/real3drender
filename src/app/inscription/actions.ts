"use server";
import { redirect } from "next/navigation";
import { registerUser, sendEmailVerification, updateProfile } from "@/lib/auth/users.ts";
import { createSession } from "@/lib/auth/session.ts";
import { accountModeOrDefault, isAccountMode } from "@/lib/auth/account-mode.ts";

// Même principe que connexion/actions.ts (login) : une Server Action minimale, aucune dépendance
// client. `reason` propagé en query pour un message d'erreur lisible sur /inscription (voir page.tsx).
export async function register(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const passwordConfirm = String(formData.get("passwordConfirm") ?? "");
  if (!email || !password) redirect("/inscription?error=invalid");
  // La confirmation est vérifiée AVANT toute création : un compte créé avec un mot de passe mal
  // retapé serait inaccessible à son propriétaire dès la déconnexion suivante.
  if (password !== passwordConfirm) redirect("/inscription?error=MISMATCH");

  const outcome = await registerUser(email, password);
  if (!outcome.ok) redirect(`/inscription?error=${outcome.reason}`);

  // Le compte est créé mais reste NON vérifié tant que le lien reçu par email n'est pas confirmé.
  // Depuis le ticket « FINITION PRODUIT », cela ne bloque plus seulement les capacités IA : tout
  // l'espace connecté est fermé (voir verified-gate.ts, appliqué par le middleware). L'échec
  // d'envoi ne doit jamais empêcher la création du compte — l'écran de vérification propose alors
  // un renvoi.
  await sendEmailVerification(outcome.userId, outcome.email);

  // Mode d'utilisation (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR »). SÉCURITÉ : cette
  // valeur ne peut être QUE l'un des cinq modes connus — toute autre valeur envoyée dans le
  // formulaire (y compris "admin" ou "super_admin") retombe sur le mode par défaut. Elle est
  // écrite via updateProfile, qui n'a structurellement pas accès au champ `role` (voir
  // ProfileUpdate, user-store.ts) : aucune inscription publique ne peut donner un droit
  // d'administration.
  const raw = formData.get("accountMode");
  const accountMode = accountModeOrDefault(typeof raw === "string" && isAccountMode(raw) ? raw : undefined);
  await updateProfile(outcome.userId, { accountMode });

  // La session est créée (elle est nécessaire pour renvoyer le lien ou corriger l'adresse), mais
  // elle ne donne accès qu'à l'écran de vérification tant que l'email n'est pas confirmé : c'est le
  // middleware qui l'impose, pas cette redirection.
  await createSession({ userId: outcome.userId, email: outcome.email });
  redirect("/verification-requise");
}
