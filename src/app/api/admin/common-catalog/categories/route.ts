import { requireAdmin } from "@/lib/auth/session";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createUpsertCommonCategoryHandler } from "@/lib/catalog/common-catalog-handler";

export const POST = createUpsertCommonCategoryHandler({ requireAdmin, store: commonCatalogStore });
