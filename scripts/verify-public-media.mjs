#!/usr/bin/env node
// Vérifie qu'un répertoire public/media correspond exactement au manifeste d'empreintes
// versionné (docs/public-media-manifest.json). Utilisé par scripts/sync-public-media.sh et
// par tests/public-media-manifest.test.ts — même code de vérification partout.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

async function list(dir, prefix = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...await list(join(dir, entry.name), `${prefix}${entry.name}/`));
    else out.push(`${prefix}${entry.name}`);
  }
  return out.sort();
}

const target = process.argv[2];
const manifestPath = process.argv[3];
if (!target || !manifestPath) { console.error('usage: verify-public-media.mjs <media_dir> <manifest.json>'); process.exit(2); }

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const files = await list(target);
const problems = [];
const expected = new Set(manifest.files.map(f => f.path));
for (const path of files) {
  if (!expected.has(path)) { problems.push(`fichier non répertorié : ${path}`); continue; }
  const bytes = await readFile(join(target, path));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const entry = manifest.files.find(f => f.path === path);
  if (entry.sha256 !== sha256) problems.push(`empreinte différente : ${path}`);
}
for (const entry of manifest.files) {
  try { await stat(join(target, entry.path)); } catch { problems.push(`fichier manquant : ${entry.path}`); }
}
if (problems.length) {
  for (const p of problems) console.error(`[media] ${p}`);
  process.exit(1);
}
console.log(`[media] ${files.length} fichiers conformes au manifeste (${manifest.generatedAt}, total ${manifest.totalBytes} octets)`);
