// Exécution d'un convertisseur CAD LOCAL (ticket « IMPORT CAD INDÉPENDANT », priorité au local).
//
// Le fichier du client ne quitte JAMAIS la machine dans ce chemin : il est écrit dans un dossier
// temporaire privé, converti par un binaire installé sur le serveur, relu, puis le dossier est
// supprimé — quoi qu'il arrive.
//
// Aucune commande n'est construite par concaténation de chaîne : `execFile` reçoit un tableau
// d'arguments, donc un nom de fichier ne peut pas être interprété comme une commande.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Buffer } from "node:buffer";

const DEFAULT_TIMEOUT_MS = 120_000;

export async function findExecutable(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    if (!candidate) continue;
    // Un chemin absolu explicite (variable d'environnement) est testé tel quel ; un simple nom est
    // cherché dans le PATH du serveur.
    const found = await new Promise<string | null>((resolve) => {
      execFile(candidate.includes("/") ? "test" : "which", candidate.includes("/") ? ["-x", candidate] : [candidate], (error, stdout) => {
        if (error) return resolve(null);
        resolve(candidate.includes("/") ? candidate : stdout.trim().split("\n")[0] || null);
      });
    });
    if (found) return found;
  }
  return null;
}

export interface LocalConversionRequest {
  executable: string;
  /** Construit la ligne d'arguments à partir des chemins réels du dossier de travail. */
  args: (paths: { input: string; outputDir: string; workDir: string }) => string[];
  bytes: ArrayBuffer;
  filename: string;
  timeoutMs?: number;
}

/** Convertit un fichier en DXF avec un binaire local et renvoie le texte DXF produit. Le dossier de
 *  travail est TOUJOURS supprimé, y compris en cas d'échec du convertisseur. */
export async function convertLocallyToDxf(request: LocalConversionRequest): Promise<string> {
  const workDir = await mkdtemp(join(tmpdir(), "r3d-cad-"));
  const safeName = request.filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "input.dwg";
  const input = join(workDir, safeName);
  const outputDir = join(workDir, "out");
  try {
    await writeFile(input, Buffer.from(new Uint8Array(request.bytes)));
    await import("node:fs/promises").then((fs) => fs.mkdir(outputDir, { recursive: true }));
    await new Promise<void>((resolve, reject) => {
      execFile(request.executable, request.args({ input, outputDir, workDir }), { timeout: request.timeoutMs ?? DEFAULT_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 }, (error) => {
        if (error) reject(new Error(error.message.split("\n")[0]));
        else resolve();
      });
    });
    // Le fichier produit est cherché par son EXTENSION dans le dossier de sortie puis dans le
    // dossier de travail : les convertisseurs ne s'accordent pas sur l'endroit où ils écrivent.
    for (const directory of [outputDir, workDir]) {
      const entries = await readdir(directory).catch(() => [] as string[]);
      const produced = entries.find((entry) => entry.toLowerCase().endsWith(".dxf"));
      if (produced) return await readFile(join(directory, produced), "utf8");
    }
    throw new Error("le convertisseur n'a produit aucun fichier DXF");
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
