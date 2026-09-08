import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { toPublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import { PublicCatalogueBrowser } from "@/components/marketing/PublicCatalogueBrowser";
import { AssetLibraryBrowser } from "@/components/catalog/AssetLibraryBrowser";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { publicCommonCatalog, resolveCommonCategories } from "@/lib/catalog/common-catalog-resolve";

// Correction urgente (étape "PASSE PRODUCT CREDIBILITY / PRO", point 1) : /catalogue est une page
// PUBLIQUE/marketing — elle doit utiliser le Header/Footer publics, jamais l'AppShell de l'espace
// Studio (sidebar, navigation compte). Un visiteur non connecté voyait auparavant le chrome de
// l'espace authentifié, ce qui n'est plus le cas : cette page n'est plus protégée par middleware.ts
// et ne dépend d'aucune session. La bibliothèque INTERNE au Studio (ajouter un élément à un projet)
// vit désormais sur /bibliotheque (voir ce fichier), une route entièrement séparée.
// Collection Real3DRender (étape "REFONTE VISUELLE OBLIGATOIRE", point 7) : le catalogue public
// était vide tant qu'aucun vendeur ne publie de fiche produit (workflow admin-modéré, inchangé).
// En attendant, les VRAIS modèles 3D CC0 déjà licenciés (voir MODEL-SOURCES.md, mêmes données que
// /bibliotheque, jamais dupliquées) sont montrés comme collection d'exemple — jamais un prix, un
// SKU ou une marque commerciale inventée, seulement l'attribution CC0 réelle (ex. "Poly Haven").
export default async function CataloguePage() {
  const [products, document] = await Promise.all([catalogProductStore.listPublished(), commonCatalogStore.read()]);
  // Même source résolue que /bibliotheque (étape "CONSOLIDATION PRODUIT", point 16) : un asset
  // archivé ou masqué depuis l'administration disparaît AUSSI de la vitrine publique, sans quoi le
  // catalogue public continuerait d'exposer un modèle que la bibliothèque n'affiche plus.
  const realAssets = publicCommonCatalog(document).filter((asset) => asset.thumbnailRef);
  const categories = resolveCommonCategories(document).filter((category) => !category.hidden);
  return (
    <div className="shell">
      <Header />
      <div className="container" style={{ paddingTop: 70, paddingBottom: 90 }}>
        <header className="page-header">
          <div>
            <p className="eyebrow">Vitrine Real3DRender</p>
            <h1>Catalogue</h1>
            <p className="page-description">Mobilier, luminaires, matériaux et inspirations — la sélection publique de la plateforme, alimentée par nos vendeurs et marques partenaires.</p>
          </div>
        </header>

        <div className="subhead" style={{ marginTop: 10 }}><h2>Collection Real3DRender</h2></div>
        <p className="page-description" style={{ marginBottom: 24, maxWidth: 620 }}>Une première sélection de modèles 3D réels (licence CC0), déjà utilisables dans vos projets — pas des produits vendeur, pas de prix, une collection de démarrage.</p>
        <AssetLibraryBrowser assets={realAssets} categories={categories} />

        {products.length > 0 && <>
          <div className="subhead" style={{ marginTop: 20 }}><h2>Vendeurs &amp; marques partenaires</h2></div>
          <PublicCatalogueBrowser products={products.map(toPublicCatalogProduct)} />
        </>}
      </div>
      <Footer />
    </div>
  );
}
