import sharp from "sharp";
import assert from "node:assert/strict";
import test from "node:test";
import { OpenRouterPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import type { PhotoRedesignInput } from "../src/lib/photo-redesign/types.ts";
import { withEnv, withMockedFetch, jsonResponse } from "./helpers/fetch-mock.ts";

// LE CADRAGE DE LA PHOTO N'EST PAS CELUI DU MODÈLE.
//
// Mesuré sur un appel réel (google/gemini-2.5-flash-image, action « Changer ») : une photo de salon
// de 2046 × 1149 px est revenue en 1792 × 576 px. Le plafond et le sol de la pièce avaient
// simplement disparu — et rien, à l'écran, ne le disait. Contrairement à un rendu Studio, ce
// recadrage n'est pas réparable : ce qui a été coupé n'existe plus dans l'image reçue.

const KEY = "sk-or-test-fake-key-never-sent-anywhere-real";
const image = async (width: number, height: number) => `data:image/png;base64,${(await sharp({ create: { width, height, channels: 3, background: "#cccccc" } }).png().toBuffer()).toString("base64")}`;
async function redesign(photo: string, generated: string) {
  let result!: Awaited<ReturnType<OpenRouterPhotoRedesignProvider["redesign"]>>;
  await withMockedFetch(
    async () => jsonResponse(200, { choices: [{ message: { images: [{ image_url: { url: generated } }] } }] }),
    async () => { result = await new OpenRouterPhotoRedesignProvider().redesign({ photo, prompt: "change le canapé" } as PhotoRedesignInput); },
  );
  return result;
}

test("un cadrage rendu différent de la photo est signalé, avec les deux tailles", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: KEY }, async () => {
  const result = await redesign(await image(2046, 1149), await image(1792, 576));
  assert.deepEqual(result.framingChanged, { source: "2046x1149", result: "1792x576" });
  assert.equal(result.resolution, "1792x576");
  assert.equal(result.validationFailure, undefined, "l'image reste livrée : l'utilisateur a payé cet appel");
}));

test("un cadrage conservé ne signale rien, même à une définition différente", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: KEY }, async () => {
  const result = await redesign(await image(2046, 1149), await image(1368, 768));
  assert.equal(result.framingChanged, undefined, "1,781 contre 1,781 : c'est le même cadrage");
}));

test("un écart d'arrondi d'un pixel n'est pas un recadrage", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: KEY }, async () => {
  const result = await redesign(await image(1000, 563), await image(1000, 562));
  assert.equal(result.framingChanged, undefined);
}));

test("une photo source non mesurable n'invente aucun recadrage et n'invalide pas le résultat", () => withEnv({ PHOTO_REDESIGN_PROVIDER: "openrouter", OPENROUTER_API_KEY: KEY }, async () => {
  const result = await redesign("data:image/jpeg;base64,/9j/pas-une-vraie-image", await image(1792, 576));
  assert.equal(result.framingChanged, undefined);
  assert.equal(result.validationFailure, undefined);
  assert.equal(result.resolution, "1792x576");
}));
