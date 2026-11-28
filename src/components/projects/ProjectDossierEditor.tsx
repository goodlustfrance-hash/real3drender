"use client";
import { useRouter } from "next/navigation";
import { ProjectDocumentsPanel } from "@/components/projects/ProjectDocumentsPanel";

// MODIFIER LE DOSSIER D'UN PROJET DÉJÀ ANALYSÉ. Une fois le bâtiment créé, le projet s'ouvre dans le
// Studio et l'écran du dossier disparaissait avec lui : impossible d'ajouter une façade oubliée, de
// retirer un plan déposé par erreur ou de corriger un niveau sans recréer tout le projet. C'est le
// MÊME panneau que celui de la création — ajouter, retirer, reclasser — et la reconstruction
// ramène au Studio, sur le bâtiment recalculé.
export function ProjectDossierEditor({ projectId, title }: { projectId: string; title: string }) {
  const router = useRouter();
  return <ProjectDocumentsPanel
    projectId={projectId}
    title={title}
    ctaLabel="Reconstruire le bâtiment 3D ↗"
    busyLabel="Reconstruction…"
    onRebuilt={(id) => { router.push(`/projets/${id}`); router.refresh(); }}
  />;
}
