import { requireUser } from "@/lib/auth/session";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createMineCatalogProductsHandler } from "@/lib/catalog/catalog-product-handler";

export const GET = createMineCatalogProductsHandler({ requireUser, store: catalogProductStore });
