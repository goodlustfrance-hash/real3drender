import test from "node:test";
import assert from "node:assert/strict";
import { MAX_PHOTO_REFERENCES, isValidPhotoReferenceList, parsePhotoReferences } from "../src/lib/photo-redesign/photo-references.ts";
import { buildOrderedReferences, createPhotoRedesignHandler } from "../src/lib/photo-redesign/photo-redesign-handler.ts";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";
import { isValidPhotoRedesignInput } from "../src/lib/photo-redesign/photo-redesign-service.ts";
import { photoProductList } from "../src/lib/photo-redesign/types.ts";
import type { PhotoProductReference, PhotoRedesignInput } from "../src/lib/photo-redesign/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";

const PHOTO = "data:image/png;base64,AAAA";
const IMG = (tag: string) => `data:image/png;base64,${tag}`;
const ZONE = { x: 0.1, y: 0.2, width: 0.3, height: 0.25 };

test("parsePhotoReferences accepte imports et catalogues, déduplique les produits, plafonne à 8", () => {
  const parsed = parsePhotoReferences([
    { origin: "upload", image: IMG("a"), name: "  canape.jpg  " },
    { origin: "common", id: "asset-1", zone: ZONE },
    { origin: "common", id: "asset-1" },
    { origin: "user", id: "prod-9" },
    { origin: "upload", image: IMG("b") },
    { origin: "inconnue", id: "x" },
    { origin: "common" },
    "pas un objet",
  ]);
  assert.deepEqual(parsed.map((item) => item.origin), ["upload", "common", "user", "upload"]);
  assert.equal(parsed[0].origin === "upload" ? parsed[0].name : null, "canape.jpg");
  assert.deepEqual(parsed[1].zone, ZONE);
  // Deux imports visuellement identiques restent DEUX références : seuls les produits catalogue
  // sont dédupliqués sur (origine, identifiant).
  const many = parsePhotoReferences(Array.from({ length: MAX_PHOTO_REFERENCES + 4 }, () => ({ origin: "upload", image: IMG("z") })));
  assert.equal(many.length, MAX_PHOTO_REFERENCES);
});

test("une zone de référence hors cadre est REFUSÉE, jamais corrigée en silence", () => {
  assert.equal(isValidPhotoReferenceList([{ origin: "common", id: "a", zone: ZONE }]), true);
  assert.equal(isValidPhotoReferenceList([{ origin: "common", id: "a", zone: { x: 0.9, y: 0.1, width: 0.4, height: 0.2 } }]), false);
  assert.equal(isValidPhotoReferenceList([{ origin: "common", id: "a" }]), true, "aucune zone = placement automatique, parfaitement valide");
});

test("buildOrderedReferences conserve l'ORDRE de l'utilisateur, imports et catalogue mêlés", () => {
  const resolved: PhotoProductReference[] = [
    { image: IMG("sofa"), name: "Canapé", category: "Assises", source: "common", productId: "asset-1" },
    { image: IMG("lamp"), name: "Suspension", category: "Luminaires", source: "user", productId: "prod-9" },
  ];
  const ordered = buildOrderedReferences([
    { origin: "common", id: "asset-1", zone: ZONE },
    { origin: "upload", image: IMG("moodboard"), name: "ambiance.jpg" },
    { origin: "user", id: "prod-9" },
  ], resolved);
  assert.deepEqual(ordered.map((item) => item.name), ["Canapé", "ambiance.jpg", "Suspension"]);
  assert.deepEqual(ordered.map((item) => item.source), ["common", "upload", "user"]);
  // La zone reste attachée à SA référence, jamais partagée avec ses voisines.
  assert.deepEqual(ordered[0].zone, ZONE);
  assert.equal(ordered[1].zone, undefined);
  assert.equal(ordered[2].zone, undefined);
});

test("un produit catalogue non résolu est absent, jamais un produit fantôme sans image", () => {
  const ordered = buildOrderedReferences([
    { origin: "common", id: "supprime" },
    { origin: "upload", image: IMG("ok"), name: "ok.jpg" },
  ], []);
  assert.deepEqual(ordered.map((item) => item.name), ["ok.jpg"]);
  assert.equal(ordered.every((item) => typeof item.image === "string" && item.image.length > 0), true);
});

test("chaque référence reçoit SA zone dans l'instruction, les autres restent en placement auto", () => {
  const products: PhotoProductReference[] = [
    { image: IMG("a"), name: "Canapé", category: "Assises", source: "common", zone: ZONE },
    { image: IMG("b"), name: "Table basse", category: "Tables", source: "user" },
    { image: IMG("c"), name: "ambiance.jpg", source: "upload" },
  ];
  const instruction = buildPhotoRedesignInstruction("", undefined, undefined, products);
  assert.match(instruction, /Image 2 : Canapé \(Assises\) — à placer précisément dans la zone/);
  assert.match(instruction, /Image 3 : Table basse \(Tables\) — à placer devant l'assise principale du salon\./);
  assert.match(instruction, /Image 4 : ambiance\.jpg\./);
  assert.doesNotMatch(instruction, /Image 3[^\n]*précisément dans la zone/);
});

test("la zone PROPRE d'une référence prime sur la zone globale", () => {
  const own = { x: 0.6, y: 0.6, width: 0.3, height: 0.3 };
  const global = { x: 0, y: 0, width: 0.2, height: 0.2 };
  const instruction = buildPhotoRedesignInstruction("", global, "change", [
    { image: IMG("a"), name: "Canapé", source: "common", zone: own },
    { image: IMG("b"), name: "Lampe", source: "common" },
  ]);
  assert.match(instruction, /Image 2 : Canapé — à placer précisément dans la zone en bas à droite/);
  assert.match(instruction, /Image 3 : Lampe — à placer dans la zone commune/);
  assert.match(instruction, /les produits sans zone propre indiquée ci-dessus/);
});

test("l'ordre des images envoyées au fournisseur est EXACTEMENT celui de l'instruction", () => {
  const input: PhotoRedesignInput = {
    photo: PHOTO, prompt: "",
    products: [
      { image: IMG("1"), name: "Un", source: "common" },
      { image: IMG("2"), name: "Deux", source: "upload" },
      { image: IMG("3"), name: "Trois", source: "user" },
    ],
  };
  const list = photoProductList(input);
  assert.deepEqual(list.map((item) => item.image), [IMG("1"), IMG("2"), IMG("3")]);
  const instruction = buildPhotoRedesignInstruction(input.prompt, undefined, undefined, list);
  for (const [index, name] of ["Un", "Deux", "Trois"].entries()) {
    assert.match(instruction, new RegExp(`Image ${index + 2} : ${name}`));
  }
});

test("le plafond de 8 références est un plafond TOTAL, refusé plutôt que tronqué", () => {
  const eight = Array.from({ length: 8 }, (_, index) => ({ image: IMG(`p${index}`) }));
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: eight }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [...eight, { image: IMG("x") }] }), false);
});

