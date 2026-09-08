// Agrégation LECTURE SEULE des médias réellement produits par un utilisateur, tous projets
// confondus (étape "CONSOLIDATION PRODUIT", points 5/29/30 : "Rendus" et "Vidéos" deviennent des
// destinations de la navigation, pas seulement un historique enfoui dans un panneau du Studio).
// Ne fait que LIRE ce que renderStore/videoStore ont déjà écrit — aucune logique d'écriture n'est
// dupliquée ici, même principe qu'account-usage.ts.
import { renderStore } from "../render/render-store.ts";
import { videoStore } from "../video/video-store.ts";
import type { ProjectSummary } from "../projects/project-types.ts";

export interface WorkspaceRender { id: string; projectId: string; projectName: string; createdAt: string; quality: string; url: string }
export interface WorkspaceVideo { id: string; projectId: string; projectName: string; createdAt: string; mode: string; url: string }

/** Tous les rendus de l'utilisateur, les plus récents d'abord. Un projet dont la lecture échoue est
 *  ignoré : une galerie ne doit jamais devenir inaccessible parce qu'un seul dossier est illisible. */
export async function listUserRenders(userId: string, projects: ProjectSummary[]): Promise<WorkspaceRender[]> {
  const nameById = new Map(projects.map((project) => [project.id, project.name]));
  const perProject = await Promise.all(projects.map(async (project) => {
    const items = await renderStore.list({ userId, projectId: project.id }).catch(() => []);
    return items.map((render) => ({
      id: render.id, projectId: project.id, projectName: nameById.get(project.id) ?? "Projet",
      createdAt: render.createdAt, quality: render.quality,
      url: `/api/projects/${project.id}/renders/${render.id}`,
    }));
  }));
  return perProject.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listUserVideos(userId: string, projects: ProjectSummary[]): Promise<WorkspaceVideo[]> {
  const nameById = new Map(projects.map((project) => [project.id, project.name]));
  const perProject = await Promise.all(projects.map(async (project) => {
    const items = await videoStore.list({ userId, projectId: project.id }).catch(() => []);
    return items.map((video) => ({
      id: video.id, projectId: project.id, projectName: nameById.get(project.id) ?? "Projet",
      createdAt: video.createdAt, mode: video.mode,
      url: `/api/projects/${project.id}/videos/${video.id}`,
    }));
  }));
  return perProject.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
