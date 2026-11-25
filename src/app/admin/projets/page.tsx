import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { adminListAllProjects } from "@/lib/projects/project-store";
import { listUsersForAdmin } from "@/lib/auth/users";
import { getAccountUsage, formatBytes } from "@/lib/account-usage";
import { sourceTypeLabel } from "@/lib/projects/project-types";

export default async function AdminProjectsPage() {
  const ui = await getTranslations();

  const [projects, users] = await Promise.all([adminListAllProjects(), listUsersForAdmin()]);
  const emailByUserId = new Map(users.map((user) => [user.id, user.email]));
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Projets")} description={ui("{0} projet{1}, tous utilisateurs confondus — lecture seule.", projects.length, projects.length > 1 ? "s" : "")} />
      <div className="settings-list">
        {projects.map((project) => (
          <ProjectRow key={project.id} project={project} owner={emailByUserId.get(project.userId) ?? (project.userId === "bootstrap-user" ? "(compte bootstrap)" : "(compte supprimé)")} />
        ))}
        {projects.length === 0 && <Card className="setting-row"><p>{ui("Aucun projet pour l'instant.")}</p></Card>}
      </div>
    </>
  );
}

async function ProjectRow({ project, owner }: { project: Awaited<ReturnType<typeof adminListAllProjects>>[number]; owner: string }) {
  const ui = await getTranslations();

  const usage = await getAccountUsage(project.userId, [project.id]);
  return <Card className="setting-row">
    <div>
      <h3>{project.name}</h3>
      <p>{ui(sourceTypeLabel(project.sourceType))} · {owner} · {ui(new Date(project.updatedAt).toLocaleDateString(ui.formatLocale))} · {ui(formatBytes(usage.bytesUsed))}</p>
    </div>
    <span className={`badge ${project.plan !== null || project.photo !== null ? "badge-green" : "badge-neutral"}`}>{ui(project.plan !== null || project.photo !== null ? "Scène active" : "Vide")}</span>
  </Card>;
}
