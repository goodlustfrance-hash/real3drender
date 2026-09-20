import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectTrash, scopedPath, TrashScopeError, type ProjectTrashRoots } from "../src/lib/projects/project-trash.ts";
import { createDeleteProjectHandler } from "../src/lib/projects/project-mutations-handler.ts";
import { assertAccountPath, deleteAccount, type AccountDeletionDeps } from "../src/lib/account/account-deletion.ts";
import { applyProjectRestore, planProjectRestore } from "../src/lib/ops/selective-restore.ts";

const ALICE = "8487120b-6398-4932-b952-7b2127a46346";
const BOB = "db7b3c58-4609-409a-9081-50557d7fb665";
const A1 = "0d3716d0-08c9-4f7f-b2d1-4e12fb8a3db1";
const A2 = "08188d06-181d-43eb-b869-e4e43f474f0b";
const B1 = "56ed2218-504d-47fe-9d26-0bdb3fec96bd";

async function put(root: string, relPath: string, content: string): Promise<void> {
  await mkdir(join(root, relPath, ".."), { recursive: true });
  await writeFile(join(root, relPath), content);
}
async function exists(path: string): Promise<boolean> { try { await stat(path); return true; } catch { return false; } }

async function world(): Promise<{ data: string; roots: ProjectTrashRoots }> {
  const data = join(await mkdtemp(join(tmpdir(), "trash-")), "data");
  for (const [id, owner, name] of [[A1, ALICE, "Villa Deret"], [A2, ALICE, "Nighty Nine"], [B1, BOB, "Ryad"]]) {
    await put(data, `projects/${id}.json`, JSON.stringify({ id, userId: owner, name }));
    await put(data, `project-documents/${owner}/${id}/plan.dwg`, `plan de ${name}`);
    await put(data, `renders/${owner}/${id}/r.json`, "{}");
  }
  await put(data, `users/by-id/${ALICE}.json`, "{}");
  await put(data, `quotas/${ALICE}.json`, "{}");
  const roots: ProjectTrashRoots = {
    projects: join(data, "projects"),
    areas: { "project-documents": join(data, "project-documents"), renders: join(data, "renders"), videos: join(data, "videos"), "video-jobs": join(data, "video-jobs"), "project-assets": join(data, "project-assets") },
    trash: join(data, ".trash"),
    journal: join(data, "deletion-journal.jsonl"),
  };
  return { data, roots };
}
const origin = { via: "project-delete" as const, ip: "203.0.113.7", userAgent: "test" };

test("supprimer le projet A ne touche ni au projet B du même compte ni à celui d'un autre compte", async () => {
  const { data, roots } = await world();
  const receipt = await createProjectTrash(roots).moveProject({ projectId: A1, ownerId: ALICE, actorId: ALICE, origin });
  assert.ok(receipt);
  assert.equal(await exists(join(data, `projects/${A1}.json`)), false);
  for (const kept of [`projects/${A2}.json`, `project-documents/${ALICE}/${A2}/plan.dwg`, `projects/${B1}.json`, `project-documents/${BOB}/${B1}/plan.dwg`, `renders/${BOB}/${B1}/r.json`]) {
    assert.equal(await exists(join(data, kept)), true, kept);
  }
});

test("rien n'est détruit : la corbeille contient tout, le journal dit qui, quoi, d'où, quand", async () => {
  const { data, roots } = await world();
  const receipt = await createProjectTrash(roots, () => new Date("2026-09-20T01:07:57.000Z")).moveProject({ projectId: A1, ownerId: ALICE, actorId: ALICE, origin });
  assert.ok(receipt);
  const entry = join(data, ".trash", receipt.entry);
  assert.equal(await readFile(join(entry, `project-documents/${ALICE}/${A1}/plan.dwg`), "utf8"), "plan de Villa Deret");
  assert.equal(JSON.parse(await readFile(join(entry, `projects/${A1}.json`), "utf8")).userId, ALICE);
  const line = JSON.parse((await readFile(roots.journal, "utf8")).trim());
  assert.deepEqual([line.type, line.actorId, line.ownerId, line.projectId, line.ip, line.at, line.via], ["project-trashed", ALICE, ALICE, A1, "203.0.113.7", "2026-09-20T01:07:57.000Z", "project-delete"]);
  assert.ok(line.paths.includes(`projects/${A1}.json`) && line.paths.includes(`renders/${ALICE}/${A1}`));
});

