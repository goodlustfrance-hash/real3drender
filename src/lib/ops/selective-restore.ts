// Restauration SÉLECTIVE de projets depuis une sauvegarde extraite (incident du 20/09/2026 : 14
// projets supprimés un par un par la route produit, retrouvés dans `backups/data-*.tar.gz`).
//
// Ce module ne fait JAMAIS « tar -x par-dessus data/ ». Il restaure des projets NOMMÉS PAR LEUR ID,
// et uniquement ce qui est ABSENT du disque vivant :
//
//  1. un projet encore présent n'est jamais touché, même plus ancien que la sauvegarde — la version
//     vivante est la seule que l'utilisateur a pu modifier depuis ;
//  2. un fichier associé déjà présent n'est jamais écrasé (copie exclusive, `COPYFILE_EXCL`) ;
//  3. le propriétaire inscrit dans la sauvegarde doit encore exister : restaurer le projet d'un
//     compte supprimé créerait un orphelin que plus personne ne peut ouvrir ni supprimer ;
//  4. aucun chemin ne sort des deux racines données — un id n'est accepté que sous forme d'UUID.
//
// Le plan est calculé d'abord et peut être relu (dry-run) avant toute écriture.
import { constants } from "node:fs";
import { copyFile, mkdir, readFile, readdir, stat, utimes } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve, sep } from "node:path";

/** Dossiers rangés `<zone>/<userId>/<projectId>/…` : tout ce qu'une suppression de projet emporte. */
export const PROJECT_FILE_AREAS = ["project-documents", "renders", "videos", "video-jobs", "project-assets", "project-prompts", "project-deliverables"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RestoreRefusal = "INVALID_ID" | "NOT_IN_BACKUP" | "BACKUP_UNREADABLE" | "ID_MISMATCH" | "PRESENT_IN_LIVE" | "OWNER_MISSING";

export interface RestoreFile { relPath: string; action: "copy" | "keep-live" }

export interface ProjectRestorePlan {
  projectId: string;
  ownerId: string | null;
  name: string | null;
  refused: RestoreRefusal | null;
  files: RestoreFile[];
}

export interface RestoreOptions {
  backupDataDir: string;
  liveDataDir: string;
  projectIds: string[];
  /** Comptes sans fiche sur disque (le compte d'amorçage vit dans l'environnement). */
  ownersWithoutRecord?: string[];
}

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; } catch { return false; }
}

async function listFiles(root: string): Promise<string[]> {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return []; }
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}

/** Refuse tout chemin qui ne reste pas STRICTEMENT sous la racine (racine elle-même comprise). */
export function assertInside(root: string, path: string): string {
  const base = resolve(root);
  const target = resolve(path);
  if (target === base || !target.startsWith(base + sep)) throw new Error(`Chemin hors périmètre : ${path}`);
  return target;
}

async function sha256(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export async function planProjectRestore(options: RestoreOptions): Promise<ProjectRestorePlan[]> {
  const { backupDataDir, liveDataDir } = options;
  const plans: ProjectRestorePlan[] = [];
  for (const projectId of options.projectIds) {
    const plan: ProjectRestorePlan = { projectId, ownerId: null, name: null, refused: null, files: [] };
    plans.push(plan);
    if (!UUID.test(projectId)) { plan.refused = "INVALID_ID"; continue; }
    const projectRel = join("projects", `${projectId}.json`);
    const backupJson = join(backupDataDir, projectRel);
    if (!await exists(backupJson)) { plan.refused = "NOT_IN_BACKUP"; continue; }
    let parsed: { id?: unknown; userId?: unknown; name?: unknown };
    try { parsed = JSON.parse(await readFile(backupJson, "utf8")); } catch { plan.refused = "BACKUP_UNREADABLE"; continue; }
    if (typeof parsed.userId !== "string" || parsed.userId.length === 0) { plan.refused = "BACKUP_UNREADABLE"; continue; }
    if (parsed.id !== projectId) { plan.refused = "ID_MISMATCH"; continue; }
    plan.ownerId = parsed.userId;
    plan.name = typeof parsed.name === "string" ? parsed.name : null;
    if (await exists(join(liveDataDir, projectRel))) { plan.refused = "PRESENT_IN_LIVE"; continue; }
    const ownerKnown = (options.ownersWithoutRecord ?? []).includes(parsed.userId)
      || (UUID.test(parsed.userId) && await exists(join(liveDataDir, "users", "by-id", `${parsed.userId}.json`)));
    if (!ownerKnown) { plan.refused = "OWNER_MISSING"; continue; }

    plan.files.push({ relPath: projectRel, action: "copy" });
    for (const area of PROJECT_FILE_AREAS) {
      const areaRoot = join(backupDataDir, area, parsed.userId, projectId);
      for (const file of await listFiles(areaRoot)) {
        const relPath = relative(backupDataDir, file);
        plan.files.push({ relPath, action: await exists(join(liveDataDir, relPath)) ? "keep-live" : "copy" });
      }
    }
  }
  return plans;
}

export interface RestoreOutcome { projectId: string; restored: boolean; refused: RestoreRefusal | null; copied: string[]; kept: string[] }

export async function applyProjectRestore(options: RestoreOptions, plans: ProjectRestorePlan[]): Promise<RestoreOutcome[]> {
  const outcomes: RestoreOutcome[] = [];
  for (const plan of plans) {
    const outcome: RestoreOutcome = { projectId: plan.projectId, restored: false, refused: plan.refused, copied: [], kept: [] };
    outcomes.push(outcome);
    if (plan.refused) continue;
    // Les fichiers associés d'abord, la fiche projet EN DERNIER : un projet n'apparaît dans la liste
    // de l'utilisateur qu'une fois ses documents revenus.
    const ordered = [...plan.files.filter((file) => !file.relPath.startsWith(`projects${sep}`)), ...plan.files.filter((file) => file.relPath.startsWith(`projects${sep}`))];
    for (const file of ordered) {
      if (file.action === "keep-live") { outcome.kept.push(file.relPath); continue; }
      const source = assertInside(options.backupDataDir, join(options.backupDataDir, file.relPath));
      const target = assertInside(options.liveDataDir, join(options.liveDataDir, file.relPath));
      await mkdir(dirname(target), { recursive: true });
      // COPYFILE_EXCL : si le fichier est apparu entre le plan et la copie, on échoue plutôt qu'écraser.
      await copyFile(source, target, constants.COPYFILE_EXCL);
      const info = await stat(source);
      await utimes(target, info.atime, info.mtime);
      if (await sha256(source) !== await sha256(target)) throw new Error(`Copie infidèle : ${file.relPath}`);
      outcome.copied.push(file.relPath);
    }
    outcome.restored = true;
  }
  return outcomes;
}
