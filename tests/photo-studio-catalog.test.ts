// Étape "CONSOLIDATION PRODUIT", points 10-15 : sélection MULTIPLE de produits catalogue dans le
// Photo Studio, images produits RÉELLEMENT transmises au fournisseur, zone + produits, historique.
// Tests en Node nu : uniquement des modules à imports relatifs (jamais l'alias `@/`).
import assert from "node:assert/strict";
import test from "node:test";
import { naturalPlacementFor, parsePhotoProductSelections } from "../src/lib/photo-redesign/photo-product-selection.ts";
import { MAX_PHOTO_REFERENCES } from "../src/lib/photo-redesign/photo-references.ts";
import { photoProductList } from "../src/lib/photo-redesign/types.ts";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";
import { isValidPhotoRedesignInput } from "../src/lib/photo-redesign/photo-redesign-service.ts";
import { OpenRouterPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import { createPhotoRedesignHandler } from "../src/lib/photo-redesign/photo-redesign-handler.ts";

const PHOTO = "data:image/jpeg;base64,/9j/piece";
const IMG = (name: string) => `data:image/png;base64,${name}`;

// --- parsePhotoProductSelections : coercition de forme, jamais de confiance au client ------------

test("parsePhotoProductSelections ne retient que des sélections BIEN FORMÉES", () => {
  assert.deepEqual(parsePhotoProductSelections([{ source: "common", id: "asset-sofa-01" }]), [{ source: "common", id: "asset-sofa-01" }]);
  assert.deepEqual(parsePhotoProductSelections("pas-un-tableau"), []);
  assert.deepEqual(parsePhotoProductSelections([null, 42, "x", {}]), []);
  assert.deepEqual(parsePhotoProductSelections([{ source: "admin", id: "x" }]), [], "une origine inconnue est refusée");
  assert.deepEqual(parsePhotoProductSelections([{ source: "user", id: "" }]), [], "un identifiant vide est refusé");
});

test("parsePhotoProductSelections déduplique et plafonne à MAX_PHOTO_REFERENCES", () => {
  const twice = parsePhotoProductSelections([{ source: "common", id: "a" }, { source: "common", id: "a" }]);
  assert.equal(twice.length, 1, "sélectionner deux fois le même produit n'envoie qu'une image");
  const many = parsePhotoProductSelections(Array.from({ length: 12 }, (_, index) => ({ source: "user", id: `p${index}` })));
  assert.equal(many.length, MAX_PHOTO_REFERENCES);
});

test("parsePhotoProductSelections distingue une même id selon son origine", () => {
  assert.equal(parsePhotoProductSelections([{ source: "common", id: "a" }, { source: "user", id: "a" }]).length, 2);
});

// --- photoProductList : une seule autorité pour l'ordre des images -------------------------------

test("photoProductList : le produit importé d'abord, puis les produits catalogue, dans l'ordre", () => {
  const list = photoProductList({ product: { image: IMG("upload") }, products: [{ image: IMG("a") }, { image: IMG("b") }] });
  assert.deepEqual(list.map((item) => item.image), [IMG("upload"), IMG("a"), IMG("b")]);
  assert.deepEqual(photoProductList({}), []);
});

// --- Instruction multi-produits ------------------------------------------------------------------

const SOFA = { image: IMG("sofa"), name: "Canapé cuir 3 places", category: "Canapés", source: "common" as const };
const TABLE = { image: IMG("table"), name: "Table basse pierre", category: "Tables", source: "user" as const };
const LAMP = { image: IMG("lamp"), name: "Suspension verre", category: "Luminaires", source: "common" as const };

test("un seul produit : l'instruction reste MOT POUR MOT celle du parcours historique Produit → Pièce", () => {
  assert.equal(buildPhotoRedesignInstruction("", undefined, undefined, [SOFA]), buildPhotoRedesignInstruction("", undefined, undefined, true));
});

test("plusieurs produits : chacun est numéroté dans l'ordre exact des images envoyées (l'image 1 reste la pièce)", () => {
  const instruction = buildPhotoRedesignInstruction("", undefined, undefined, [SOFA, TABLE, LAMP]);
  assert.ok(instruction.includes("Image 2 : Canapé cuir 3 places (Canapés)"));
  assert.ok(instruction.includes("Image 3 : Table basse pierre (Tables)"));
  assert.ok(instruction.includes("Image 4 : Suspension verre (Luminaires)"));
  assert.ok(instruction.includes("3 images de produits RÉELS"));
});

test("plusieurs produits : la fidélité produit est exigée pour CHACUN, silhouette et pieds compris", () => {
  const instruction = buildPhotoRedesignInstruction("", undefined, undefined, [SOFA, TABLE]).toLowerCase();
  assert.ok(instruction.includes("référence visuelle prioritaire"));
  for (const preserved of ["forme", "proportions", "couleur", "matière", "détails", "pieds", "logo"]) assert.ok(instruction.includes(preserved), `doit préserver : ${preserved}`);
  assert.ok(instruction.includes("n'en remplace aucun par un équivalent"));
  assert.ok(instruction.includes("tous doivent être présents"));
});

test("plusieurs produits SANS zone : chacun reçoit un emplacement naturel déduit de sa catégorie réelle", () => {
  const instruction = buildPhotoRedesignInstruction("", undefined, undefined, [SOFA, TABLE, LAMP]);
  assert.ok(instruction.includes("à placer dans l'espace salon"), "un canapé va au salon");
  assert.ok(instruction.includes("devant l'assise principale du salon"), "une table basse va devant l'assise");
  assert.ok(instruction.includes("au-dessus de la table"), "une suspension va au-dessus de la table");
});

test("plusieurs produits AVEC zone : la zone prime sur l'emplacement naturel, pour tous", () => {
  const instruction = buildPhotoRedesignInstruction("", { x: 0.1, y: 0.5, width: 0.4, height: 0.4 }, undefined, [SOFA, TABLE]);
  assert.ok(instruction.includes("Place TOUS ces produits dans la zone"));
  assert.ok(instruction.includes("(10%, 50%)"));
  assert.equal(instruction.includes("à placer dans l'espace salon"), false, "aucun emplacement déduit quand une zone est explicite");
});

test("plusieurs produits : l'architecture de la pièce reste protégée exactement comme sans produit", () => {
  const instruction = buildPhotoRedesignInstruction("", undefined, undefined, [SOFA, TABLE]).toLowerCase();
  for (const preserved of ["géométrie", "perspective", "ouvertures", "cadrage", "structure architecturale"]) assert.ok(instruction.includes(preserved), `doit préserver : ${preserved}`);
});

test("aucun produit : l'instruction ne mentionne toujours aucune référence produit", () => {
  const instruction = buildPhotoRedesignInstruction("change le sol", undefined, undefined, []);
  assert.equal(instruction.includes("RÉFÉRENCE VISUELLE PRIORITAIRE"), false);
  assert.equal(buildPhotoRedesignInstruction("change le sol"), instruction);
});

test("naturalPlacementFor ne renvoie jamais une consigne inventée pour une catégorie sans emplacement évident", () => {
  assert.equal(naturalPlacementFor(undefined), null);
  assert.equal(naturalPlacementFor("Catégorie inconnue"), null);
  assert.equal(naturalPlacementFor("Extérieur"), "sur la terrasse ou l'espace extérieur visible");
});

// --- Validation serveur --------------------------------------------------------------------------

test("products : une sélection valide rend la consigne libre facultative", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [{ image: IMG("a") }] }), true);
});