test("la requête complète : photo + 3 références → instruction, images et historique cohérents", async () => {
  const stored: PhotoRedesignProposal[] = [];
  let sent: PhotoRedesignInput | null = null;
  const handler = createPhotoRedesignHandler({
    requireUser: async () => ({ userId: "u1", email: "u@x.fr" }),
    rateLimit: () => ({ allowed: true, remaining: 9, resetAt: Date.now() + 1000, release() {} }) as never,
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 10 }) as never,
    getStorageBytes: async () => 0,
    log: () => {},
    providerFactory: () => ({ providerName: "openrouter", model: "google/gemini-2.5-flash-image", async redesign(input) { sent = input; return { image: IMG("result"), providerName: "openrouter", model: "google/gemini-2.5-flash-image" }; } }),
    resolveProducts: async (selections) => selections.map((selection) => ({
      image: IMG(selection.id), name: selection.source === "common" ? "Canapé commun" : "Mon fauteuil",
      category: "Assises", source: selection.source, productId: selection.id,
    })),
    projects: {
      getForUser: async () => ({ sourceType: "photo" }),
      appendPhotoProposal: async (_id, _userId, params) => { stored.push(params.proposal); return { photo: params.photo, photoProposals: stored }; },
    },
  });

  const response = await handler(new Request("https://x/api", {
    method: "POST",
    body: JSON.stringify({
      photo: PHOTO, prompt: "ambiance chaleureuse",
      references: [
        { origin: "common", id: "asset-1", zone: ZONE },
        { origin: "upload", image: IMG("moodboard"), name: "ambiance.jpg" },
        { origin: "user", id: "prod-9", zone: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 } },
      ],
    }),
  }), { params: Promise.resolve({ id: "p1" }) });
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));

  // 1. TOUTES les images de référence partent réellement au fournisseur, dans l'ordre demandé.
  const input = sent as unknown as PhotoRedesignInput;
  assert.deepEqual(photoProductList(input).map((item) => item.name), ["Canapé commun", "ambiance.jpg", "Mon fauteuil"]);
  assert.deepEqual(photoProductList(input).map((item) => item.image), [IMG("asset-1"), IMG("moodboard"), IMG("prod-9")]);
  // 2. Chaque zone reste attachée à sa propre référence ; celle du milieu n'en a aucune.
  assert.deepEqual(photoProductList(input).map((item) => item.zone), [ZONE, undefined, { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }]);

  // 3. Historique : ordre, identité, origine et zone conservés — AUCUNE image.
  const proposal = stored[0];
  assert.deepEqual(proposal.products?.map((item) => [item.name, item.source]), [["Canapé commun", "common"], ["ambiance.jpg", "upload"], ["Mon fauteuil", "user"]]);
  assert.deepEqual(proposal.products?.[0].zone, ZONE);
  assert.equal(proposal.products?.[1].zone, undefined);
  const serialized = JSON.stringify(proposal.products);
  assert.equal(serialized.includes("data:image"), false, "aucune image ne doit être persistée dans les métadonnées");
});

test("une zone de référence hors cadre fait échouer la requête AVANT tout appel au fournisseur", async () => {
  let called = false;
  const handler = createPhotoRedesignHandler({
    requireUser: async () => ({ userId: "u1", email: "u@x.fr" }),
    rateLimit: () => ({ allowed: true, remaining: 9, resetAt: Date.now() + 1000, release() {} }) as never,
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 10 }) as never,
    getStorageBytes: async () => 0,
    log: () => {},
    providerFactory: () => ({ async redesign() { called = true; return { image: IMG("r") }; } }),
    resolveProducts: async () => [],
    projects: { getForUser: async () => ({ sourceType: "photo" }), appendPhotoProposal: async () => ({ photo: null, photoProposals: [] }) },
  });
  const response = await handler(new Request("https://x/api", {
    method: "POST",
    body: JSON.stringify({ photo: PHOTO, prompt: "test", references: [{ origin: "common", id: "a", zone: { x: 0.9, y: 0.1, width: 0.5, height: 0.2 } }] }),
  }), { params: Promise.resolve({ id: "p1" }) });
  assert.equal(response.status, 400);
  assert.equal(called, false, "aucun appel payant ne doit partir avec une zone invalide");
});
