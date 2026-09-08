import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/session";
import { AuthError } from "@/lib/auth/errors";
import { AdminShell } from "@/components/layout/AdminShell";

// Garde RÉELLE de tout /admin/** (étape "PASSE PRODUCT CREDIBILITY / PRO", point 3) : requireAdmin()
// est appelé ICI, dans le layout serveur, AVANT le rendu de toute page enfant — masquer le lien
// /admin dans la navigation n'a jamais été la protection. middleware.ts assure déjà qu'une session
// est présente (sinon redirection /connexion) ; ce layout va plus loin en vérifiant le RÔLE
// super_admin, persisté (voir user-store.ts) ou le compte bootstrap.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof AuthError) redirect("/dashboard");
    throw error;
  }
  return <AdminShell>{children}</AdminShell>;
}
