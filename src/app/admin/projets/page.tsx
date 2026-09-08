import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { adminListAllProjects } from "@/lib/projects/project-store";
import { listUsersForAdmin } from "@/lib/auth/users";
import { getAccountUsage, formatBytes } from "@/lib/account-usage";
import { sourceTypeLabel } from "@/lib/projects/project-types";

export default async function AdminProjectsPage() {
  const [projects, users] = await Promise.all([adminListAllProjects(), listUsersForAdmin()]);
  const emailByUserId = new Map(users.map((user) => [user.id, user.email]));
  return (
    <>
      <BackLink href="/admin" label="Retour au dashboard admin" />
      <PageHeader eyebrow="Console Admin" title="Projets" description={`${projects.length} projet${projects.length > 1 ? "s" : ""}, tous utilisateurs confondus — lecture seule.`} />
      <div className="settings-list">
        {projects.map((project) => (
          <ProjectRow key={project.id} project={project} owner={emailByUserId.get(project.userId) ?? (project.userId === "bootstrap-user" ? "(compte bootstrap)" : "(compte supprimé)")} />
        ))}
        {projects.length === 0 && <Card className="setting-row"><p>Aucun projet pour l&apos;instant.</p></Card>}
      </div>
    </>
  );
}

async function ProjectRow({ project, owner }: { project: Awaited<ReturnType<typeof adminListAllProjects>>[number]; owner: string }) {
  const usage = await getAccountUsage(project.userId, [project.id]);
  return <Card className="setting-row">
    <div>
      <h3>{project.name}</h3>
      <p>{sourceTypeLabel(project.sourceType)} · {owner} · {new Date(project.updatedAt).toLocaleDateString("fr-FR")} · {formatBytes(usage.bytesUsed)}</p>
    </div>
    <span className={`badge ${project.plan !== null || project.photo !== null ? "badge-green" : "badge-neutral"}`}>{project.plan !== null || project.photo !== null ? "Scène active" : "Vide"}</span>
  </Card>;
}
