import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { Group, Mesh, BoxGeometry, MeshStandardMaterial } from "three";
import { belongsToSelection } from "../src/lib/3d/selection-mask.ts";
import { compositeSelection, selectionImageMessages, validateSelectionMask } from "../src/lib/render/selection-inpainting.ts";
import type { ImageRenderInput } from "../src/lib/render/types.ts";

async function png(pixels: number[], width = 2) { return "data:image/png;base64," + (await sharp(Buffer.from(pixels), { raw: { width, height: 1, channels: 3 } }).png().toBuffer()).toString("base64"); }
async function input(): Promise<ImageRenderInput> {
  return { referenceImage: await png([10, 20, 30, 40, 50, 60]), width: 2, height: 1, quality: "preview", snapshot: {} as ImageRenderInput["snapshot"], selectionMask: { image: await png([255,255,255,0,0,0]), width: 2, height: 1, entityId: "sofa" } };
}
test("mask membership follows the selected asset hierarchy without selecting siblings", () => {
  const selected = new Group(), scene = new Group(); selected.userData.entityId = "sofa";
  const target = new Mesh(new BoxGeometry(), new MeshStandardMaterial()), sibling = target.clone();
  scene.add(selected, sibling); selected.add(target);
  assert.equal(belongsToSelection(target, "sofa"), true); assert.equal(belongsToSelection(sibling, "sofa"), false);
  target.geometry.dispose(); (target.material as MeshStandardMaterial).dispose();
});
test("binary mask validation rejects dimensions, greys and empty regions before a provider call", async () => {
  const value = await input(); await validateSelectionMask(value);
  await assert.rejects(validateSelectionMask({ ...value, selectionMask: { ...value.selectionMask!, width: 3 } }));
  await assert.rejects(validateSelectionMask({ ...value, selectionMask: { ...value.selectionMask!, image: await png([127,127,127,0,0,0]) } }));
  await assert.rejects(validateSelectionMask({ ...value, selectionMask: { ...value.selectionMask!, image: await png([0,0,0,0,0,0]) } }));
});
test("output changes selected pixels only, even if AI recolours the whole image", async () => {
  const value = await input(); const output = await compositeSelection(value, await png([255,0,0,255,0,0]));
  const rgb = await sharp(Buffer.from(output.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  assert.deepEqual([...rgb], [255,0,0,40,50,60]);
});
test("OpenRouter receives two labelled image references, with image bytes isolated from prompts", async () => {
  const value = await input(), messages = selectionImageMessages(value, "Bleu mat");
  assert.equal(messages.filter(m => m.type === "image_url").length, 2);
  assert.ok(messages.filter(m => m.type === "text").every(m => !m.text.includes("base64")));
  assert.equal(selectionImageMessages({ ...value, selectionMask: undefined }, "Bleu mat").length, 2);
});
