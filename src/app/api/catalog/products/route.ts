import { withCatalogMembership } from "@/lib/catalog/catalog-membership";
import { requireUser } from "@/lib/auth/session";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { createCreateCatalogProductHandler, createListCatalogProductsHandler } from "@/lib/catalog/catalog-product-handler";

const readCatalog = createListCatalogProductsHandler({ store: catalogProductStore });
export const POST = createCreateCatalogProductHandler({ requireUser, store: catalogProductStore });

// Catalogue metadata and uploaded files are available only to signed-in members.
export const GET = withCatalogMembership(requireUser, readCatalog);
