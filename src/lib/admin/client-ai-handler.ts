import { AuthError, ForbiddenError } from '../auth/errors.ts';
import { parseClientAiPolicy, validClientId, type ClientAiPolicy } from '../ai-guard/client-ai-policy.ts';
interface Dependencies {
  admin: () => Promise<{ userId: string }>;
  superAdmin: () => Promise<{ userId: string }>;
  exists: (id: string) => Promise<boolean>;
  view: (id: string) => Promise<unknown>;
  save: (id: string, policy: ClientAiPolicy, actor: string) => Promise<unknown>;
}
export function createClientAiHandler(deps: Dependencies) {
  return async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const actor = await (request.method === 'GET' ? deps.admin : deps.superAdmin)();
      const { id } = await context.params;
      if (!validClientId(id) || !(await deps.exists(id))) return Response.json({ error: 'Compte introuvable.' }, { status: 404 });
      if (request.method === 'PATCH') {
        const raw = await request.text();
        if (raw.length > 2048) return Response.json({ error: 'Demande trop volumineuse.' }, { status: 413 });
        const policy = parseClientAiPolicy(JSON.parse(raw));
        if (!policy) return Response.json({ error: 'Réglages invalides. Les quotas doivent être des entiers entre 0 et 100 000.' }, { status: 400 });
        await deps.save(id, policy, actor.userId);
      } else if (request.method !== 'GET') return new Response(null, { status: 405 });
      return Response.json(await deps.view(id), { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      if (error instanceof ForbiddenError) return Response.json({ error: 'Seul le super administrateur peut modifier les accès IA des clients.' }, { status: 403 });
      if (error instanceof AuthError) return Response.json({ error: 'Connexion requise.' }, { status: 401 });
      if (error instanceof SyntaxError) return Response.json({ error: 'Demande invalide.' }, { status: 400 });
      return Response.json({ error: 'Les réglages IA n’ont pas pu être chargés ou enregistrés.' }, { status: 503 });
    }
  };
}
