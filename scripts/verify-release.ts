// Vérificateur de release, appelé par scripts/deploy.sh. Sort en 0 si la release est complète,
// en 1 sinon, avec la liste des défauts. Aucune sortie bavarde en cas de succès : ce script est un
// verrou, pas un rapport.
import { releaseProblems, describeProblems } from "../src/lib/deploy/release-guard.ts";

const directory = process.argv[2];
if (!directory) {
  console.error("usage: verify-release.ts <répertoire de release>");
  process.exit(2);
}

const problems = await releaseProblems(directory);
if (problems.length > 0) {
  console.error(`Release INCOMPLÈTE — ${problems.length} défaut(s) dans ${directory} :`);
  console.error(describeProblems(problems));
  process.exit(1);
}
console.log(`Release complète : ${directory}`);
