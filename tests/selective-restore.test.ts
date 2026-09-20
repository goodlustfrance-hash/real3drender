import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyProjectRestore, assertInside, planProjectRestore } from "../src/lib/ops/selective-restore.ts";

const OWNER = "8487120b-6398-4932-b952-7b2127a46346";
const OTHER = "db7b3c58-4609-409a-9081-50557d7fb665";
const LOST = "0d3716d0-08c9-4f7f-b2d1-4e12fb8a3db1";
const KEPT = "04048a1e-9368-466e-a4dc-313ae5056aff";

async function put(root: string, relPath: string, content: string): Promise<void> {
  await mkdir(join(root, relPath, ".."), { recursive: true });
  await writeFile(join(root, relPath), content);
}

function project(id: string, userId: string, name: string, updatedAt: string): string {
  return JSON.stringify({ id, userId, name, updatedAt });
}

async function fixture(): Promise<{ backup: string; live: string }> {
  const root = await mkdtemp(join(tmpdir(), "restore-"));
  const backup = join(root, "backup", "data");
  const live = join(root, "live", "data");
  await put(backup, `projects/${LOST}.json`, project(LOST, OWNER, "Villa Deret", "2026-09-19T13:26:47.364Z"));
  await put(backup, `project-documents/${OWNER}/${LOST}/plan.dwg`, "DWG");
  await put(backup, `renders/${OWNER}/${LOST}/a.json`, "{}");
  await put(backup, `projects/${KEPT}.json`, project(KEPT, OWNER, "ALBA2", "2026-09-03T21:37:48.836Z"));
  await put(live, `projects/${KEPT}.json`, project(KEPT, OWNER, "ALBA2", "2026-09-20T01:10:01.628Z"));
  await put(live, `users/by-id/${OWNER}.json`, "{}");
  return { backup, live };
}

test("un projet absent revient avec ses documents, son propriétaire et ses dates", async () => {
  const { backup, live } = await fixture();
  const stamp = new Date("2026-09-19T13:26:47Z");
  await utimes(join(backup, `projects/${LOST}.json`), stamp, stamp);
  const options = { backupDataDir: backup, liveDataDir: live, projectIds: [LOST] };
  const plans = await planProjectRestore(options);
  assert.equal(plans[0].refused, null);
  assert.equal(plans[0].ownerId, OWNER);
  const [outcome] = await applyProjectRestore(options, plans);
  assert.equal(outcome.restored, true);
  assert.equal(outcome.copied.length, 3);
  // La fiche projet arrive en dernier : jamais de projet listé sans ses documents.
  assert.equal(outcome.copied.at(-1), `projects/${LOST}.json`);
  const restored = JSON.parse(await readFile(join(live, `projects/${LOST}.json`), "utf8"));
  assert.equal(restored.userId, OWNER);
  assert.equal(await readFile(join(live, `project-documents/${OWNER}/${LOST}/plan.dwg`), "utf8"), "DWG");
});

test("un projet encore présent n'est jamais écrasé, même si la sauvegarde diffère", async () => {
  const { backup, live } = await fixture();
  const options = { backupDataDir: backup, liveDataDir: live, projectIds: [KEPT] };
  const plans = await planProjectRestore(options);
  assert.equal(plans[0].refused, "PRESENT_IN_LIVE");
  const [outcome] = await applyProjectRestore(options, plans);
  assert.equal(outcome.restored, false);
  assert.equal(JSON.parse(await readFile(join(live, `projects/${KEPT}.json`), "utf8")).updatedAt, "2026-09-20T01:10:01.628Z");
});

test("un document déjà présent sur le disque vivant est gardé tel quel", async () => {
  const { backup, live } = await fixture();
  await put(live, `project-documents/${OWNER}/${LOST}/plan.dwg`, "PLUS RÉCENT");
  const options = { backupDataDir: backup, liveDataDir: live, projectIds: [LOST] };
  const [outcome] = await applyProjectRestore(options, await planProjectRestore(options));
  assert.deepEqual(outcome.kept, [`project-documents/${OWNER}/${LOST}/plan.dwg`]);
  assert.equal(await readFile(join(live, `project-documents/${OWNER}/${LOST}/plan.dwg`), "utf8"), "PLUS RÉCENT");
});

test("un fichier apparu entre le plan et la copie fait échouer la copie plutôt que l'écraser", async () => {
  const { backup, live } = await fixture();
  const options = { backupDataDir: backup, liveDataDir: live, projectIds: [LOST] };
  const plans = await planProjectRestore(options);
  await put(live, `renders/${OWNER}/${LOST}/a.json`, "{\"vivant\":true}");
  await assert.rejects(() => applyProjectRestore(options, plans));
  assert.equal(await readFile(join(live, `renders/${OWNER}/${LOST}/a.json`), "utf8"), "{\"vivant\":true}");
});

test("propriétaire disparu, id invalide, id incohérent ou absent de la sauvegarde : refus", async () => {
  const { backup, live } = await fixture();
  const orphan = "11111111-1111-4111-8111-111111111111";
  const liar = "22222222-2222-4222-8222-222222222222";
  await put(backup, `projects/${orphan}.json`, project(orphan, OTHER, "Orphelin", "2026-09-01T00:00:00.000Z"));
  await put(backup, `projects/${liar}.json`, project(LOST, OWNER, "Menteur", "2026-09-01T00:00:00.000Z"));
  const options = { backupDataDir: backup, liveDataDir: live, projectIds: [orphan, "../users", liar, "33333333-3333-4333-8333-333333333333"] };
  const plans = await planProjectRestore(options);
  assert.deepEqual(plans.map((plan) => plan.refused), ["OWNER_MISSING", "INVALID_ID", "ID_MISMATCH", "NOT_IN_BACKUP"]);
  assert.ok((await applyProjectRestore(options, plans)).every((outcome) => !outcome.restored && outcome.copied.length === 0));
});

test("assertInside refuse la racine, le parent et un voisin de même préfixe", () => {
  assert.throws(() => assertInside("/srv/data", "/srv/data"));
  assert.throws(() => assertInside("/srv/data", "/srv"));
  assert.throws(() => assertInside("/srv/data", "/srv/data/../other"));
  assert.throws(() => assertInside("/srv/data", "/srv/data-old/x"));
  assert.equal(assertInside("/srv/data", "/srv/data/projects/a.json"), "/srv/data/projects/a.json");
});
