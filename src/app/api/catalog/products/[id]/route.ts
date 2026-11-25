import { withCatalogMembership } from "@/lib/catalog/catalog-membership";
import { requireUser } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createDeleteCatalogProductHandler, createGetCatalogProductHandler, createUpdateCatalogProductHandler } from "@/lib/catalog/catalog-product-handler";

const readCatalog = createGetCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });
export const PATCH = createUpdateCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });
export const DELETE = createDeleteCatalogProductHandler({ requireUser, isAdminUser, store: catalogProductStore });

// Catalogue metadata and uploaded files are available only to signed-in members.
export const GET = withCatalogMembership(requireUser, readCatalog);
