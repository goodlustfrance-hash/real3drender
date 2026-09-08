import { rebuildPreflight } from "@/lib/projects/rebuild-runner";

// Lecture seule : ce que la reconstruction lira localement, et ce qu'elle devrait faire analyser
// par un modèle payant. Le câblage vit dans rebuild-runner.ts, comme la reconstruction elle-même.
export const GET = rebuildPreflight;
