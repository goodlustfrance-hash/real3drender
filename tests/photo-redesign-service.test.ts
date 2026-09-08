import assert from "node:assert/strict";
import test from "node:test";
import { PhotoRedesignError, PhotoRedesignService, isValidPhotoRedesignInput } from "../src/lib/photo-redesign/photo-redesign-service.ts";
import { getPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import { withEnv } from "./helpers/fetch-mock.ts";

const PHOTO = "data:image/jpeg;base64,/9j/aaaa";
const VALID_INPUT = { photo: PHOTO, prompt: "salon contemporain chaleureux" };

function providerReturning(result: { image: string }) { return () => ({ async redesign() { return result; } }); }
function providerThrowing(error: Error) { return () => ({ async redesign() { throw error; } }); }

// --- isValidPhotoRedesignInput ---

test("isValidPhotoRedesignInput accepte jpeg/png/webp avec un prompt réel", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: "data:image/jpeg;base64,x", prompt: "salon" }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: "data:image/png;base64,x", prompt: "salon" }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: "data:image/webp;base64,x", prompt: "salon" }), true);
});

test("isValidPhotoRedesignInput rejette une photo absente/mal formée", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: "pas-une-data-url", prompt: "salon" }), false);
  assert.equal(isValidPhotoRedesignInput({ prompt: "salon" }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: "data:image/gif;base64,x", prompt: "salon" }), false);
});

test("isValidPhotoRedesignInput rejette un prompt vide ou absent : un redesign sans intention exprimée n'a pas de sens", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "" }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "   " }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO }), false);
});

test("isValidPhotoRedesignInput rejette un prompt démesuré", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "x".repeat(601) }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "x".repeat(600) }), true);
});

// --- zone/zoneAction (étape "édition ciblée par zone") : FACULTATIFS, mais strictement validés une fois présents ---

test("isValidPhotoRedesignInput accepte l'absence de zone (comportement historique inchangé)", () => {
  assert.equal(isValidPhotoRedesignInput(VALID_INPUT), true);
});

test("isValidPhotoRedesignInput accepte une zone valide avec une action reconnue", () => {
  const zone = { x: 0.1, y: 0.1, width: 0.3, height: 0.3 };
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone, zoneAction: "change" }), true);
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone, zoneAction: "add" }), true);
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone, zoneAction: "remove" }), true);
});

test("isValidPhotoRedesignInput accepte une zone sans zoneAction (le service par défaut reste 'change' côté handler)", () => {
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone: { x: 0, y: 0, width: 0.5, height: 0.5 } }), true);
});

test("isValidPhotoRedesignInput rejette une zone hors cadre (déborde de l'image)", () => {
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone: { x: 0.8, y: 0, width: 0.5, height: 0.5 } }), false);
});

test("isValidPhotoRedesignInput rejette une zoneAction inconnue", () => {
  assert.equal(isValidPhotoRedesignInput({ ...VALID_INPUT, zone: { x: 0, y: 0, width: 0.5, height: 0.5 }, zoneAction: "delete-everything" }), false);
});

// --- product (étape "Produit → Pièce") : consigne facultative SI un produit valide est fourni ---

const PRODUCT_IMAGE = "data:image/jpeg;base64,/9j/aaaa-canape";

test("isValidPhotoRedesignInput accepte une consigne VIDE quand un produit valide est fourni ('consigne facultative')", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE } }), true);
});

test("isValidPhotoRedesignInput continue de rejeter une consigne vide EN L'ABSENCE de produit (comportement historique inchangé)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "" }), false);
});

test("isValidPhotoRedesignInput rejette un produit SANS image ('image produit obligatoire' dans la référence produit elle-même)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: {} }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { brandId: "ikea" } }), false);
});

test("isValidPhotoRedesignInput rejette un type MIME invalide pour l'image du produit (même contrainte que `photo`)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: "data:image/gif;base64,x" } }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: "pas-une-image" } }), false);
});

