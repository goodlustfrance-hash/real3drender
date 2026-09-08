import { requireAdmin } from "@/lib/auth/session";
import { AuthError, ForbiddenError } from "@/lib/auth/errors";
import { adminListAllProjects } from "@/lib/projects/project-store";
import { listUsersForAdmin } from "@/lib/auth/users";
import { getAccountUsage, formatBytes } from "@/lib/account-usage";

// Vue ADMIN en LECTURE SEULE (étape "PASSE PRODUCT CREDIBILITY / PRO", point 3) : jamais le
// contenu du plan/des éditions/de la photo — seulement les champs demandés (nombre, type,
// propriétaire, taille, date, état), une fiche projet complète n'a rien à faire dans un listing.
export async function GET() {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
    if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
    return Response.json({ error: "Chargement impossible.", code: "ADMIN_PROJECTS_FAILED" }, { status: 500 });
  }
  const [projects, users] = await Promise.all([adminListAllProjects(), listUsersForAdmin()]);
  const emailByUserId = new Map(users.map((user) => [user.id, user.email]));
  const items = await Promise.all(projects.map(async (project) => {
    const usage = await getAccountUsage(project.userId, [project.id]);
    return { id: project.id, name: project.name, sourceType: project.sourceType, ownerEmail: emailByUserId.get(project.userId) ?? (project.userId === "bootstrap-user" ? "(compte bootstrap)" : "(compte supprimé)"), createdAt: project.createdAt, updatedAt: project.updatedAt, hasScene: project.plan !== null || project.photo !== null, sizeLabel: formatBytes(usage.bytesUsed) };
  }));
  return Response.json({ projects: items });
}
