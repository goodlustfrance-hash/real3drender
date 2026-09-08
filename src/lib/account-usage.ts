import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

// Agrégation en LECTURE SEULE de l'usage réel d'un utilisateur (finalisation "dashboard/paramètres
// réellement utiles") — jamais un chiffre inventé (voir dashboard/page.tsx, parametres/page.tsx,
// qui affichaient auparavant des valeurs statiques factices). Volontairement séparé de
// render-store.ts/video-store.ts/project-store.ts : ne fait que LIRE le système de fichiers déjà
// écrit par ces modules (mêmes chemins que resolveRendersDataDir/resolveVideosDataDir), sans jamais
// importer ni modifier leur logique d'écriture (hors du périmètre "finalisation SaaS" : moteur de
// rendu/Video Studio non touchés).
export interface AccountUsage { renderCount: number; videoCount: number; bytesUsed: number; }

async function countAndSizeMedia(root: string, userId: string, fileExtension: string): Promise<{ count: number; bytes: number }> {
  const userDir = join(root, userId);
  let projectDirs: string[];
  try { projectDirs = await readdir(userDir); } catch { return { count: 0, bytes: 0 }; }
  let count = 0;
  let bytes = 0;
  for (const projectId of projectDirs) {
    const projectDir = join(userDir, projectId);
    let entries: string[];
    try { entries = await readdir(projectDir); } catch { continue; }
    for (const entry of entries) {
      if (entry === ".jobs") {
        // Source/output evidence is storage, never a successful render count.
        const jobs = await readdir(join(projectDir, entry)).catch(() => []);
        for (const job of jobs) {
          const files = await readdir(join(projectDir, entry, job)).catch(() => []);
          for (const file of files) bytes += await stat(join(projectDir, entry, job, file)).then(s => s.isFile() ? s.size : 0).catch(() => 0);
        }
        continue;
      }
      if (!entry.endsWith(fileExtension)) continue;
      count += 1;
      try { bytes += (await stat(join(projectDir, entry))).size; } catch { /* fichier disparu entre readdir et stat : ignoré, jamais une exception qui casserait tout le calcul */ }
    }
  }
  return { count, bytes };
}

async function projectsJsonBytes(dataDir: string, projectIds: string[]): Promise<number> {
  let bytes = 0;
  for (const id of projectIds) {
    try { bytes += (await stat(join(dataDir, `${id}.json`))).size; } catch { /* projet supprimé entre-temps : ignoré */ }
  }
  return bytes;
}

// `projectIds` : fournis par l'appelant (déjà résolus via projectStore.list(userId), voir
// dashboard/page.tsx) — ce module ne dépend jamais directement de project-store.ts, pour rester une
// simple lecture d'appoint plutôt qu'une seconde autorité sur "quels projets appartiennent à cet
// utilisateur" (project-store.ts/l'isolation par chemin userId/ reste la seule source de vérité).
export async function getAccountUsage(userId: string, projectIds: string[]): Promise<AccountUsage> {
  const renders = await countAndSizeMedia(process.env.RENDER_DATA_DIR || join(process.cwd(), "data", "renders"), userId, ".json");
  const videos = await countAndSizeMedia(process.env.VIDEO_DATA_DIR || join(process.cwd(), "data", "videos"), userId, ".mp4");
  const projectsBytes = await projectsJsonBytes(join(process.cwd(), "data", "projects"), projectIds);
  return { renderCount: renders.count, videoCount: videos.count, bytesUsed: renders.bytes + videos.bytes + projectsBytes };
}

// Wrapper pour le quota de stockage (render-handler.ts/photo-redesign-handler.ts/video-handler.ts,
// étape "FINAL LAUNCH BLOCKERS") : renders + vidéos uniquement (`projectIds: []` — voir
// getAccountUsage, projectsJsonBytes), délibérément SANS la taille des propositions Photo Studio
// embarquées dans les projets JSON (marginal face aux fichiers image/vidéo, et éviterait de devoir
// lister tous les projets de l'utilisateur juste pour un contrôle de quota rapide).
export async function getUserStorageBytes(userId: string): Promise<number> {
  return (await getAccountUsage(userId, [])).bytesUsed;
}

// Ré-export : la fonction vit désormais dans un module PUR (format-bytes.ts) pour pouvoir servir
// aussi côté navigateur, sans traîner node:fs dans le bundle. Aucun appelant n'a changé.
export { formatBytes } from "./format-bytes.ts";
