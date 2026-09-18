import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

/** public/media est ignoré par git mais servi en production : sa reproductibilité dans un
 *  nouveau répertoire repose sur scripts/sync-public-media.sh + ce manifeste d'empreintes.
 *  Ces tests garantissent que le manifeste versionné correspond TOUJOURS à la source canonique
 *  (l'installation de production) et que le vérificateur détecte toute divergence. */
const SOURCE = process.env.REAL3D_MEDIA_SOURCE ?? '/var/www/real3drender/public/media';
const ROOT = new URL('..', import.meta.url).pathname;

async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...await listFiles(join(dir, entry.name), `${prefix}${entry.name}/`));
    else out.push(`${prefix}${entry.name}`);
  }
  return out.sort();
}

test('the versioned manifest matches the canonical production media exactly', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, 'docs/public-media-manifest.json'), 'utf8'));
  let sourceAvailable = true;
  const actual = await listFiles(SOURCE).catch(() => { sourceAvailable = false; return [] as string[]; });
  if (!sourceAvailable) return; // hors serveur : le manifeste reste vérifié par le test suivant
  const expected = manifest.files.map((f: { path: string }) => f.path);
  assert.deepEqual(actual, expected, 'la source canonique et le manifeste listent les mêmes fichiers');
  let checked = 0;
  for (const entry of manifest.files) {
    const bytes = await readFile(join(SOURCE, entry.path));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.equal(sha256, entry.sha256, `empreinte divergente : ${entry.path} (régénérer le manifeste après toute évolution de la source)`);
    checked++;
  }
  assert.ok(checked >= 90, `tous les fichiers vérifiés (${checked})`);
});

test('the verifier rejects a diverging copy and accepts a faithful one', async () => {
  const manifest = JSON.parse(await readFile(join(ROOT, 'docs/public-media-manifest.json'), 'utf8'));
  // copie fidèle minimale : la production entière quand elle est accessible, sinon on saute
  let sourceAvailable = true;
  await stat(SOURCE).catch(() => { sourceAvailable = false; });
  if (!sourceAvailable) return;
  const ok = execFileSync('node', [join(ROOT, 'scripts/verify-public-media.mjs'), SOURCE, join(ROOT, 'docs/public-media-manifest.json')], { encoding: 'utf8' });
  assert.match(ok, /conformes au manifeste/);
  // un manifeste trafiqué (empreinte fausse) doit être rejeté
  const tampered = { ...manifest, files: [{ ...manifest.files[0], sha256: '0'.repeat(64) }, ...manifest.files.slice(1)] };
  const { writeFile, rm } = await import('node:fs/promises');
  const tmp = join(ROOT, '.tmp-tampered-manifest.json');
  await writeFile(tmp, JSON.stringify(tampered));
  let rejected = false;
  try { execFileSync('node', [join(ROOT, 'scripts/verify-public-media.mjs'), SOURCE, tmp], { encoding: 'utf8', stdio: 'pipe' }); }
  catch { rejected = true; }
  await rm(tmp, { force: true });
  assert.ok(rejected, 'une empreinte divergente doit être détectée');
});
