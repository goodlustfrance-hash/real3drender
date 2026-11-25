import { createHash } from 'node:crypto';
import type { AccountMode } from '../auth/account-mode.ts';
import { AuthError } from '../auth/errors.ts';
import { DeliverableError, issues, newDocument, readDocument, type Brand, type ProductOption, type VisualOption } from './model.ts';
import type { DeliverableStore } from './store.ts';
export const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export const json = (value: unknown, status = 200) => Response.json(value, { status, headers: privateHeaders });
export function failure(error: unknown) {
  if (error instanceof AuthError) return json({ error: 'Connectez-vous pour accéder à vos documents.' }, 401);
  if (error instanceof DeliverableError) return json({ error: error.message }, error.status);
  if (error instanceof SyntaxError) return json({ error: 'Demande invalide.' }, 400);
  return json({ error: 'Le document n’a pas pu être préparé. Réessayez.' }, 500);
}
export async function body(request: Request) { const text = await request.text(); if (text.length > 100000) throw new DeliverableError('Document trop volumineux.', 413); return JSON.parse(text); }
export function createDeliverableHandler<Project extends { id: string; name: string }>(deps: {
  identity: () => Promise<{ userId: string; mode: AccountMode }>;
  project: (id: string, userId: string) => Promise<Project | null>;
  data: (project: Project) => Promise<{ visuals: VisualOption[]; products: ProductOption[] }>;
  brand: (userId: string, mode: AccountMode) => Promise<Brand>;
  visual: (project: Project, id: string) => Promise<Buffer | null>;
  store: DeliverableStore;
  pdf: (document: ReturnType<typeof readDocument>, brand: Brand, project: Project) => Promise<{ bytes: Buffer; pages: number }>;
  png: (bytes: Buffer, page: number) => Promise<Uint8Array>;
}) {
  return async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const { userId, mode } = await deps.identity(), { id } = await context.params;
      const project = await deps.project(id, userId);
      if (!project) return json({ error: 'Projet introuvable.' }, 404);
      const scope = { userId, projectId: id, mode };
      if (request.method === 'GET') {
        const image = new URL(request.url).searchParams.get('image');
        if (image) { const bytes = await deps.visual(project, image); if (!bytes) return json({ error: 'Image introuvable.' }, 404); return new Response(new Uint8Array(bytes), { headers: { ...privateHeaders, 'Content-Type': 'image/jpeg' } }); }
        const [data, saved, brand, shares] = await Promise.all([deps.data(project), deps.store.document(scope), deps.brand(userId, mode), deps.store.shares(scope)]);
        return json({ ...data, document: saved ?? newDocument(mode, project.name, data.visuals, brand.defaultCurrency), brand, shares });
      }
      if (request.method === 'DELETE') { await deps.store.revoke(scope); return json({ shares: [] }); }
      const input = await body(request);
      if (request.method === 'PUT') {
        const document = readDocument(input, mode), data = await deps.data(project);
        for (const selected of [document.before, document.after].filter(Boolean)) if (!data.visuals.some(v => v.id === selected)) throw new DeliverableError('Sélectionnez un visuel de ce projet.');
        return json({ document: await deps.store.save(scope, document) });
      }
      const document = await deps.store.document(scope);
      if (!document || document.revision !== input.revision) throw new DeliverableError('Enregistrez le document, puis actualisez son aperçu.', 409);
      if (!['export', 'share'].includes(input.action)) throw new DeliverableError('Action inconnue.');
      const brand = await deps.brand(userId, mode), missing = issues(document, brand);
      if (input.action === 'share' && missing.length) throw new DeliverableError(missing.join(' '));
      const pdf = await deps.pdf(document, brand, project);
      const fingerprint = createHash('sha256').update(pdf.bytes).digest('hex');
      if (input.action === 'share' && input.fingerprint !== fingerprint) throw new DeliverableError('Le contenu ou l’identité a changé. Actualisez et relisez l’aperçu.', 409);
      if (input.action === 'share') return json({ share: await deps.store.share(scope, pdf.bytes, document.revision) });
      if (!['pdf', 'png'].includes(input.format)) throw new DeliverableError('Format inconnu.');
      const page = input.page ?? 1;
      if (!Number.isInteger(page) || page < 1 || page > pdf.pages) throw new DeliverableError('Page invalide.');
      const bytes = input.format === 'png' ? await deps.png(pdf.bytes, page) : new Uint8Array(pdf.bytes);
      return new Response(bytes as BodyInit, { headers: { ...privateHeaders, 'Content-Type': input.format === 'png' ? 'image/png' : 'application/pdf', 'Content-Disposition': `attachment; filename="presentation-real3drender-${id}.${input.format}"`, 'X-Document-Fingerprint': fingerprint, 'X-Document-Pages': String(pdf.pages), 'X-Document-Draft': missing.length ? 'true' : 'false' } });
    } catch (error) { return failure(error); }
  };
}