test("products : un tableau VIDE n'est pas une sélection — la consigne redevient obligatoire", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [] }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "change le sol", products: [] }), true);
});

test("products : au-delà du plafond TOTAL de références, la requête est REFUSÉE plutôt que tronquée", () => {
  const atCap = Array.from({ length: MAX_PHOTO_REFERENCES }, () => ({ image: IMG("x") }));
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: atCap }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [...atCap, { image: IMG("y") }] }), false);
  // Le plafond porte sur le TOTAL : une image importée (`product`) compte comme une référence.
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", product: { image: IMG("z") }, products: atCap }), false);
});

test("products : chaque entrée doit être une image encodée reconnue", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [{ image: "pas-une-image" }] }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [{ image: IMG("a") }, { image: "data:image/gif;base64,x" }] }), false);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: "pas-un-tableau" }), false);
});

test("products : les métadonnées catalogue doivent être des chaînes quand elles sont présentes", () => {
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [{ image: IMG("a"), name: "Canapé", category: "Canapés", source: "common" }] }), true);
  assert.equal(isValidPhotoRedesignInput({ photo: PHOTO, prompt: "", products: [{ image: IMG("a"), name: 42 }] }), false);
});

// --- Provider : les images produits sont RÉELLEMENT envoyées -------------------------------------

const FAKE_KEY = "sk-or-test";
function withEnv(patch: Record<string, string | undefined>, run: () => Promise<void>): Promise<void> {
  const previous = { ...process.env };
  Object.assign(process.env, patch);
  return run().finally(() => { for (const key of Object.keys(patch)) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; } });
}

test("redesign() : N produits = N images de référence en plus de la pièce, dans le MÊME ordre que l'instruction", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: FAKE_KEY }, async () => {
  const originalFetch = globalThis.fetch;
  let body: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: "data:image/png;base64,out" } }] } }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof globalThis.fetch;
  try {
    await new OpenRouterPhotoRedesignProvider().redesign({ photo: PHOTO, prompt: "", products: [SOFA, TABLE, LAMP] });
    const content = (body!.messages as Array<{ content: Array<{ type: string; text?: string; image_url?: { url: string } }> }>)[0].content;
    const images = content.filter((item) => item.type === "image_url").map((item) => item.image_url!.url);
    assert.deepEqual(images, [PHOTO, SOFA.image, TABLE.image, LAMP.image]);
    const text = content.find((item) => item.type === "text")!.text!;
    // La numérotation du texte doit désigner exactement ces images-là, dans cet ordre.
    assert.ok(text.indexOf("Image 2 : Canapé cuir 3 places") < text.indexOf("Image 3 : Table basse pierre"));
    assert.ok(text.indexOf("Image 3 : Table basse pierre") < text.indexOf("Image 4 : Suspension verre"));
  } finally { globalThis.fetch = originalFetch; }
}));

