import { rebuildProject } from "@/lib/projects/rebuild-runner";

// Reconstruction SYNCHRONE, conservée telle quelle : le traitement lui-même vit dans
// rebuild-runner.ts et sert aussi au job de fond (voir ./jobs/route.ts).
export const POST = rebuildProject;
