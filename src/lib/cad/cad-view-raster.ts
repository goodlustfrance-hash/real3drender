// UNE VUE D'UNE PLANCHE CAD, EN DOCUMENT PUIS EN IMAGE. Une seule définition, pour la reconstruction
// (qui lit la géométrie de la vue) comme pour l'analyse IA du dossier (qui la regarde en image).
import { readCADDocument } from "./cad-registry.ts";
import { detectCADViews } from "./cad-views.ts";
import { levelDocumentOf } from "./cad-building.ts";
import { rasterizeCanonicalDocument, type CadRasterOptions } from "./cad-raster.ts";

export interface CadViewInput { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }

/** Quand le document est une VUE d'une planche multi-dessins, seule cette vue est convertie : c'est
 *  ce qui empêche un DWG portant RDC + étage + façade de devenir un seul plan mélangé. */
export async function canonicalCadView(input: CadViewInput) {
  const document = await readCADDocument(input);
  if (!input.viewId) return document;
  const view = detectCADViews(document).find((candidate) => candidate.id === input.viewId);
  // Vue introuvable (fichier remplacé depuis la sélection) : on préfère la planche entière à un
  // échec silencieux, et l'avertissement de conversion dira ce qui a été lu.
  // Une vue retenue est redressée selon l'orientation des murs du DOCUMENT — la même pour tous les
  // niveaux d'une planche — puis ramenée près de l'origine avant l'empilement.
  return view ? levelDocumentOf(document, view) : document;
}

/** L'image de la vue ; `null` quand elle ne porte aucun trait. */
export async function rasterizeCadView(input: CadViewInput, options: CadRasterOptions = {}): Promise<{ bytes: ArrayBuffer; mimeType: string } | null> {
  const png = await rasterizeCanonicalDocument(await canonicalCadView(input), options);
  return png === null ? null : { bytes: png, mimeType: "image/png" };
}
