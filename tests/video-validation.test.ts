import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { inspectVideo, decodeVideo } from "../src/lib/video/video-validation.ts";
import { videoResponse } from "../src/lib/video/video-response.ts";
import { prepareVideoReference } from "../src/lib/video/video-reference.ts";
import sharp from "sharp";
const bytes = readFileSync(new URL("./fixtures/video/moving-panel-720p.mp4", import.meta.url));

test("first frame matches the requested video ratio without cutting the source", async () => {
  const source = await sharp({ create: { width:960, height:960, channels:3, background:"#304e44" } }).png().toBuffer();
  for (const format of ["16:9", "9:16"] as const) {
    const result = await prepareVideoReference(`data:image/png;base64,${source.toString("base64")}`, format);
    const frame = sharp(Buffer.from(result.split(",")[1],"base64"));
    const meta = await frame.metadata();
    assert.equal(meta.width! / meta.height!, format === "16:9" ? 16/9 : 9/16);
    const pixel = await frame.extract({ left:Math.floor(meta.width!/2), top:Math.floor(meta.height!/2), width:1, height:1 }).raw().toBuffer();
    assert.deepEqual([...pixel].slice(0,3),[48,78,68]);
  }
});

test("measures a real encoded MP4, without trusting provider metadata", () => {
  const measured = inspectVideo(bytes, {duration:5,format:"16:9"});
  assert.equal(measured.width,1280); assert.equal(measured.height,720);
  assert.ok(measured.durationSeconds > 4.8 && measured.durationSeconds < 5.5);
  assert.ok(measured.frameCount > 100); assert.match(measured.codec,/^avc1/);
  assert.deepEqual(inspectVideo(bytes,{duration:10,format:"16:9"}).warnings,["duration"]);
  assert.deepEqual(inspectVideo(bytes,{duration:5,format:"9:16"}).warnings,["format"]);
  assert.deepEqual(inspectVideo(bytes,{duration:10,format:"9:16"}).warnings,["duration","format"]);
});

test("rejects HTML, invalid base64 and truncated sample data", () => {
  assert.throws(()=>decodeVideo("data:video/mp4;base64,%%%"),/VIDEO_INVALID_RESULT/);
  assert.throws(()=>inspectVideo(Buffer.from("<html>bad gateway</html>")),/VIDEO_INVALID_RESULT/);
  assert.throws(()=>inspectVideo(bytes.subarray(0, bytes.length-2000)),/VIDEO_INVALID_RESULT/);
});

test("serves exact byte ranges, including suffix and open-ended seeking", async () => {
  for (const [range,start,end] of [["bytes=0-99",0,99],["bytes=100-",100,bytes.length-1],["bytes=-50",bytes.length-50,bytes.length-1],["bytes=100-999999",100,bytes.length-1]] as const) {
    const result=videoResponse(new Request("https://example.test/video",{headers:{Range:range}}),bytes,"proof");
    assert.equal(result.status,206);
    assert.equal(result.headers.get("Content-Range"),`bytes ${start}-${end}/${bytes.length}`);
    assert.equal(result.headers.get("Content-Length"),String(end-start+1));
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),bytes.subarray(start,end+1));
  }
  for (const range of ["bytes=999999-","bytes=-0","bytes=10-2","bytes=garbage"]) {
    const result=videoResponse(new Request("https://example.test/video",{headers:{Range:range}}),bytes,"proof");
    assert.equal(result.status,416); assert.equal(result.headers.get("Content-Range"),`bytes */${bytes.length}`);
  }
});
