import test from 'node:test';
import { getAppNavigation } from '../src/config/navigation.ts';
import { getFeatureStatus } from '../src/lib/feature-status.ts';
import type { AccountMode } from '../src/lib/auth/account-mode.ts';
import assert from 'node:assert/strict';
import { canAccessCabinet, createRequireArchitect, professionMode } from '../src/lib/auth/profession-access.ts';
import { createDatDownloadHandler, createDatListHandler } from '../src/lib/dat/dat-handler.ts';
import { AuthError, ForbiddenError } from '../src/lib/auth/errors.ts';
import { createCabinetReadHandler, createCabinetSaveHandler, createCabinetLogoUploadHandler } from '../src/lib/cabinet/cabinet-handler.ts';

test('seuls les profils architecture accèdent au cabinet, sans élargir le rôle historique', async () => {
  for (const accountMode of ['individual', 'design', 'real_estate', 'seller']) assert.equal(canAccessCabinet({ accountMode, accountType: 'architecte' }), false);
  assert.equal(canAccessCabinet({ accountMode: 'architecture' }), true);
  assert.equal(canAccessCabinet({ professionalRole: 'cabinet-architecture' }), true);
  assert.equal(canAccessCabinet({ accountType: 'architecte' }), false);
  assert.equal(professionMode({ professionalRole: 'decorateur' }), 'design');
  const user = { userId: 'owner', email: 'architect@example.test' };
  const requireUser = createRequireArchitect(async () => user, async () => ({ accountMode: 'seller' }));
  await assert.rejects(requireUser, ForbiddenError);
  assert.equal(await createRequireArchitect(async () => user, async () => ({ accountMode: 'architecture' }))(), user);
  const never = async (): Promise<never> => { throw new Error('NE DOIT PAS LIRE NI ÉCRIRE'); };
  assert.equal((await createCabinetReadHandler({ requireUser, get: never })()).status, 403);
  assert.equal((await createCabinetSaveHandler({ requireUser, get: never, save: never })(new Request('https://test', { method: 'PUT', body: '{}' }))).status, 403);
  assert.equal((await createCabinetLogoUploadHandler({ requireUser, putLogo: never })(new Request('https://test', { method: 'POST' }))).status, 403);
  assert.equal((await createDatDownloadHandler({ requireUser, readDat: never })(new Request('https://test'), { params: Promise.resolve({ id: 'project', version: '1' }) })).status, 403);
  assert.equal((await createDatListHandler({ requireUser, getProject: never, listDat: never })(new Request('https://test'), { params: Promise.resolve({ id: 'project' }) })).status, 403);
  assert.equal((await createCabinetReadHandler({ requireUser: async () => { throw new AuthError(); }, get: never })()).status, 401);
});

 test('navigation dédiée aux cinq métiers, cabinet visible uniquement pour les architectes', () => {
  for (const mode of ['individual', 'architecture', 'design', 'real_estate', 'seller'] as AccountMode[]) {
    const items = getAppNavigation(getFeatureStatus({}), false, mode).flatMap(g => g.items);
    assert.equal(items.some(i => i.href === '/cabinet'), mode === 'architecture');
    assert.ok(items.some(i => i.href === '/livrables'));
  }
 });
