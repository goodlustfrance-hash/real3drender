// Catalogue commun : fiche produit complète et vues (ticket « CATALOGUE COMMUN PRODUITS »).
// Aucun appel IA, aucun rendu React : les modules testés sont purs ou des handlers Node nu.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileCommonCatalogStore } from "../src/lib/catalog/common-catalog-store.ts";
import { createCreateCommonAssetHandler, createUpdateCommonAssetHandler, createUploadCommonAssetFileHandler, parseCommonAssetOverride } from "../src/lib/catalog/common-catalog-handler.ts";
import { resolveCommonCatalog, publicCommonCatalog } from "../src/lib/catalog/common-catalog-resolve.ts";
import { buildProductSheet, formatPrice } from "../src/lib/catalog/product-sheet.ts";
import { measurementFamilyFor, measurementFieldsFor, measurementLines, sanitizeMeasurements } from "../src/lib/catalog/product-measurements.ts";

const ADMIN = { userId: "admin-1", email: "admin@real3drender.com" };
const freshStore = async () => createFileCommonCatalogStore(await mkdtemp(join(tmpdir(), "r3d-common-catalog-")));
const image = (name: string, type = "image/jpeg") => new File([new Uint8Array([1, 2, 3, 4])], name, { type });

/** Un canapé réel, tel que le ticket le demande — c'est le produit de référence de tous ces tests. */
function sofaForm(images: File[], extra: Record<string, string> = {}, labels: string[] = []): FormData {
  const form = new FormData();
  form.set("name", "Canapé 3 places Lisbonne");
  form.set("categoryId", "Canapés");
  form.set("description", "Canapé trois places, assise profonde, tissu bouclé écru.");
  form.set("brand", "Atelier Nord");
  form.set("sku", "CAN-3P-LIS-BEI");
  form.set("price", "1290");
  form.set("materials", "Chêne massif, tissu bouclé, pieds laiton");
  form.set("measurements", JSON.stringify({ length: 340, width: 105, seatDepth: 80, seatHeight: 42, totalHeight: 72 }));
  for (const [key, value] of Object.entries(extra)) form.set(key, value);
  for (const file of images) form.append("images", file);
  for (const label of labels) form.append("viewLabels", label);
  return form;
}

const request = (form: FormData) => new Request("http://localhost/api/admin/common-catalog", { method: "POST", body: form });

/** L'identifiant RÉELLEMENT attribué par le serveur — jamais un préfixe deviné par le test. */
async function createdId(response: Response): Promise<string> {
  assert.equal(response.status, 201);
  return ((await response.json()) as { asset: { id: string } }).asset.id;
}

test("dimensions détaillées : les champs du ticket existent, s'adaptent à la catégorie, et rien d'inventé n'est retenu", () => {
  const measurements = sanitizeMeasurements({ length: 340, width: "105", seatDepth: 80, seatHeight: 42, totalHeight: 72, inconnu: 12, thickness: -3, diameter: 99999 });
  assert.deepEqual(measurements, { length: 340, width: 105, seatDepth: 80, seatHeight: 42, totalHeight: 72 });
  // Exactement les lignes du ticket, dans l'ordre de lecture d'une fiche.
  assert.deepEqual(measurementLines(measurements).map((line) => `${line.label} ${line.value}`), [
    "Longueur 340 cm", "Largeur 105 cm", "Profondeur d'assise 80 cm", "Hauteur d'assise 42 cm", "Hauteur totale 72 cm",
  ]);
  // Structure EXTENSIBLE : une autre famille propose d'abord ses propres mesures, sans jamais
  // interdire les autres.
  assert.equal(measurementFamilyFor("Canapés"), "assise");
  assert.equal(measurementFamilyFor("Tables & bureaux"), "table");
  assert.equal(measurementFieldsFor("table")[0].id, "length");
  assert.ok(measurementFieldsFor("table").some((field) => field.id === "diameter"));
  assert.ok(measurementFieldsFor("assise").slice(0, 5).some((field) => field.id === "seatHeight"));
  assert.equal(measurementLines(undefined).length, 0);
});

