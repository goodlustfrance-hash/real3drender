"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { requireUser, createSession, destroySession } from "@/lib/auth/session.ts";
import { userStore } from "@/lib/auth/user-store.ts";
import { deleteAccount, BOOTSTRAP_USER_ID } from "@/lib/account/account-deletion.ts";
import { accountDeletionDeps } from "@/lib/account/account-deletion-deps.ts";
import { changePassword as changeStoredPassword, updateProfile as updateStoredProfile, changeEmail as changeStoredEmail } from "@/lib/auth/users.ts";
import { isProfessionalRole } from "@/lib/auth/professional-roles.ts";
import { isAccountMode } from "@/lib/auth/account-mode.ts";

const MAX_PROFILE_FIELD_LENGTH = 120;

// Change le mot de passe du compte connecté (voir /parametres, page.tsx). Le compte bootstrap
// (variable d'environnement) est explicitement refusé par changePassword() (users.ts) — jamais un
// mot de passe fictif "changé" pour un compte dont le mot de passe réel reste, en réalité,
// l'environnement du serveur.
export async function changePassword(formData: FormData): Promise<void> {
  const user = await requireUser();
  const oldPassword = String(formData.get("oldPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");

  const outcome = await changeStoredPassword(user.userId, oldPassword, newPassword);
  if (!outcome.ok) redirect(`/parametres?pwError=${outcome.reason}`);

  // Rafraîchit le cookie de la session courante après un changement de mot de passe. Une vraie
  // révocation des AUTRES sessions/appareils exigerait une liste de révocation côté serveur
  // vérifiée à chaque requête (middleware inclus) — infrastructure disproportionnée à ce stade
  // (voir CLAUDE.md : "pas d'infrastructure énorme si elle n'est pas nécessaire"), non ajoutée ici.
  await createSession(user);
  redirect("/parametres?pwSuccess=1");
}

// Nom affiché / société (facultative) : les seuls champs de profil réellement persistés (voir
// user-store.ts, StoredUser.displayName/company) — "langue"/"notifications" ne sont pas proposés
// ici tant qu'aucune infrastructure réelle ne les prend en charge (CLAUDE.md : "ne pas générer de
// fausses fonctionnalités").
export async function updateProfile(formData: FormData): Promise<void> {
  const user = await requireUser();
  const displayName = String(formData.get("displayName") ?? "").trim().slice(0, MAX_PROFILE_FIELD_LENGTH);
  const company = String(formData.get("company") ?? "").trim().slice(0, MAX_PROFILE_FIELD_LENGTH);

  const firstName = String(formData.get("firstName") ?? "").trim();
  const lastName = String(formData.get("lastName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (!firstName || !lastName || firstName.length > 120 || lastName.length > 120 || phone.length > 40 || (phone && !/^[+\d\s()./-]{5,40}$/.test(phone))) redirect("/parametres?profileError=IDENTITY_REQUIRED");
  const outcome = await updateStoredProfile(user.userId, { displayName, company, firstName, lastName, phone });
  if (!outcome.ok) redirect(`/parametres?profileError=${outcome.reason}`);
  redirect("/parametres?profileSuccess=1");
}

/** Mode d'utilisation (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR »). Purement déclaratif :
 *  il personnalise le tableau de bord et l'ordre des raccourcis, jamais un droit. Une valeur
 *  inconnue est REFUSÉE plutôt que corrigée en silence — c'est une action explicite de
 *  l'utilisateur, pas une donnée devinée. `role` n'est pas touché : ProfileUpdate ne le porte pas. */
export async function updateAccountMode(formData: FormData): Promise<void> {
  const user = await requireUser();
  const accountMode = String(formData.get("accountMode") ?? "");
  if (!isAccountMode(accountMode)) redirect("/parametres?profileError=NOT_FOUND");
  const outcome = await updateStoredProfile(user.userId, { accountMode });
  if (!outcome.ok) redirect(`/parametres?profileError=${outcome.reason}`);
  redirect("/parametres?profileSuccess=1");
}

// Type de compte + profil entreprise (étape "PASSE PRODUCT CREDIBILITY / PRO", point 9) : purement
// déclaratif, comme displayName/company — n'affecte jamais l'authentification ni les quotas.
// "Particulier" retire explicitement companyProfile (jamais conservé pour un compte qui n'en a
// plus l'usage).
export async function updateAccountType(formData: FormData): Promise<void> {
  const user = await requireUser();
  const accountType = String(formData.get("accountType") ?? "particulier");
  if (accountType !== "particulier" && accountType !== "architecte" && accountType !== "vendeur") redirect("/parametres?profileError=NOT_FOUND");
  const rawRole = String(formData.get("professionalRole") ?? "");
  const professionalRole = accountType !== "particulier" && isProfessionalRole(rawRole) ? rawRole : undefined;
  const companyProfile = accountType === "particulier" ? undefined : {
    name: String(formData.get("companyName") ?? "").trim().slice(0, MAX_PROFILE_FIELD_LENGTH) || undefined,
    website: String(formData.get("companyWebsite") ?? "").trim().slice(0, 200) || undefined,
    description: String(formData.get("companyDescription") ?? "").trim().slice(0, 400) || undefined,
    phone: String(formData.get("companyPhone") ?? "").trim().slice(0, 40) || undefined,
  };
  const outcome = await updateStoredProfile(user.userId, { accountType, professionalRole, companyProfile });
  if (!outcome.ok) redirect(`/parametres?profileError=${outcome.reason}`);
  redirect("/parametres?profileSuccess=1");
}

// Changement d'email : ré-authentification par le mot de passe ACTUEL (voir users.ts#changeEmail),
// le compte redevient non vérifié et un nouveau lien part vers la NOUVELLE adresse. La session est
// rafraîchie avec le nouvel email pour que l'interface reflète immédiatement le changement, sans
// obliger à se reconnecter.
export async function changeEmail(formData: FormData): Promise<void> {
  const user = await requireUser();
  const newEmail = String(formData.get("newEmail") ?? "").trim();
  const currentPassword = String(formData.get("currentPassword") ?? "");
  if (!newEmail || !currentPassword) redirect("/parametres?emailError=INVALID_EMAIL");

  const outcome = await changeStoredEmail(user.userId, newEmail, currentPassword);
  if (!outcome.ok) redirect(`/parametres?emailError=${outcome.reason}`);

  await createSession({ userId: outcome.userId, email: outcome.email });
  redirect("/parametres?emailSuccess=1");
}

// Suppression de compte (passe « PATCH PRODUIT COURT », point 4). Trois barrières AVANT le moindre
// effacement, toutes vérifiées ICI, côté serveur :
//   1. être authentifié (requireUser) ;
//   2. avoir tapé exactement SUPPRIMER ;
//   3. avoir redonné son mot de passe — sauf pour un compte sans mot de passe vérifiable ici
//      (compte d'amorçage), que deleteAccount refuse de toute façon.
// La garde du DERNIER super_admin vit dans deleteAccount(), pas dans l'interface : masquer un
// bouton n'a jamais protégé quoi que ce soit.
export async function deleteMyAccount(formData: FormData): Promise<void> {
  const user = await requireUser();
  if (String(formData.get("confirmation") ?? "").trim() !== "SUPPRIMER") redirect("/parametres?tab=compte&deleteError=CONFIRMATION");

  const password = String(formData.get("password") ?? "");
  if (user.userId === BOOTSTRAP_USER_ID) redirect("/parametres?tab=compte&deleteError=NOT_SUPPORTED");
  if (!password) redirect("/parametres?tab=compte&deleteError=INVALID_PASSWORD");
  if (!(await userStore.verify(user.email, password))) redirect("/parametres?tab=compte&deleteError=INVALID_PASSWORD");

  // Origine de la requête, pour le journal des suppressions (voir project-trash.ts).
  const requestHeaders = await headers();
  const origin = { ip: requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip"), userAgent: requestHeaders.get("user-agent")?.slice(0, 300) ?? null };
  const outcome = await deleteAccount(user.userId, accountDeletionDeps(origin));
  if (!outcome.ok) redirect(`/parametres?tab=compte&deleteError=${outcome.reason}`);

  // Déconnexion IMMÉDIATE : le cookie de session porte encore un userId qui n'existe plus.
  await destroySession();
  redirect("/?compte=supprime");
}
