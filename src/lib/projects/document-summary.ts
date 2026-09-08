// Résumé du dossier AVANT lancement de l'analyse (ticket « MULTI-DOCUMENTS », point 6) :
// « 5 documents détectés — 2 niveaux — 1 toiture — 1 coupe — 1 façade ».
//
// Fonction PURE : elle ne compte que ce que les documents déclarent réellement (leur type et leur
// niveau, devinés puis éventuellement corrigés par l'utilisateur). Aucune extrapolation — un
// document dont le rôle reste incertain n'est jamais compté comme un niveau, il est signalé comme
// à confirmer.
import { analysableDocuments, needsConfirmation, type ProjectDocument } from "./project-document.ts";

export interface DocumentSetSummary {
  total: number;
  /** Niveaux DISTINCTS réellement couverts par des plans de niveau (RDC, étage 1…). */
  levels: number;
  roofPlans: number;
  roofTerraces: number;
  sections: number;
  elevations: number;
  sitePlans: number;
  references: number;
  /** Maquettes BIM (IFC) : elles portent à elles seules tous les niveaux du bâtiment. */
  bimModels: number;
  others: number;
  /** Documents dont le rôle n'est pas assez sûr pour être utilisé tel quel. */
  unsure: number;
}

export function summariseDocuments(all: ProjectDocument[]): DocumentSetSummary {
  // Le FICHIER d'origine d'une planche découpée n'est pas compté : sinon « 3 documents détectés »
  // pour un DWG dont on a retenu 2 vues, ce qui ne correspond à rien de ce que l'utilisateur voit.
  const documents = analysableDocuments(all);
  const levels = new Set<number>();
  const summary: DocumentSetSummary = { total: documents.length, levels: 0, roofPlans: 0, roofTerraces: 0, sections: 0, elevations: 0, sitePlans: 0, references: 0, bimModels: 0, others: 0, unsure: 0 };
  for (const document of documents) {
    if (needsConfirmation(document)) summary.unsure += 1;
    if (document.level === "roof_terrace") { summary.roofTerraces += 1; continue; }
    if (document.type === "roof_plan" || document.level === "roof") { summary.roofPlans += 1; continue; }
    if (document.type === "section") { summary.sections += 1; continue; }
    if (document.type === "elevation") { summary.elevations += 1; continue; }
    if (document.type === "site_plan") { summary.sitePlans += 1; continue; }
    if (document.type === "reference_image") { summary.references += 1; continue; }
    if (document.type === "bim_model") { summary.bimModels += 1; continue; }
    if (document.type === "floor_plan") { if (typeof document.level === "number") levels.add(document.level); continue; }
    summary.others += 1;
  }
  summary.levels = levels.size;
  return summary;
}

const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;

/** Les lignes du résumé, dans l'ordre de lecture. Une catégorie absente n'apparaît pas — on ne
 *  liste jamais « 0 coupe ». */
export function describeDocumentSet(summary: DocumentSetSummary): string[] {
  const lines: string[] = [plural(summary.total, "document détecté", "documents détectés")];
  if (summary.levels > 0) lines.push(plural(summary.levels, "niveau", "niveaux"));
  if (summary.roofPlans > 0) lines.push(plural(summary.roofPlans, "toiture", "toitures"));
  if (summary.roofTerraces > 0) lines.push(plural(summary.roofTerraces, "terrasse de toiture", "terrasses de toiture"));
  if (summary.sections > 0) lines.push(plural(summary.sections, "coupe", "coupes"));
  if (summary.elevations > 0) lines.push(plural(summary.elevations, "façade", "façades"));
  if (summary.sitePlans > 0) lines.push(plural(summary.sitePlans, "plan de masse", "plans de masse"));
  if (summary.bimModels > 0) lines.push(plural(summary.bimModels, "maquette BIM", "maquettes BIM"));
  if (summary.references > 0) lines.push(plural(summary.references, "image de référence", "images de référence"));
  // « Annexe » et non « non classé » : depuis la décomposition des liasses PDF (ticket « PDF
  // MULTIPAGE »), cette catégorie contient des pages parfaitement identifiées — repérage menuiserie,
  // faux plafond, fondation, détail — qui n'ont simplement pas à fabriquer de géométrie. Les dire
  // « non classées » laissait croire à une lecture ratée.
  if (summary.others > 0) lines.push(plural(summary.others, "document annexe", "documents annexes"));
  return lines;
}
