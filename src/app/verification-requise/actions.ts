"use server";
import { redirect } from "next/navigation";
import { requireUser, destroySession } from "@/lib/auth/session.ts";
import { changeEmail as changeStoredEmail, isEmailVerified, sendEmailVerification } from "@/lib/auth/users.ts";
import { authRateLimit } from "@/lib/ai-guard/rate-limiter.ts";

const ROUTE = "/verification-requise";

// Renvoi du lien de vérification (ticket « FINITION PRODUIT — EMAIL OBLIGATOIREMENT VÉRIFIÉ »).
// C'est l'une des trois seules actions autorisées à un compte non vérifié, avec la correction de
// l'adresse et la déconnexion. Limitée à 3 envois par heure et par compte : un bouton « Renvoyer »
// est, littéralement, un bouton qui fait partir un email — sans frein, il devient un moyen
// d'inonder une boîte mail. La limite est un frein anti-abus en mémoire du process (voir
// rate-limiter.ts), pas une comptabilité.
export async function resendVerification(): Promise<void> {
  const user = await requireUser();
  // Déjà vérifié : rien à renvoyer, et surtout aucun nouvel email envoyé « pour rien ».
  if (await isEmailVerified(user)) redirect("/dashboard");
  const decision = authRateLimit({ userId: user.userId, key: "verify-email-resend", limit: 3, window: 60 * 60 * 1000 });
  if (!decision.allowed) redirect(`${ROUTE}?statut=trop-souvent`);
  decision.release();
  // sendEmailVerification n'échoue jamais bruyamment (voir users.ts) : l'écran affiche donc « email
  // renvoyé » sans jamais prétendre connaître le sort réel du message chez le destinataire.
  await sendEmailVerification(user.userId, user.email);
  redirect(`${ROUTE}?statut=renvoye`);
}

// Correction de l'adresse : même mécanisme que dans les paramètres (ré-authentification par le mot
// de passe ACTUEL, voir users.ts#changeEmail), disponible ici parce qu'une adresse mal saisie à
// l'inscription rendrait le compte définitivement inaccessible — l'utilisateur n'a plus accès à
// /parametres tant qu'il n'est pas vérifié. Le compte reste non vérifié et un nouveau lien part
// vers la NOUVELLE adresse.
export async function correctEmail(formData: FormData): Promise<void> {
  const user = await requireUser();
  const newEmail = String(formData.get("email") ?? "").trim();
  const currentPassword = String(formData.get("password") ?? "");
  const outcome = await changeStoredEmail(user.userId, newEmail, currentPassword);
  if (!outcome.ok) redirect(`${ROUTE}?erreur=${outcome.reason}`);
  redirect(`${ROUTE}?statut=adresse-corrigee`);
}

export async function logout(): Promise<void> {
  await destroySession();
  redirect("/");
}
