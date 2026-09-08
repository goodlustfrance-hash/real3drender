import type { UserStore } from "./user-store.ts";

// --- Compte d'amorçage (.env) — RÈGLE EXPLICITE ------------------------------------------------
//
// FAILLE CORRIGÉE (ticket « URGENT SECURITY PATCH — AUTH / ROLE LEAK ») : `AUTH_USER_EMAIL` /
// `AUTH_USER_PASSWORD_HASH` définissaient un compte authentifiable AVANT toute lecture de la base
// utilisateurs, et l'identifiant réservé qu'il renvoyait (`bootstrap-user`) était traité comme
// super_admin SANS AUCUN rôle persisté. Conséquence réelle en production : l'adresse configurée
// restait connectable et pleinement super_admin même absente de la base — aucune action
// d'administration ne pouvait la retirer, puisqu'elle n'y a jamais existé.
//
// Le compte d'amorçage ne sert qu'à UNE chose : créer le tout premier super_admin sur un
// déploiement neuf. Dès qu'un super_admin RÉEL existe dans la base, il n'a plus aucune raison
// d'être et devient inutilisable — c'est la règle codée ici, et c'est la seule.

export const BOOTSTRAP_USER_ID = "bootstrap-user";

export interface BootstrapEnv { AUTH_USER_EMAIL?: string; AUTH_USER_PASSWORD_HASH?: string; [key: string]: string | undefined }

/** Le compte d'amorçage tel que le configure l'environnement, ou `null` s'il n'est pas configuré.
 *  Volontairement explicite : aucune autre partie du code ne relit ces deux variables. */
export function configuredBootstrapAccount(env: BootstrapEnv): { email: string; passwordHash: string } | null {
  const email = env.AUTH_USER_EMAIL?.trim().toLowerCase();
  const passwordHash = env.AUTH_USER_PASSWORD_HASH?.trim();
  return email && passwordHash ? { email, passwordHash } : null;
}

/** Le compte d'amorçage est-il ENCORE utilisable ? Uniquement en mode amorçage : configuré, et
 *  aucun super_admin réel dans la base. Deux refus supplémentaires, tous deux essentiels :
 *
 *  - si l'adresse configurée correspond à un compte RÉEL de la base, c'est ce compte qui décide,
 *    jamais l'environnement : l'amorçage ne doit jamais pouvoir doubler, écraser ni ressusciter un
 *    compte administré ;
 *  - dès qu'un super_admin réel existe, l'amorçage est définitivement clos.
 *
 *  Cette fonction ne renvoie JAMAIS de rôle : elle répond seulement « ce compte d'amorçage est-il
 *  encore actif ». Le rôle vient toujours du compte réellement authentifié. */
export async function isBootstrapUsable(env: BootstrapEnv, users: Pick<UserStore, "findByEmail" | "countSuperAdmins">): Promise<boolean> {
  const configured = configuredBootstrapAccount(env);
  if (!configured) return false;
  if (await users.findByEmail(configured.email)) return false;
  return (await users.countSuperAdmins()) === 0;
}
