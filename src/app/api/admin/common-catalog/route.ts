import { requireAdmin } from "@/lib/auth/session";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createCreateCommonAssetHandler, createListCommonCatalogHandler } from "@/lib/catalog/common-catalog-handler";
import { countCommonAssetUsagesByAsset } from "@/lib/catalog/common-catalog-usage";

export const GET = createListCommonCatalogHandler({ requireAdmin, store: commonCatalogStore, countUsagesByAsset: countCommonAssetUsagesByAsset });

// Création d'un asset de la collection commune (point 12B) : c'est le seul type d'asset
// physiquement supprimable ensuite, ses fichiers vivant dans data/ et non dans le dépôt.
export const POST = createCreateCommonAssetHandler({ requireAdmin, store: commonCatalogStore });
