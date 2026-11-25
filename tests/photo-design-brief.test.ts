import assert from "node:assert/strict";
import test from "node:test";
import { DESIGN_WORKFLOWS, newPhotoDesignBrief, isPhotoDesignBrief, copyPhotoDesignBrief } from "../src/lib/photo-redesign/photo-design-brief.ts";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";
import { isValidPhotoRedesignInput } from "../src/lib/photo-redesign/photo-redesign-service.ts";
import { createPhotoRedesignHandler } from "../src/lib/photo-redesign/photo-redesign-handler.ts";
import type { PhotoRedesignInput } from "../src/lib/photo-redesign/types.ts";
import type { PhotoRedesignProposal } from "../src/lib/projects/project-types.ts";
import { OpenRouterPhotoRedesignProvider } from "../src/lib/photo-redesign/photo-redesign-provider.ts";
import sharp from "sharp";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const photo = "data:image/png;base64,aGVsbG8=";
test("each workflow produces a valid, independently editable design brief", () => {
  for (const workflow of DESIGN_WORKFLOWS) {
    const brief = newPhotoDesignBrief(workflow.id);
    assert.equal(isPhotoDesignBrief(brief), true);
    assert.equal(isValidPhotoRedesignInput({ photo, prompt: "", designBrief: brief }), true);
    const copy = copyPhotoDesignBrief(brief); copy.elements.pop();
    assert.notDeepEqual(brief.elements, copy.elements);
  }
});
test("reject unknown, empty, mixed or contradictory brief settings", () => {
  const base = newPhotoDesignBrief("exterior");
  for (const invalid of [null, [], { ...base, version: 2 }, { ...base, workflow: "__proto__" }, { ...base, elements: [] }, { ...base, elements: ["cladding", "cladding"] }, { ...base, elements: ["furniture"] }, { ...base, style: "anything" }, { ...base, space: "bedroom" }, { ...newPhotoDesignBrief("enhance"), palette: "sand" }]) assert.equal(isPhotoDesignBrief(invalid), false);
  assert.equal(isValidPhotoRedesignInput({ photo, prompt: "ok", designBrief: base, zone: { x: 0, y: 0, width: 1, height: 1 } }), false);
  assert.equal(isValidPhotoRedesignInput({ photo, prompt: "ok", designBrief: base, product: { image: photo } }), false);
});
test("landscape and facade requests preserve openings, heights and the original site", () => {
  const garden = buildPhotoRedesignInstruction("", undefined, undefined, [], { designBrief: newPhotoDesignBrief("landscape") });
  assert.match(garden, /Conserve intégralement les bâtiments, ouvertures, toiture, piscine, clôtures/);
  assert.doesNotMatch(garden, /Tu PEUX en revanche transformer librement/);
  const facade = buildPhotoRedesignInstruction("", undefined, undefined, [], { designBrief: newPhotoDesignBrief("exterior") });
  assert.match(facade, /nombre de niveaux, les hauteurs/);
  assert.match(facade, /portes, fenêtres et garages/);
});
test("staging keeps finishes; enhancement does not request redecorating or invented detail", () => {
  const staging = buildPhotoRedesignInstruction("", undefined, undefined, [], { designBrief: newPhotoDesignBrief("staging") });
  assert.match(staging, /Conserve STRICTEMENT les revêtements actuels/);
  assert.match(staging, /uniquement au mobilier ajouté/);
  const enhance = buildPhotoRedesignInstruction("", undefined, undefined, [], { designBrief: newPhotoDesignBrief("enhance") });
  assert.match(enhance, /Pas de changement de décoration/);
  assert.match(enhance, /ni détail inventé/);
});
function harness() {
  const inputs: PhotoRedesignInput[] = []; const proposals: PhotoRedesignProposal[] = [];
  let quota = 0;
  const handler = createPhotoRedesignHandler({
    requireUser: async () => ({ userId: "local-test", email: "test@example.test" }),
    rateLimit: () => ({ allowed: true, limit: 10, remaining: 9, resetAt: Date.now() + 10000, release: () => {} }),
    consumeQuota: async () => { quota++; return { allowed: true, used: quota, limit: 100, remaining: 100 - quota, period: "2026-10" }; },
    getStorageBytes: async () => 0, log: () => {},
    providerFactory: () => ({ redesign: async input => { inputs.push(input); return { image: photo }; } }),
    projects: { getForUser: async () => ({ sourceType: "photo" }), appendPhotoProposal: async (_id, _uid, params) => { proposals.push(params.proposal); return { photo: params.photo, photoProposals: proposals }; } },
  });
  const post = (body: unknown) => handler(new Request("http://localhost/api/projects/test/photo-redesign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "test" }) });
  return { post, inputs, proposals, quota: () => quota };
}
test("API delivers and persists the actual structured brief alongside the image", async () => {
  const h = harness(); const designBrief = newPhotoDesignBrief("staging"); designBrief.space = "bedroom"; designBrief.palette = "sand";
  const response = await h.post({ photo, prompt: "pour une annonce", designBrief });
  assert.equal(response.status, 200);
  assert.deepEqual(h.inputs[0].designBrief, designBrief);
  assert.deepEqual(h.proposals[0].designBrief, designBrief);
  assert.deepEqual((await response.json()).proposal.designBrief, designBrief);
});
test("invalid or mixed brief is refused before quota or provider is used", async () => {
  const h = harness();
  for (const extras of [{ designBrief: { ...newPhotoDesignBrief("enhance"), style: "minimal" } }, { designBrief: newPhotoDesignBrief("landscape"), zone: { x: 0, y: 0, width: .2, height: .3 } }, { designBrief: newPhotoDesignBrief("exterior"), references: [{ origin: "upload", image: photo }] }]) {
    const response = await h.post({ photo, prompt: "test", ...extras }); assert.equal(response.status, 400);
  }
  assert.equal(h.quota(), 0); assert.equal(h.inputs.length, 0); assert.equal(h.proposals.length, 0);
});
test("real provider adapter sends the landscape brief and source image in its HTTP payload", async () => {
  const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#62836a" } }).png().toBuffer();
  const source = `data:image/png;base64,${png.toString("base64")}`;
  const bodies: Array<{ messages: Array<{ content: Array<{ text?: string; image_url?: { url: string } }> }> }> = [];
  const transport = (async (_url, init) => { bodies.push(JSON.parse(String(init?.body))); return Response.json({ choices: [{ message: { images: [{ image_url: { url: source } }] } }] }); }) as typeof fetch;
  const provider = new OpenRouterPhotoRedesignProvider("openrouter", transport, { provider: "openrouter", model: "google/gemini-2.5-flash-image", apiKey: "local-test-only", source: "personal" });
  const result = await provider.redesign({ photo: source, prompt: "Un jardin accueillant", designBrief: newPhotoDesignBrief("landscape") });
  assert.equal(result.image, source); assert.equal(bodies.length, 1);
  const parts = bodies[0].messages[0].content;
  assert.ok(parts.some(p => p.image_url?.url === source));
  assert.match(parts.find(p => p.text)?.text ?? "", /PAYSAGE/);
  assert.match(parts.find(p => p.text)?.text ?? "", /piscine, clôtures/);
});
test("brief survives disk persistence and loading from a fresh project store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "real3d-design-brief-"));
  try {
    const store = createFileProjectStore(dir);
    const project = await store.create({ userId: "local-test", name: "Brief", sourceType: "photo" });
    const designBrief = newPhotoDesignBrief("exterior"); designBrief.elements = ["cladding"];
    await store.appendPhotoProposal(project.id, "local-test", { photo, proposal: { id: "v1", prompt: "façade", image: photo, createdAt: new Date().toISOString(), designBrief } });
    const reread = await createFileProjectStore(dir).getForUser(project.id, "local-test");
    assert.deepEqual(reread?.photoProposals[0].designBrief, designBrief);
    assert.equal(reread?.photo, photo); assert.equal(reread?.plan, null);
    assert.equal(await createFileProjectStore(dir).getForUser(project.id, "someone-else"), null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
