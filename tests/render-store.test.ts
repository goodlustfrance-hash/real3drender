import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "r3d-render-store-"));
  return { store: createFileRenderStore(dir), dir };
}

const PNG_DATA_URL = "data:image/png;base64,iVBORtest==";

test("save() écrit l'image décodée et une métadonnée JSON séparée, sous <dataDir>/<userId>/<projectId>/<id>.*", async () => {
  const { store, dir } = await freshStore();
  const metadata = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(typeof metadata.id, "string");
  assert.ok(metadata.id.length > 0);
  assert.equal(metadata.userId, "user-1");
  assert.equal(metadata.projectId, "project-1");
  assert.equal(metadata.quality, "preview");
  assert.equal(metadata.mimeType, "image/png");

  const projectDir = join(dir, "user-1", "project-1");
  const files = await readdir(projectDir);
  assert.ok(files.includes(`${metadata.id}.png`));
  assert.ok(files.includes(`${metadata.id}.json`));
  assert.ok(!files.some((name) => name.endsWith(".tmp")));

  const savedMetadata = JSON.parse(await readFile(join(projectDir, `${metadata.id}.json`), "utf8"));
  assert.deepEqual(savedMetadata, metadata);
});

test("save() décode correctement le contenu binaire de l'image", async () => {
  const { store, dir } = await freshStore();
  const metadata = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "high" });
  const bytes = await readFile(join(dir, "user-1", "project-1", `${metadata.id}.png`));
  const expected = Buffer.from(PNG_DATA_URL.split(",")[1], "base64");
  assert.deepEqual(bytes, expected);
});

test("save() isole chaque projet/utilisateur dans son propre sous-dossier", async () => {
  const { store, dir } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  await store.save({ userId: "user-2", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const user1Files = await readdir(join(dir, "user-1", "project-1"));
  const user2Files = await readdir(join(dir, "user-2", "project-1"));
  assert.equal(user1Files.length, 2);
  assert.equal(user2Files.length, 2);
});

test("save() rejette une image de référence mal formée sans écrire aucun fichier", async () => {
  const { store, dir } = await freshStore();
  await assert.rejects(() => store.save({ userId: "user-1", projectId: "project-1", image: "pas-une-image", quality: "preview" }));
  await assert.rejects(() => readdir(join(dir, "user-1")));
});

test("save() conserve providerName/model quand fournis, les omet sinon (jamais undefined explicite dans le JSON persisté)", async () => {
  const { store } = await freshStore();
  const withProvider = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview", providerName: "openrouter", model: "google/gemini-3.1-flash-image" });
  assert.equal(withProvider.providerName, "openrouter");
  const withoutProvider = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal("providerName" in withoutProvider, false);
});

// --- get() (étape "VIDEO STUDIO V1" : un rendu déjà généré comme source vidéo) ---------------------

test("get() relit exactement l'image et la métadonnée d'un rendu déjà sauvegardé", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "high", providerName: "openrouter", model: "google/gemini-3.1-flash-image" });
  const result = await store.get({ userId: "user-1", projectId: "project-1", renderId: saved.id });
  assert.deepEqual(result?.metadata, saved);
  // Comparaison sur les OCTETS décodés, pas la chaîne data URI d'origine : PNG_DATA_URL n'est pas
  // un base64 réellement valide (fixture minimale déjà utilisée par save() ci-dessus), un aller-
  // retour décodage/réencodage peut légitimement produire une représentation textuelle différente
  // pour les mêmes octets.
  assert.deepEqual(Buffer.from(result!.image.split(",")[1], "base64"), Buffer.from(PNG_DATA_URL.split(",")[1], "base64"));
});

test("get() renvoie null pour un renderId inexistant, jamais une exception", async () => {
  const { store } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(await store.get({ userId: "user-1", projectId: "project-1", renderId: "id-inconnu" }), null);
});

test("get() isole strictement par userId/projectId : le rendu d'un autre utilisateur ou d'un autre projet est introuvable, jamais retourné", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(await store.get({ userId: "attacker", projectId: "project-1", renderId: saved.id }), null);
  assert.equal(await store.get({ userId: "user-1", projectId: "autre-projet", renderId: saved.id }), null);
});