test("création : plusieurs images acceptées (JPG/JPEG/PNG/WEBP), miniature principale choisie, fiche commerciale enregistrée", async () => {
  const store = await freshStore();
  const handler = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "test01" });
  const form = sofaForm(
    [image("face.jpg"), image("trois-quarts.png", "image/png"), image("profil.webp", "image/webp"), image("detail.jpeg")],
    { mainImage: "1" },
    ["Face", "Trois quarts", "Profil", "Détail"],
  );
  const response = await handler(request(form));
  assert.equal(response.status, 201);

  const document = await store.read();
  const addition = document.additions[0];
  assert.equal(addition.name, "Canapé 3 places Lisbonne");
  // Quatre images enregistrées : la 2e est la miniature principale, les trois autres la galerie.
  assert.equal(addition.galleryFiles?.length, 3);
  assert.ok(addition.thumbnailFile && !addition.galleryFiles?.includes(addition.thumbnailFile));
  assert.equal(addition.brand, "Atelier Nord");
  assert.equal(addition.sku, "CAN-3P-LIS-BEI");
  assert.equal(addition.price, 1290);
  assert.equal(addition.materials, "Chêne massif, tissu bouclé, pieds laiton");
  assert.deepEqual(addition.measurements, { length: 340, width: 105, seatDepth: 80, seatHeight: 42, totalHeight: 72 });
  assert.equal(addition.status, "published");
  // Les noms de vues sont recollés sur les fichiers réellement écrits, dans l'ordre reçu.
  assert.deepEqual(Object.values(addition.viewLabels ?? {}), ["Face", "Trois quarts", "Profil", "Détail"]);

  // Sans image : refus explicite. Type non image : refus. Le modèle 3D, lui, reste facultatif.
  assert.equal((await handler(request(sofaForm([])))).status, 400);
  assert.equal((await handler(request(sofaForm([new File([new Uint8Array([1])], "faux.gif", { type: "image/gif" })])))).status, 400);
  assert.equal((await handler(request(sofaForm([image("seule.jpg")], { name: "Canapé sans 3D" })))).status, 201);
});

test("modèle 3D facultatif : présent -> vue 360° ; absent -> vues photo, jamais une fausse 3D", async () => {
  const store = await freshStore();
  const handler = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "avec3d" });
  const withModel = sofaForm([image("face.jpg"), image("profil.jpg")], {}, ["Face", "Profil"]);
  withModel.set("model", new File([new Uint8Array([1, 2, 3])], "canape.glb", { type: "model/gltf-binary" }));
  const modelId = await createdId(await handler(request(withModel)));

  const sheet = buildProductSheet(resolveCommonCatalog(await store.read()).find((asset) => asset.id === modelId)!);
  assert.equal(sheet.viewerMode, "360", "un GLB donne une vue 360° réelle");
  assert.ok(sheet.modelUrl?.includes("/api/catalog/common/"));
  assert.equal(sheet.views.length, 2, "les photos restent disponibles à côté de la 360°");
  assert.deepEqual(sheet.views.map((view) => view.label), ["Face", "Profil"]);

  // Sans modèle : galerie, et la fiche ne prétend jamais avoir de 3D.
  const noModel = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "sans3d" });
  const flatId = await createdId(await noModel(request(sofaForm([image("a.jpg"), image("b.jpg"), image("c.jpg")], { name: "Canapé Porto" }))));
  const flat = buildProductSheet(resolveCommonCatalog(await store.read()).find((asset) => asset.id === flatId)!);
  assert.equal(flat.viewerMode, "gallery");
  assert.equal(flat.modelUrl, null);
  assert.deepEqual(flat.views.map((view) => view.label), ["Vue principale", "Vue 2", "Vue 3"]);

  // Une seule image : on le dit, on n'invente pas de vues supplémentaires.
  const single = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "solo" });
  const soloId = await createdId(await single(request(sofaForm([image("a.jpg")], { name: "Canapé Vigo" }))));
  assert.equal(buildProductSheet(resolveCommonCatalog(await store.read()).find((asset) => asset.id === soloId)!).viewerMode, "single");
});

