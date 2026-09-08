// Validation d'une fiche produit (étape "REFONTE VISUELLE", point 1). Le point du test : ces règles
// sont les MÊMES des deux côtés — le formulaire et le store importent cette unique fonction, donc
// ce qui est vérifié ici est exactement ce que l'API applique.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG_PRODUCT_REQUIRED_FIELDS, MAX_DIMENSION_CM, NAME_MAX_LENGTH, dimensionsFromInputs, errorsByField, validateCatalogProductDraft } from "../src/lib/catalog/catalog-product-validation.ts";

const valid = { name: "Canapé Arc", category: "canape" };

test("un produit avec seulement un nom et une catégorie est valide", () => {
  assert.deepEqual(validateCatalogProductDraft(valid), []);
});

test("nom et catégorie sont les seuls champs obligatoires", () => {
  assert.deepEqual(CATALOG_PRODUCT_REQUIRED_FIELDS, ["name", "category"]);
  const errors = validateCatalogProductDraft({});
  assert.deepEqual(errors.map((error) => error.field).sort(), ["category", "name"]);
});

test("aucun modèle 3D n'est exigé : un produit photo-seul reste créable", () => {
  // Point 1 : "ne bloque pas inutilement la création si aucun modèle 3D n'est fourni" — un produit
  // avec une vraie photo doit rester utilisable dans Photo Studio → Produit → Pièce.
  assert.deepEqual(validateCatalogProductDraft({ ...valid, dimensions: undefined, productUrl: "" }), []);
});

test("un nom vide ou fait d'espaces est refusé, avec le champ concerné", () => {
  for (const name of ["", "   ", "\n\t"]) {
    const errors = validateCatalogProductDraft({ ...valid, name });
    assert.equal(errors.length, 1);
    assert.equal(errors[0].field, "name");
    assert.equal(errors[0].code, "MISSING_NAME");
  }
});

test("un nom trop long est refusé", () => {
  const errors = validateCatalogProductDraft({ ...valid, name: "x".repeat(NAME_MAX_LENGTH + 1) });
  assert.equal(errors[0].code, "NAME_TOO_LONG");
});

test("une catégorie absente ou inconnue est refusée", () => {
  assert.equal(validateCatalogProductDraft({ ...valid, category: "" })[0].code, "MISSING_CATEGORY");
  assert.equal(validateCatalogProductDraft({ ...valid, category: "vaisseau-spatial" })[0].code, "UNKNOWN_CATEGORY");
  assert.equal(validateCatalogProductDraft({ ...valid, category: 42 })[0].code, "MISSING_CATEGORY");
});

test("toutes les erreurs sont renvoyées d'un coup, pas seulement la première", () => {
  const errors = validateCatalogProductDraft({ name: "", category: "", price: "abc", productUrl: "pas-une-url" });
  assert.ok(errors.length >= 4, `attendu au moins 4 erreurs, reçu ${errors.length}`);
  const fields = new Set(errors.map((error) => error.field));
  for (const field of ["name", "category", "price", "productUrl"]) assert.ok(fields.has(field as never), `champ manquant : ${field}`);
});

test("une URL produit doit être http(s) — jamais un schéma exécutable", () => {
  assert.deepEqual(validateCatalogProductDraft({ ...valid, productUrl: "https://exemple.fr/canape" }), []);
  assert.deepEqual(validateCatalogProductDraft({ ...valid, productUrl: "http://exemple.fr" }), []);
  for (const url of ["javascript:alert(1)", "data:text/html,<script>", "exemple.fr", "ftp://exemple.fr"]) {
    const errors = validateCatalogProductDraft({ ...valid, productUrl: url });
    assert.equal(errors[0]?.code, "INVALID_URL", `URL acceptée à tort : ${url}`);
  }
});

test("une URL vide reste acceptée : le champ est facultatif", () => {
  assert.deepEqual(validateCatalogProductDraft({ ...valid, productUrl: "" }), []);
  assert.deepEqual(validateCatalogProductDraft({ ...valid, productUrl: undefined }), []);
});

test("un prix négatif ou non numérique est refusé, un prix vide est accepté", () => {
  assert.equal(validateCatalogProductDraft({ ...valid, price: -5 })[0].code, "PRICE_NEGATIVE");
  assert.equal(validateCatalogProductDraft({ ...valid, price: "beaucoup" })[0].code, "PRICE_NOT_A_NUMBER");
  assert.deepEqual(validateCatalogProductDraft({ ...valid, price: "" }), []);
  assert.deepEqual(validateCatalogProductDraft({ ...valid, price: 0 }), []);
});

test("les dimensions sont facultatives mais doivent rester plausibles", () => {
  assert.deepEqual(validateCatalogProductDraft({ ...valid, dimensions: undefined }), []);
  assert.deepEqual(validateCatalogProductDraft({ ...valid, dimensions: { width: 220, unit: "cm" } }), []);
  assert.equal(validateCatalogProductDraft({ ...valid, dimensions: { width: 0 } })[0].code, "DIMENSION_NOT_POSITIVE");
  assert.equal(validateCatalogProductDraft({ ...valid, dimensions: { height: -10 } })[0].code, "DIMENSION_NOT_POSITIVE");
  assert.equal(validateCatalogProductDraft({ ...valid, dimensions: { depth: MAX_DIMENSION_CM + 1 } })[0].code, "DIMENSION_TOO_LARGE");
  assert.equal(validateCatalogProductDraft({ ...valid, dimensions: { width: "large" } })[0].code, "DIMENSION_NOT_A_NUMBER");
});

test("en édition partielle, un champ absent n'est pas exigé", () => {
  // Le PATCH d'un seul champ ne doit jamais réclamer les autres.
  assert.deepEqual(validateCatalogProductDraft({ description: "Nouvelle description" }, { partial: true }), []);
  assert.deepEqual(validateCatalogProductDraft({ name: "Nouveau nom" }, { partial: true }), []);
  // …mais un champ PRÉSENT et vide reste refusé : on ne vide pas un nom obligatoire par un PATCH.
  assert.equal(validateCatalogProductDraft({ name: "" }, { partial: true })[0].code, "MISSING_NAME");
});

test("errorsByField ne garde qu'un message par champ", () => {
  const map = errorsByField(validateCatalogProductDraft({ name: "", category: "" }));
  assert.equal(map.name, "Le nom du produit est obligatoire.");
  assert.equal(map.category, "La catégorie est obligatoire.");
  assert.equal(map.price, undefined);
});

test("dimensionsFromInputs renvoie undefined quand les trois champs sont vides", () => {
  assert.equal(dimensionsFromInputs("", "", ""), undefined);
  assert.equal(dimensionsFromInputs("  ", "", " "), undefined);
  assert.deepEqual(dimensionsFromInputs("220", "", "75"), { width: 220, depth: undefined, height: 75, unit: "cm" });
});
