import { withCatalogMembership } from "@/lib/catalog/catalog-membership";
import { requireUser } from "@/lib/auth/session";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createPublicCommonCatalogHandler } from "@/lib/catalog/common-catalog-handler";

const readCatalog = createPublicCommonCatalogHandler({ store: commonCatalogStore });

// Catalogue metadata and uploaded files are available only to signed-in members.
export const GET = withCatalogMembership(requireUser, readCatalog);
