// Étape "CONSOLIDATION PRODUIT", points 16-19 et 24 : catalogue commun administrable, archivage sûr,
// collection Premium, catégories administrables. Tests en Node nu (imports relatifs uniquement).
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assetCatalog } from "../src/lib/3d/asset-catalog.ts";
import { demoFurnitureCatalog } from "../src/lib/3d/furniture-catalog.ts";
import { createCommonCatalogDocument } from "../src/lib/catalog/common-catalog-types.ts";
import { commonAssetFileUrl, publicCommonCatalog, resolvableCommonAsset, resolveCommonCatalog, resolveCommonCategories, resolveCommonFurnitureRefs } from "../src/lib/catalog/common-catalog-resolve.ts";
import { createFileCommonCatalogStore } from "../src/lib/catalog/common-catalog-store.ts";
import { commonAssetIdFromName, parseCommonAssetOverride, parseCommonCategory, createCreateCommonAssetHandler, createUpdateCommonAssetHandler, createDeleteCommonAssetHandler, createPublicCommonCatalogHandler } from "../src/lib/catalog/common-catalog-handler.ts";

const EMPTY = createCommonCatalogDocument();
const STOVE = "asset-electric-stove-01";

// --- Résolution : sans document, rien ne change --------------------------------------------------

test("sans aucune donnée d'administration, le catalogue résolu reprend EXACTEMENT le catalogue de code", () => {
  const resolved = resolveCommonCatalog(EMPTY);
  assert.equal(resolved.length, assetCatalog.length);
  for (const asset of resolved) {
    const source = assetCatalog.find((item) => item.id === asset.id);
    assert.ok(source, `${asset.id} doit venir du catalogue de code`);
    assert.equal(asset.name, source.name);
    assert.equal(asset.modelRef, source.modelRef);
    assert.equal(asset.origin, "code");
  }
});

// Deux raisons d'arriver archivé, et deux seulement : le modèle est marqué daté dans le code, ou
// il n'a aucun fichier 3D réel derrière lui (étape "FINAL PRODUCT PASS", point 8 — un asset non
// utilisable n'a rien à faire dans la bibliothèque active).
const isPlaceholderRef = (modelRef: string) => modelRef.length === 0 || modelRef.startsWith("placeholder:");

test("le statut par défaut vient de l'asset lui-même : un modèle daté ou sans fichier 3D arrive archivé, les autres publiés", () => {
  const resolved = resolveCommonCatalog(EMPTY);
  const retiredIds = demoFurnitureCatalog.filter((asset) => asset.metadata?.retired === true).map((asset) => asset.id);
  assert.ok(retiredIds.length >= 3, "au moins les trois modèles datés retirés à cette étape");
  for (const asset of resolved) {
    const expected = retiredIds.includes(asset.id) || isPlaceholderRef(asset.modelRef) ? "archived" : "published";
    assert.equal(asset.status, expected, `statut par défaut de ${asset.id}`);
  }
});

test("la vue publique ne contient JAMAIS un asset masqué, archivé, ou sans modèle 3D réel", () => {
  const shown = publicCommonCatalog(EMPTY);
  assert.ok(shown.every((asset) => asset.status === "published"));
  assert.equal(shown.some((asset) => asset.name.toLowerCase().includes("victorien")), false, "le canapé victorien est retiré de la collection active");
  // Le cœur du point 8 : plus AUCUNE entrée « En préparation » dans la bibliothèque active.
  assert.equal(shown.some((asset) => isPlaceholderRef(asset.modelRef)), false, "aucun asset sans modèle 3D réel ne doit être proposé");
  const expected = assetCatalog.filter((asset) => !asset.retired && !isPlaceholderRef(asset.modelRef)).length;
  assert.equal(shown.length, expected);
  assert.ok(shown.length >= 40, `la bibliothèque active doit rester fournie (${shown.length} assets)`);
});

test("la collection Premium remonte en tête de la vue publique", () => {
  const shown = publicCommonCatalog(EMPTY);
  const premiumCount = shown.filter((asset) => asset.premium).length;
  assert.ok(premiumCount >= 20, `${premiumCount} assets Premium réellement livrés`);
  assert.ok(shown.slice(0, premiumCount).every((asset) => asset.premium), "aucun asset non-Premium avant la fin de la sélection Premium");
});