test("une entrée de corbeille se restaure telle quelle avec la restauration sélective", async () => {
  const { data, roots } = await world();
  const receipt = await createProjectTrash(roots).moveProject({ projectId: A1, ownerId: ALICE, actorId: ALICE, origin });
  assert.ok(receipt);
  const options = { backupDataDir: join(data, ".trash", receipt.entry), liveDataDir: data, projectIds: [A1] };
  const [outcome] = await applyProjectRestore(options, await planProjectRestore(options));
  assert.equal(outcome.restored, true);
  assert.equal(await readFile(join(data, `project-documents/${ALICE}/${A1}/plan.dwg`), "utf8"), "plan de Villa Deret");
});

test("mauvais propriétaire, acteur différent, fiche incohérente, id non UUID : refus, rien ne bouge", async () => {
  const { data, roots } = await world();
  const trash = createProjectTrash(roots);
  assert.equal(await trash.moveProject({ projectId: B1, ownerId: ALICE, actorId: ALICE, origin }), null);
  assert.equal(await trash.moveProject({ projectId: B1, ownerId: BOB, actorId: ALICE, origin }), null);
  assert.equal(await trash.moveProject({ projectId: "../users", ownerId: ALICE, actorId: ALICE, origin }), null);
  assert.equal(await trash.moveProject({ projectId: A1, ownerId: "", actorId: "", origin }), null);
  await put(data, `projects/${A2}.json`, JSON.stringify({ id: A1, userId: ALICE, name: "fiche menteuse" }));
  assert.equal(await trash.moveProject({ projectId: A2, ownerId: ALICE, actorId: ALICE, origin }), null);
  assert.equal(await exists(join(data, ".trash")), false);
  assert.equal(await exists(join(data, `projects/${B1}.json`)), true);
});

test("dry-run : liste exacte de ce qui partirait, sans rien déplacer", async () => {
  const { data, roots } = await world();
  const receipt = await createProjectTrash(roots).moveProject({ projectId: A1, ownerId: ALICE, actorId: ALICE, origin, dryRun: true });
  assert.deepEqual(receipt?.paths, [`project-documents/${ALICE}/${A1}`, `renders/${ALICE}/${A1}`, `projects/${A1}.json`]);
  assert.equal(await exists(join(data, `projects/${A1}.json`)), true);
  assert.equal(await exists(join(data, ".trash")), false);
});

test("scopedPath refuse chemin vide, racine, parent, séparateur et voisin de même préfixe", () => {
  for (const segments of [[""], ["."], [".."], ["a/b"], ["a\\b"], ["..", "data"]]) assert.throws(() => scopedPath("/srv/data", ...segments), TrashScopeError);
  assert.throws(() => scopedPath("", "x"), TrashScopeError);
  assert.equal(scopedPath("/srv/data", "renders", "u1"), "/srv/data/renders/u1");
});

test("route DELETE : le projet d'un autre compte répond 404 et reste sur le disque", async () => {
  const { data, roots } = await world();
  const never = { deleteIfOwned: async () => { throw new Error("chemin destructif interdit quand la corbeille est câblée"); } };
  const noop = { deleteForProject: async () => { throw new Error("idem"); } };
  const handler = createDeleteProjectHandler({ requireUser: async () => ({ userId: ALICE, email: "a@example.test" }) as never, store: never, renders: noop, videos: noop, trash: createProjectTrash(roots) });
  const request = new Request("https://real3drender.com/api/projects/x", { method: "DELETE", headers: { "x-forwarded-for": "198.51.100.9, 10.0.0.1", "user-agent": "Mobile Safari" } });
  assert.equal((await handler(request, { params: Promise.resolve({ id: B1 }) })).status, 404);
  assert.equal(await exists(join(data, `projects/${B1}.json`)), true);
  assert.equal((await handler(request, { params: Promise.resolve({ id: A1 }) })).status, 200);
  assert.equal(await exists(join(data, `projects/${A2}.json`)), true);
  const line = JSON.parse((await readFile(roots.journal, "utf8")).trim());
  assert.deepEqual([line.projectId, line.ip, line.userAgent], [A1, "198.51.100.9", "Mobile Safari"]);
});

