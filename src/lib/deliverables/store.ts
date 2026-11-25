import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import type { AccountMode } from '../auth/account-mode.ts';
import { isAccountMode } from '../auth/account-mode.ts';
import { DeliverableError, emptyBrand, type Brand, type Deliverable } from './model.ts';
export interface Scope { userId: string; projectId: string; mode: AccountMode }
const safe = (v: string) => { if (!/^[a-zA-Z0-9_-]{1,100}$/.test(v)) throw new DeliverableError('Identifiant invalide.'); return v; };
async function read<T>(file: string): Promise<T | null> { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; } }
async function atomic(file: string, value: unknown) { await mkdir(join(file, '..'), { recursive: true }); const tmp = `${file}.${randomUUID()}.tmp`; try { await writeFile(tmp, JSON.stringify(value)); await rename(tmp, file); } finally { await rm(tmp, { force: true }); } }
export function createDeliverableStore(dataRoot: string) {
  const brandDir = (user: string, mode: AccountMode) => { if (!isAccountMode(mode)) throw new DeliverableError('Profil invalide.'); return join(dataRoot, 'professional-profiles', safe(user), mode); };
  const dir = (s: Scope) => { if (!isAccountMode(s.mode)) throw new DeliverableError('Profil invalide.'); return join(dataRoot, 'project-deliverables', safe(s.userId), safe(s.projectId), s.mode); };
  const locked = async <T>(directory: string, fn: () => Promise<T>): Promise<T> => {
    await mkdir(directory, { recursive: true }); const lock = join(directory, '.write-lock');
    try { await mkdir(lock); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new DeliverableError('Une sauvegarde est en cours. Réessayez dans un instant.', 409); throw e; }
    try { return await fn(); } finally { await rm(lock, { recursive: true, force: true }); }
  };
  const api = {
    async hasBrand(user: string, mode: AccountMode) { return (await read(join(brandDir(user, mode), 'brand.json'))) !== null; },
    async brand(user: string, mode: AccountMode): Promise<Brand> { return { ...emptyBrand(mode), ...await read<Partial<Brand>>(join(brandDir(user, mode), 'brand.json')) };  },
    async saveBrand(user: string, mode: AccountMode, transform: (previous: Brand) => Promise<Brand> | Brand) { return locked(brandDir(user, mode), async () => { const brand = await transform(await api.brand(user, mode)); await atomic(join(brandDir(user, mode), 'brand.json'), brand); return brand; }); },
    async document(s: Scope) { return read<Deliverable>(join(dir(s), 'document.json')); },
    async save(s: Scope, document: Deliverable) {
      return locked(dir(s), async () => { const previous = await api.document(s); if ((previous?.revision ?? 0) !== document.revision) throw new DeliverableError('Ce document a changé dans un autre onglet. Rechargez-le avant de continuer.', 409);
        const saved = { ...document, mode: s.mode, revision: document.revision + 1 }; await atomic(join(dir(s), 'document.json'), saved); return saved; });
    },
    async share(s: Scope, pdf: Buffer, revision: number) {
      return locked(dir(s), async () => {
        if ((await api.document(s))?.revision !== revision) throw new DeliverableError('Le document a changé. Actualisez votre aperçu.', 409);
        const existing = await api.shares(s); if (existing.length >= 10) throw new DeliverableError('Désactivez les liens existants avant d’en créer de nouveaux.', 409);
        const token = randomBytes(32).toString('hex'), expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
        await writeFile(join(dir(s), `${token}.pdf`), pdf, { flag: 'wx' });
        await atomic(join(dir(s), `${token}.json`), { token, revision, expiresAt });
        return { token, revision, expiresAt };
      });
    },
    async shares(s: Scope): Promise<{ token: string; revision: number; expiresAt: string }[]> {
      const entries = await readdir(dir(s)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return []; throw e; });
      const all = await Promise.all(entries.filter(f => /^[a-f0-9]{64}\.json$/.test(f)).map(f => read<{ token: string; revision: number; expiresAt: string }>(join(dir(s), f))));
      return all.filter((v): v is NonNullable<typeof v> => !!v && Date.parse(v.expiresAt) > Date.now());
    },
    async revoke(s: Scope) { return locked(dir(s), async () => { for (const entry of await readdir(dir(s))) if (/^[a-f0-9]{64}\.(json|pdf)$/.test(entry)) await rm(join(dir(s), entry), { force: true }); }); },
    async shared(userId: string, projectId: string, token: string): Promise<Buffer | null> {
      if (!/^[a-f0-9]{64}$/.test(token)) return null;
      for (const mode of ['individual', 'architecture', 'design', 'real_estate', 'seller'] as AccountMode[]) {
        const directory = dir({ userId, projectId, mode });
        const meta = await read<{ expiresAt: string }>(join(directory, `${token}.json`));
        if (meta && Date.parse(meta.expiresAt) > Date.now()) return readFile(join(directory, `${token}.pdf`));
      }
      return null;
    },
  };
  return api;
}
export type DeliverableStore = ReturnType<typeof createDeliverableStore>;
export const deliverableStore = createDeliverableStore(process.env.APP_DATA_DIR || join(process.cwd(), 'data'));