test("chaque asset résolu porte une catégorie affichable, jamais un identifiant technique nu", () => {
  for (const asset of resolveCommonCatalog(EMPTY)) {
    assert.ok(asset.categoryId.length > 0);
    assert.ok(asset.categoryLabel.length > 0);
  }
});

// --- Surcharges ---------------------------------------------------------------------------------

test("une surcharge remplace nom, style, dimensions, Premium et statut — sans toucher au catalogue de code", () => {
  const document = { ...EMPTY, overrides: { [STOVE]: { name: "Plaque induction", style: "contemporain", premium: true, status: "hidden" as const, dimensions: { width: 0.6, depth: 0.6, height: 0.05 } } } };
  const asset = resolveCommonCatalog(document).find((item) => item.id === STOVE);
  assert.equal(asset?.name, "Plaque induction");
  assert.equal(asset?.premium, true);
  assert.equal(asset?.status, "hidden");
  assert.deepEqual(asset?.defaultDimensions, { width: 0.6, depth: 0.6, height: 0.05 });
  assert.equal(asset?.overridden, true);
  // Le catalogue de code n'est jamais muté : c'est la garantie qu'un rollback du document suffit.
  assert.equal(assetCatalog.find((item) => item.id === STOVE)?.name, "Cuisinière électrique");
});

test("un fichier téléversé remplace réellement la miniature et le modèle 3D", () => {
  const document = { ...EMPTY, overrides: { [STOVE]: { thumbnailFile: "abc.png", modelFile: "def.glb", modelFormat: "glb" as const } } };
  const asset = resolveCommonCatalog(document).find((item) => item.id === STOVE);
  assert.equal(asset?.thumbnailRef, commonAssetFileUrl(STOVE, "abc.png"));
  assert.equal(asset?.modelRef, commonAssetFileUrl(STOVE, "def.glb"));
});

// --- Archivage SÛR (point 17) --------------------------------------------------------------------

test("archiver retire de la bibliothèque MAIS l'asset reste résolvable pour les projets existants", () => {
  const document = { ...EMPTY, overrides: { [STOVE]: { status: "archived" as const } } };
  assert.equal(publicCommonCatalog(document).some((asset) => asset.id === STOVE), false, "absent de la bibliothèque");
  assert.ok(resolvableCommonAsset(document, STOVE), "toujours résolvable");
  const refs = resolveCommonFurnitureRefs(document);
  assert.ok(refs.some((ref) => ref.id === STOVE), "le moteur peut toujours le rendre : un projet existant ne casse pas");
});

test("resolveCommonFurnitureRefs ne filtre JAMAIS par statut, quel que soit le document", () => {
  const document = { ...EMPTY, overrides: Object.fromEntries(assetCatalog.map((asset) => [asset.id, { status: "archived" as const }])) };
  assert.equal(resolveCommonFurnitureRefs(document).length, demoFurnitureCatalog.length);
  assert.equal(publicCommonCatalog(document).length, 0);
});

test("remplacer le fichier modèle d'un placeholder en fait un vrai asset glTF pour le moteur", () => {
  const placeholder = demoFurnitureCatalog.find((asset) => asset.kind === "placeholder");
  assert.ok(placeholder);
  const document = { ...EMPTY, overrides: { [placeholder.id]: { modelFile: "x.glb", modelFormat: "glb" as const } } };
  const ref = resolveCommonFurnitureRefs(document).find((item) => item.id === placeholder.id);
  assert.equal(ref?.kind, "gltf");
  assert.equal(ref?.modelRef, commonAssetFileUrl(placeholder.id, "x.glb"));
});

// --- Catégories administrables (point 24) --------------------------------------------------------

