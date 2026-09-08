// GARDE DE RELEASE : UN BUILD INCOMPLET NE PEUT PAS DEVENIR LA VERSION SERVIE.
//
// L'INCIDENT
//
// Un déploiement a activé un build AVANT la fin de son écriture. `prerender-manifest.json`
// n'existait pas encore ; le serveur a démarré, puis répondu 502 à chaque requête pendant environ
// deux minutes, le temps de comprendre et de revenir en arrière. Le code de sortie du build n'avait
// pas été attendu, et rien ne vérifiait ce qui avait réellement été écrit sur le disque.
//
// CE QUE CE MODULE VÉRIFIE, ET POURQUOI IL NE DEVINE RIEN
//
// Next.js écrit lui-même, dans `required-server-files.json`, la LISTE des fichiers dont son serveur
// a besoin pour démarrer — dix-huit fichiers pour ce projet, `prerender-manifest.json` compris.
// C'est cette liste qui fait autorité, jamais une liste tenue à la main : elle suit automatiquement
// les changements de version de Next, là où une énumération recopiée ici finirait par mentir.
//
// Le fichier porte aussi `config.distDir`, c'est-à-dire le préfixe sous lequel ces chemins ont été
// écrits — ce qui permet de valider une release quel que soit le répertoire où elle a été
// construite, sans le lui souffler.
//
// Trois natures de défaut sont attrapées, et ce sont exactement celles d'un build interrompu :
// un fichier ABSENT, un fichier VIDE (créé mais pas encore rempli), un JSON TRONQUÉ (à moitié
// écrit). Un fichier à moitié écrit est plus dangereux qu'un fichier manquant : il passe une simple
// vérification d'existence.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

export interface ReleaseProblem {
  /** Chemin relatif à la release, tel qu'il sera lu par le serveur. */
  file: string;
  reason: "absent" | "vide" | "json-illisible" | "pas-un-fichier" | "pas-un-dossier" | "declaration-invalide";
  detail?: string;
}

/** Le point d'entrée de la vérification : sans ce fichier, il n'y a rien à valider — et il ne peut
 *  pas manquer dans un build terminé, puisque Next l'écrit pour se relire lui-même. */
export const RELEASE_DECLARATION = "required-server-files.json";

/** Dossiers qui ne figurent pas dans la déclaration mais sans lesquels rien n'est servi : les
 *  fichiers statiques (JS, CSS, polices) et le code serveur compilé. */
export const REQUIRED_DIRECTORIES = ["static", "server"] as const;

async function fileProblem(path: string, shown: string): Promise<ReleaseProblem | null> {
  let size: number;
  try {
    const info = await stat(path);
    if (!info.isFile()) return { file: shown, reason: "pas-un-fichier" };
    size = info.size;
  } catch {
    return { file: shown, reason: "absent" };
  }
  // Un fichier de taille nulle est le symptôme exact d'une écriture commencée puis interrompue.
  if (size === 0) return { file: shown, reason: "vide" };
  if (shown.endsWith(".json")) {
    try {
      JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      return { file: shown, reason: "json-illisible", detail: error instanceof Error ? error.message : undefined };
    }
  }
  return null;
}

/** Tout ce qui empêche cette release d'être servie. Tableau VIDE = release complète et lisible.
 *  La fonction ne lève jamais : un répertoire inexistant est un défaut, pas une exception. */
export async function releaseProblems(releaseDir: string): Promise<ReleaseProblem[]> {
  const problems: ReleaseProblem[] = [];

  const declarationPath = join(releaseDir, RELEASE_DECLARATION);
  const declarationProblem = await fileProblem(declarationPath, RELEASE_DECLARATION);
  if (declarationProblem) return [declarationProblem];

  let declared: string[];
  let distDir: string;
  try {
    const parsed = JSON.parse(await readFile(declarationPath, "utf8")) as { files?: unknown; config?: { distDir?: unknown } };
    if (!Array.isArray(parsed.files) || parsed.files.length === 0 || typeof parsed.config?.distDir !== "string") {
      return [{ file: RELEASE_DECLARATION, reason: "declaration-invalide", detail: "ni `files` ni `config.distDir` exploitables" }];
    }
    declared = parsed.files.filter((entry): entry is string => typeof entry === "string");
    distDir = parsed.config.distDir;
  } catch (error) {
    return [{ file: RELEASE_DECLARATION, reason: "json-illisible", detail: error instanceof Error ? error.message : undefined }];
  }

  const prefix = `${distDir.replace(/\/+$/, "")}/`;
  for (const entry of declared) {
    // Les chemins déclarés sont préfixés par le répertoire de build. On le retire pour retomber sur
    // le chemin tel que le serveur le lira une fois la release en place.
    const relative = entry.startsWith(prefix) ? entry.slice(prefix.length) : entry;
    const problem = await fileProblem(join(releaseDir, relative), relative);
    if (problem) problems.push(problem);
  }

  for (const directory of REQUIRED_DIRECTORIES) {
    try {
      if (!(await stat(join(releaseDir, directory))).isDirectory()) problems.push({ file: directory, reason: "pas-un-dossier" });
    } catch {
      problems.push({ file: directory, reason: "absent" });
    }
  }

  return problems;
}

/** Rendu lisible pour la sortie du script de déploiement. */
export function describeProblems(problems: ReleaseProblem[]): string {
  return problems.map((problem) => `  - ${problem.file} : ${problem.reason}${problem.detail ? ` (${problem.detail})` : ""}`).join("\n");
}