test("isValidPhotoRedesignInput accepte jpeg/png/webp pour l'image du produit", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: "data:image/jpeg;base64,x" } }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: "data:image/png;base64,x" } }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: "data:image/webp;base64,x" } }), true);
});

test("isValidPhotoRedesignInput rejette des identifiants catalogue forgés (pas des chaînes)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE, brandId: 42 } }), false);
});

test("isValidPhotoRedesignInput accepte un produit AVEC identifiants catalogue (préparation d'un futur rattachement vendeur)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE, brandId: "ikea", productId: "kivik", variantId: "beige", sku: "SKU-123" } }), true);
});

test("isValidPhotoRedesignInput : produit + zone (facultative) combinés restent valides", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: PRODUCT_IMAGE }, zone: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 } }), true);
});

test("isValidPhotoRedesignInput : produit avec une consigne explicite reste valide (la consigne n'est que facultative, jamais interdite)", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "Place ce canapé dans le coin salon", product: { image: PRODUCT_IMAGE } }), true);
});

// --- PhotoRedesignService ---

test("getPhotoRedesignProvider() renvoie null tant que PHOTO_REDESIGN_PROVIDER n'est pas explicitement ajouté au .env réel", () => withEnv({ PHOTO_REDESIGN_PROVIDER: undefined }, async () => {
  assert.equal(getPhotoRedesignProvider(), null);
}));

test("provider non configuré (comportement de production réel) : PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED, jamais un redesign simulé", async () => {
  const service = new PhotoRedesignService(getPhotoRedesignProvider);
  await assert.rejects(() => service.redesign(VALID_INPUT), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED");
});

test("entrée invalide (prompt vide) : PHOTO_REDESIGN_INVALID_INPUT, aucun appel au fournisseur", async () => {
  let providerCalled = false;
  const service = new PhotoRedesignService(() => { providerCalled = true; return providerReturning({ image: "x" })(); });
  await assert.rejects(() => service.redesign({ photo: PHOTO, prompt: "" }), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_INVALID_INPUT");
  assert.equal(providerCalled, false);
});

test("entrée invalide (photo mal formée) : PHOTO_REDESIGN_INVALID_INPUT", async () => {
  const service = new PhotoRedesignService(providerReturning({ image: "x" }));
  await assert.rejects(() => service.redesign({ photo: "pas-une-photo", prompt: "salon" }), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_INVALID_INPUT");
});

test("redesign réussi : renvoie exactement le résultat du fournisseur", async () => {
  const service = new PhotoRedesignService(providerReturning({ image: "data:image/png;base64,generated" }));
  const result = await service.redesign(VALID_INPUT);
  assert.equal(result.image, "data:image/png;base64,generated");
});

test("le fournisseur échoue (erreur réseau) : PHOTO_REDESIGN_PROVIDER_FAILED, jamais de détail interne exposé", async () => {
  const service = new PhotoRedesignService(providerThrowing(new Error("upstream host 10.0.0.5 refused connection")));
  await assert.rejects(() => service.redesign(VALID_INPUT), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_PROVIDER_FAILED" && !error.message.includes("10.0.0.5"));
});

test("timeout du fournisseur (AbortError) : PHOTO_REDESIGN_PROVIDER_TIMEOUT", async () => {
  const timeoutError = new Error("timed out"); timeoutError.name = "AbortError";
  const service = new PhotoRedesignService(providerThrowing(timeoutError));
  await assert.rejects(() => service.redesign(VALID_INPUT), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_PROVIDER_TIMEOUT");
});

test("résultat invalide du fournisseur : PHOTO_REDESIGN_INVALID_RESULT", async () => {
  const service = new PhotoRedesignService(providerThrowing(new Error("PHOTO_REDESIGN_INVALID_RESULT")));
  await assert.rejects(() => service.redesign(VALID_INPUT), (error: unknown) => error instanceof PhotoRedesignError && error.code === "PHOTO_REDESIGN_INVALID_RESULT");
});
