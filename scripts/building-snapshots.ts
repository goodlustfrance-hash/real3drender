// VUES DE CONTRÔLE DU MOTEUR PLAN → ARCHITECTURE → 3D, pour un corpus de plans.
//
// Usage :
//   node --experimental-strip-types scripts/building-snapshots.ts <dossier de sortie> <fichier>...
//
// Chaque fichier est soit un projet ou un plan enregistré (.json), soit un dessin CAD (.dwg, .dxf,
// .ifc — le DWG demande DWG_LOCAL_CONVERTER dans l'environnement). Pour chacun, le dossier
// <sortie>/<nom>/ reçoit :
//   source.html              aperçu des dessins retenus (fichier CAD) ;
//   extraction.html          ce que le moteur a compris : murs, portes, fenêtres, pièces ;
//   top.html                 dalles, murs et couvertures ;
//   perspective.html         le bâtiment extrudé, percé, sans toiture ;
//   perspectiveWithRoof.html le même, couvert ;
//   report.json              les étapes, les statuts et la validation ;
//   regions.json             (fichier CAD) la décision sur chaque dessin de la planche.
// Aucun appel réseau, aucun appel IA : tout est local et déterministe.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import type { ProjectPlan } from "../src/types/index.ts";
import { hasCurrentReconstruction, reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import { buildingSnapshots } from "../src/lib/building/snapshot-svg.ts";
import { readCADDocument } from "../src/lib/cad/cad-registry.ts";
import { buildingFromCadDocument, RegionConfirmationRequired } from "../src/lib/cad/cad-building.ts";
import { extractCADView } from "../src/lib/cad/cad-views.ts";
import { viewPreviewSvg } from "../src/lib/cad/cad-view-preview.ts";

const [output, ...files] = process.argv.slice(2);
if (!output || files.length === 0) {
  console.error("Usage : node --experimental-strip-types scripts/building-snapshots.ts <dossier de sortie> <fichier.json|.dwg|.dxf|.ifc>...");
  process.exit(1);
}

const page = (body: string) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff">${body}</body>`;

for (const file of files) {
  const name = basename(file, extname(file)).replace(/[^\p{L}\p{N}]+/gu, "-");
  const directory = join(output, name);
  mkdirSync(directory, { recursive: true });
  let plan: ProjectPlan;
  if (extname(file).toLowerCase() === ".json") {
    const content = JSON.parse(readFileSync(file, "utf8")) as { plan?: ProjectPlan } & ProjectPlan;
    plan = content.plan ?? content;
  } else {
    const bytes = readFileSync(file);
    const document = await readCADDocument({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, filename: basename(file) });
    try {
      const built = buildingFromCadDocument(document, { filename: basename(file), mimeType: "application/octet-stream" });
      plan = built.plan;
      if (built.decision) {
        writeFileSync(join(directory, "regions.json"), JSON.stringify({ confident: built.decision.confident, ambiguities: built.decision.ambiguities, proposals: built.decision.proposals, warnings: built.warnings }, null, 1));
        writeFileSync(join(directory, "source.html"), page(built.decision.chosen.map((entry) => `<h3 style="font-family:sans-serif">${entry.view.name}</h3>${viewPreviewSvg(extractCADView(document, entry.view)) ?? ""}`).join("")));
      }
    } catch (error) {
      if (!(error instanceof RegionConfirmationRequired)) throw error;
      writeFileSync(join(directory, "regions.json"), JSON.stringify({ confident: false, ambiguities: error.decision.ambiguities, proposals: error.decision.proposals }, null, 1));
      console.log(`${file} : confirmation requise — ${error.decision.ambiguities.join(" ")}`);
      continue;
    }
  }
  const reconstructed = hasCurrentReconstruction(plan) ? plan : reconstructBuilding(plan);
  const views = buildingSnapshots(reconstructed, name);
  for (const [key, markup] of Object.entries(views)) writeFileSync(join(directory, `${key}.html`), page(markup));
  writeFileSync(join(directory, "report.json"), JSON.stringify(reconstructed.building, null, 1));
  const validation = reconstructed.building?.validation;
  console.log(`${file} : ${validation?.ok ? "bâtiment cohérent" : "reconstruction incomplète"} — ${directory}`);
}