test("deux images enregistrées dans la même milliseconde gardent chacune leur fichier et leur nom de vue", async (t) => {
  // L'horloge est FIGÉE : deux petites images écrites coup sur coup tombent réellement dans la
  // même milliseconde, mais seulement de temps en temps — c'est ce qui faisait échouer le test
  // ci-dessus par intermittence. Ici le cas est certain. Tant que le fichier était nommé d'après
  // l'heure seule, la seconde image écrasait la première et « Profil » remplaçait « Face ».
  t.mock.method(Date, "now", () => 1_764_000_000_000);
  const store = await freshStore();
  const face = new File([new Uint8Array([1, 1, 1, 1])], "face.jpg", { type: "image/jpeg" });
  const profil = new File([new Uint8Array([2, 2, 2, 2])], "profil.jpg", { type: "image/jpeg" });
  const handler = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "memems" });
  const id = await createdId(await handler(request(sofaForm([face, profil], {}, ["Face", "Profil"]))));

  const addition = (await store.read()).additions.find((item) => item.id === id)!;
  const files = [addition.thumbnailFile!, ...(addition.galleryFiles ?? [])];
  assert.equal(new Set(files).size, 2, "une image = un fichier, jamais deux images sous le même nom");
  assert.deepEqual(files.map((file) => addition.viewLabels?.[file]), ["Face", "Profil"]);
  // Le contenu surtout : la première photo est toujours la première, pas une copie de la seconde.
  assert.deepEqual([...(await store.readFile(id, files[0]))!.bytes], [1, 1, 1, 1]);
  assert.deepEqual([...(await store.readFile(id, files[1]))!.bytes], [2, 2, 2, 2]);
});

test("fiche produit : n'affiche que ce qui est renseigné, et dit le vrai statut de publication", async () => {
  const store = await freshStore();
  const handler = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "fiche1" });
  const sofaId = await createdId(await handler(request(sofaForm([image("face.jpg")]))));
  const sofa = buildProductSheet(resolveCommonCatalog(await store.read()).find((asset) => asset.id === sofaId)!);
  assert.deepEqual(sofa.facts.map((fact) => fact.label), ["Marque", "Référence", "Prix", "Matériaux"]);
  assert.equal(sofa.facts.find((fact) => fact.label === "Prix")?.value, formatPrice(1290, "EUR"));
  assert.equal(sofa.measurements.length, 5);
  assert.equal(sofa.statusLabel, "Publié");
  assert.equal(sofa.published, true);
  assert.equal(sofa.categoryLabel, "Canapés");

  // Un produit dépourvu de champs commerciaux n'affiche aucune ligne vide, aucun « — € ».
  const bare = createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "nu" });
  const minimal = new FormData();
  minimal.set("name", "Tabouret brut");
  minimal.set("categoryId", "Canapés");
  minimal.append("images", image("t.jpg"));
  const bareId = await createdId(await bare(request(minimal)));
  const sheet = buildProductSheet(resolveCommonCatalog(await store.read()).find((asset) => asset.id === bareId)!);
  assert.deepEqual(sheet.facts, []);
  assert.deepEqual(sheet.measurements, []);
  assert.equal(sheet.description, undefined);
  assert.equal(sheet.views.length, 1);
});

