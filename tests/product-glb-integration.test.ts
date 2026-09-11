import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { prepareProductIntegration, integrateProductLayers, buildProductPlacementReference } from "../src/lib/photo-redesign/product-glb-integration.ts";
import { uniformProductScale } from "../src/lib/photo-redesign/product-glb-reference.ts";
import type { PhotoProductReference } from "../src/lib/photo-redesign/types.ts";
const uri = (buffer: Buffer) => `data:image/png;base64,${buffer.toString("base64")}`;
async function fixtures() {
  const photo = uri(await sharp({ create: { width: 80, height: 60, channels: 3, background: "#0000ff" } }).png().toBuffer());
  const background = uri(await sharp({ create: { width: 80, height: 60, channels: 3, background: "#ff0000" } }).png().toBuffer());
  const pixels = Buffer.alloc(16 * 16 * 4), mask = Buffer.alloc(16 * 16 * 3);
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
    if (x > 7 && y < 8) continue; // recognisable L geometry, including its empty notch
    const i = y * 16 + x; pixels[i * 4 + 1] = 255; pixels[i * 4 + 3] = 255;
    mask.fill(255, i * 3, i * 3 + 3);
  }
  const rgb = uri(await sharp(pixels, { raw: { width: 16, height: 16, channels: 4 } }).png().toBuffer());
  const silhouette = uri(await sharp(mask, { raw: { width: 16, height: 16, channels: 3 } }).png().toBuffer());
  const product: PhotoProductReference = { image: rgb, modelUrl: "/catalog/object.glb", glb: { modelUrl: "/catalog/object.glb", rgb, silhouette, dimensions: { width: 1, depth: 1, height: 1 }, camera: { azimuth: 25, elevation: 12, fov: 40 }, renderMs: 5 } };
  return { photo, background, product };
}
test("final photo retains model pixels and holes, with the original room outside the selected zone", async () => {
  const { photo, background, product } = await fixtures();
  const prepared = (await prepareProductIntegration(photo, [product], { x: .25, y: .2, width: .5, height: .6 }))!;
  const result = await integrateProductLayers(prepared, background);
  const pixels = await sharp(Buffer.from(result.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  const at = (x: number, y: number) => [...pixels.subarray((y * 80 + x) * 3, (y * 80 + x) * 3 + 3)];
  assert.deepEqual(at(0, 0), [0, 0, 255]);
  const { x, y } = prepared.layers[0].rect;
  assert.deepEqual(at(x + 5, y + 5), [0, 255, 0]);
  assert.deepEqual(at(x + 29, y + 5), [255, 0, 0]);
  assert.equal(prepared.layers[0].proof.method, "immutable-model-rgb");
});
test("a false silhouette, no zone or changed camera frame fails explicitly", async () => {
  const { photo, background, product } = await fixtures();
  await assert.rejects(prepareProductIntegration(photo, [product]), /zone de destination/);
  await assert.rejects(prepareProductIntegration(photo, [{ ...product, glb: { ...product.glb!, silhouette: background } }], { x: 0, y: 0, width: 1, height: 1 }), /silhouette/);
  const prepared = (await prepareProductIntegration(photo, [product], { x: 0, y: 0, width: 1, height: 1 }))!;
  const wrongFrame = uri(await sharp({ create: { width: 80, height: 80, channels: 3, background: "red" } }).png().toBuffer());
  await assert.rejects(integrateProductLayers(prepared, wrongFrame), /cadrage/);
  assert.equal(await prepareProductIntegration(photo, [{ image: photo }]), null);
});
test("dimensions permit uniform unit conversion and rounding, never independent axis deformation", () => {
  assert.equal(uniformProductScale({ width: 200, depth: 100, height: 80 }, { width: 2, depth: 1, height: .8 }), .01);
  assert.ok(uniformProductScale({ width: 1.8072, depth: .81775, height: .70949 }, { width: 1.81, depth: .82, height: .71 }) > 1);
  assert.throws(() => uniformProductScale({ width: 2, depth: 1, height: .8 }, { width: 2, depth: 2, height: .8 }), /proportions/);
});

test("the provider sees the product in place and the edit guide protects its actual silhouette", async () => {
  const { photo, product } = await fixtures();
  const prepared = (await prepareProductIntegration(photo, [product], { x: .25, y: .2, width: .5, height: .6 }))!;
  const placed = await buildProductPlacementReference(prepared);
  const guide = await buildProductPlacementReference(prepared, true);
  const { x, y } = prepared.layers[0].rect;
  for (const uri of [placed, guide]) {
    const { data } = await sharp(Buffer.from(uri.split(",")[1], "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const i = ((y + 5) * 80 + x + 5) * 3;
    assert.ok(data[i + 1] > 220 && data[i] < 35 && data[i + 2] < 35, "the real green product remains visible in both references");
  }
  const guidePixels = await sharp(Buffer.from(guide.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  const hole = ((y + 5) * 80 + x + 29) * 3;
  assert.ok(guidePixels[hole] > 220 && guidePixels[hole + 1] < 35 && guidePixels[hole + 2] > 220, "only the empty notch is editable magenta");
});
