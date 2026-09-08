import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { createReadCommonAssetFileHandler } from "@/lib/catalog/common-catalog-handler";

// Publique par nécessité : la scène 3D de n'importe quel utilisateur doit pouvoir charger le
// modèle/la miniature d'un asset du catalogue commun, comme elle charge /models/... .
export const GET = createReadCommonAssetFileHandler({ store: commonCatalogStore });
