import { triangleGlb } from "./fixtures/catalog-model.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileCatalogProductStore, CatalogProductForbiddenError, CatalogProductNotFoundError, CatalogProductValidationError } from "../src/lib/catalog/catalog-product-store.ts";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "catalog-products-"));
  return createFileCatalogProductStore(dir);
}

const OWNER_A = { userId: "user-a", isAdmin: false };
const OWNER_B = { userId: "user-b", isAdmin: false };
const ADMIN = { userId: "admin-1", isAdmin: true };

test("create() : un produit démarre en statut draft, jamais publié par défaut", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Canapé Arc", category: "canape" });
  assert.equal(product.status, "draft");
  assert.equal(product.ownerId, "user-a");
});

test("create() : nom vide refusé (CatalogProductValidationError)", async () => {
  const store = await freshStore();
  await assert.rejects(() => store.create("user-a", { name: "  ", category: "canape" }), CatalogProductValidationError);
});

test("listPublished() : ne renvoie JAMAIS un produit draft ou hidden", async () => {
  const store = await freshStore();
  const draft = await store.create("user-a", { name: "Brouillon", category: "table" });
  const published = await store.create("user-a", { name: "Publié", category: "table" });
  await store.update(published.id, ADMIN, { status: "published" });
  await store.update(draft.id, ADMIN, { status: "hidden" });
  const list = await store.listPublished();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, published.id);
});

test("update() : le propriétaire peut modifier son propre produit", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  const updated = await store.update(product.id, OWNER_A, { name: "Table basse" });
  assert.equal(updated.name, "Table basse");
});

test("update() : un AUTRE utilisateur ne peut PAS modifier le produit -> CatalogProductForbiddenError", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(() => store.update(product.id, OWNER_B, { name: "Piraté" }), CatalogProductForbiddenError);
  const stillOriginal = await store.getById(product.id);
  assert.equal(stillOriginal?.name, "Table");
});

test("update() : un admin peut modifier n'importe quel produit", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  const updated = await store.update(product.id, ADMIN, { name: "Corrigée par admin" });
  assert.equal(updated.name, "Corrigée par admin");
});

test("update() : changer `status` sans être admin -> CatalogProductForbiddenError, même pour le propriétaire", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(() => store.update(product.id, OWNER_A, { status: "published" }), CatalogProductForbiddenError);
});

test("update() : produit inexistant -> CatalogProductNotFoundError", async () => {
  const store = await freshStore();
  await assert.rejects(() => store.update("inexistant", ADMIN, { name: "x" }), CatalogProductNotFoundError);
});

test("delete() : un AUTRE utilisateur ne peut pas supprimer -> CatalogProductForbiddenError, le produit survit", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(() => store.delete(product.id, OWNER_B), CatalogProductForbiddenError);
  assert.ok(await store.getById(product.id));
});

test("delete() : le propriétaire supprime réellement -> getById renvoie null ensuite", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await store.delete(product.id, OWNER_A);
  assert.equal(await store.getById(product.id), null);
});

test("listByOwner() : isolation stricte, jamais les produits d'un autre utilisateur", async () => {
  const store = await freshStore();
  await store.create("user-a", { name: "A1", category: "table" });
  await store.create("user-b", { name: "B1", category: "table" });
  const ownedByA = await store.listByOwner("user-a");
  assert.equal(ownedByA.length, 1);
  assert.equal(ownedByA[0].name, "A1");
});

function pngBytes(): Uint8Array { return Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWNY1RG6qiOUAUIBACwmBh2HQiq8AAAAAElFTkSuQmCC", "base64"); }

test("saveImageFile() : signature PNG valide -> accepté, thumbnail enregistré", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  const updated = await store.saveImageFile(product.id, OWNER_A, "thumbnail", { name: "photo.png", mimeType: "image/png", bytes: pngBytes() });
  assert.ok(updated.files.thumbnail);
});

test("saveImageFile() : contenu qui ne correspond PAS à la signature PNG déclarée -> refusé", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(
    () => store.saveImageFile(product.id, OWNER_A, "thumbnail", { name: "faux.png", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) }),
    CatalogProductValidationError,
  );
});

test("saveImageFile() : un autre utilisateur ne peut pas uploader sur le produit d'autrui", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(() => store.saveImageFile(product.id, OWNER_B, "thumbnail", { name: "x.png", mimeType: "image/png", bytes: pngBytes() }), CatalogProductForbiddenError);
});

test("saveModelFile() : GLB sans signature glTF valide -> refusé (jamais accepté sur la seule extension)", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Canapé", category: "canape" });
  await assert.rejects(
    () => store.saveModelFile(product.id, OWNER_A, { name: "modele.glb", bytes: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }),
    CatalogProductValidationError,
  );
});

test("saveModelFile() : GLB avec géométrie intégrée -> accepté, octets conservés", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Canapé", category: "canape" });
  const glbHeader = triangleGlb();
  const updated = await store.saveModelFile(product.id, OWNER_A, { name: "modele.glb", bytes: glbHeader });
  assert.equal(updated.files.model?.format, "glb");
  const asset = await store.readAssetFile(product.id, updated.files.model!.file);
  assert.deepEqual(asset?.bytes, glbHeader);
  await assert.rejects(() => store.saveModelFile(product.id, OWNER_A, { name: "broken.glb", bytes: glbHeader.subarray(0, 12) }), CatalogProductValidationError);
  assert.deepEqual(await store.getById(product.id), updated);
  assert.deepEqual((await store.readAssetFile(product.id, updated.files.model!.file))?.bytes, glbHeader);
});

test("readAssetFile() : refuse un nom de fichier non référencé par le produit (jamais un chemin arbitraire)", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await store.saveImageFile(product.id, OWNER_A, "thumbnail", { name: "photo.png", mimeType: "image/png", bytes: pngBytes() });
  const result = await store.readAssetFile(product.id, "../../etc/passwd");
  assert.equal(result, null);
});

test("readAssetFile() : renvoie bien les octets d'un fichier réellement référencé", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  const updated = await store.saveImageFile(product.id, OWNER_A, "thumbnail", { name: "photo.png", mimeType: "image/png", bytes: pngBytes() });
  const result = await store.readAssetFile(product.id, updated.files.thumbnail!);
  assert.ok(result);
  assert.equal(result?.mimeType, "image/png");
});

test("une image tronquée n'est pas enregistrée malgré une signature PNG correcte", async () => {
  const store = await freshStore();
  const product = await store.create("user-a", { name: "Table", category: "table" });
  await assert.rejects(() => store.saveImageFile(product.id, OWNER_A, "thumbnail", { name: "broken.png", mimeType: "image/png", bytes: pngBytes().subarray(0, 10) }), /illisible/);
  assert.deepEqual(await store.getById(product.id), JSON.parse(JSON.stringify(product)));
});
