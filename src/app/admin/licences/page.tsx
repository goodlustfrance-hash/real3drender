import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { listUsersForAdmin } from "@/lib/auth/users";
import { AdminPremiumLicenses } from "@/components/admin/AdminPremiumLicenses";

export default async function AdminLicencesPage() {
  try { await requireSuperAdmin(); }
  catch (error) { if (error instanceof AuthError) redirect("/admin"); throw error; }
  const users = (await listUsersForAdmin()).map(({ id, email }) => ({ id, email }));
  return <AdminPremiumLicenses users={users} />;
}
