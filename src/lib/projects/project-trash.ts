// Corbeille serveur des projets (incident du 20/09/2026).
//
// Quatorze projets ont été supprimés un par un par la route produit, avec une session valide de
// leur propriétaire : chaque suppression était « légitime » pour le code, définitive sur le disque,
// et ne laissait AUCUNE trace (ni auteur, ni adresse, ni heure). Seule une sauvegarde de déploiement
// faite vingt minutes plus tôt a permis de les retrouver.
//
// Depuis, supprimer un projet ne détruit plus rien : la fiche et tout ce qui lui appartient
// (documents, rendus, vidéos, travaux vidéo, objets importés) sont DÉPLACÉS dans
// `data/.trash/<horodatage>-<projectId>/`, qui reproduit l'arborescence de `data/`. Une entrée de
// corbeille se restaure donc avec l'outil de restauration sélective, sans rien écraser :
//
//   node --experimental-strip-types scripts/restore-projects.ts \
//     --backup data/.trash/<entrée> --live data --ids <projectId> --apply
//
// Chaque déplacement est inscrit dans `data/deletion-journal.jsonl` : acteur, propriétaire, projet,
// chemins, heure, adresse et navigateur de la requête. Rien ici ne purge la corbeille : vider est
// une décision d'exploitation, jamais un effet de bord.
import { appendFile, cp, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Le compte d'amorçage est le seul identifiant de compte qui ne soit pas un UUID. */
const BOOTSTRAP_USER_ID = "bootstrap-user";

export type TrashArea = "project-documents" | "renders" | "videos" | "video-jobs" | "project-assets" | "project-prompts" | "project-deliverables";

export interface ProjectTrashRoots {
  /** Dossier des fiches projet (`<id>.json`). */
  projects: string;
  /** Dossiers rangés `<racine>/<userId>/<projectId>`. */
  areas: Record<Exclude<TrashArea, "project-prompts" | "project-deliverables">, string> & Partial<Record<"project-prompts" | "project-deliverables", string>>;
  trash: string;
  journal: string;
}

export interface DeletionOrigin { via: "project-delete" | "account-delete"; ip?: string | null; userAgent?: string | null }

export interface TrashReceipt { projectId: string; ownerId: string; name: string | null; entry: string; paths: string[]; at: string }

export class TrashScopeError extends Error {
  constructor(message: string) { super(message); this.name = "TrashScopeError"; }
}

export function isAccountId(value: string): boolean {
  return value === BOOTSTRAP_USER_ID || UUID.test(value);
}

/** Un chemin n'est déplaçable que s'il est STRICTEMENT sous sa racine : jamais la racine elle-même,
 *  jamais son parent, jamais un voisin de même préfixe (`data-old`). */
export function scopedPath(root: string, ...segments: string[]): string {
  if (!root || segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\") || segment.includes("\0"))) {
    throw new TrashScopeError(`Segment de chemin refusé : ${JSON.stringify(segments)}`);
  }
  const base = resolve(root);
  const target = resolve(base, ...segments);
  if (target === base || !target.startsWith(base + sep)) throw new TrashScopeError(`Chemin hors périmètre : ${target}`);
  return target;
}

async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true; } catch { return false; }
}