test("publier / masquer / archiver / modifier : aucune donnée perdue, et un produit masqué quitte la vitrine publique", async () => {
  const store = await freshStore();
  const id = await createdId(await createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "cycle1" })(request(sofaForm([image("face.jpg"), image("profil.jpg")], {}, ["Face", "Profil"]))));
  const update = createUpdateCommonAssetHandler({ requireAdmin: async () => ADMIN, store });
  const patch = (body: unknown) => update(new Request(`http://localhost/api/admin/common-catalog/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

  for (const status of ["hidden", "archived", "published"] as const) {
    assert.equal((await patch({ status })).status, 200);
    const asset = resolveCommonCatalog(await store.read()).find((item) => item.id === id)!;
    assert.equal(asset.status, status);
    // Le cœur du test : le cycle de publication ne doit RIEN effacer.
    assert.equal(asset.brand, "Atelier Nord");
    assert.equal(asset.price, 1290);
    assert.equal(asset.gallery.length, 2);
    assert.deepEqual(asset.measurements, { length: 340, width: 105, seatDepth: 80, seatHeight: 42, totalHeight: 72 });
  }

  // Modifier la fiche : les nouveaux champs sont bien pris, les images ne bougent pas.
  assert.equal((await patch({ name: "Canapé 3 places Lisbonne — écru", price: 1190, materials: "Tissu bouclé" })).status, 200);
  const edited = resolveCommonCatalog(await store.read()).find((item) => item.id === id)!;
  assert.equal(edited.name, "Canapé 3 places Lisbonne — écru");
  assert.equal(edited.price, 1190);
  assert.equal(edited.gallery.length, 2);

  // Masqué : absent de la vitrine publique, toujours présent pour l'administrateur.
  await patch({ status: "hidden" });
  assert.equal(publicCommonCatalog(await store.read()).some((asset) => asset.id === id), false);
  assert.equal(resolveCommonCatalog(await store.read()).some((asset) => asset.id === id), true);
});

test("garde-fous : champs refusés plutôt que corrigés, et un produit privé n'entre jamais dans le catalogue commun", async () => {
  // Validation : un prix négatif, une URL non http, un libellé de vue trop long -> refus net.
  assert.equal(parseCommonAssetOverride({ price: -1 }), null);
  assert.equal(parseCommonAssetOverride({ productUrl: "javascript:alert(1)" }), null);
  assert.equal(parseCommonAssetOverride({ viewLabels: { "a.jpg": "x".repeat(60) } }), null);
  assert.equal(parseCommonAssetOverride({ galleryFiles: ["../secret.json"] }), null);
  assert.deepEqual(parseCommonAssetOverride({ price: 1290.456, brand: " Atelier Nord " }), { price: 1290.46, brand: "Atelier Nord" });
  // Une chaîne vide EFFACE : c'est ainsi qu'on retire une marque sans supprimer le produit.
  assert.deepEqual(parseCommonAssetOverride({ brand: "" }), { brand: "" });

  // Ajout d'une vue à un produit existant : acceptée en image, refusée sinon.
  const store = await freshStore();
  const id = await createdId(await createCreateCommonAssetHandler({ requireAdmin: async () => ADMIN, store, newId: () => "vues1" })(request(sofaForm([image("face.jpg")]))));
  const upload = createUploadCommonAssetFileHandler({ requireAdmin: async () => ADMIN, store });
  const send = (file: File, kind: string) => {
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    return upload(new Request(`http://localhost/api/admin/common-catalog/${id}/files`, { method: "POST", body: form }), { params: Promise.resolve({ id }) });
  };
  assert.equal((await send(image("profil.png", "image/png"), "gallery")).status, 200);
  assert.equal(resolveCommonCatalog(await store.read()).find((asset) => asset.id === id)!.gallery.length, 2);
  assert.equal((await send(new File([new Uint8Array([1])], "x.pdf", { type: "application/pdf" }), "gallery")).status, 400);

  // RÈGLE MÉTIER INCHANGÉE : le catalogue commun ne contient que ce que l'administrateur y met.
  // Aucun produit d'un vendeur (catalog-product-store, ownerId) n'y entre — les deux mondes n'ont
  // aucun chemin commun, et ce document n'a pas même de champ `ownerId`.
  const document = await store.read();
  assert.equal(document.additions.every((addition) => !("ownerId" in addition)), true);
  assert.equal(resolveCommonCatalog(document).every((asset) => asset.origin === "code" || asset.origin === "admin"), true);
});
