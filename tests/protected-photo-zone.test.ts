import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { compositeProtectedPhoto, effectivePhotoZones, prepareProtectedPhoto } from "../src/lib/photo-redesign/protected-photo-zone.ts";
import { OpenRouterPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";

const image = async (width: number, height: number, background: string) => `data:image/png;base64,${(await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()).toString("base64")}`;
const zone = { x: .3, y: .5, width: .2, height: .15 };
test("product destination is shared by the mask and compositor, without the stale global zone", () => {
  assert.deepEqual(effectivePhotoZones({ ...zone, y: .8 }, [{ zone }]), [zone]);
  assert.deepEqual(effectivePhotoZones(zone, [{}, {}]), [zone]);
  assert.throws(() => effectivePhotoZones(undefined, [{ zone }, {}]), /chaque produit/);
});
test("a changed pool outside the selected sofa is restored pixel for pixel", async () => {
  const source = await prepareProtectedPhoto(await image(1000, 667, "#196879"), [zone]);
  const result = await compositeProtectedPhoto(source, await image(1000, 667, "#ffcc00"));
  const pixels = await sharp(Buffer.from(result.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  let protectedCount = 0, edited = 0;
  const r = source.rects[0];
  for (let y = 0; y < 667; y++) for (let x = 0; x < 1000; x++) {
    const offset = (y * 1000 + x) * 3;
    const equal = pixels.subarray(offset, offset + 3).equals(source.data.subarray(offset, offset + 3));
    if (x < r.x || x >= r.x + r.width || y < r.y || y >= r.y + r.height) { assert.ok(equal); protectedCount++; }
    else if (!equal) edited++;
  }
  assert.equal(protectedCount, 647000);
  assert.ok(edited > 19000);
});
test("the reported portrait output is rejected instead of stretched onto the patio", async () => {
  const source = await prepareProtectedPhoto(await image(1000, 667, "#196879"), [zone]);
  await assert.rejects(compositeProtectedPhoto(source, await image(864, 1184, "#ffcc00")), /cadrage/);
});
test("an unchanged selected area cannot be accepted as a successful edit", async () => {
  const photo = await image(1000, 667, "#196879");
  await assert.rejects(compositeProtectedPhoto(await prepareProtectedPhoto(photo, [zone]), photo), /pas modifié/);
});
test("overlapping edits preserve the generated interior regardless of selection order", async () => {
  const photo = await image(100, 100, "#0000ff"), generated = await image(100, 100, "#ff0000");
  const zones = [{ x: .1, y: .1, width: .5, height: .5 }, { x: .3, y: .3, width: .5, height: .5 }];
  const forward = await compositeProtectedPhoto(await prepareProtectedPhoto(photo, zones), generated);
  const backward = await compositeProtectedPhoto(await prepareProtectedPhoto(photo, [...zones].reverse()), generated);
  assert.equal(forward, backward, "a rectangle edge must not fade pixels inside another selection");
  const pixels = await sharp(Buffer.from(forward.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  assert.deepEqual([...pixels.subarray((40 * 100 + 30) * 3, (40 * 100 + 30) * 3 + 3)], [255, 0, 0]);
  assert.deepEqual([...pixels.subarray(0, 3)], [0, 0, 255]);
});
test("the provider sends the product's effective destination and protects the rest of the photo", async () => {
  const source = await image(1000, 667, "#196879"), generated = await image(1000, 667, "#ffcc00");
  let body: Record<string, any> = {}, calls = 0;
  const provider = new OpenRouterPhotoRedesignProvider("openrouter", async (_url, options) => {
    calls++; body = JSON.parse(String(options?.body));
    return Response.json({ choices: [{ message: { images: [{ image_url: { url: generated } }] } }] });
  }, { provider: "openrouter", model: "google/gemini-2.5-flash-image", apiKey: "local-mock-only", source: "platform" });
  const result = await provider.redesign({ photo: source, prompt: "", zone: { ...zone, y: .8 }, zoneAction: "change", products: [{ image: generated, zone }] });
  assert.equal(calls, 1); assert.equal(result.validationFailure, undefined); assert.equal(result.resolution, "1000x667");
  const content = body.messages[0].content;
  assert.match(content[0].text, /1000:667/);
  const mask = await sharp(Buffer.from(content[2].image_url.url.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  const pixel = (x: number, y: number) => [...mask.subarray((y * 1000 + x) * 3, (y * 1000 + x) * 3 + 3)];
  assert.deepEqual(pixel(400,380), [255,0,255]);
  assert.deepEqual(pixel(400,580), [25,104,121]);
  const output = await sharp(Buffer.from(result.image.split(",")[1], "base64")).removeAlpha().raw().toBuffer();
  assert.deepEqual([...output.subarray((580 * 1000 + 400) * 3,(580 * 1000 + 400) * 3 + 3)], [25,104,121]);
});
