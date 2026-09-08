import { requireUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createServeCatalogProductAssetHandler } from "@/lib/catalog/catalog-product-handler";

export const GET = createServeCatalogProductAssetHandler({ requireUser, isAdminUser, store: catalogProductStore });
