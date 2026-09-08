import { requireAdmin } from "@/lib/auth/session";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createUploadCommonAssetFileHandler } from "@/lib/catalog/common-catalog-handler";

export const POST = createUploadCommonAssetFileHandler({ requireAdmin, store: commonCatalogStore });
