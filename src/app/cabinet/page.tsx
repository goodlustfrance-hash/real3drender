import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { getSession } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { cabinetStore } from "@/lib/cabinet/cabinet-store";
import { datStore } from "@/lib/dat/dat-store";
import { CabinetWorkspace } from "@/components/cabinet/CabinetWorkspace";

// Rubrique « Cabinet d'architecture ». Volontairement une page à part, et non un onglet de
// /parametres : ce qu'on y fait n'est pas un réglage de compte mais une PRODUCTION de documents —
// l'identité qui les signe, le DAT lui-même, et l'historique de ses versions.
export const metadata = { title: "Cabinet d'architecture — Real3DRender" };

export default async function CabinetPage() {
  const user = await getSession();
  if (!user) redirect("/connexion?from=/cabinet");

  const [identity, projects, versions] = await Promise.all([
    cabinetStore.get(user.userId),
    projectStore.list(user.userId),
    datStore.listForUser(user.userId),
  ]);

  return <AppShell>
    <PageHeader eyebrow="Cabinet d'architecture" title="Documents techniques" description="L'identité de votre cabinet et la production du Document Architecture Technique de vos projets." />
    <CabinetWorkspace
      initialIdentity={identity}
      projects={projects.map((project) => ({ id: project.id, name: project.name, updatedAt: project.updatedAt, hasPlan: project.plan !== null }))}
      initialVersions={versions}
    />
  </AppShell>;
}
