import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { DeliverableWorkspace } from '@/components/deliverables/DeliverableWorkspace';
import { getSession } from '@/lib/auth/session';
import { getProfile } from '@/lib/auth/users';
import { professionMode } from '@/lib/auth/profession-access';
import { projectStore } from '@/lib/projects/project-store';
import { professionBrand } from '@/lib/deliverables/server';
export const metadata = { title: 'Mes présentations clients — Real3DRender' };
export default async function DeliverablesPage({ searchParams }: { searchParams: Promise<{ projet?: string }> }) {
  const user = await getSession(); if (!user) redirect('/connexion?from=/livrables');
  const mode = professionMode(await getProfile(user));
  const [projects, brand, search] = await Promise.all([projectStore.list(user.userId), professionBrand(user.userId, mode), searchParams]);
  return <AppShell><DeliverableWorkspace mode={mode} userId={user.userId} initialBrand={brand} initialProject={search.projet} projects={projects.map(p => ({ id: p.id, name: p.name }))} /></AppShell>;
}
