import test from "node:test";
import assert from "node:assert/strict";
import { productDimensionsInMeters, validateGlbReference, NO_GLB_FIDELITY_WARNING } from "../src/lib/photo-redesign/product-glb-reference.ts";
import { photoImageSlots, type PhotoProductReference } from "../src/lib/photo-redesign/types.ts";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";
import { createImageEditClient } from "../src/lib/render/image-edit-core.ts";
const png = "data:image/png;base64,YQ==";
const product: PhotoProductReference = { image: png, modelUrl: "/model.glb", dimensions: { width: 220, height: 80, depth: 95, unit: "cm" } };
const reference = { modelUrl: "/model.glb", rgb: png, silhouette: png, dimensions: { width: 2.2, height: .8, depth: .95 }, camera: { azimuth: 25, elevation: 12, fov: 40 }, renderMs: 30 };
test("dimensions du catalogue conservées en mètres, jamais remplacées par un gabarit", () => {
  for (const [key, value] of Object.entries(productDimensionsInMeters(product.dimensions))) assert.ok(Math.abs(value - reference.dimensions[key as keyof typeof reference.dimensions]) < 1e-12);
  assert.deepEqual(productDimensionsInMeters({ ...reference.dimensions, unit: "m" }), reference.dimensions);
  assert.throws(() => productDimensionsInMeters({ width: 220, unit: "cm" }));
  assert.throws(() => productDimensionsInMeters({ width: NaN, height: 80, depth: 95, unit: "cm" }));
});
test("un autre GLB, des dimensions altérées ou une silhouette absente sont refusés", () => {
  assert.equal(validateGlbReference(reference, product.modelUrl!, product.dimensions), reference);
  for (const invalid of [{ ...reference, modelUrl: "/other.glb" }, { ...reference, dimensions: { ...reference.dimensions, width: 3 } }, { ...reference, silhouette: "" }, { ...reference, dimensions: {} }]) {
    assert.throws(() => validateGlbReference(invalid, product.modelUrl!, product.dimensions));
  }
});
test("RGB et silhouette sont transmis dans l'ordre décrit au fournisseur, sans galerie concurrente", () => {
  const p = { ...product, glb: reference, views: ["gallery"] };
  const slots = photoImageSlots({ photo: "room", mask: "zone", products: [p] });
  assert.deepEqual(slots.map(s => s.role), ["room", "mask", "product", "silhouette"]);
  assert.equal(slots[2].image, reference.rgb);
  assert.equal(slots[3].image, reference.silhouette);
  const prompt = buildPhotoRedesignInstruction("", { x: .1, y: .2, width: .7, height: .5 }, "change", [p], { mask: true });
  assert.match(prompt, /Image 4 : sa silhouette/);
  assert.match(prompt, /nombre de places, les accoudoirs/);
});
test("sans GLB, miniature et galerie restent les références et l'avertissement est explicite", () => {
  assert.deepEqual(photoImageSlots({ photo: "room", products: [{ image: "thumbnail", views: ["gallery"] }] }).map(s => s.image), ["room", "thumbnail", "gallery"]);
  assert.equal(NO_GLB_FIDELITY_WARNING, "Produit sans modèle 3D :\nla fidélité géométrique exacte ne peut pas être garantie.");
});
test("timeout partagé : un fournisseur bloqué est annulé, aucun second appel", async () => {
  let calls = 0; let signal: AbortSignal | null | undefined;
  const client = createImageEditClient("openrouter", "PHOTO_REDESIGN", ((_url, init) => { calls++; signal = init?.signal; return new Promise(() => {}); }) as typeof fetch)!;
  await assert.rejects(client.edit({ images: [png], prompt: "test", model: "google/gemini-3.1-flash-image", apiKey: "fake", timeoutMs: 15 }), { name: "TimeoutError" });
  assert.equal(calls, 1); assert.equal(signal?.aborted, true);
});

