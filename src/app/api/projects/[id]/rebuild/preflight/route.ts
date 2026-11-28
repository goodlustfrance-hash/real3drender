import { rebuildPreflight, rebuildPreflightStart } from "@/lib/projects/rebuild-runner";

// Lecture seule : ce que la reconstruction lira localement, et ce qu'elle devrait faire analyser
// par un modèle payant. Le câblage vit dans rebuild-runner.ts, comme la reconstruction elle-même.
export const GET = rebuildPreflight;
// La vérification relit réellement chaque plan du dossier : elle démarre en tâche de fond (POST),
// et l'écran suit sa progression avec GET ?check=… — jamais une requête de plusieurs minutes.
export const POST = rebuildPreflightStart;
