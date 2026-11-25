import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAccountCreditsHandler } from "../src/lib/credits/credit-handler.ts";
import { estimateCredits } from "../src/lib/credits/credit-pricing.ts";

const isolated = await mkdtemp(join(tmpdir(), "r3d-credit-choice-"));
process.env.CREDITS_DATA_DIR = join(isolated, "credits");
process.env.QUOTA_DATA_DIR = join(isolated, "quotas");
process.env.PROVIDER_CONFIG_PATH = join(isolated, "providers.json");
process.env.AUTH_SESSION_SECRET = "isolated-credit-choice-test-secret";
process.env.PHOTO_REDESIGN_PROVIDER = "openrouter";
process.env.IMAGE_RENDER_PROVIDER = "openrouter";
process.env.OPENROUTER_API_KEY = "isolated-key-no-network";
const { creditGate, creditSnapshot } = await import("../src/lib/credits/credit-service.ts");
const { creditStore } = await import("../src/lib/credits/credit-store.ts");
const { savePlatformSettings, setPersonalProviderConfig, resetProviderConfigStoreForTests } = await import("../src/lib/ai-guard/provider-config-store.ts");
resetProviderConfigStoreForTests(process.env.PROVIDER_CONFIG_PATH);
const first = "google/gemini-2.5-flash-image", second = "google/gemini-3.1-flash-image";
savePlatformSettings({ capabilities: {}, quotas: {}, creditPrices: { "photo-redesign": { models: { [first]: 3, [second]: 8 } }, "image-render": { models: { [first]: 4, [second]: 10 } } } }, "test-admin");

test("le coût du choix manuel est identique à la réservation puis au débit réel", async () => {
  await creditStore.grant("choice-owner", 100, { actor: "test-admin" });
  setPersonalProviderConfig("choice-owner", "photo-redesign", "google", "test-personal-unused");
  for (const [model, amount] of [[first, 3], [second, 8]] as const) {
    const snapshot = await creditSnapshot("choice-owner", 50, { capability: "photo-redesign", source: "credits", provider: "openrouter", model });
    const quoted = snapshot.capabilities.find(entry => entry.capability === "photo-redesign")!;
    assert.equal(quoted.model, model);
    assert.equal(quoted.personalKey, false, "posséder une autre clé ne change pas la source sélectionnée");
    assert.deepEqual(quoted.estimate, { kind: "exact", credits: amount, reserve: amount });
    const hold = await creditGate.reserve({ userId: "choice-owner", capability: "photo-redesign", reference: model, model, personalKey: false });
    assert.equal(hold.status, "reserved");
    if (hold.status !== "reserved") throw Error("reservation missing");
    assert.equal(hold.credits, amount);
    await creditGate.commit({ userId: "choice-owner", reservationId: hold.reservationId, capability: "photo-redesign", provider: "openrouter", model });
  }
  const account = await creditStore.get("choice-owner");
  assert.equal(account.balance, 89);
  assert.equal(account.held, 0);
  assert.deepEqual(account.entries.filter(entry => entry.kind === "debit").map(entry => entry.credits).sort(), [3, 8]);
});
test("le choix personnel résolu ne réserve aucun crédit", async () => {
  const hold = await creditGate.reserve({ userId: "choice-owner", capability: "photo-redesign", reference: "personal", model: second, personalKey: true });
  assert.deepEqual(hold, { status: "skipped", reason: "personal-key", credits: 0 });
});
test("un modèle choisi sans tarif ne prend pas le prix d'un autre modèle", () => {
  assert.deepEqual(estimateCredits({ "photo-redesign": { models: { [first]: 3 } } }, "photo-redesign", { model: second }), { kind: "unavailable" });
});
test("la requête d'estimation transmet le choix validé et utilise uniquement le propriétaire connecté", async () => {
  const calls: unknown[] = [];
  const handler = createAccountCreditsHandler({ requireUser: async () => ({ userId: "owner", email: "owner@example.test" }), snapshot: async (id, selection) => {
    calls.push({ id, selection }); return { balance: 25, held: 0, entries: [], capabilities: [], period: "2026-09" };
  } });
  assert.equal((await handler(new Request(`http://local/api/account/credits?userId=someone-else&capability=photo-redesign&provider=openrouter&model=${second}&source=credits`))).status, 200);
  assert.deepEqual(calls, [{ id: "owner", selection: { capability: "photo-redesign", provider: "openrouter", model: second, source: "credits" } }]);
  assert.equal((await handler(new Request("http://local/api/account/credits?capability=photo-redesign&provider=unknown"))).status, 400);
  assert.equal((await handler(new Request("http://local/api/account/credits?capability=unknown"))).status, 400);
  assert.equal(calls.length, 1);
});

test('video estimate follows the chosen model and a personal key integrated in another workshop',async()=>{
  setPersonalProviderConfig('video-owner','image-render','openrouter','fake-shared-key');
  const selection={capability:'video' as const,source:'personal' as const,provider:'openrouter',model:'google/veo-3.1'};
  const snapshot=await creditSnapshot('video-owner',50,selection),entry=snapshot.capabilities.find(v=>v.capability==='video')!;
  assert.equal(entry.personalKey,true);assert.equal(entry.model,'google/veo-3.1');
  let received:unknown;
  const handler=createAccountCreditsHandler({requireUser:async()=>({userId:'video-owner',email:'test@example.test'}),snapshot:async(_id,value)=>{received=value;return snapshot;}});
  const response=await handler(new Request('http://local/api/account/credits?capability=video&source=personal&provider=fal&model=fal-ai/kling-video/v3/pro/image-to-video'));
  assert.equal(response.status,200);assert.deepEqual(received,{capability:'video',source:'personal',provider:'fal',model:'fal-ai/kling-video/v3/pro/image-to-video'});
});
