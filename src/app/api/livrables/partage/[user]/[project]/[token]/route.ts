import { deliverableStore } from '@/lib/deliverables/store';
import { projectStore } from '@/lib/projects/project-store';
export const runtime = 'nodejs';
export async function GET(_request: Request, context: { params: Promise<{ user: string; project: string; token: string }> }) {
  const { user, project, token } = await context.params;
  const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(user) || !/^[a-zA-Z0-9_-]{1,100}$/.test(project) || !/^[a-f0-9]{64}$/.test(token)) return new Response('Lien indisponible.', { status: 404, headers });
  if (!await projectStore.getForUser(project, user)) return new Response('Lien indisponible.', { status: 404, headers });
  const bytes = await deliverableStore.shared(user, project, token);
  if (!bytes) return new Response('Ce lien a expiré ou a été désactivé.', { status: 404, headers });
  return new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="presentation-real3drender.pdf"' } });
}
