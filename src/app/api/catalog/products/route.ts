import { requireUser } from "@/lib/auth/session";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createCreateCatalogProductHandler, createListCatalogProductsHandler } from "@/lib/catalog/catalog-product-handler";

export const GET = createListCatalogProductsHandler({ store: catalogProductStore });
export const POST = createCreateCatalogProductHandler({ requireUser, store: catalogProductStore });
