import { requireUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createUploadCatalogProductAssetHandler } from "@/lib/catalog/catalog-product-handler";

export const POST = createUploadCatalogProductAssetHandler({ requireUser, isAdminUser, store: catalogProductStore });
