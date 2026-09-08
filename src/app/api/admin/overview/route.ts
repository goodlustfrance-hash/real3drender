import { requireAdmin } from "@/lib/auth/session";
import { AuthError, ForbiddenError } from "@/lib/auth/errors";
import { getAdminOverview, getAdminUsageSummary, getSystemStatus } from "@/lib/admin/admin-stats";
import { formatBytes } from "@/lib/account-usage";

export async function GET() {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
    if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
    return Response.json({ error: "Chargement impossible.", code: "ADMIN_OVERVIEW_FAILED" }, { status: 500 });
  }
  const [overview, usage] = await Promise.all([getAdminOverview(), getAdminUsageSummary()]);
  return Response.json({ overview: { ...overview, storageLabel: formatBytes(overview.storageBytes) }, usage, system: getSystemStatus() });
}
