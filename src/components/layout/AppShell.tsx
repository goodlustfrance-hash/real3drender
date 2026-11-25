import { AppShellClient } from "./AppShellClient";
import { getAppNavigation } from "@/config/navigation";
import { getFeatureStatus } from "@/lib/feature-status";
import { getSession } from "@/lib/auth/session";
import { getProfile, isAdminUser } from "@/lib/auth/users";
import { professionMode } from "@/lib/auth/profession-access";

// Server Component (étape "PASSE FONCTIONNELLE UX") : calcule le statut RÉEL des capacités IA
// (feature-status.ts, lecture serveur de process.env — jamais fiable/sûre depuis un Client
// Component) puis délègue tout l'interactif (surbrillance de la route active, etc.) à
// AppShellClient. Le nom/chemin d'import "AppShell" reste inchangé : aucun des appelants existants
// (dashboard, projets, paramètres, catalogue...) n'a besoin d'être modifié — async est transparent
// pour un Server Component. isAdmin (lien "Administration") résolu ici via isAdminUser, la même
// fonction que requireAdmin : /admin/layout.tsx reste la vraie protection, ce lien n'est qu'un
// raccourci d'affichage (étape "MASTER PRODUCT PASS", point 13).
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  const [isAdmin, profile] = user ? await Promise.all([isAdminUser(user.userId), getProfile(user)]) : [false, {}] as const;
  const navGroups = getAppNavigation(getFeatureStatus(), isAdmin, professionMode(profile));
  return <AppShellClient navGroups={navGroups}>{children}</AppShellClient>;
}
