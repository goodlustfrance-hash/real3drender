import { getTranslations } from "@/lib/i18n/server";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { toPublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import { PublicCatalogueBrowser } from "@/components/marketing/PublicCatalogueBrowser";
import { AssetLibraryBrowser } from "@/components/catalog/AssetLibraryBrowser";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { publicCommonCatalog, resolveCommonCategories } from "@/lib/catalog/common-catalog-resolve";

import { CatalogueGuard } from "@/components/catalog/CatalogueGuard";

export async function generateMetadata() {
  const ui = await getTranslations();
  return { title: ui("Catalogue privé — Real3DRender"), robots: { index: false, follow: false } };
}
export default function CataloguePage() { return <CatalogueGuard renderContent={MemberCatalogue} />; }

async function MemberCatalogue() {
  const ui = await getTranslations();

  const [products, document] = await Promise.all([catalogProductStore.listPublished(), commonCatalogStore.read()]);
  // Même source résolue que /bibliotheque (étape "CONSOLIDATION PRODUIT", point 16) : un asset
  // archivé ou masqué depuis l'administration disparaît AUSSI de la vitrine publique, sans quoi le
  // catalogue public continuerait d'exposer un modèle que la bibliothèque n'affiche plus.
  const realAssets = publicCommonCatalog(document).filter((asset) => asset.thumbnailRef);
  const categories = resolveCommonCategories(document).filter((category) => !category.hidden);
  return (
    <div className="shell couture-public catalogue-members">
      <Header />
      <div className="container" style={{ paddingTop: 70, paddingBottom: 90 }}>
        <header className="page-header">
          <div>
            <p className="eyebrow">{ui("Collection privée Real3DRender")}</p>
            <h1>{ui("Catalogue")}</h1>
            <p className="page-description">{ui("Mobilier, luminaires, matériaux et inspirations — la sélection réservée aux membres de la plateforme, alimentée par nos vendeurs et marques partenaires.")}</p>
          </div>
        </header>

        <div className="subhead" style={{ marginTop: 10 }}><h2>{ui("Collection Real3DRender")}</h2></div>
        <p className="page-description" style={{ marginBottom: 24, maxWidth: 620 }}>{ui("Une première sélection de modèles 3D réels (licence CC0), déjà utilisables dans vos projets — pas des produits vendeur, pas de prix, une collection de démarrage.")}</p>
        <AssetLibraryBrowser assets={realAssets} categories={categories} />

        {products.length > 0 && <>
          <div className="subhead" style={{ marginTop: 20 }}><h2>{ui("Vendeurs & marques partenaires")}</h2></div>
          <PublicCatalogueBrowser products={products.map(toPublicCatalogProduct)} />
        </>}
      </div>
      <Footer />
    </div>
  );
}
