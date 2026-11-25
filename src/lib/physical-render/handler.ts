import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { access, mkdir, readFile, readdir, stat, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { gunzip } from 'node:zlib';
import { AuthError } from '../auth/errors.ts';
import { STORAGE_QUOTA_BYTES } from '../quota/quota-store.ts';
import { MAX_SCENE_BYTES, validateScene, validateSettings, validateSky } from './validation.ts';
import type { AuthenticatedUser } from '../auth/users.ts';

const safe = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id);
const jobId = (id: string) => /^[a-f0-9-]{36}$/.test(id);
export type PhysicalJob = { id: string; status: 'queued'|'running'|'done'|'failed'|'cancelled'; phase: string; progress: number; createdAt: string; width?: number; height?: number; calculationMs?: number; sourceHash?: string };
interface Deps {
  user: () => Promise<AuthenticatedUser>;
  project: (id: string, userId: string) => Promise<unknown>;
  storageBytes: (userId: string) => Promise<number>;
  root?: string;
  available?: () => Promise<boolean>;
  launch?: (directory: string, lock: string, token: string) => Promise<number>;
}
const defaultRoot = () => process.env.RENDER_DATA_DIR || join(process.cwd(), 'data/renders');
async function available() {
  return Promise.all([
    access(join(homedir(), '.local/opt/blender-4.5.15-linux-x64/blender'), 1),
    access(join(process.cwd(), 'scripts/physical-render.py')),
    access(join(process.cwd(), 'scripts/physical-render-worker.mjs')),
    access('/usr/bin/prlimit', 1), access('/usr/bin/timeout', 1),
  ]).then(() => true, () => false);
}
function launch(directory: string, lock: string, token: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(process.cwd(), 'scripts/physical-render-worker.mjs'), directory, lock, token], {
      detached: true, stdio: 'ignore', cwd: directory,
      // No provider keys/session secrets inherited by the renderer worker.
      env: { PATH: '/usr/bin:/bin', HOME: homedir(), LANG: 'C.UTF-8', NODE_ENV: 'production' },
    });
    child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(child.pid!); });
  });
}
async function bodyWithinLimit(request: Request) {
  const limit = 30 * 1024 ** 2;
  if (Number(request.headers.get('content-length')) > limit || !request.body) throw Error('Scène trop volumineuse.');
  const reader = request.body.getReader(), chunks: Uint8Array[] = []; let length = 0;
  let expired = false;
  const deadline = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}); }, 60_000);
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; length += value.length; if (length > limit) { await reader.cancel(); throw Error('Scène trop volumineuse.'); } chunks.push(value); } }
  finally { clearTimeout(deadline); reader.releaseLock(); }
  if (expired) throw Error('Le transfert a dépassé une minute. Réessayez avec une connexion stable.');
  return new Response(Buffer.concat(chunks), { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData();
}
const publicJob = (s: PhysicalJob): PhysicalJob => ({ id: s.id, status: s.status, phase: s.phase, progress: s.progress, createdAt: s.createdAt, width: s.width, height: s.height, calculationMs: s.calculationMs, sourceHash: s.sourceHash });
async function uploadedBytes(file: File, maxOutputLength: number) {
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!file.name.endsWith('.gz')) return bytes;
  return new Promise<Buffer>((resolve, reject) => gunzip(bytes, { maxOutputLength }, (error, output) => error ? reject(Error('Le transfert compressé est invalide ou dépasse le budget de la scène.')) : resolve(output)));
}