test("le fournisseur reçoit réellement le RGB GLB puis sa silhouette, pas la miniature", async () => {
  const { OpenRouterPhotoRedesignProvider } = await import("../src/lib/photo-redesign/photo-redesign-provider.ts");
  const { default: sharp } = await import("sharp");
  const data = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
  const png = data(await sharp({ create: { width: 64, height: 64, channels: 3, background: "white" } }).png().toBuffer());
  const generated = data(await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } }).png().toBuffer());
  const shape = Buffer.from('<svg width="64" height="64"><rect x="16" y="16" width="32" height="32" fill="white"/></svg>');
  const rgb = data(await sharp(shape).png().toBuffer());
  const silhouette = data(await sharp(shape).flatten({ background: "black" }).png().toBuffer());
  const reference = { modelUrl: "/model.glb", rgb, silhouette, dimensions: { width: 2.2, height: .8, depth: .95 }, camera: { azimuth: 25, elevation: 12, fov: 40 }, renderMs: 30 };
  let sent: Record<string, unknown> | undefined;
  let calls = 0;
  const provider = new OpenRouterPhotoRedesignProvider("openrouter", (async (_url, init) => {
    calls++; sent = JSON.parse(init!.body as string);
    return Response.json({ choices: [{ message: { images: [{ image_url: { url: generated } }] } }], usage: { cost: .01 } });
  }) as typeof fetch, { provider: "openrouter", model: "google/gemini-3.1-flash-image", apiKey: "fake", source: "platform" });
  const result = await provider.redesign({ photo: png, prompt: "Intègre le produit", zone: { x: 0, y: 0, width: 1, height: 1 }, zoneAction: "add", products: [{ ...product, image: "data:image/png;base64,dGh1bWJuYWls", glb: reference }] });
  const messages = sent!.messages as Array<{ content: Array<{ type: string; image_url?: { url: string } }> }>;
  const images = messages[0].content.filter(c => c.type === "image_url").map(c => c.image_url!.url);
  assert.equal(images[0], png, "the original room is sent without any product pasted over existing furniture");
  assert.deepEqual(images.slice(1), [reference.rgb, reference.silhouette]);
  assert.equal(result.productIntegration?.[0].method, "ai-model-reference");
  assert.equal(result.validationFailure, undefined);
  const pixels = await sharp(Buffer.from(result.image.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  assert.deepEqual([...pixels.subarray((32 * 64 + 32) * 3, (32 * 64 + 32) * 3 + 3)], [255, 0, 0], "the raw white model must not cover the generated integration");
  const replacement = await provider.redesign({ photo: png, prompt: "Remplace le meuble", zoneAction: "change", products: [{ ...product, zone: { x: .1, y: .1, width: .8, height: .8 }, glb: reference }] });
  assert.equal(calls, 2, "exactly one request per explicit generation, no cleanup call");
  assert.equal(replacement.validationFailure, undefined);
  const content = (sent!.messages as typeof messages)[0].content;
  const replacementImages = content.filter(c => c.type === "image_url").map(c => c.image_url!.url);
  assert.equal(replacementImages[0], png);
  assert.equal(replacementImages.length, 4);
  const mask = await sharp(Buffer.from(replacementImages[1].split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  assert.deepEqual([...mask.subarray((32 * 64 + 32) * 3, (32 * 64 + 32) * 3 + 3)], [255, 0, 255], "the entire old furniture region remains editable");
  assert.equal(result.model, "google/gemini-3.1-flash-image"); assert.equal(result.costUsd, .01); assert.equal(calls, 2);
  assert.deepEqual(sent!.provider, { allow_fallbacks: false });
  assert.equal(sent!.max_tokens, 2048);
});

test("la recommandation exclut une IA qui ne peut pas recevoir toutes les images du GLB", async () => {
  const { rankModelsForTask } = await import("../src/lib/ai-guard/model-capabilities.ts");
  const models = [{ id: "google/gemini-2.5-flash-image" }, { id: "google/gemini-3.1-flash-image" }];
  assert.equal(rankModelsForTask("openrouter", models, "photo-replace", 4).length, 1);
  assert.equal(rankModelsForTask("openrouter", models, "photo-replace", 4)[0].profile.model, models[1].id);
  assert.equal(rankModelsForTask("openrouter", models, "photo-replace", 3).length, 2);
});

test("un modèle différent dans la réponse est une erreur, sans fallback ni retry", async () => {
  let calls = 0;
  const client = createImageEditClient("openrouter", "PHOTO_REDESIGN", (async () => { calls++; return Response.json({ model: "different-model", choices: [{ message: { images: [{ image_url: { url: png } }] } }] }); }) as typeof fetch)!;
  await assert.rejects(client.edit({ images: [png], prompt: "test", model: "google/gemini-3.1-flash-image", apiKey: "fake", timeoutMs: 100 }), /MODEL_MISMATCH/);
  assert.equal(calls, 1);
});