// --- deleteForProject (étape "PASSE FONCTIONNELLE UX" : suppression de projet) ------------------

test("deleteForProject() supprime réellement tous les rendus du projet : get() renvoie ensuite null", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  await store.deleteForProject({ userId: "user-1", projectId: "project-1" });
  assert.equal(await store.get({ userId: "user-1", projectId: "project-1", renderId: saved.id }), null);
});

test("deleteForProject() n'affecte jamais les rendus d'un AUTRE projet du même utilisateur", async () => {
  const { store } = await freshStore();
  const keep = await store.save({ userId: "user-1", projectId: "project-a-conserver", image: PNG_DATA_URL, quality: "preview" });
  await store.save({ userId: "user-1", projectId: "project-a-supprimer", image: PNG_DATA_URL, quality: "preview" });
  await store.deleteForProject({ userId: "user-1", projectId: "project-a-supprimer" });
  const stillThere = await store.get({ userId: "user-1", projectId: "project-a-conserver", renderId: keep.id });
  assert.notEqual(stillThere, null);
});

test("deleteForProject() sur un projet sans aucun rendu ne lève jamais d'exception", async () => {
  const { store } = await freshStore();
  await assert.doesNotReject(() => store.deleteForProject({ userId: "user-1", projectId: "jamais-eu-de-rendu" }));
});

// --- list() (étape "FINITION DU WORKFLOW CORE", point 2 : historique des rendus) -------------------

test("list() renvoie les métadonnées de tous les rendus du projet, du plus récent au plus ancien", async () => {
  const { store } = await freshStore();
  const first = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  await new Promise((resolve) => setTimeout(resolve, 2));
  const second = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "high" });
  const list = await store.list({ userId: "user-1", projectId: "project-1" });
  assert.deepEqual(list.map((item) => item.id), [second.id, first.id]);
});

test("list() isole par userId/projectId et renvoie [] pour un projet sans rendu", async () => {
  const { store } = await freshStore();
  await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.deepEqual(await store.list({ userId: "attacker", projectId: "project-1" }), []);
  assert.deepEqual(await store.list({ userId: "user-1", projectId: "jamais-eu-de-rendu" }), []);
});

// --- getFile() (octets bruts, servis par une route HTTP dédiée) ------------------------------------

test("getFile() renvoie les octets bruts (pas de base64) et la métadonnée d'un rendu existant", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const found = await store.getFile({ userId: "user-1", projectId: "project-1", renderId: saved.id });
  assert.deepEqual(found?.metadata, saved);
  assert.deepEqual(found?.bytes, Buffer.from(PNG_DATA_URL.split(",")[1], "base64"));
});

test("getFile() renvoie null pour un rendu inexistant ou d'un autre utilisateur", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(await store.getFile({ userId: "user-1", projectId: "project-1", renderId: "id-inconnu" }), null);
  assert.equal(await store.getFile({ userId: "attacker", projectId: "project-1", renderId: saved.id }), null);
});

// --- deleteOne() (suppression d'UN rendu depuis l'historique) --------------------------------------

test("deleteOne() supprime le rendu ciblé et renvoie true, sans affecter les autres rendus du projet", async () => {
  const { store } = await freshStore();
  const keep = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  const toDelete = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(await store.deleteOne({ userId: "user-1", projectId: "project-1", renderId: toDelete.id }), true);
  assert.equal(await store.get({ userId: "user-1", projectId: "project-1", renderId: toDelete.id }), null);
  assert.notEqual(await store.get({ userId: "user-1", projectId: "project-1", renderId: keep.id }), null);
});

test("deleteOne() renvoie false pour un rendu inexistant ou d'un autre utilisateur, jamais une exception", async () => {
  const { store } = await freshStore();
  const saved = await store.save({ userId: "user-1", projectId: "project-1", image: PNG_DATA_URL, quality: "preview" });
  assert.equal(await store.deleteOne({ userId: "user-1", projectId: "project-1", renderId: "id-inconnu" }), false);
  assert.equal(await store.deleteOne({ userId: "attacker", projectId: "project-1", renderId: saved.id }), false);
});
