import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createPublicCommonCatalogHandler } from "@/lib/catalog/common-catalog-handler";

// Publique (aucune auth) : seuls les assets `published` de la collection commune — exactement le
// même principe que /api/catalog/furniture-assets, dont c'est la vue éditoriale.
export const GET = createPublicCommonCatalogHandler({ store: commonCatalogStore });
