import test from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { AuthError } from "../src/lib/auth/errors.ts";
import { projectIdeaPresets, validIdeaInput } from "../src/lib/projects/project-ideas.ts";
import { newPhotoDesignBrief, isPhotoDesignBrief } from "../src/lib/photo-redesign/photo-design-brief.ts";
import { createProjectIdeaStore, IdeaLimitError } from "../src/lib/projects/project-idea-store.ts";
import { createProjectIdeaHandler } from "../src/lib/projects/project-idea-handler.ts";
import { createProjectAssetDuplicator } from "../src/lib/projects/duplicate-project-assets.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { createLocalMediaStorage } from "../src/lib/media/media-storage.ts";
import { createProjectDocumentFileStore } from "../src/lib/projects/project-document-store.ts";
import { createProjectTrash, type ProjectTrashRoots } from "../src/lib/projects/project-trash.ts";
import { applyProjectRestore, planProjectRestore } from "../src/lib/ops/selective-restore.ts";

async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), "project-ideas-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ideas = createProjectIdeaStore(join(root, "project-prompts"));
  const scope = { userId: randomUUID(), projectId: randomUUID() };
  return { root, ideas, scope };
}
const input = { text: "Une lumière douce", context: "photo" as const, presetId: "light" };

test("both audiences have usable local presets in French and English for each context", async () => {
  for (const context of ["photo", "render"] as const) {
    const presets = projectIdeaPresets(context);
    for (const audience of ["home", "seller"]) assert.ok(presets.some(p => p.audience === audience));
    for (const preset of presets) {
      await access(join(process.cwd(), "public", preset.image));
      for (const text of [preset.text, preset.textEn]) assert.ok(validIdeaInput({ text, context, presetId: preset.id }));
      if (preset.workflow) {
        const brief = newPhotoDesignBrief(preset.workflow);
        assert.ok(isPhotoDesignBrief({ ...brief, style: preset.style ?? brief.style, palette: preset.palette ?? brief.palette, lighting: preset.lighting ?? brief.lighting }), preset.id);
      }
    }
  }
  for (const value of [null, {}, { ...input, text: " " }, { ...input, text: "x".repeat(601) }, { ...input, context: "render" }, { ...input, presetId: "unknown" }]) assert.equal(validIdeaInput(value), false);
});

test("ideas persist independently by owner and project, with concurrent additions and no duplicate", async t => {
  const { root, ideas, scope } = await setup(t);
  await Promise.all(Array.from({ length: 10 }, (_, i) => ideas.add(scope, { ...input, text: `Idée ${i}` })));
  await Promise.all([ideas.add(scope, input), ideas.add(scope, input)]);
  const saved = await createProjectIdeaStore(join(root, "project-prompts")).list(scope);
  assert.equal(saved.length, 11);
  assert.equal(new Set(saved.map(i => i.id)).size, 11);
  assert.deepEqual(await ideas.list({ ...scope, userId: randomUUID() }), []);
  assert.deepEqual(await ideas.list({ ...scope, projectId: randomUUID() }), []);
  await ideas.remove(scope, saved[0].id);
  assert.equal((await ideas.list(scope)).length, 10);
  await assert.rejects(ideas.list({ ...scope, projectId: "../outside" }), /INVALID_ID/);
});

test("the 20-idea limit and unreadable storage never overwrite existing ideas", async t => {
  const { root, ideas, scope } = await setup(t);
  for (let i = 0; i < 20; i++) await ideas.add(scope, { ...input, text: `Idée ${i}` });
  await assert.rejects(ideas.add(scope, input), IdeaLimitError);
  assert.equal((await ideas.list(scope)).length, 20);
  const file = join(root, "project-prompts", scope.userId, scope.projectId, "ideas.json");
  await writeFile(file, "broken");
  await assert.rejects(ideas.add(scope, input));
  assert.equal(await readFile(file, "utf8"), "broken");
});