async function move(source: string, target: string): Promise<void> {
  await mkdir(resolve(target, ".."), { recursive: true });
  try { await rename(source, target); }
  catch (error) {
    // Racines surchargées sur un autre système de fichiers : copie complète PUIS retrait.
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await cp(source, target, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
    await rm(source, { recursive: true, force: true });
  }
}

export interface ProjectTrash {
  /** Déplace UN projet et ses fichiers dans la corbeille. `null` si le projet n'existe pas ou
   *  n'appartient pas à `ownerId` — même réponse dans les deux cas, comme `getForUser`. */
  moveProject(params: { projectId: string; ownerId: string; actorId: string; origin: DeletionOrigin; dryRun?: boolean }): Promise<TrashReceipt | null>;
  /** Déplace les dossiers restants d'un compte supprimé (`<zone>/<userId>`). */
  moveAccountLeftovers(params: { userId: string; actorId: string; paths: string[]; dataDir: string; origin: DeletionOrigin }): Promise<string[]>;
}

export function createProjectTrash(roots: ProjectTrashRoots, now: () => Date = () => new Date()): ProjectTrash {
  async function journal(line: Record<string, unknown>): Promise<void> {
    await mkdir(resolve(roots.journal, ".."), { recursive: true });
    await appendFile(roots.journal, `${JSON.stringify(line)}\n`, "utf8");
  }
  function entryName(at: Date, label: string): string {
    return `${at.toISOString().replace(/[:.]/g, "-")}-${label}`;
  }

  return {
    async moveProject({ projectId, ownerId, actorId, origin, dryRun }) {
      // Une suppression vise EXACTEMENT un projet, désigné par son identifiant — jamais un nom, un
      // préfixe ou un dossier parent.
      if (!UUID.test(projectId) || !isAccountId(ownerId) || !isAccountId(actorId)) return null;
      const projectFile = scopedPath(roots.projects, `${projectId}.json`);
      let saved: { id?: unknown; userId?: unknown; name?: unknown };
      try { saved = JSON.parse(await readFile(projectFile, "utf8")); } catch { return null; }
      // Propriété relue sur le disque au moment du déplacement : ni la session ni l'appelant ne
      // font foi. Propriétaire absent, différent ou fiche incohérente → rien ne bouge.
      if (saved.id !== projectId || typeof saved.userId !== "string" || saved.userId !== ownerId) return null;
      // Seul le propriétaire supprime ses projets (la suppression de compte agit en son nom).
      if (actorId !== ownerId) return null;

      const at = now();
      const entry = entryName(at, projectId);
      const entryRoot = scopedPath(roots.trash, entry);
      const moves: Array<{ from: string; to: string; rel: string }> = [];
      for (const [area, root] of Object.entries(roots.areas) as Array<[TrashArea, string]>) {
        const from = scopedPath(root, ownerId, projectId);
        if (await exists(from)) moves.push({ from, to: join(entryRoot, area, ownerId, projectId), rel: join(area, ownerId, projectId) });
      }
      // La fiche projet part EN DERNIER : tant qu'elle est là, le projet reste listé et l'opération
      // peut être rejouée ; l'inverse laisserait des fichiers que plus rien ne rattache à un projet.
      moves.push({ from: projectFile, to: join(entryRoot, "projects", `${projectId}.json`), rel: join("projects", `${projectId}.json`) });

      const receipt: TrashReceipt = { projectId, ownerId, name: typeof saved.name === "string" ? saved.name : null, entry, paths: moves.map((item) => item.rel), at: at.toISOString() };
      if (dryRun) return receipt;
      await mkdir(entryRoot, { recursive: true });
      await writeFile(join(entryRoot, "manifest.json"), JSON.stringify({ ...receipt, actorId, origin }, null, 1), "utf8");
      for (const item of moves) await move(item.from, item.to);
      await journal({ type: "project-trashed", ...receipt, actorId, via: origin.via, ip: origin.ip ?? null, userAgent: origin.userAgent ?? null });
      return receipt;
    },

    async moveAccountLeftovers({ userId, actorId, paths, dataDir, origin }) {
      if (!UUID.test(userId) || actorId !== userId) throw new TrashScopeError("Compte refusé.");
      const at = now();
      const entry = entryName(at, `account-${userId}`);
      const entryRoot = scopedPath(roots.trash, entry);
      const moved: string[] = [];
      for (const path of paths) {
        const target = resolve(path);
        const base = resolve(dataDir);
        // Chaque chemin doit être `<data>/<zone>/<userId>` ou `<data>/<zone>/<userId>.json` : deux
        // segments exactement, le second nommé d'après CE compte. Tout le reste est refusé.
        const rel = target.startsWith(base + sep) ? target.slice(base.length + 1).split(sep) : [];
        if (rel.length !== 2 || (rel[1] !== userId && rel[1] !== `${userId}.json`)) throw new TrashScopeError(`Chemin hors périmètre du compte : ${path}`);
        if (!await exists(target)) continue;
        await move(target, join(entryRoot, rel[0], rel[1]));
        moved.push(join(rel[0], rel[1]));
      }
      if (moved.length > 0) await journal({ type: "account-leftovers-trashed", userId, actorId, entry, paths: moved, at: at.toISOString(), via: origin.via, ip: origin.ip ?? null, userAgent: origin.userAgent ?? null });
      return moved;
    },
  };
}

function dataDir(): string {
  return process.env.APP_DATA_DIR || join(process.cwd(), "data");
}

/** Câblage réel : mêmes racines (et mêmes surcharges d'environnement) que les stores. */
export function productionTrashRoots(): ProjectTrashRoots {
  const root = dataDir();
  return {
    projects: process.env.PROJECT_DATA_DIR || join(root, "projects"),
    areas: {
      "project-documents": process.env.PROJECT_DOCUMENTS_DIR || join(root, "project-documents"),
      renders: process.env.RENDER_DATA_DIR || join(root, "renders"),
      videos: process.env.VIDEO_DATA_DIR || join(root, "videos"),
      "video-jobs": process.env.VIDEO_JOBS_DATA_DIR || join(root, "video-jobs"),
      "project-assets": process.env.PROJECT_ASSETS_DIR || join(root, "project-assets"),
      "project-prompts": join(root, "project-prompts"),
      "project-deliverables": join(root, "project-deliverables"),
    },
    trash: join(root, ".trash"),
    journal: join(root, "deletion-journal.jsonl"),
  };
}

export const projectTrash: ProjectTrash = createProjectTrash(productionTrashRoots());
