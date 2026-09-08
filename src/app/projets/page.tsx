import { AppShell } from "@/components/layout/AppShell";
import { ProjectsBrowser } from "@/components/projects/ProjectsBrowser";
import { getSession } from "@/lib/auth/session";
import { projectStore, toProjectSummary } from "@/lib/projects/project-store";

// Server Component : lister les projets réels de l'utilisateur authentifié nécessite la session
// (cookies()), qui n'existe que côté serveur. La section "Projets de démonstration" (mock statique
// non supprimable, non renommable, menant à une fiche affichant "Bientôt disponible") a été retirée
// (étape "MASTER PRODUCT PASS", point 1) : elle mélangeait des cartes fictives non identifiées au
// milieu des vrais projets de l'utilisateur, sans aucune des actions réelles (renommer/dupliquer/
// supprimer) qu'un vrai projet possède déjà — voir ProjectCardMenu. Les VRAIES démonstrations du
// produit vivent désormais sur la page publique (homepage, cartes "Projet démo").
export default async function ProjectsPage() {
  const user = await getSession();
  const realProjects = user ? (await projectStore.list(user.userId)).map(toProjectSummary) : [];
  return <AppShell><ProjectsBrowser realProjects={realProjects} /></AppShell>;
}