export function createPhysicalRenderHandlers(deps: Deps) {
  const root = deps.root ?? defaultRoot(), lock = join(root, '.physical-render-lock');
  async function scope(context: { params: Promise<{ id: string }> }) {
    const user = await deps.user(), { id } = await context.params;
    if (!safe(id) || !safe(user.userId) || !await deps.project(id, user.userId)) return null;
    return { user, path: join(root, user.userId, id, 'physical') };
  }
  async function readJob(path: string, id: string) {
    if (!jobId(id)) return null;
    return readFile(join(path, id, 'status.json'), 'utf8').then(s => JSON.parse(s) as PhysicalJob, () => null);
  }
  async function acquire(token: string) {
    await mkdir(root, { recursive: true });
    try { await mkdir(lock); }
    catch {
      // Worker has an external 10-minute timeout, even if Next or its parent exits.
      const info = await stat(lock).catch(() => null);
      if (!info || Date.now() - info.mtimeMs < 15 * 60 * 1000) return false;
      await rm(lock, { recursive: true, force: true });
      try { await mkdir(lock); } catch { return false; }
    }
    try { await writeFile(join(lock, 'owner.json'), JSON.stringify({ token, startedAt: Date.now() })); }
    catch (error) { await rm(lock, { recursive: true, force: true }); throw error; }
    return true;
  }
  return {
    async GET(request: Request, context: { params: Promise<{ id: string }> }) {
      try {
        const s = await scope(context); if (!s) return new Response(null, { status: 404 });
        const url = new URL(request.url), id = url.searchParams.get('job');
        if (id) {
          const job = await readJob(s.path, id); if (!job) return new Response(null, { status: 404 });
          if (url.searchParams.has('image')) {
            if (job.status !== 'done') return new Response(null, { status: 409 });
            const bytes = await readFile(join(s.path, id, 'result.png'));
            return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', ...(url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="rendu-real3drender-${id}.png"` } : {}) } });
          }
          // Recover a crashed worker clearly instead of polling forever after a restart.
          if (['queued','running'].includes(job.status) && Date.now() - Date.parse(job.createdAt) > 11 * 60 * 1000) { job.status = 'failed'; job.phase = 'Le calcul a été interrompu. Vous pouvez préparer un nouvel essai.'; }
          return Response.json({ job: publicJob(job) }, { headers: { 'Cache-Control': 'no-store' } });
        }
        const entries = await readdir(s.path).catch(() => []);
        const jobs = (await Promise.all(entries.filter(jobId).map(id => readJob(s.path, id)))).filter((j): j is PhysicalJob => !!j).sort((a,b) => b.createdAt.localeCompare(a.createdAt));
        return Response.json({ available: await (deps.available ?? available)(), jobs: jobs.slice(0, 10).map(publicJob) }, { headers: { 'Cache-Control': 'no-store' } });
      } catch (error) { return Response.json({ error: 'Le rendu n’est pas accessible.' }, { status: error instanceof AuthError ? 401 : 500 }); }
    },
    async POST(request: Request, context: { params: Promise<{ id: string }> }) {
      let token: string | undefined, directory: string | undefined, started = false;
      try {
        const s = await scope(context); if (!s) return new Response(null, { status: 404 });
        if (!await (deps.available ?? available)()) return Response.json({ error: 'Le moteur serveur n’est pas installé.' }, { status: 503 });
        if (await deps.storageBytes(s.user.userId) + MAX_SCENE_BYTES + 20 * 1024 ** 2 > STORAGE_QUOTA_BYTES) return Response.json({ error: 'Espace de stockage insuffisant pour préparer le rendu.' }, { status: 413 });
        const candidate = randomUUID();
        if (!await acquire(candidate)) return Response.json({ error: 'Un rendu est déjà en cours sur le serveur. Réessayez après sa fin.' }, { status: 409 });
        token = candidate;
        const form = await bodyWithinLimit(request), file = form.get('scene'), sky = form.get('sky');
        if (!(file instanceof File)) throw Error('La scène 3D est requise.');
        const settings = validateSettings(JSON.parse(String(form.get('settings'))));
        const bytes = await uploadedBytes(file, MAX_SCENE_BYTES), diagnostics = await validateScene(bytes);
        let skyBytes: Buffer | undefined;
        if (sky instanceof File) { skyBytes = await uploadedBytes(sky, 512 * 256 * 4 + 128); validateSky(skyBytes); }
        const id = randomUUID(); directory = join(s.path, id);
        await mkdir(directory, { recursive: true });
        const status: PhysicalJob = { id, status: 'queued', phase: 'Scène reçue par le serveur', progress: 0, createdAt: new Date().toISOString(), sourceHash: createHash('sha256').update(bytes).digest('hex') };
        await Promise.all([writeFile(join(directory, 'scene.glb'), bytes), writeFile(join(directory, 'settings.json'), JSON.stringify(settings)), writeFile(join(directory, 'status.json'), JSON.stringify(status)), writeFile(join(directory, 'source-proof.json'), JSON.stringify(diagnostics)), ...(skyBytes ? [writeFile(join(directory, 'sky.hdr'), skyBytes)] : [])]);
        await (deps.launch ?? launch)(directory, lock, token); started = true;
        return Response.json({ job: publicJob(status) }, { status: 202 });
      } catch (error) {
        return Response.json({ error: error instanceof AuthError ? 'Connectez-vous pour créer un rendu.' : error instanceof Error ? error.message : 'Le rendu n’a pas pu démarrer.' }, { status: error instanceof AuthError ? 401 : 400 });
      } finally {
        if (token && !started) { if (directory) await rm(directory, { recursive: true, force: true }); await rm(lock, { recursive: true, force: true }); }
      }
    },
    async DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
      try {
        const s = await scope(context); if (!s) return new Response(null, { status: 404 });
        const id = new URL(request.url).searchParams.get('job') ?? '', job = await readJob(s.path, id);
        if (!job) return new Response(null, { status: 404 });
        if (['queued','running'].includes(job.status)) await writeFile(join(s.path, id, 'cancel'), '1');
        return Response.json({ cancelling: ['queued','running'].includes(job.status) });
      } catch (error) { return new Response(null, { status: error instanceof AuthError ? 401 : 500 }); }
    },
  };
}