test("les 15 catégories historiques gardent des identifiants STABLES, seul leur libellé est administrable", () => {
  const renamed = resolveCommonCategories({ ...EMPTY, categories: [{ id: "Cuisine", label: "Cuisine & électroménager", order: 2, builtin: true }] });
  const cuisine = renamed.find((category) => category.id === "Cuisine");
  assert.equal(cuisine?.label, "Cuisine & électroménager");
  // 13 catégories d'origine + « Électroménager » et « Salle de bain ».
  assert.equal(renamed.filter((category) => category.builtin).length, 15);
});

test("une catégorie créée depuis l'admin s'ajoute aux catégories historiques, sans les remplacer", () => {
  const categories = resolveCommonCategories({ ...EMPTY, categories: [{ id: "cat-paysagisme", label: "Paysagisme", order: 99, builtin: false }] });
  assert.equal(categories.length, 16);
  assert.ok(categories.some((category) => category.id === "cat-paysagisme"));
});

test("déplacer un asset vers une catégorie personnalisée le reclasse réellement", () => {
  const document = { ...EMPTY, categories: [{ id: "cat-paysagisme", label: "Paysagisme", order: 99, builtin: false }], overrides: { "asset-shrub-01": { categoryId: "cat-paysagisme" } } };
  const asset = resolveCommonCatalog(document).find((item) => item.id === "asset-shrub-01");
  assert.equal(asset?.categoryId, "cat-paysagisme");
  assert.equal(asset?.categoryLabel, "Paysagisme");
  // `category` (AssetCategory, typé) reste intact : le moteur 3D ne voit jamais une valeur forgée.
  assert.equal(asset?.category, "Plantes");
});

test("parseCommonCategory génère un identifiant stable sans accent, et refuse un libellé vide", () => {
  assert.equal(parseCommonCategory({ label: "Salle de bain" })?.id, "cat-salle-de-bain");
  assert.equal(parseCommonCategory({ label: "Éclairage extérieur" })?.id, "cat-eclairage-exterieur");
  assert.equal(parseCommonCategory({ label: "   " }), null);
  assert.equal(parseCommonCategory({}), null);
});

// --- Validation des surcharges -------------------------------------------------------------------

test("parseCommonAssetOverride ne retient que des champs reconnus et bornés", () => {
  assert.deepEqual(parseCommonAssetOverride({ name: " Canapé ", inconnu: "ignoré" }), { name: "Canapé" });
  assert.equal(parseCommonAssetOverride({ name: "" }), null);
  assert.equal(parseCommonAssetOverride({ name: "x".repeat(200) }), null);
  assert.equal(parseCommonAssetOverride({ status: "supprimé" }), null);
  assert.equal(parseCommonAssetOverride({ premium: "oui" }), null);
  assert.equal(parseCommonAssetOverride({ dimensions: { width: -1, depth: 1, height: 1 } }), null);
  assert.equal(parseCommonAssetOverride({ dimensions: { width: 1, depth: 1, height: 999 } }), null);
  assert.equal(parseCommonAssetOverride({ tags: ["a", 42] }), null);
  assert.deepEqual(parseCommonAssetOverride({ dimensions: { width: 1, depth: 2, height: 3 } }), { dimensions: { width: 1, depth: 2, height: 3 } });
});

// --- Store sur disque ----------------------------------------------------------------------------

