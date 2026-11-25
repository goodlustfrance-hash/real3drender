import { rm } from 'node:fs/promises';
// Câblage RÉEL de deleteAccount() sur les stores de production. Séparé de la logique (voir
// account-deletion.ts) pour que celle-ci reste testable sans toucher au disque de développement :
// les tests injectent leurs propres implémentations, ce module n'en fournit qu'une, la vraie.
import { basename, join } from "node:path";
import { projectStore } from "@/lib/projects/project-store";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { userStore } from "@/lib/auth/user-store";
import { clearPersonalProviderConfig, PROVIDER_CAPABILITIES } from "@/lib/ai-guard/provider-config-store";
import { projectTrash } from "@/lib/projects/project-trash";
import type { AccountDeletionDeps } from "./account-deletion";

export function accountDeletionDeps(origin: { ip?: string | null; userAgent?: string | null } = {}): AccountDeletionDeps {
  const dataDir = process.env.APP_DATA_DIR || join(process.cwd(), "data");
  return {
    dataDir,
    listProjects: (userId) => projectStore.list(userId),
    // Corbeille, pas destruction (voir project-trash.ts) : le projet, ses documents, rendus et
    // vidéos sont déplacés ensemble et inscrits au journal des suppressions.
    deleteProject: async (id, userId) => {
      const receipt = await projectTrash.moveProject({ projectId: id, ownerId: userId, actorId: userId, origin: { via: "account-delete", ...origin } });
      if (!receipt) throw new Error(`Suppression de compte : projet ${id} introuvable ou d'un autre compte.`);
    },
    // deleteAccount() a déjà vérifié que `path` est `<data>/<zone>/<userId>[.json]` pour CE compte ;
    // la corbeille le revérifie avec l'identifiant porté par le chemin.
    removePath: async (path) => {
      const accountId = basename(path).replace(/\.json$/, "");
      await projectTrash.moveAccountLeftovers({ userId: accountId, actorId: accountId, paths: [path], dataDir, origin: { via: "account-delete", ...origin } });
    },
    listProducts: (ownerId) => catalogProductStore.listByOwner(ownerId),
    deleteProduct: (id, userId) => catalogProductStore.delete(id, { userId, isAdmin: true }),
    // « Dépublier » et non « supprimer » : un produit publié peut vivre dans la scène d'un autre
    // utilisateur. Le passer en `hidden` le retire de la vitrine sans casser ces projets.
    unpublishProduct: (id, userId) => catalogProductStore.update(id, { userId, isAdmin: true }, { status: "hidden" }),
    clearApiKeys: (userId) => { for (const capability of PROVIDER_CAPABILITIES) clearPersonalProviderConfig(userId, capability); },
    countSuperAdmins: () => userStore.countSuperAdmins(),
    isSuperAdmin: (userId) => userStore.isAdmin(userId),
    deleteUser: async (userId) => { await rm(join(dataDir, 'ai-access', `${userId}.json`), { force: true }); return userStore.deleteUser(userId); },
  };
}