test("API checks authentication and ownership before reading or changing private ideas", async t => {
  const { ideas, scope } = await setup(t);
  let userId: string = scope.userId;
  let signedIn = true;
  const handler = createProjectIdeaHandler({ ideas, requireUser: async () => { if (!signedIn) throw new AuthError(); return { userId, email: "test@example.test" }; }, projects: { getForUser: async (id, owner) => id === scope.projectId && owner === scope.userId ? {} : null } });
  const call = (method: string, body?: unknown) => handler(new Request("http://localhost/ideas", { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }), { params: Promise.resolve({ id: scope.projectId }) });
  const added = await call("POST", { ...input, userId: "another-owner" });
  assert.equal(added.status, 200);
  assert.equal(added.headers.get("cache-control"), "private, no-store");
  const saved = (await added.json()).ideas;
  assert.equal(saved.length, 1);
  userId = "another-owner";
  for (const method of ["GET", "POST", "DELETE"]) assert.equal((await call(method, method === "GET" ? undefined : { ...input, id: saved[0].id })).status, 404);
  signedIn = false;
  assert.equal((await call("GET")).status, 401);
  signedIn = true; userId = scope.userId;
  assert.equal((await call("POST", { ...input, text: "" })).status, 400);
  assert.equal((await call("POST", { ...input, text: "x".repeat(5000) })).status, 413);
  assert.equal((await call("DELETE", { id: saved[0].id })).status, 200);
  assert.deepEqual((await (await call("GET")).json()).ideas, []);
});

test("project duplication copies ideas independently and cleanup removes an aborted copy", async t => {
  const { root, ideas, scope } = await setup(t);
  const duplicate = createProjectAssetDuplicator(createLocalMediaStorage({ root: join(root, "assets") }), createProjectDocumentFileStore(join(root, "docs")), ideas);
  const projects = createFileProjectStore(join(root, "projects"), duplicate);
  const original = await projects.create({ userId: scope.userId, name: "Mon salon", sourceType: "photo" });
  const source = { ...scope, projectId: original.id };
  await ideas.add(source, input);
  const copy = await projects.duplicateIfOwned(original.id, scope.userId);
  const destination = { ...scope, projectId: copy.id };
  assert.deepEqual(await ideas.list(destination), await ideas.list(source));
  await ideas.removeProject(source);
  assert.equal((await ideas.list(destination)).length, 1);
  const aborted = { ...copy, id: randomUUID() };
  const cleanup = await duplicate(copy, aborted);
  assert.equal((await ideas.list({ ...scope, projectId: aborted.id })).length, 1);
  await cleanup();
  assert.deepEqual(await ideas.list({ ...scope, projectId: aborted.id }), []);
});

test("ideas follow their project into trash and selective restoration", async t => {
  const { root, ideas, scope } = await setup(t);
  await mkdir(join(root, "projects"));
  await writeFile(join(root, "projects", `${scope.projectId}.json`), JSON.stringify({ id: scope.projectId, userId: scope.userId }));
  await ideas.add(scope, input);
  const roots: ProjectTrashRoots = { projects: join(root, "projects"), trash: join(root, ".trash"), journal: join(root, "journal.jsonl"), areas: { "project-prompts": join(root, "project-prompts"), "project-documents": join(root, "docs"), "project-assets": join(root, "assets"), renders: join(root, "renders"), videos: join(root, "videos"), "video-jobs": join(root, "video-jobs") } };
  const receipt = await createProjectTrash(roots).moveProject({ projectId: scope.projectId, ownerId: scope.userId, actorId: scope.userId, origin: { via: "project-delete" } });
  assert.ok(receipt);
  assert.deepEqual(await ideas.list(scope), []);
  const options = { backupDataDir: join(roots.trash, receipt.entry), liveDataDir: root, projectIds: [scope.projectId], ownersWithoutRecord: [scope.userId] };
  const [outcome] = await applyProjectRestore(options, await planProjectRestore(options));
  assert.equal(outcome.restored, true);
  assert.equal((await ideas.list(scope))[0].text, input.text);
});