test("le store persiste, relit et fusionne les surcharges ; un document illisible retombe sur un document vide", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    assert.deepEqual((await store.read()).overrides, {}, "aucun fichier : document vide, jamais une exception");
    await store.setOverride(STOVE, { name: "Plaque" });
    await store.setStatus(STOVE, "archived");
    const document = await store.read();
    assert.equal(document.overrides[STOVE].name, "Plaque", "setStatus ne doit pas écraser le nom déjà enregistré");
    assert.equal(document.overrides[STOVE].status, "archived");
    assert.ok(document.overrides[STOVE].updatedAt);
    // Le fichier écrit est du JSON valide et relisible : jamais une écriture partielle.
    JSON.parse(await readFile(join(dir, "catalog.json"), "utf8"));
    await store.resetOverride(STOVE);
    assert.equal((await store.read()).overrides[STOVE], undefined);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("le store refuse un fichier vide ou trop volumineux, et ne sert QUE les fichiers réellement référencés", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    await assert.rejects(() => store.saveFile(STOVE, "thumbnail", { name: "a.png", bytes: new Uint8Array(0) }), /COMMON_ASSET_FILE_TOO_LARGE/);
    await assert.rejects(() => store.saveFile(STOVE, "thumbnail", { name: "a.png", bytes: new Uint8Array(5 * 1024 * 1024) }), /COMMON_ASSET_FILE_TOO_LARGE/);
    const filename = await store.saveFile(STOVE, "thumbnail", { name: "photo.png", bytes: new Uint8Array([1, 2, 3]) });
    assert.equal(await store.readFile(STOVE, filename), null, "pas encore référencé par le document : rien n'est servi");
    await store.setOverride(STOVE, { thumbnailFile: filename });
    const file = await store.readFile(STOVE, filename);
    assert.equal(file?.mimeType, "image/png");
    assert.equal(await store.readFile(STOVE, "../../etc/passwd"), null, "aucun chemin arbitraire n'est jamais lu");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// --- Handlers HTTP -------------------------------------------------------------------------------


// ─── Helpers du point 12B ───
const ADMIN = { userId: "admin", email: "a@b.c" } as never;
const TEMP_DIRS: string[] = [];
function createMemoryStore() {
  // Store FICHIER dans un répertoire temporaire : c'est le seul qui exerce réellement l'écriture
  // ET l'effacement des fichiers d'un asset, ce que la suppression physique doit garantir.
  const dir = mkdtempSync(join(tmpdir(), "r3d-create-"));
  TEMP_DIRS.push(dir);
  return createFileCommonCatalogStore(dir);
}
after(async () => { for (const dir of TEMP_DIRS) await rm(dir, { recursive: true, force: true }); });
function formRequest(form: FormData): Request {
  return new Request("http://x/api/admin/common-catalog", { method: "POST", body: form });
}

function adminDeps(store: ReturnType<typeof createFileCommonCatalogStore>, extra: Record<string, unknown> = {}) {
  return { requireAdmin: async () => ({ userId: "admin", email: "a@b.c" }), store, ...extra } as never;
}

test("PATCH : une modification valide renvoie l'asset RÉSOLU, une modification invalide est refusée", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    const handler = createUpdateCommonAssetHandler(adminDeps(store));
    const ok = await handler(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status: "archived" }) }), { params: Promise.resolve({ id: STOVE }) });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json() as { asset: { status: string } }).asset.status, "archived");
    const ko = await handler(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status: "n'importe quoi" }) }), { params: Promise.resolve({ id: STOVE }) });
    assert.equal(ko.status, 400);
    const missing = await handler(new Request("http://x", { method: "PATCH", body: JSON.stringify({ premium: true }) }), { params: Promise.resolve({ id: "asset-inexistant" }) });
    assert.equal(missing.status, 404);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// Étape "FINAL PRODUCT PASS", point 11 : la limitation « un asset livré avec l'application ne peut