function accountDeps(data: string, roots: ProjectTrashRoots, overrides: Partial<AccountDeletionDeps> = {}): AccountDeletionDeps {
  const trash = createProjectTrash(roots);
  return {
    dataDir: data,
    listProjects: async (userId) => (await Promise.all((await readdir(join(data, "projects"))).map(async (file) => JSON.parse(await readFile(join(data, "projects", file), "utf8"))))).filter((project) => project.userId === userId),
    deleteProject: async (id, userId) => { if (!await trash.moveProject({ projectId: id, ownerId: userId, actorId: userId, origin: { via: "account-delete" } })) throw new Error("refus"); },
    listProducts: async () => [], deleteProduct: async () => null, unpublishProduct: async () => null, clearApiKeys: () => {},
    countSuperAdmins: async () => 2, isSuperAdmin: async () => false, deleteUser: async () => ({ ok: true }),
    removePath: async (path) => { await trash.moveAccountLeftovers({ userId: ALICE, actorId: ALICE, paths: [path], dataDir: data, origin: { via: "account-delete" } }); },
    ...overrides,
  };
}

test("supprimer un compte n'emporte jamais le projet d'un autre compte", async () => {
  const { data, roots } = await world();
  const outcome = await deleteAccount(ALICE, accountDeps(data, roots));
  assert.deepEqual(outcome, { ok: true, projects: 2, productsDeleted: 0, productsUnpublished: 0 });
  for (const kept of [`projects/${B1}.json`, `project-documents/${BOB}/${B1}/plan.dwg`, `renders/${BOB}/${B1}/r.json`]) assert.equal(await exists(join(data, kept)), true, kept);
  assert.equal(await exists(join(data, `quotas/${ALICE}.json`)), false);
  assert.equal((await readdir(join(data, ".trash"))).length >= 3, true);
});

test("une liste de projets polluée par un autre compte arrête la suppression avant tout effacement", async () => {
  const { data, roots } = await world();
  const deps = accountDeps(data, roots, { listProjects: async () => [{ id: A1, userId: ALICE }, { id: B1, userId: BOB }] });
  await assert.rejects(() => deleteAccount(ALICE, deps));
  assert.equal(await exists(join(data, `projects/${A1}.json`)), true);
  assert.equal(await exists(join(data, `projects/${B1}.json`)), true);
});

test("identifiant de compte vide ou fabriqué : aucun effacement, aucun dossier parent atteint", async () => {
  const { data, roots } = await world();
  let removed = 0;
  for (const userId of ["", ".", "..", "../projects", "renders"]) {
    const outcome = await deleteAccount(userId, accountDeps(data, roots, { removePath: async () => { removed += 1; } }));
    assert.deepEqual(outcome, { ok: false, reason: "NOT_SUPPORTED" });
  }
  assert.equal(removed, 0);
  assert.throws(() => assertAccountPath(data, ALICE, join(data, "renders")));
  assert.throws(() => assertAccountPath(data, ALICE, data));
  assert.throws(() => assertAccountPath(data, ALICE, join(data, "renders", BOB)));
  assert.throws(() => assertAccountPath(data, ALICE, join(data, "renders", ALICE, "..", "..")));
  assert.equal(assertAccountPath(data, ALICE, join(data, "quotas", `${ALICE}.json`)), join(data, "quotas", `${ALICE}.json`));
  await assert.rejects(() => createProjectTrash(roots).moveAccountLeftovers({ userId: ALICE, actorId: ALICE, paths: [join(data, "renders")], dataDir: data, origin: { via: "account-delete" } }), TrashScopeError);
  assert.equal(await exists(join(data, `renders/${BOB}/${B1}/r.json`)), true);
});
