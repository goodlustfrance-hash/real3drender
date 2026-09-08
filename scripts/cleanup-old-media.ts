// Finalisation "nettoyage des anciens fichiers/rendus si nécessaire" — script d'exploitation
// EXTERNE, volontairement séparé de render-store.ts/video-store.ts (moteur de rendu/Video Studio,
// hors périmètre de cette finalisation sauf bug bloquant) : ne fait que lire/supprimer des fichiers
// déjà écrits par ces modules, sans jamais modifier leur code. Chaque rendu/vidéo garde son fichier
// de métadonnées JSON (createdAt) à côté de son média — ce script s'appuie dessus pour trier, comme
// le fait déjà video-store.ts (list()) en mémoire.
//
// Usage :
//   node --experimental-strip-types scripts/cleanup-old-media.ts            (dry-run, n'efface rien)
//   node --experimental-strip-types scripts/cleanup-old-media.ts --apply    (efface réellement)
//   node --experimental-strip-types scripts/cleanup-old-media.ts --apply --keep 20
import { readdir, readFile, unlink, stat } from "node:fs/promises";
import { join } from "node:path";

const apply = process.argv.includes("--apply");
const keepIndex = process.argv.indexOf("--keep");
const keep = keepIndex !== -1 ? Number(process.argv[keepIndex + 1]) : 12;
if (!Number.isInteger(keep) || keep < 1) { console.error("--keep doit être un entier positif."); process.exit(1); }

interface Entry { jsonPath: string; mediaPath: string; createdAt: string }

async function collectEntries(root: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  let users: string[];
  try { users = await readdir(root); } catch { return entries; }
  for (const userId of users) {
    const userDir = join(root, userId);
    let projects: string[];
    try { projects = await readdir(userDir); } catch { continue; }
    for (const projectId of projects) {
      const projectDir = join(userDir, projectId);
      let files: string[];
      try { files = await readdir(projectDir); } catch { continue; }
      const jsonFiles = files.filter((f) => f.endsWith(".json"));
      const perProject: Entry[] = [];
      for (const jsonFile of jsonFiles) {
        try {
          const raw = JSON.parse(await readFile(join(projectDir, jsonFile), "utf8")) as { createdAt?: string; mimeType?: string };
          if (typeof raw.createdAt !== "string") continue;
          const id = jsonFile.slice(0, -".json".length);
          const mediaFile = files.find((f) => f !== jsonFile && f.startsWith(id));
          if (!mediaFile) continue;
          perProject.push({ jsonPath: join(projectDir, jsonFile), mediaPath: join(projectDir, mediaFile), createdAt: raw.createdAt });
        } catch { /* entrée corrompue ignorée */ }
      }
      // Plus récent en premier (même tri que video-store.ts list()) ; on garde les `keep` premiers.
      perProject.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      entries.push(...perProject.slice(keep));
    }
  }
  return entries;
}

async function main() {
  const renderRoot = process.env.RENDER_DATA_DIR || join(process.cwd(), "data", "renders");
  const videoRoot = process.env.VIDEO_DATA_DIR || join(process.cwd(), "data", "videos");
  const stale = [...await collectEntries(renderRoot), ...await collectEntries(videoRoot)];

  if (stale.length === 0) { console.log(`Rien à nettoyer (limite : ${keep} par projet).`); return; }

  let totalBytes = 0;
  for (const entry of stale) {
    try { totalBytes += (await stat(entry.mediaPath)).size; } catch { /* déjà absent */ }
    console.log(`${apply ? "SUPPRIMÉ" : "À supprimer"} : ${entry.mediaPath} (créé ${entry.createdAt})`);
    if (apply) { await unlink(entry.mediaPath).catch(() => {}); await unlink(entry.jsonPath).catch(() => {}); }
  }
  console.log(`\n${stale.length} fichier(s) au-delà de la limite de ${keep} par projet, ~${(totalBytes / 1024 / 1024).toFixed(1)} Mo.`);
  console.log(apply ? "Suppression effectuée." : "Dry-run : rien n'a été supprimé. Relancez avec --apply pour appliquer.");
}

main();