// jamais être supprimé » est LEVÉE. Ce qui compte pour l'utilisateur est qu'un asset supprimé ne
// revienne pas — c'est ce que garantit la liste des supprimés du document persistant.
test("DELETE : un asset livré dans le code EST supprimable s'il n'a aucune dépendance, et ne réapparaît jamais", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    const handler = createDeleteCommonAssetHandler(adminDeps(store, { countUsages: async () => 0 }));
    const response = await handler(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: STOVE }) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { deleted: true, origin: "code" });

    // Il disparaît de la vue publique ET de la vue administrateur.
    const document = await store.read();
    assert.ok((document.deleted ?? []).includes(STOVE), "l'asset doit être inscrit comme supprimé");
    assert.equal(publicCommonCatalog(document).some((asset) => asset.id === STOVE), false);
    assert.equal(resolveCommonCatalog(document).some((asset) => asset.id === STOVE), false);

    // Et il ne revient pas après une RELECTURE complète du document depuis le disque — c'est
    // exactement le « ne doit pas revenir après reload / restart / rebuild » du point 11.
    const reread = await createFileCommonCatalogStore(dir).read();
    assert.equal(resolveCommonCatalog(reread).some((asset) => asset.id === STOVE), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("DELETE : un asset livré dans le code mais UTILISÉ reste protégé — archivage proposé", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    const handler = createDeleteCommonAssetHandler(adminDeps(store, { countUsages: async () => 3 }));
    const response = await handler(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: STOVE }) });
    assert.equal(response.status, 409);
    const payload = await response.json() as { code: string; error: string; usages: number };
    assert.equal(payload.code, "COMMON_ASSET_IN_USE");
    assert.equal(payload.usages, 3);
    assert.ok(payload.error.includes("archivez"));
    // Rien n'a été supprimé.
    assert.deepEqual((await store.read()).deleted ?? [], []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("DELETE : un identifiant inconnu renvoie 404, jamais un faux succès", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const handler = createDeleteCommonAssetHandler(adminDeps(createFileCommonCatalogStore(dir), { countUsages: async () => 0 }));
    const response = await handler(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: "asset-qui-nexiste-pas" }) });
    assert.equal(response.status, 404);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("DELETE : un asset ajouté depuis l'admin ET utilisé par un projet est refusé, avec le nombre réel d'usages", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    await store.addAsset({ id: "custom-1", name: "Vasque", categoryId: "Cuisine", createdAt: new Date().toISOString(), modelFile: "m.glb" });
    const used = createDeleteCommonAssetHandler(adminDeps(store, { countUsages: async () => 3 }));
    const refused = await used(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: "custom-1" }) });
    assert.equal(refused.status, 409);
    assert.equal((await refused.json() as { usages: number }).usages, 3);
    const free = createDeleteCommonAssetHandler(adminDeps(store, { countUsages: async () => 0 }));
    const deleted = await free(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: "custom-1" }) });
    assert.equal(deleted.status, 200);
    assert.equal((await store.read()).additions.length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("la route publique n'expose jamais un asset masqué/archivé ni une catégorie masquée", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    await store.setStatus(STOVE, "archived");
    await store.upsertCategory({ id: "cat-secret", label: "Secret", order: 50, hidden: true, builtin: false });
    const response = await createPublicCommonCatalogHandler({ store })();
    const payload = await response.json() as { assets: Array<{ id: string; status: string }>; categories: Array<{ id: string }> };
    assert.equal(payload.assets.some((asset) => asset.id === STOVE), false);
    assert.ok(payload.assets.every((asset) => asset.status === "published"));
    assert.equal(payload.categories.some((category) => category.id === "cat-secret"), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("un asset AJOUTÉ depuis l'admin est modifiable au même titre qu'un asset du code", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-common-"));
  try {
    const store = createFileCommonCatalogStore(dir);
    await store.addAsset({ id: "custom-2", name: "Meuble vasque", categoryId: "Cuisine", createdAt: new Date().toISOString(), modelFile: "m.glb", thumbnailFile: "t.png" });
    await store.setOverride("custom-2", { name: "Meuble vasque chêne", premium: true });
    const asset = resolveCommonCatalog(await store.read()).find((item) => item.id === "custom-2");
    assert.equal(asset?.name, "Meuble vasque chêne");
    assert.equal(asset?.premium, true);
    assert.equal(asset?.origin, "admin");
    assert.equal(asset?.modelRef, commonAssetFileUrl("custom-2", "m.glb"));
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ─── Création puis suppression physique d'un asset commun (étape "REFONTE VISUELLE", point 12B) ───
// Le store savait ajouter un asset, mais aucune route ne l'exposait : sans création, aucun asset
// n'était jamais physiquement supprimable, et le scénario complet du point 12B restait invérifiable.
test("commonAssetIdFromName produit un identifiant lisible, stable et sans collision", () => {
  assert.equal(commonAssetIdFromName("Fauteuil lounge chêne", "ab12cd"), "asset-fauteuil-lounge-chene-ab12cd");
  assert.equal(commonAssetIdFromName("  Étagère  Modulaire ! ", "zz9999"), "asset-etagere-modulaire-zz9999");
  assert.equal(commonAssetIdFromName("!!!", "aaaaaa"), "asset-produit-aaaaaa");
  // Deux assets du même nom ne peuvent pas entrer en collision.
  assert.notEqual(commonAssetIdFromName("Table", "aaaaaa"), commonAssetIdFromName("Table", "bbbbbb"));
});

test("la création d'un asset commun exige un nom, une catégorie existante et une miniature", async () => {
  const store = createMemoryStore();
  const handler = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "test01" });
  const png = new File([new Uint8Array([1, 2, 3])], "t.png", { type: "image/png" });

  const missingName = new FormData();
  missingName.set("categoryId", "Canapés");
  missingName.set("thumbnail", png);
  assert.equal((await handler(formRequest(missingName))).status, 400);

  const missingCategory = new FormData();
  missingCategory.set("name", "Test");
  missingCategory.set("thumbnail", png);
  assert.equal((await handler(formRequest(missingCategory))).status, 400);

  const unknownCategory = new FormData();
  unknownCategory.set("name", "Test");
  unknownCategory.set("categoryId", "cat-inexistante");
  unknownCategory.set("thumbnail", png);
  const unknown = await handler(formRequest(unknownCategory));
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).code, "UNKNOWN_CATEGORY");

  const missingThumb = new FormData();
  missingThumb.set("name", "Test");
  missingThumb.set("categoryId", "Canapés");
  assert.equal((await handler(formRequest(missingThumb))).status, 400);
});

test("un asset commun créé sans modèle 3D est valide, publié, et physiquement supprimable", async () => {
  const store = createMemoryStore();
  const create = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "test01" });
  const form = new FormData();
  form.set("name", "Fauteuil QA");
  form.set("categoryId", "Canapés");
  form.set("thumbnail", new File([new Uint8Array([1, 2, 3])], "t.png", { type: "image/png" }));
  const response = await create(formRequest(form));
  assert.equal(response.status, 201);
  const { asset } = await response.json() as { asset: { id: string; name: string; status: string } };
  assert.equal(asset.name, "Fauteuil QA");
  assert.equal(asset.status, "published", "un asset ajouté doit être immédiatement visible");

  // Il est bien enregistré comme ADDITION : c'est ce qui le rend supprimable, contrairement à un
  // asset livré dans le code.
  const document = await store.read();
  assert.ok(document.additions.some((item) => item.id === asset.id));

  const remove = createDeleteCommonAssetHandler({ requireAdmin: async () => ADMIN, store, countUsages: async () => 0 });
  const deleted = await remove(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: asset.id }) });
  assert.equal(deleted.status, 200);
  assert.equal((await deleted.json()).deleted, true);
  assert.equal((await store.read()).additions.some((item) => item.id === asset.id), false);
});