// --- Handler : résolution serveur des sélections + historique ------------------------------------

function baseDeps(overrides: Record<string, unknown> = {}) {
  const appendCalls: Array<{ proposal: { products?: unknown; prompt: string } }> = [];
  const providerCalls: Array<{ products?: Array<{ image: string }> }> = [];
  const deps = {
    requireUser: async () => ({ userId: "user-1", email: "qa@example.com" }),
    rateLimit: () => ({ allowed: true, release() {}, limit: 10, remaining: 9, resetAt: Date.now() + 1000 }),
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 100 }),
    getStorageBytes: async () => 0,
    providerFactory: () => ({
      providerName: "openrouter", model: "test",
      async redesign(input: { products?: Array<{ image: string }> }) { providerCalls.push({ products: input.products }); return { image: "data:image/png;base64,out", providerName: "openrouter", model: "test" }; },
    }),
    log: () => {},
    projects: {
      getForUser: async () => ({ sourceType: "photo" }),
      appendPhotoProposal: async (_id: string, _userId: string, params: { photo: string; proposal: { products?: unknown; prompt: string } }) => { appendCalls.push({ proposal: params.proposal }); return { photo: params.photo, photoProposals: [] }; },
    },
    ...overrides,
  };
  return { deps, appendCalls, providerCalls };
}

const request = (body: unknown) => new Request("http://localhost/api/projects/p1/photo-redesign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const context = { params: Promise.resolve({ id: "p1" }) };

test("productSelections : le handler ne fait JAMAIS confiance au client pour l'image — il la résout côté serveur", async () => {
  const resolved = [{ image: IMG("real-sofa"), name: "Canapé réel", category: "Canapés", source: "common" as const, productId: "asset-sofa" }];
  const { deps, providerCalls } = baseDeps({ resolveProducts: async () => resolved });
  const handler = createPhotoRedesignHandler(deps as never);
  const response = await handler(request({ photo: PHOTO, prompt: "", productSelections: [{ source: "common", id: "asset-sofa" }] }), context);
  assert.equal(response.status, 200);
  assert.deepEqual(providerCalls[0].products, resolved, "l'image envoyée est celle résolue sur disque, jamais une image fournie par le client");
});

test("productSelections : les identifiants, l'origine, le nom et la catégorie sont conservés dans l'historique — jamais l'image", async () => {
  const { deps, appendCalls } = baseDeps({ resolveProducts: async () => [
    { image: IMG("a"), name: "Canapé réel", category: "Canapés", source: "common" as const, productId: "asset-sofa" },
    { image: IMG("b"), name: "Ma table", category: "Table", source: "user" as const, productId: "prod-42" },
  ] });
  const handler = createPhotoRedesignHandler(deps as never);
  await handler(request({ photo: PHOTO, prompt: "", productSelections: [{ source: "common", id: "asset-sofa" }, { source: "user", id: "prod-42" }] }), context);
  assert.deepEqual(appendCalls[0].proposal.products, [
    { id: "asset-sofa", source: "common", name: "Canapé réel", category: "Canapés" },
    { id: "prod-42", source: "user", name: "Ma table", category: "Table" },
  ]);
  assert.equal(JSON.stringify(appendCalls[0].proposal).includes(IMG("a")), false, "l'image du produit n'est jamais recopiée dans l'historique");
});

test("aucune sélection : la proposition n'a pas de clé `products` (comportement historique inchangé)", async () => {
  const { deps, appendCalls } = baseDeps({ resolveProducts: async () => [] });
  const handler = createPhotoRedesignHandler(deps as never);
  await handler(request({ photo: PHOTO, prompt: "change le sol" }), context);
  assert.equal("products" in appendCalls[0].proposal, false);
});

test("une sélection que le serveur ne peut pas résoudre ne fabrique jamais un produit fantôme", async () => {
  const { deps, providerCalls } = baseDeps({ resolveProducts: async () => [] });
  const handler = createPhotoRedesignHandler(deps as never);
  const response = await handler(request({ photo: PHOTO, prompt: "change le sol", productSelections: [{ source: "common", id: "inconnu" }] }), context);
  assert.equal(response.status, 200);
  assert.equal(providerCalls[0].products, undefined, "aucun produit transmis quand aucun n'a pu être résolu");
});

test("productSelections sans résolveur configuré : la requête reste valide, simplement sans produit", async () => {
  const { deps, providerCalls } = baseDeps();
  const handler = createPhotoRedesignHandler(deps as never);
  const response = await handler(request({ photo: PHOTO, prompt: "change le sol", productSelections: [{ source: "common", id: "x" }] }), context);
  assert.equal(response.status, 200);
  assert.equal(providerCalls[0].products, undefined);
});
