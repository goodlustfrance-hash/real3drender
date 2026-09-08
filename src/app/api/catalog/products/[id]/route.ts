import { requireUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createDeleteCatalogProductHandler, createGetCatalogProductHandler, createUpdateCatalogProductHandler } from "@/lib/catalog/catalog-product-handler";

export const GET = createGetCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });
export const PATCH = createUpdateCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });
export const DELETE = createDeleteCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });
