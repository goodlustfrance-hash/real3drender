import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileQuotaStore } from "../src/lib/quota/quota-store.ts";

async function freshStore(clock?: () => number) {
  const dir = await mkdtemp(join(tmpdir(), "r3d-quota-store-"));
  return createFileQuotaStore(dir, clock);
}

test("consume() autorise et incrémente tant que la limite n'est pas atteinte", async () => {
  const store = await freshStore();
  const first = await store.consume("user-1", "video", 3);
  assert.deepEqual(first, { allowed: true, used: 1, limit: 3, remaining: 2, period: first.period });
  const second = await store.consume("user-1", "video", 3);
  assert.equal(second.used, 2);
  assert.equal(second.remaining, 1);
});

test("consume() refuse une fois la limite atteinte, sans jamais dépasser la limite", async () => {
  const store = await freshStore();
  await store.consume("user-1", "video", 2);
  await store.consume("user-1", "video", 2);
  const third = await store.consume("user-1", "video", 2);
  assert.equal(third.allowed, false);
  assert.equal(third.remaining, 0);
  const usage = await store.getUsage("user-1", { "plan-analysis": 1, imagine: 1, "image-render": 1, "photo-redesign": 1, video: 2 });
  assert.equal(usage.capabilities.video.used, 2);
});

test("consume() refusé n'incrémente PAS le compteur (aucune mutation au-delà de la limite)", async () => {
  const store = await freshStore();
  await store.consume("user-1", "video", 1);
  await store.consume("user-1", "video", 1);
  await store.consume("user-1", "video", 1);
  const usage = await store.getUsage("user-1", { "plan-analysis": 1, imagine: 1, "image-render": 1, "photo-redesign": 1, video: 1 });
  assert.equal(usage.capabilities.video.used, 1);
});

test("les quotas sont isolés par utilisateur : consommer pour user-1 n'affecte jamais user-2", async () => {
  const store = await freshStore();
  await store.consume("user-1", "image-render", 1);
  const usageUser2 = await store.getUsage("user-2", { "plan-analysis": 1, imagine: 1, "image-render": 1, "photo-redesign": 1, video: 1 });
  assert.equal(usageUser2.capabilities["image-render"].used, 0);
  assert.equal(usageUser2.capabilities["image-render"].remaining, 1);
});

test("les quotas sont isolés par capacité : consommer 'video' n'affecte jamais 'photo-redesign' pour le même utilisateur", async () => {
  const store = await freshStore();
  await store.consume("user-1", "video", 5);
  const usage = await store.getUsage("user-1", { "plan-analysis": 5, imagine: 5, "image-render": 5, "photo-redesign": 5, video: 5 });
  assert.equal(usage.capabilities["photo-redesign"].used, 0);
  assert.equal(usage.capabilities.video.used, 1);
});

test("le quota se réinitialise à un nouveau mois calendaire (horloge injectée)", async () => {
  let now = Date.parse("2026-08-15T00:00:00Z");
  const store = await freshStore(() => now);
  await store.consume("user-1", "video", 1);
  const exhausted = await store.consume("user-1", "video", 1);
  assert.equal(exhausted.allowed, false);

  now = Date.parse("2026-09-01T00:00:00Z");
  const afterReset = await store.consume("user-1", "video", 1);
  assert.equal(afterReset.allowed, true);
  assert.equal(afterReset.used, 1);
});

test("getUsage() ne mute jamais l'état (appel en lecture seule)", async () => {
  const store = await freshStore();
  await store.consume("user-1", "video", 3);
  await store.getUsage("user-1", { "plan-analysis": 3, imagine: 3, "image-render": 3, "photo-redesign": 3, video: 3 });
  await store.getUsage("user-1", { "plan-analysis": 3, imagine: 3, "image-render": 3, "photo-redesign": 3, video: 3 });
  const usage = await store.getUsage("user-1", { "plan-analysis": 3, imagine: 3, "image-render": 3, "photo-redesign": 3, video: 3 });
  assert.equal(usage.capabilities.video.used, 1);
});

test("getUsage() pour un utilisateur sans aucune consommation renvoie tout à zéro, jamais une exception", async () => {
  const store = await freshStore();
  const usage = await store.getUsage("jamais-vu", { "plan-analysis": 10, imagine: 10, "image-render": 10, "photo-redesign": 10, video: 10 });
  for (const capability of Object.values(usage.capabilities)) assert.equal(capability.used, 0);
});
