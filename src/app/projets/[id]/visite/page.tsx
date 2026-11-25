import { getTranslations } from "@/lib/i18n/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getSession } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { createSceneEdits } from "@/lib/3d/scene-edits";
import { TourViewer } from "@/components/tour/TourViewer";

// Visite virtuelle 360° d'un projet (ticket « VISITE VIRTUELLE 360° INTERACTIVE »).
//
// PROPRIÉTÉ STRICTE, exactement comme /projets/[id] : le projet est chargé par
// projectStore.getForUser(id, user.userId), donc un identifiant qui n'appartient pas au compte
// courant répond notFound() — jamais « accès refusé », qui révélerait l'existence du projet de
// quelqu'un d'autre. Cette passe ne rend AUCUN projet public : il n'existe ici ni jeton de partage,
// ni paramètre d'URL qui contournerait la session. La donnée est néanmoins prête pour un partage
// ultérieur (les points de visite vivent dans SceneEdits, sérialisables et déjà versionnés) : il
// suffira d'ajouter une route publique lisant un jeton, sans toucher au lecteur lui-même.
export async function generateMetadata(): Promise<Metadata> { const ui = await getTranslations(); return { title: ui("Visite virtuelle 360°"), robots: { index: false, follow: false } }; }

export default async function ProjectTourPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSession();
  const saved = user ? await projectStore.getForUser(id, user.userId) : null;
  if (!user || !saved || !saved.plan) notFound();

  // Un projet sans édition enregistrée n'a évidemment aucun point : le lecteur affiche alors
  // l'écran « aucun point de visite » et renvoie vers le Studio, jamais une scène vide sans
  // explication.
  const edits = saved.edits?.edits ?? createSceneEdits();
  return <TourViewer plan={saved.plan} edits={edits} projectId={saved.id} projectName={saved.name} />;
}
