import { readFileSync } from "node:fs";
const VALID_MP4 = "data:video/mp4;base64," + readFileSync(new URL("./fixtures/video/moving-panel-720p.mp4", import.meta.url)).toString("base64");
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileVideoStore } from "../src/lib/video/video-store.ts";
import type { VideoSource } from "../src/lib/video/types.ts";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-video-store-"));
  return { store: createFileVideoStore(dir), dir };
}

const MP4_DATA_URL = VALID_MP4;
const SOURCE: VideoSource = { kind: "photo", projectId: "project-1", versionId: null };

test("a playable nonconforming delivery remains readable, with measured warnings after reload", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 8, format: "9:16", prompt: "" });
  const file = await store.getFile({ userId: "user-1", projectId: "project-1", videoId: saved.id });
  assert.ok(file);
  assert.deepEqual(file.metadata.technicalCheck?.warnings, ["duration", "format"]);
  assert.equal(file.metadata.duration, 8);
  assert.ok(Math.abs(file.metadata.technicalCheck!.durationSeconds - 5) < .1);
  assert.deepEqual(file.bytes, Buffer.from(MP4_DATA_URL.split(",")[1], "base64"));
});

test("save() écrit la vidéo décodée et une métadonnée JSON séparée, sous <dataDir>/<userId>/<projectId>/<id>.*, jamais dans SavedProject", async () => {
  const { store, dir } = await freshStore();
  const metadata = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  assert.equal(typeof metadata.id, "string");
  assert.ok(metadata.id.length > 0);
  assert.equal(metadata.userId, "user-1");
  assert.equal(metadata.projectId, "project-1");
  assert.equal(metadata.mimeType, "video/mp4");
  assert.equal(metadata.technicalCheck?.width, 1280);
  assert.equal(metadata.technicalCheck?.height, 720);
  assert.ok((metadata.technicalCheck?.frameCount ?? 0) > 100);
  assert.deepEqual(metadata.source, SOURCE);

  const projectDir = join(dir, "user-1", "project-1");
  const files = await readdir(projectDir);
  assert.ok(files.includes(`${metadata.id}.mp4`));
  assert.ok(files.includes(`${metadata.id}.json`));
  assert.ok(!files.some((name) => name.endsWith(".tmp")));
});

test("save() décode correctement le contenu binaire de la vidéo", async () => {
  const { store, dir } = await freshStore();
  const metadata = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  const bytes = await readFile(join(dir, "user-1", "project-1", `${metadata.id}.mp4`));
  assert.deepEqual(bytes, Buffer.from(MP4_DATA_URL.split(",")[1], "base64"));
});

test("save() rejette une vidéo mal formée (pas un data URI video/mp4) sans écrire aucun fichier", async () => {
  const { store, dir } = await freshStore();
  await assert.rejects(() => store.save({ userId: "user-1", projectId: "project-1", video: "pas-une-video", source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" }));
  await assert.rejects(() => readdir(join(dir, "user-1")));
});

test("save() rejette une image (pas une vidéo) : même contrainte, un data URI image/png n'est jamais accepté ici", async () => {
  const { store } = await freshStore();
  await assert.rejects(() => store.save({ userId: "user-1", projectId: "project-1", video: "data:image/png;base64,aaa", source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" }));
});

test("save() conserve providerName/model/costUsd/product quand fournis, les omet sinon (jamais undefined explicite dans le JSON persisté)", async () => {
  const { store } = await freshStore();
  const withExtras = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "produit", duration: 5, format: "16:9", prompt: "travelling lent", providerName: "openrouter", model: "bytedance/seedance-1.5-pro", costUsd: 0.231, product: { brandId: "ikea", sku: "SKU-123" } });
  assert.equal(withExtras.providerName, "openrouter");
  assert.equal(withExtras.costUsd, 0.231);
  assert.deepEqual(withExtras.product, { brandId: "ikea", sku: "SKU-123" });
  const withoutExtras = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  assert.equal("providerName" in withoutExtras, false);
  assert.equal("costUsd" in withoutExtras, false);
  assert.equal("product" in withoutExtras, false);
});

// --- list() : historique "Mes vidéos", isolation utilisateur ---------------------------------------

test("list() renvoie les vidéos du projet, les plus récentes en premier", async () => {
  const { store } = await freshStore();
  const first = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "premier" });
  await new Promise((resolve) => setTimeout(resolve, 2));
  const second = await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "avant-apres", style: "immobilier", duration: 5, format: "16:9", prompt: "second" });
  const list = await store.list({ userId: "user-1", projectId: "project-1" });
  assert.deepEqual(list.map((item) => item.id), [second.id, first.id]);
});

test("list() renvoie [] pour un projet sans vidéo, jamais une exception", async () => {
  const { store } = await freshStore();
  assert.deepEqual(await store.list({ userId: "user-1", projectId: "project-inconnu" }), []);
});

test("isolation utilisateur : list() ne renvoie JAMAIS les vidéos d'un autre utilisateur, même pour le même projectId", async () => {
  const { store } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await store.save({ userId: "user-2", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  const user1List = await store.list({ userId: "user-1", projectId: "project-1" });
  const user2List = await store.list({ userId: "user-2", projectId: "project-1" });
  assert.equal(user1List.length, 1);
  assert.equal(user2List.length, 1);
  assert.notEqual(user1List[0].id, user2List[0].id);
});

test("isolation utilisateur : save() isole chaque projet/utilisateur dans son propre sous-dossier sur disque", async () => {
  const { store, dir } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await store.save({ userId: "user-2", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  const user1Files = await readdir(join(dir, "user-1", "project-1"));
  const user2Files = await readdir(join(dir, "user-2", "project-1"));
  assert.equal(user1Files.length, 2);
  assert.equal(user2Files.length, 2);
});

test("list() ignore une entrée JSON corrompue sur disque plutôt que de faire échouer toute la liste", async () => {
  const { store, dir } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(dir, "user-1", "project-1", "corrompu.json"), "{ pas du json valide");
  const list = await store.list({ userId: "user-1", projectId: "project-1" });
  assert.equal(list.length, 1);
});

// --- deleteForProject (étape "PASSE FONCTIONNELLE UX" : suppression de projet) ------------------

test("deleteForProject() supprime réellement toutes les vidéos du projet : list() renvoie ensuite []", async () => {
  const { store } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await store.deleteForProject({ userId: "user-1", projectId: "project-1" });
  assert.deepEqual(await store.list({ userId: "user-1", projectId: "project-1" }), []);
});

test("deleteForProject() n'affecte jamais les vidéos d'un AUTRE projet du même utilisateur", async () => {
  const { store } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-a-conserver", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await store.save({ userId: "user-1", projectId: "project-a-supprimer", video: MP4_DATA_URL, source: SOURCE, mode: "produit", style: "cinematique", duration: 5, format: "16:9", prompt: "" });
  await store.deleteForProject({ userId: "user-1", projectId: "project-a-supprimer" });
  const stillThere = await store.list({ userId: "user-1", projectId: "project-a-conserver" });
  assert.equal(stillThere.length, 1);
});

test("deleteForProject() sur un projet sans aucune vidéo ne lève jamais d'exception", async () => {
  const { store } = await freshStore();
  await assert.doesNotReject(() => store.deleteForProject({ userId: "user-1", projectId: "jamais-eu-de-video" }));
});
