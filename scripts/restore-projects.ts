// Restauration sélective de projets depuis une sauvegarde EXTRAITE (voir selective-restore.ts).
//
// Usage :
//   node --experimental-strip-types scripts/restore-projects.ts --backup <dir>/data --live <dir>/data --ids a,b,c
//   … ajouter --apply pour écrire. Sans --apply : dry-run, rien n'est copié.
//
// Ne restaure que des projets ABSENTS du disque vivant, n'écrase aucun fichier, vérifie le
// propriétaire et l'empreinte de chaque copie. Écrit son journal sur la sortie standard (JSON).
import { applyProjectRestore, planProjectRestore } from "../src/lib/ops/selective-restore.ts";

function arg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

const backupDataDir = arg("backup");
const liveDataDir = arg("live");
const ids = (arg("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
if (!backupDataDir || !liveDataDir || ids.length === 0) {
  console.error("Usage : restore-projects.ts --backup <backup>/data --live <live>/data --ids id1,id2 [--apply]");
  process.exit(1);
}

const options = { backupDataDir, liveDataDir, projectIds: ids, ownersWithoutRecord: ["bootstrap-user"] };
const plans = await planProjectRestore(options);
if (!process.argv.includes("--apply")) {
  console.log(JSON.stringify({ mode: "dry-run", plans }, null, 1));
  process.exit(0);
}
const outcomes = await applyProjectRestore(options, plans);
console.log(JSON.stringify({ mode: "apply", at: new Date().toISOString(), outcomes }, null, 1));
if (outcomes.some((outcome) => !outcome.restored)) process.exitCode = 2;