test("un asset commun créé et UTILISÉ par un projet n'est plus supprimable, seulement archivable", async () => {
  const store = createMemoryStore();
  const create = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "test02" });
  const form = new FormData();
  form.set("name", "Table QA");
  form.set("categoryId", "Canapés");
  form.set("thumbnail", new File([new Uint8Array([1, 2, 3])], "t.png", { type: "image/png" }));
  // Un asset SANS modèle 3D ne peut pas être placé dans une scène, donc jamais « utilisé par un
  // projet » : le scénario réaliste du point 12B est celui d'un asset AVEC modèle.
  form.set("model", new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], "m.glb", { type: "model/gltf-binary" }));
  const { asset } = await (await create(formRequest(form))).json() as { asset: { id: string } };

  const remove = createDeleteCommonAssetHandler({ requireAdmin: async () => ADMIN, store, countUsages: async () => 3 });
  const refused = await remove(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: asset.id }) });
  assert.equal(refused.status, 409);
  const payload = await refused.json() as { code: string; usages: number };
  assert.equal(payload.code, "COMMON_ASSET_IN_USE");
  assert.equal(payload.usages, 3);
  // L'archivage reste possible, et l'asset demeure RÉSOLVABLE pour les projets existants.
  const archived = await store.setStatus(asset.id, "archived");
  assert.equal(resolveCommonFurnitureRefs(archived).some((ref) => ref.id === asset.id), true, "un asset archivé doit rester résolvable");
  assert.equal(publicCommonCatalog(archived).some((item) => item.id === asset.id), false, "un asset archivé ne doit plus être proposé");
});
