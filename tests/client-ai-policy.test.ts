import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClientAiPolicyStore, parseClientAiPolicy, clientAiAccessResponse } from '../src/lib/ai-guard/client-ai-policy.ts';
import { createClientAiHandler } from '../src/lib/admin/client-ai-handler.ts';
import { createFileQuotaStore } from '../src/lib/quota/quota-store.ts';
import { ForbiddenError, AuthError } from '../src/lib/auth/errors.ts';
const policy = { platformAllowed: false, personalAllowed: true, limits: { video: 2 } };
test('client policy persists separately, inherits unset limits and rejects unsafe input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'r3d-ai-policy-'));
  try {
    const store = createClientAiPolicyStore(dir);
    assert.equal(store.get('a').platformAllowed, true);
    await store.set('a', policy, 'admin');
    assert.deepEqual(createClientAiPolicyStore(dir).get('a').limits, { video: 2 });
    assert.equal(store.get('b').platformAllowed, true);
    assert.equal(clientAiAccessResponse('a', 'platform', store)?.status, 403);
    assert.equal(clientAiAccessResponse('a', 'personal', store), null);
    assert.equal(clientAiAccessResponse('b', 'platform', store), null);
    assert.equal(store.get('a').updatedBy, 'admin');
    assert.throws(() => store.get('../escape'));
    for (const bad of [{ ...policy, userId: 'b' }, { ...policy, limits: { video: -1 } }, { ...policy, limits: { video: 1.5 } }, { ...policy, limits: { fake: 4 } }]) assert.equal(parseClientAiPolicy(bad), null);
    await writeFile(join(dir, 'a.json'), '{broken');
    assert.throws(() => store.get('a'), 'corrupt data must not reopen client access');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('client controls require super admin, bind to the path account and reject unknown accounts', async () => {
  let writes = 0;
  const deps = { admin: async () => ({ userId: 'reader' }), superAdmin: async () => ({ userId: 'super' }), exists: async (id: string) => id === 'client-a', view: async (id: string) => ({ id }), save: async (id: string, p: unknown, actor: string) => { assert.equal(id, 'client-a'); assert.equal(actor, 'super'); assert.deepEqual(p, policy); writes++; } };
  const request = () => new Request('https://local/api', { method: 'PATCH', body: JSON.stringify(policy) });
  const context = { params: Promise.resolve({ id: 'client-a' }) };
  assert.equal((await createClientAiHandler(deps)(request(), context)).status, 200);
  assert.equal(writes, 1);
  for (const [error, status] of [[new AuthError(), 401], [new ForbiddenError(), 403]] as const) assert.equal((await createClientAiHandler({ ...deps, superAdmin: async () => { throw error; } })(request(), context)).status, status);
  assert.equal(writes, 1);
  assert.equal((await createClientAiHandler(deps)(request(), { params: Promise.resolve({ id: 'missing' }) })).status, 404);
  assert.equal(writes, 1);
});
test('parallel calls across quota stores cannot lose counts or exceed a client limit', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'r3d-quota-concurrent-'));
  try {
    const a = createFileQuotaStore(dir), b = createFileQuotaStore(dir);
    const results = await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 2 ? a : b).consume('client', i % 3 ? 'video' : 'image-render', 5)));
    assert.equal(results.filter(x => x.allowed).length, 10);
    const usage = await a.getUsage('client', { video: 5, 'image-render': 5, imagine: 3, 'plan-analysis': 3, 'photo-redesign': 3 });
    assert.equal(usage.capabilities.video.used, 5); assert.equal(usage.capabilities['image-render'].used, 5);
    await writeFile(join(dir, 'client.json'), '{broken');
    await assert.rejects(a.consume('client', 'video', 50));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
