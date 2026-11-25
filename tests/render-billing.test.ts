import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { createFileCreditStore } from "../src/lib/credits/credit-store.ts";
import { createRenderHandler } from "../src/lib/render/render-handler.ts";
import { createRenderEvidenceStore } from "../src/lib/render/render-evidence-store.ts";
import { createFileRenderStore } from "../src/lib/render/render-store.ts";
import { createRateLimiter } from "../src/lib/ai-guard/rate-limiter.ts";
import { inspectRenderFraming } from "../src/lib/render/geometry-validation.ts";
import { messageForRenderResponse } from "../src/lib/render/render-messages.ts";
import { renderSourceFixture } from "./fixtures/render-source.ts";
import type { ProjectPlan } from "../src/types/index.ts";

test("rejected delivery refunds the real ledger once; provider expense is retained; success remains billable", async () => {
  const dir = await mkdtemp(join(tmpdir(), "r3d-render-billing-"));
  try {
    const ledger = createFileCreditStore(join(dir, "credits")), input = await renderSourceFixture();
    await ledger.grant("u", 100, { actor: "test" });
    let calls = 0, commits = 0, output = await renderSourceFixture(12);
    const logs: Array<{ success: boolean; costUsd?: number }> = [];
    const handler = createRenderHandler({
      requireUser: async () => ({ userId: "u", email: "test@example.com" }),
      projects: { getForUser: async () => ({ plan: {} as ProjectPlan }) },
      rateLimit: createRateLimiter().rateLimit,
      consumeQuota: async () => ({ allowed: true, used: 1, limit: 10, remaining: 9, period: "2026-10" }),
      getStorageBytes: async () => 0,
      evidence: createRenderEvidenceStore(join(dir, "evidence")), renders: createFileRenderStore(join(dir, "renders")),
      credits: {
        reserve: async p => {
          if (p.personalKey) return { status: "skipped", reason: "personal-key", credits: 0 };
          const held = await ledger.reserve({ ...p, credits: 6 });
          assert.ok(held.status === "reserved" || held.status === "reused");
          return { status: "reserved", reservationId: held.reservationId, credits: 6 };
        },
        commit: async p => { commits++; await ledger.commit({ ...p, credits: 6 }); },
        release: async p => { await ledger.release(p); },
      },
      providerFactory: selection => ({ source: selection.source === "personal" ? "personal" : "platform", provider: { render: async () => { calls++; return { image: output.referenceImage, providerName: "mock", costUsd: .104 }; } } }),
      log: entry => logs.push(entry),
    });
    const request = (id: string, source = "credits") => handler(new Request("http://local/render", { method: "POST", body: JSON.stringify({ ...input, source, provider: "openrouter", requestId: id }) }), { params: Promise.resolve({ id: "p" }) });
    const rejected = await request("rejected"), body = await rejected.json();
    assert.equal(rejected.status, 422); assert.equal(body.code, "RENDER_GEOMETRY_REJECTED");
    assert.equal(body.billing.platformCredits, "not-charged"); assert.equal(body.costUsd, .104);
    let account = await ledger.get("u");
    assert.equal(account.balance, 100); assert.equal(account.held, 0); assert.equal(commits, 0);
    assert.equal(account.entries.filter(e => e.kind === "refund").length, 1);
    assert.equal(account.entries.filter(e => e.kind === "debit").length, 0);
    assert.equal((await request("rejected")).status, 409); assert.equal(calls, 1);
    assert.equal((await ledger.get("u")).balance, 100);
    const personal = await (await request("personal", "personal")).json();
    assert.equal(personal.billing.source, "personal"); assert.equal(personal.billing.providerMayCharge, true);
    assert.equal((await ledger.get("u")).balance, 100); assert.equal(commits, 0);
    assert.ok(logs.every(l => !l.success && l.costUsd === .104));
    output = input;
    assert.equal((await request("success")).status, 200);
    account = await ledger.get("u");
    assert.equal(account.balance, 94); assert.equal(account.held, 0); assert.equal(commits, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a distant building is stopped before provider resolution, quota, reservation or a paid call", async () => {
  const input = await renderSourceFixture();
  for (const field of ["depth", "normal", "segmentation"] as const) {
    const bytes = await sharp(Buffer.from(input.geometryGuides![field].split(",")[1], "base64")).resize(38, 38, { kernel: "nearest" }).extend({ top: 77, bottom: 77, left: 77, right: 77, background: field === "segmentation" ? "black" : "white" }).png().toBuffer();
    input.geometryGuides![field] = `data:image/png;base64,${bytes.toString("base64")}`;
  }
  input.referenceImage = input.geometryGuides!.normal;
  assert.equal((await inspectRenderFraming(input)).tooSmall, true);
  const forbidden = async () => { assert.fail("must not reach a billable operation"); };
  const handler = createRenderHandler({ requireUser: async () => ({ userId: "u", email: "test@example.com" }), projects: { getForUser: async () => ({ plan: {} as ProjectPlan }) }, rateLimit: createRateLimiter().rateLimit, consumeQuota: forbidden, getStorageBytes: forbidden, providerFactory: () => { assert.fail("must not resolve a provider"); }, credits: { reserve: forbidden, commit: forbidden, release: forbidden }, renders: { save: forbidden }, log: () => {} });
  const response = await handler(new Request("http://local/render", { method: "POST", body: JSON.stringify({ ...input, source: "credits", provider: "openrouter" }) }), { params: Promise.resolve({ id: "p" }) });
  assert.equal(response.status, 422); assert.equal((await response.json()).code, "RENDER_FRAMING_TOO_WIDE");
  assert.match(messageForRenderResponse(422, "RENDER_FRAMING_TOO_WIDE"), /Aucun appel IA lancé/);
});

test("billing copy distinguishes platform credits from the provider bill without claiming a provider refund", () => {
  const message = messageForRenderResponse(422, "RENDER_GEOMETRY_REJECTED", { platformCredits: "not-charged", source: "personal" });
  assert.match(message, /Aucun crédit Real3DRender débité/); assert.match(message, /fournisseur peut toutefois être facturé/);
  assert.equal(messageForRenderResponse(422, "RENDER_GEOMETRY_REJECTED"), "Architecture modifiée — résultat rejeté");
});

test("an already-paid request cannot call the provider again when its evidence archive is unavailable", async () => {
  const input = await renderSourceFixture();
  const forbidden = async () => { assert.fail("must not bill or generate an already-paid request"); };
  const handler = createRenderHandler({
    requireUser: async () => ({ userId: "u", email: "test@example.com" }),
    projects: { getForUser: async () => ({ plan: {} as ProjectPlan }) },
    rateLimit: createRateLimiter().rateLimit,
    consumeQuota: async () => ({ allowed: true, used: 1, limit: 10, remaining: 9, period: "2026-10" }),
    getStorageBytes: async () => 0,
    providerFactory: () => ({ source: "platform", provider: { render: forbidden } }),
    credits: { reserve: async () => ({ status: "skipped", reason: "already-paid", credits: 6 }), commit: forbidden, release: forbidden },
    renders: { save: forbidden }, log: () => {},
  });
  const response = await handler(new Request("http://local/render", { method: "POST", body: JSON.stringify({ ...input, source: "credits", provider: "openrouter", requestId: "already-paid" }) }), { params: Promise.resolve({ id: "p" }) });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "RENDER_JOB_EXISTS");
});
