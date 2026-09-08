import { getSession } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { HeaderClient } from "@/components/layout/HeaderClient";

// Server Component : seul endroit qui lit la session (getSession(), cookies()) pour le header
// public — HeaderClient ne reçoit qu'un booléen déjà résolu, jamais next/headers côté client.
// isAdmin résolu ICI (isAdminUser, même fonction que requireAdmin) : le lien "Administration" côté
// client n'est qu'un raccourci d'affichage — la vraie protection reste /admin/layout.tsx
// (requireAdmin), masquer le lien n'étant jamais une sécurité suffisante à lui seul.
export async function Header() {
  const user = await getSession();
  const isAdmin = user ? await isAdminUser(user.userId) : false;
  return <HeaderClient isAuthenticated={Boolean(user)} isAdmin={isAdmin} />;
}
