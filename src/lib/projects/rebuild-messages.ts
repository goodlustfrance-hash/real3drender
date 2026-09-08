// LES PHRASES QUI ENGAGENT (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU DOSSIER », points 4 et 5).
//
// Module SANS AUCUNE DÉPENDANCE, pour la même raison que rebuild-steps.ts : il est lu par un
// composant client, et importer depuis lui le moindre module du pipeline PDF ferait entrer
// @napi-rs/canvas dans le bundle du navigateur — build cassé, pour une chaîne de caractères.

/** Une page dont la lecture locale échoue, telle que la vérification préalable la décrit. */
export interface RebuildAiNeedView { documentId: string; label: string; filename: string; role: "plan" | "coupe" | "façade"; reason: string }

/** L'avertissement affiché avant lancement. Il ne promet PAS de préserver une édition manuelle :
 *  la reconstruction repart des documents, et ce qui dérive de la géométrie est recalculé. */
export const REBUILD_WARNING = "Le bâtiment sera recalculé à partir des documents du dossier. Les modifications dérivées de la géométrie pourront être recalculées.";

/** Ce que le clic va réellement déclencher comme dépense. Le nombre et les noms viennent d'une
 *  tentative de lecture RÉELLE, jamais d'une estimation (voir rebuild-preflight.ts). */
export function describeAiNeeds(needs: RebuildAiNeedView[]): string {
  if (needs.length === 0) return "Aucune analyse IA : toutes les pages du dossier sont lues localement.";
  const names = needs.map((need) => need.label).join(", ");
  return `${needs.length} page${needs.length > 1 ? "s nécessitent" : " nécessite"} une analyse IA : ${names}`;
}
