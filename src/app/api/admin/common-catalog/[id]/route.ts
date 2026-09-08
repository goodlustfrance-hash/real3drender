import { requireAdmin } from "@/lib/auth/session";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createDeleteCommonAssetHandler, createUpdateCommonAssetHandler } from "@/lib/catalog/common-catalog-handler";
import { countCommonAssetUsages } from "@/lib/catalog/common-catalog-usage";

export const PATCH = createUpdateCommonAssetHandler({ requireAdmin, store: commonCatalogStore });
export const DELETE = createDeleteCommonAssetHandler({ requireAdmin, store: commonCatalogStore, countUsages: countCommonAssetUsages });
