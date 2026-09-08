import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthError } from "../src/lib/auth/errors.ts";
import { createFileCatalogProductStore } from "../src/lib/catalog/catalog-product-store.ts";
import {
  createCreateCatalogProductHandler,
  createDeleteCatalogProductHandler,
  createGetCatalogProductHandler,
  createUpdateCatalogProductHandler,
} from "../src/lib/catalog/catalog-product-handler.ts";

async function freshStore() {
  const dir = await mkdtemp(join(tmpdir(), "catalog-products-handler-"));
  return createFileCatalogProductStore(dir);
}

const USER_A = { userId: "user-a", email: "a@example.com" };
const USER_B = { userId: "user-b", email: "b@example.com" };
const asA = async () => USER_A;
const asB = async () => USER_B;
const unauthenticated = async () => { throw new AuthError(); };
const notAdmin = async () => false;
const isAdmin = async () => true;

function ctx(id: string) { return { params: Promise.resolve({ id }) }; }
function jsonRequest(url: string, method: string, body?: unknown) { return new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); }

test("POST /api/catalog/products : non authentifié -> 401, rien créé", async () => {
  const store = await freshStore();
  const handler = createCreateCatalogProductHandler({ requireUser: unauthenticated, store });
  const response = await handler(jsonRequest("http://localhost/api/catalog/products", "POST", { name: "Canapé", category: "canape" }));
  assert.equal(response.status, 401);
  assert.equal((await store.listAll()).length, 0);
});

test("POST /api/catalog/products : authentifié -> 201, ownerId jamais renvoyé au client", async () => {
  const store = await freshStore();
  const handler = createCreateCatalogProductHandler({ requireUser: asA, store });
  const response = await handler(jsonRequest("http://localhost/api/catalog/products", "POST", { name: "Canapé", category: "canape" }));
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.product.name, "Canapé");
  assert.equal(body.product.ownerId, undefined);
});

test("PATCH /api/catalog/products/:id : un AUTRE utilisateur -> 403, jamais modifié", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Table", category: "table" });
  const handler = createUpdateCatalogProductHandler({ requireUser: asB, isAdminUser: notAdmin, store });
  const response = await handler(jsonRequest(`http://localhost/api/catalog/products/${created.id}`, "PATCH", { name: "Piraté" }), ctx(created.id));
  assert.equal(response.status, 403);
  assert.equal((await store.getById(created.id))?.name, "Table");
});

test("PATCH /api/catalog/products/:id : le propriétaire -> 200", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Table", category: "table" });
  const handler = createUpdateCatalogProductHandler({ requireUser: asA, isAdminUser: notAdmin, store });
  const response = await handler(jsonRequest(`http://localhost/api/catalog/products/${created.id}`, "PATCH", { name: "Table basse" }), ctx(created.id));
  assert.equal(response.status, 200);
});

test("PATCH /api/catalog/products/:id : produit inexistant -> 404", async () => {
  const store = await freshStore();
  const handler = createUpdateCatalogProductHandler({ requireUser: asA, isAdminUser: notAdmin, store });
  const response = await handler(jsonRequest("http://localhost/api/catalog/products/inexistant", "PATCH", { name: "x" }), ctx("inexistant"));
  assert.equal(response.status, 404);
});

test("DELETE /api/catalog/products/:id : un AUTRE utilisateur -> 403, le produit survit", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Table", category: "table" });
  const handler = createDeleteCatalogProductHandler({ requireUser: asB, isAdminUser: notAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`, { method: "DELETE" }), ctx(created.id));
  assert.equal(response.status, 403);
  assert.ok(await store.getById(created.id));
});

test("DELETE /api/catalog/products/:id : un admin peut supprimer le produit d'un autre utilisateur", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Table", category: "table" });
  const handler = createDeleteCatalogProductHandler({ requireUser: asB, isAdminUser: isAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`, { method: "DELETE" }), ctx(created.id));
  assert.equal(response.status, 200);
  assert.equal(await store.getById(created.id), null);
});

test("GET /api/catalog/products/:id : produit brouillon -> 404 pour un visiteur non authentifié (jamais exposé)", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Secret", category: "table" });
  const handler = createGetCatalogProductHandler({ requireUser: unauthenticated, isAdminUser: notAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`), ctx(created.id));
  assert.equal(response.status, 404);
});

test("GET /api/catalog/products/:id : produit brouillon -> 404 pour un AUTRE utilisateur authentifié", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Secret", category: "table" });
  const handler = createGetCatalogProductHandler({ requireUser: asB, isAdminUser: notAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`), ctx(created.id));
  assert.equal(response.status, 404);
});

test("GET /api/catalog/products/:id : produit brouillon -> 200 pour son propriétaire", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Secret", category: "table" });
  const handler = createGetCatalogProductHandler({ requireUser: asA, isAdminUser: notAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`), ctx(created.id));
  assert.equal(response.status, 200);
});

test("GET /api/catalog/products/:id : produit publié -> 200 pour un visiteur non authentifié", async () => {
  const store = await freshStore();
  const created = await store.create("user-a", { name: "Public", category: "table" });
  await store.update(created.id, { userId: "admin", isAdmin: true }, { status: "published" });
  const handler = createGetCatalogProductHandler({ requireUser: unauthenticated, isAdminUser: notAdmin, store });
  const response = await handler(new Request(`http://localhost/api/catalog/products/${created.id}`), ctx(created.id));
  assert.equal(response.status, 200);
});
