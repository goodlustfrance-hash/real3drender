// Suppression de compte (passe « PATCH PRODUIT COURT », point 4).
//
// Logique PURE de plateforme, isolée de next/headers et des Server Actions pour rester testable en
// Node nu — même découpage que les handlers d'API (voir common-catalog-handler.ts). La Server
// Action de /parametres ne fait que : vérifier l'identité, vérifier la confirmation tapée, appeler
// deleteAccount(), puis détruire la session.
//
// Deux règles gouvernent l'ordre des opérations :
//
//  1. La FICHE UTILISATEUR part EN DERNIER. Si un effacement intermédiaire échoue, le compte est
//     encore identifiable et l'opération peut être rejouée ; l'inverse laisserait des fichiers
//     orphelins que plus personne ne peut rattacher à quelqu'un.
//  2. Les produits PUBLIÉS ne sont pas détruits mais DÉPUBLIÉS. Un produit publié peut être
//     référencé par la scène d'un autre utilisateur : le supprimer casserait son projet. Le retirer
//     de la vitrine suffit à ce que le vendeur disparaisse du produit vivant.
import { rm } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

export interface AccountDeletionDeps {
  dataDir: string;
  listProjects: (userId: string) => Promise<Array<{ id: string; userId?: string }>>;
  deleteProject: (id: string, userId: string) => Promise<void>;
  listProducts: (ownerId: string) => Promise<Array<{ id: string; status: string }>>;
  deleteProduct: (id: string, userId: string) => Promise<unknown>;
  unpublishProduct: (id: string, userId: string) => Promise<unknown>;
  clearApiKeys: (userId: string) => void;
  countSuperAdmins: () => Promise<number>;
  isSuperAdmin: (userId: string) => Promise<boolean>;
  deleteUser: (userId: string) => Promise<{ ok: boolean }>;
  removePath?: (path: string) => Promise<void>;
}

export type AccountDeletionOutcome =
  | { ok: true; projects: number; productsDeleted: number; productsUnpublished: number }
  | { ok: false; reason: "LAST_SUPER_ADMIN" | "NOT_SUPPORTED" };

/** Le compte d'amorçage vit dans une variable d'environnement, pas dans un fichier : il n'y a
 *  littéralement rien à supprimer, et prétendre le contraire serait un mensonge d'interface. */
export const BOOTSTRAP_USER_ID = "bootstrap-user";

const ACCOUNT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un chemin de compte est `<data>/<zone>/<userId>` ou `<data>/<zone>/<userId>.json`, rien d'autre.
 *  Un identifiant vide ferait de `join(data, "renders", "")` le dossier des rendus de TOUS les
 *  comptes : on refuse plutôt que d'effacer un dossier parent. */
export function assertAccountPath(dataDir: string, userId: string, path: string): string {
  const base = resolve(dataDir);
  const target = resolve(path);
  const rel = target.startsWith(base + sep) ? target.slice(base.length + 1).split(sep) : [];
  if (!ACCOUNT_UUID.test(userId) || rel.length !== 2 || (rel[1] !== userId && rel[1] !== `${userId}.json`)) {
    throw new Error(`Suppression de compte : chemin hors périmètre (${path}).`);
  }
  return target;
}

export async function deleteAccount(userId: string, deps: AccountDeletionDeps): Promise<AccountDeletionOutcome> {
  if (userId === BOOTSTRAP_USER_ID) return { ok: false, reason: "NOT_SUPPORTED" };
  // Identifiant vide, relatif ou fabriqué : aucun effacement, quel que soit l'appelant.
  if (!ACCOUNT_UUID.test(userId)) return { ok: false, reason: "NOT_SUPPORTED" };

  // Garde du DERNIER super_admin : vérifiée ici, côté serveur, avant le moindre effacement — pas
  // seulement en masquant le bouton. Un produit dont plus personne n'est administrateur ne peut
  // plus être administré, et aucun chemin de secours n'existe dans l'interface.
  if (await deps.isSuperAdmin(userId) && (await deps.countSuperAdmins()) <= 1) {
    return { ok: false, reason: "LAST_SUPER_ADMIN" };
  }

  const remove = deps.removePath ?? ((path: string) => rm(path, { recursive: true, force: true }));

  // 1. Projets privés — et, avec eux, leurs plans, éditions de scène et fichiers importés.
  const projects = await deps.listProjects(userId);
  // La liste vient du store, filtrée par propriétaire ; on revérifie quand même chaque fiche avant
  // de la supprimer : un seul projet d'un autre compte dans la liste arrête tout, rien n'est effacé.
  const foreign = projects.find((project) => project.userId !== undefined && project.userId !== userId);
  if (foreign) throw new Error(`Suppression de compte : le projet ${foreign.id} n'appartient pas à ce compte.`);
  for (const project of projects) await deps.deleteProject(project.id, userId);

  // 2. Produits : les publiés sont dépubliés, les autres supprimés.
  let productsDeleted = 0;
  let productsUnpublished = 0;
  for (const product of await deps.listProducts(userId)) {
    if (product.status === "published") { await deps.unpublishProduct(product.id, userId); productsUnpublished += 1; }
    else { await deps.deleteProduct(product.id, userId); productsDeleted += 1; }
  }

  // 3. Clés API personnelles (toutes capacités confondues).
  deps.clearApiKeys(userId);

  // 4. Fichiers utilisateur restants : rendus, vidéos, travaux vidéo, compteurs de quota.
  for (const path of [
    join(deps.dataDir, "renders", userId),
    join(deps.dataDir, "project-deliverables", userId),
    join(deps.dataDir, "professional-profiles", userId),
    join(deps.dataDir, "videos", userId),
    join(deps.dataDir, "video-jobs", userId),
    join(deps.dataDir, "quotas", `${userId}.json`),
  ]) await remove(assertAccountPath(deps.dataDir, userId, path));

  // 5. La fiche utilisateur et son index e-mail, en dernier (voir règle 1 ci-dessus).
  await deps.deleteUser(userId);

  return { ok: true, projects: projects.length, productsDeleted, productsUnpublished };
}
