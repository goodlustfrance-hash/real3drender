import { getDynamicCatalogSnapshot } from "@/lib/catalog/catalog-product-bridge";
import { requireUser } from "@/lib/auth/session";
import { withCatalogMembership } from "@/lib/catalog/catalog-membership";

export const GET = withCatalogMembership(requireUser, async () => {
  const user = await requireUser();
  const snapshot = await getDynamicCatalogSnapshot(user.userId);
  return Response.json(snapshot);
});
