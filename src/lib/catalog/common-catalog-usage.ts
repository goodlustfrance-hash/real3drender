// Comptage des PROJETS qui utilisent réellement un asset commun (étape "CONSOLIDATION PRODUIT",
// point 17 : "suppression physique uniquement si aucune dépendance"). Lecture ADMIN uniquement —
// l'appelant doit avoir vérifié requireAdmin(), exactement comme adminListAllProjects.
import { adminListAllProjects } from "../projects/project-store.ts";

/** Nombre de projets qui placent au moins une fois cet asset. Le mobilier n'existe QUE dans les
 *  SceneEdits (un ProjectPlan ne porte aucun meuble, voir src/types/index.ts) : les deux seules
 *  façons de référencer un asset y sont `addedFurniture[].assetId` (un ajout) et une valeur de
 *  `furnitureAssets` (un remplacement d'asset sur un meuble existant) — les deux sont comptées.
 *  Un projet corrompu ou sans éditions ne compte pas ; jamais une exception qui empêcherait
 *  l'administrateur de décider. */
export async function countCommonAssetUsages(assetId: string): Promise<number> {
  return (await countCommonAssetUsagesByAsset())[assetId] ?? 0;
}

/** Même comptage, mais pour TOUS les assets d'un coup — la liste d'administration a besoin de
 *  connaître les dépendances de chaque asset pour dire, AVANT toute confirmation, ce qui sera
 *  réellement supprimé (étape "REFONTE VISUELLE", point 12B). Compter asset par asset relirait
 *  tous les projets à chaque ligne ; ici les projets ne sont lus qu'une fois. */
export async function countCommonAssetUsagesByAsset(): Promise<Record<string, number>> {
  const projects = await adminListAllProjects();
  const counts: Record<string, number> = {};
  for (const project of projects) {
    const edits = project.edits?.edits;
    if (!edits) continue;
    // Un même projet ne compte qu'une fois par asset, même s'il le place dix fois : c'est un
    // nombre de PROJETS impactés, pas un nombre d'occurrences.
    // Les deux champs sont lus DÉFENSIVEMENT : des SceneEdits enregistrées par une version
    // antérieure du schéma n'ont pas forcément `addedFurniture`/`furnitureAssets`, et
    // `Object.values(undefined)` lève — ce qui faisait échouer le prérendu de /admin/catalogue,
    // donc le build entier, alors qu'un projet incomplet doit simplement ne rien compter.
    const referenced = new Set<string>([
      ...(Array.isArray(edits.addedFurniture) ? edits.addedFurniture.map((placement) => placement.assetId) : []),
      ...(edits.furnitureAssets && typeof edits.furnitureAssets === "object" ? Object.values(edits.furnitureAssets) : []),
    ]);
    for (const assetId of referenced) counts[assetId] = (counts[assetId] ?? 0) + 1;
  }
  return counts;
}
