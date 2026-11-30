// REPRENDRE UNE RÉPONSE IA DÉJÀ PAYÉE (ticket « L'IA NE GÉNÈRE RIEN »).
//
// Chaque réponse d'une analyse IA de dossier est gardée sur le serveur AVANT d'être contrôlée
// (voir checkpointDossierResponse). Quand le contrôle l'a refusée pour une raison corrigée depuis
// — une liste de niveaux manquante que ses propres murs permettent de reconstituer —, la relancer
// ferait payer deux fois la même lecture. Ce script reprend la réponse enregistrée, la repasse au
// contrôle ACTUEL et, si elle passe, en fait une proposition : un nouveau projet, comme l'analyse
// l'aurait fait. Aucun appel au fournisseur, aucun débit.
//
// Usage (sur le serveur, à la racine du projet, avec l'utilisateur de l'application) :
//   node --experimental-strip-types scripts/reprocess-dossier-response.ts <début de l'identifiant du job>
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { projectStore } from "../src/lib/projects/project-store.ts";
import { projectDocumentFileStore } from "../src/lib/projects/project-document-store.ts";
import { DOSSIER_JOB_DIR, dossierProposalSaver } from "../src/lib/projects/dossier-analysis-store.ts";
import { selectDossierPages, validateDossierProposal } from "../src/lib/projects/dossier-analysis.ts";

const prefix = process.argv[2];
if (!prefix || !/^[a-zA-Z0-9-]{6,}$/.test(prefix)) { console.error("Indiquez le début de l'identifiant du job (au moins 6 caractères)."); process.exit(2); }

async function find(): Promise<{ userId: string; projectId: string; path: string } | null> {
  for (const userId of await readdir(DOSSIER_JOB_DIR).catch(() => [])) {
    for (const projectId of await readdir(join(DOSSIER_JOB_DIR, userId)).catch(() => [])) {
      const dir = join(DOSSIER_JOB_DIR, userId, projectId, "responses");
      for (const file of await readdir(dir).catch(() => [])) if (file.startsWith(prefix) && file.endsWith(".json")) return { userId, projectId, path: join(dir, file) };
    }
  }
  return null;
}

const found = await find();
if (!found) { console.error(`Aucune réponse enregistrée pour un job commençant par « ${prefix} ».`); process.exit(1); }
const { raw } = JSON.parse(await readFile(found.path, "utf8")) as { raw: unknown };
let result;
try { result = validateDossierProposal(raw); }
catch (error) { console.error(`La réponse enregistrée est toujours refusée par le contrôle : ${error instanceof Error ? error.message : String(error)}`); process.exit(1); }
result.plan.coordinateSystem.positiveY = "down";
const original = await projectStore.getForUser(found.projectId, found.userId);
if (!original) { console.error("Le projet d'origine est introuvable."); process.exit(1); }
const selection = selectDossierPages(original.documents);
const files = new Map<string, Buffer>();
for (const page of selection.pages) if (!files.has(page.fileId)) {
  const bytes = await projectDocumentFileStore.get({ userId: found.userId, projectId: found.projectId, documentId: page.fileId });
  if (bytes) files.set(page.fileId, bytes);
}
const projectId = await dossierProposalSaver(projectStore, projectDocumentFileStore)(original, { userId: found.userId, pages: selection.pages.filter((page) => files.has(page.fileId)), files }, result);
console.log(`Proposition créée sans nouvel appel : ${result.counts.walls} murs, ${result.counts.doors} portes, ${result.counts.windows} fenêtres, ${result.plan.levels.length} niveau(x).`);
console.log(`Projet : /projets/${projectId}`);
