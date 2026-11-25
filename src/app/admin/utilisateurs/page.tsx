import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { requireAdmin } from "@/lib/auth/session";
import { listUsersForAdmin } from "@/lib/auth/users";
import { AdminUsersTable } from "@/components/admin/AdminUsersTable";
import { adminListAllProjects } from "@/lib/projects/project-store";

export default async function AdminUsersPage() {
  const ui = await getTranslations();

  const admin = await requireAdmin();
  const users = await listUsersForAdmin();
  // Compte de projets par utilisateur : lu dans le store réel, jamais estimé. Une seule lecture
  // pour toute la page (le ticket demande ce chiffre « si déjà disponible facilement » — il l'est).
  const projects = await adminListAllProjects();
  // Chaque compte reçoit une entrée, même à zéro : « Projets 0 » est une information, une ligne
  // absente n'en est pas une.
  const projectCounts = Object.fromEntries(users.map((user) => [user.id, 0])) as Record<string, number>;
  for (const project of projects) projectCounts[project.userId] = (projectCounts[project.userId] ?? 0) + 1;
  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Utilisateurs")} description={ui("{0} compte{1} réel{2} — jamais un mot de passe ou un secret affiché ici.", users.length, users.length > 1 ? "s" : "", users.length > 1 ? "s" : "")} />
      <AdminUsersTable users={users} currentUserId={admin.userId} projectCounts={projectCounts} />
    </>
  );
}
