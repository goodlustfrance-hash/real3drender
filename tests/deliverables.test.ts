import test from 'node:test';
import sharp from 'sharp';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { AuthError } from '../src/lib/auth/errors.ts';
import { TEMPLATES, newDocument, emptyBrand, readBrand, readDocument, totals, issues, CURRENCIES } from '../src/lib/deliverables/model.ts';
import { createDeliverableStore } from '../src/lib/deliverables/store.ts';
import { createDeliverableHandler } from '../src/lib/deliverables/handler.ts';
import { professionalPdf } from '../src/lib/deliverables/pdf.ts';
import { renderDeliverablePage } from '../src/lib/deliverables/render.ts';
import { listPdfPages } from '../src/lib/projects/pdf-pages.ts';
import type { AccountMode } from '../src/lib/auth/account-mode.ts';
const brand = { ...emptyBrand('seller'), name: 'Mobilier Exemple', email: 'contact@example.test' };
function draft(mode: AccountMode = 'seller') {
  return { ...newDocument(mode, 'Salon du client'), client: 'Client exemple', reference: 'EX-001', before: 'original', after: 'proposal:one', priceBasis: 'HT' as const, taxRate: 20, discount: 10,
    lines: [{ id: 'sofa', name: 'Canapé', detail: 'Tissu naturel · réf. EX-S01', quantity: 2, unitPrice: 999.95 }, { id: 'table', name: 'Table', detail: '', quantity: 1, unitPrice: 149.99 }] };
}
test('devis : arrondis en centimes, remise avant TVA, TTC sans double taxation, prix manquant distinct de zéro', () => {
  const d = draft(), t = totals(d);
  assert.equal(t.subtotal, 214989); assert.equal(t.discount, 21499); assert.equal(t.tax, 38698); assert.equal(t.total, 232188);
  assert.equal(totals({ ...d, priceBasis: 'TTC' }).total, 193490);
  assert.equal(totals({ ...d, lines: [{ ...d.lines[0], unitPrice: null }] }).complete, false);
  assert.equal(totals({ ...d, lines: [{ ...d.lines[0], unitPrice: 0 }] }).complete, true);
  assert.deepEqual(issues(d, brand), []);
  assert.ok(issues({ ...d, lines: [], before: '', reference: '' }, brand).length >= 3);
});
test('validation des champs, dates, quantités, devises et rôle imposé par le serveur', () => {
  const d = draft(); assert.equal(readDocument({ ...d, mode: 'architecture' }, 'seller').mode, 'seller');
  for (const patch of [{ date: '2026-02-30' }, { date: '9999-99-99' }, { currency: '../../' }, { discount: 101 }, { taxRate: -1 }, { title: '' }, { lines: [{ ...d.lines[0], quantity: -1 }] }, { lines: [{ ...d.lines[0], unitPrice: 0.001 }] }]) assert.throws(() => readDocument({ ...d, ...patch }, 'seller'));
});
test('stockage isolé, sauvegardes concurrentes, snapshot de partage, révocation et expiration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r3d-doc-store-'));
  try {
    const s = createDeliverableStore(root), scope = { userId: 'user1', projectId: 'project1', mode: 'seller' as const };
    const results = await Promise.allSettled([s.save(scope, draft()), s.save(scope, draft())]); assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(await s.document({ ...scope, userId: 'user2' }), null); assert.equal(await s.document({ ...scope, mode: 'design' }), null);
    await assert.rejects(s.save(scope, draft())); await assert.rejects(s.document({ ...scope, projectId: '../project1' }));
    const stored = (await s.document(scope))!, pdf = Buffer.from('%PDF-original');
    const link = await s.share(scope, pdf, stored.revision);
    assert.equal((await s.shared('user1', 'project1', link.token))?.toString(), '%PDF-original');
    assert.equal(await s.shared('user2', 'project1', link.token), null);
    await s.save(scope, { ...stored, client: 'Autre nom' });
    assert.equal((await s.shared('user1', 'project1', link.token))?.toString(), '%PDF-original');
    const metaPath = join(root, 'project-deliverables/user1/project1/seller', `${link.token}.json`);
    const meta = JSON.parse(await readFile(metaPath, 'utf8')); await writeFile(metaPath, JSON.stringify({ ...meta, expiresAt: '2000-01-01' }));
    assert.equal(await s.shared('user1', 'project1', link.token), null);
    const other = await s.share(scope, pdf, stored.revision + 1); await s.revoke(scope);
    assert.equal(await s.shared('user1', 'project1', other.token), null);
    await s.saveBrand('user1', 'seller', () => brand); assert.equal((await s.brand('user2', 'seller')).name, ''); assert.equal((await s.brand('user1', 'design')).name, '');
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('API : propriété, authentification, visuels, révision et empreinte vérifiée avant partage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r3d-doc-api-'));
  try {
    const store = createDeliverableStore(root), doc = draft(), scope = { userId: 'owner', projectId: 'project', mode: 'seller' as const };
    const pdf = professionalPdf(doc, brand);
    const deps = { identity: async () => ({ userId: 'owner', mode: 'seller' as const }), project: async (id: string, user: string) => id === 'project' && user === 'owner' ? { id, name: 'Salon' } : null,
      data: async () => ({ products: [], visuals: [{ id: 'original', label: 'Original' }, { id: 'proposal:one', label: 'Après' }] }), brand: async () => brand, visual: async () => null, store, pdf: async () => pdf, png: async () => new Uint8Array([1, 2]) };
    const handler = createDeliverableHandler(deps);
    const request = (method: string, data?: unknown, id = 'project') => handler(new Request('https://test/api', { method, ...(data ? { body: JSON.stringify(data) } : {}) }), { params: Promise.resolve({ id }) });
    assert.equal((await request('GET', undefined, 'foreign')).status, 404);
    assert.equal((await createDeliverableHandler({ ...deps, identity: async () => { throw new AuthError(); } })(new Request('https://test'), { params: Promise.resolve({ id: 'project' }) })).status, 401);
    assert.equal((await request('PUT', { ...doc, after: 'proposal:foreign' })).status, 400);
    assert.equal((await request('PUT', doc)).status, 200);
    assert.equal((await request('POST', { action: 'export', format: 'pdf', revision: 0 })).status, 409);
    const exported = await request('POST', { action: 'export', format: 'pdf', revision: 1 }); assert.equal(exported.status, 200); assert.equal(exported.headers.get('Content-Type'), 'application/pdf');
    assert.equal((await request('POST', { action: 'share', revision: 1 })).status, 409);
    const fingerprint = createHash('sha256').update(pdf.bytes).digest('hex');
    assert.equal((await request('POST', { action: 'share', revision: 1, fingerprint })).status, 200);
    assert.equal((await request('DELETE')).status, 200); assert.deepEqual(await store.shares(scope), []);
    const saved = (await store.document(scope))!; await store.save(scope, { ...saved, client: '' });
    assert.equal((await request('POST', { action: 'share', revision: 2, fingerprint })).status, 400);
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('les cinq PDF contiennent le modèle, les coordonnées et les prix ; PNG lisible et pagination sans perte', async () => {
  for (const mode of Object.keys(TEMPLATES) as AccountMode[]) {
    const d = { ...draft(mode), overview: `Présentation ${mode}`, terms: 'Livraison et montage à préciser.' };
    const pdf = professionalPdf(d, brand);
    assert.equal(pdf.incomplete, false); assert.ok(pdf.bytes.subarray(0, 5).toString() === '%PDF-');
    const pages = await listPdfPages(Uint8Array.from(pdf.bytes).buffer);
    const text = pages.map(p => p.items.map(i => i.text).join(' ')).join(' ');
    assert.ok(text.includes(TEMPLATES[mode].title)); assert.ok(text.includes('Client exemple')); assert.ok(text.includes('contact@example.test')); assert.ok(text.includes('2 321,88') || text.includes('2\u00a0321,88'));
    const png = await renderDeliverablePage(pdf.bytes, 1, 0.5); assert.equal(Buffer.from(png).subarray(1,4).toString(), 'PNG');
    const pixels = await sharp(png).extract({ left: 20, top: 70, width: 250, height: 40 }).removeAlpha().raw().toBuffer();
    let light = 0; for (let i = 0; i < pixels.length; i += 3) if (pixels[i] > 210 && pixels[i+1] > 210 && pixels[i+2] > 210) light++;
    assert.ok(light > 40, 'Le titre doit réellement être peint dans le PNG, pas seulement présent dans le PDF.');
  }
  const d = draft(); d.lines = Array.from({ length: 80 }, (_, i) => ({ ...d.lines[0], id: `line-${i}`, name: `Meuble numéro ${i + 1}`, detail: 'Détail matière et finition. '.repeat(15) })); d.overview = 'Description à conserver. '.repeat(150); d.terms = 'Conditions à conserver. '.repeat(150);
  const result = professionalPdf(d, brand), pages = await listPdfPages(Uint8Array.from(result.bytes).buffer);
  assert.ok(pages.length > 10);
  const text = pages.flatMap(p => p.items.map(i => i.text)).join(' '); assert.ok(text.includes('Meuble numéro 80')); assert.ok(text.includes('Conditions à conserver.'));
  for (const page of pages) for (const item of page.items) assert.ok(item.y >= 0.02 && item.y <= 1, `Texte hors page : ${item.text}`);
});

const bankBrand = { ...brand, slogan: 'Du beau mobilier, une nouvelle façon de vivre.', defaultCurrency: 'MAD', bankHolder: 'Maison Exemple', bankName: 'Banque Exemple', bankIban: 'FR00 0000 0000 0000 0000 0000 000', bankAccount: '000000000000000000000000', bankBic: 'EXAMPLE0XXX' };
test('les cinq profils enregistrent slogan, devise et banque ; anciens profils compatibles et suppression possible', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r3d-brand-bank-'));
  try {
    const store = createDeliverableStore(root);
    for (const mode of Object.keys(TEMPLATES) as AccountMode[]) {
      const saved = await store.saveBrand('owner', mode, old => readBrand(bankBrand, old.logo, old));
      assert.equal((await store.brand('owner', mode)).slogan, bankBrand.slogan);
      assert.equal((await store.brand('owner', mode)).bankIban, bankBrand.bankIban);
      assert.equal((await store.brand('other-user', mode)).bankIban, '');
      const legacy = { name: 'Legacy', address: '', email: '', phone: '', website: '', legalInfo: '', primary: '#354d40', accent: '#d5b587', logo: null };
      // Older clients do not erase the newly introduced fields on a partial rollout.
      assert.equal(readBrand(legacy, null, saved).bankIban, bankBrand.bankIban);
      const cleared = readBrand({ ...saved, slogan: '', bankIban: '', showBankDetails: false }, null);
      assert.equal(cleared.slogan, ''); assert.equal(cleared.bankIban, ''); assert.equal(cleared.showBankDetails, false);
      await writeFile(join(root, 'professional-profiles', 'owner', mode, 'brand.json'), JSON.stringify(legacy));
      const restored = await store.brand('owner', mode);
      assert.equal(restored.slogan, TEMPLATES[mode].subtitle); assert.equal(restored.defaultCurrency, 'EUR'); assert.equal(restored.bankAccount, '');
    }
    for (const patch of [{ slogan: 'x'.repeat(161) }, { defaultCurrency: 'MAD/' }, { showBankDetails: 'false' }, { bankIban: 'x'.repeat(71) }]) assert.throws(() => readBrand({ ...bankBrand, ...patch }, null));
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('le PDF et le PNG reprennent le slogan et les coordonnées bancaires de chaque métier', async () => {
  for (const mode of Object.keys(TEMPLATES) as AccountMode[]) {
    const d = { ...draft(mode), currency: 'MAD' };
    const result = professionalPdf(d, bankBrand);
    const pages = await listPdfPages(Uint8Array.from(result.bytes).buffer);
    const cover = pages[0].items.map(i => i.text).join(' '), text = pages.flatMap(p => p.items.map(i => i.text)).join(' ');
    assert.ok(cover.includes(bankBrand.slogan)); assert.ok(!cover.includes(TEMPLATES[mode].subtitle));
    for (const value of [bankBrand.bankHolder, bankBrand.bankName, bankBrand.bankIban, bankBrand.bankAccount, bankBrand.bankBic, 'MAD']) assert.ok(text.includes(value), `Absent du PDF ${mode}: ${value}`);
    const without = professionalPdf(d, { ...bankBrand, showBankDetails: false, slogan: '' });
    const hidden = await listPdfPages(Uint8Array.from(without.bytes).buffer);
    const hiddenText = hidden.flatMap(p => p.items.map(i => i.text)).join(' ');
    assert.ok(!hiddenText.includes(bankBrand.bankIban)); assert.ok(!hiddenText.includes(bankBrand.slogan));
    if (mode === 'seller') {
      // The actual PNG must change too, not just an invisible PDF text layer.
      const displayed = await renderDeliverablePage(result.bytes, 1, .6), blank = await renderDeliverablePage(without.bytes, 1, .6);
      const crop = { left: 25, top: 65, width: 300, height: 18 };
      assert.notDeepEqual(await sharp(displayed).extract(crop).raw().toBuffer(), await sharp(blank).extract(crop).raw().toBuffer());
      const last = await renderDeliverablePage(result.bytes, result.pages, .6);
      assert.ok((await sharp(last).stats()).channels[0].stdev > 10);
    }
  }
  const long = professionalPdf(draft(), { ...bankBrand, slogan: 'Votre intérieur mérite une nouvelle histoire, des matières choisies et des meubles pensés pour vous. '.repeat(2).slice(0,160) });
  const pages = await listPdfPages(Uint8Array.from(long.bytes).buffer);
  assert.ok(pages[0].items.some(i => i.text.includes('Devis mobilier')));
  for (const page of pages) for (const item of page.items) assert.ok(item.y >= .02 && item.y <= 1);
});
test('EUR, USD, MAD et AED : devise préférée pour les nouveaux devis, conservation des devis existants', async () => {
  const root = await mkdtemp(join(tmpdir(), 'r3d-currencies-'));
  try {
    const store = createDeliverableStore(root);
    for (const currency of ['EUR', 'USD', 'MAD', 'AED']) {
      assert.ok(CURRENCIES[currency]);
      const currentBrand = { ...bankBrand, defaultCurrency: currency };
      const handler = createDeliverableHandler({ identity: async () => ({ userId: 'owner', mode: 'seller' as const }), project: async id => ({ id, name: 'Salon' }), data: async () => ({ visuals: [], products: [] }), brand: async () => currentBrand, visual: async () => null, store, pdf: async d => professionalPdf(d, currentBrand), png: async () => new Uint8Array() });
      const context = { params: Promise.resolve({ id: currency }) };
      const response = await handler(new Request('https://test'), context);
      const { document } = await response.json(); assert.equal(document.currency, currency);
      const edited = { ...draft(), currency }; await store.save({ userId: 'owner', projectId: currency, mode: 'seller' }, edited);
      currentBrand.defaultCurrency = 'CHF';
      const reload = await handler(new Request('https://test'), context); assert.equal((await reload.json()).document.currency, currency);
      const pdf = professionalPdf(edited, currentBrand); const pages = await listPdfPages(Uint8Array.from(pdf.bytes).buffer);
      const text = pages.flatMap(p => p.items.map(i => i.text)).join(' ');
      assert.ok(text.includes('2 321,88') || text.includes('2\u00a0321,88')); // Same entered prices, never implicit FX conversion.
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
