// Suppression de compte (passe « PATCH PRODUIT COURT », point 4). Ce test vérifie la LOGIQUE, pas
// l'interface : ce qui est réellement effacé, ce qui est seulement dépublié, dans quel ordre, et le
// refus du dernier super administrateur — la seule garde qui, si elle cédait, rendrait la
// plateforme définitivement inadministrable.
import assert from "node:assert/strict";
import test from "node:test";
import { deleteAccount, BOOTSTRAP_USER_ID, type AccountDeletionDeps } from "../src/lib/account/account-deletion.ts";

// Les comptes réels sont des UUID : deleteAccount() refuse tout autre identifiant (incident du 20/09/2026).
const U1 = "7654db03-0051-4580-be5f-f6cdcbfebc72";

function harness(overrides: Partial<AccountDeletionDeps> = {}) {
  const trace: string[] = [];
  const projects = [{ id: "p1" }, { id: "p2" }];
  const products = [{ id: "prod-prive", status: "draft" }, { id: "prod-public", status: "published" }, { id: "prod-cache", status: "hidden" }];
  const removed: string[] = [];
  const deps: AccountDeletionDeps = {
    dataDir: "/data",
    listProjects: async () => projects,
    deleteProject: async (id) => { trace.push(`projet:${id}`); },
    listProducts: async () => products,
    deleteProduct: async (id) => { trace.push(`produit-supprimé:${id}`); },
    unpublishProduct: async (id) => { trace.push(`produit-dépublié:${id}`); },
    clearApiKeys: () => { trace.push("clés"); },
    countSuperAdmins: async () => 3,
    isSuperAdmin: async () => false,
    deleteUser: async (id) => { trace.push(`utilisateur:${id}`); return { ok: true }; },
    removePath: async (path) => { removed.push(path); trace.push(`fichier:${path}`); },
    ...overrides,
  };
  return { deps, trace, removed };
}

test("supprime projets, clés, fichiers, puis la fiche utilisateur", async () => {
  const { deps, trace, removed } = harness();
  const outcome = await deleteAccount(U1, deps);
  assert.deepEqual(outcome, { ok: true, projects: 2, productsDeleted: 2, productsUnpublished: 1 });
  assert.ok(trace.includes("projet:p1") && trace.includes("projet:p2"));
  assert.ok(trace.includes("clés"));
  assert.deepEqual(removed, [`/data/renders/${U1}`, `/data/project-deliverables/${U1}`, `/data/professional-profiles/${U1}`, `/data/videos/${U1}`, `/data/video-jobs/${U1}`, `/data/quotas/${U1}.json`]);
});

test("la fiche utilisateur part EN DERNIER", async () => {
  // Si elle partait en premier, un échec en cours de route laisserait des fichiers que plus
  // personne ne peut rattacher à quelqu'un.
  const { deps, trace } = harness();
  await deleteAccount(U1, deps);
  assert.equal(trace.at(-1), `utilisateur:${U1}`);
});

test("un produit PUBLIÉ est dépublié, jamais supprimé", async () => {
  // Il peut vivre dans la scène d'un autre utilisateur : l'effacer casserait son projet.
  const { deps, trace } = harness();
  await deleteAccount(U1, deps);
  assert.ok(trace.includes("produit-dépublié:prod-public"));
  assert.ok(!trace.includes("produit-supprimé:prod-public"));
  assert.ok(trace.includes("produit-supprimé:prod-prive"));
  assert.ok(trace.includes("produit-supprimé:prod-cache"));
});

test("le DERNIER super administrateur ne peut pas supprimer son compte", async () => {
  const { deps, trace } = harness({ isSuperAdmin: async () => true, countSuperAdmins: async () => 1 });
  const outcome = await deleteAccount(U1, deps);
  assert.deepEqual(outcome, { ok: false, reason: "LAST_SUPER_ADMIN" });
  // Refus AVANT le moindre effacement : rien ne doit avoir été touché.
  assert.deepEqual(trace, []);
});

test("un super administrateur parmi plusieurs peut supprimer son compte", async () => {
  const { deps } = harness({ isSuperAdmin: async () => true, countSuperAdmins: async () => 2 });
  assert.equal((await deleteAccount(U1, deps)).ok, true);
});

test("le compte d'amorçage est refusé : il n'a aucun fichier à supprimer", async () => {
  const { deps, trace } = harness();
  assert.deepEqual(await deleteAccount(BOOTSTRAP_USER_ID, deps), { ok: false, reason: "NOT_SUPPORTED" });
  assert.deepEqual(trace, []);
});
