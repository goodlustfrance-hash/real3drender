import { getTranslations } from "@/lib/i18n/server";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { resolveCommonCatalog, resolveCommonCategories } from "@/lib/catalog/common-catalog-resolve";
import { countCommonAssetUsagesByAsset } from "@/lib/catalog/common-catalog-usage";
import { AdminCatalogTable } from "@/components/admin/AdminCatalogTable";
import { AdminCommonCatalogManager } from "@/components/admin/AdminCommonCatalogManager";

// Deux catalogues RÉELLEMENT distincts, jamais mélangés dans une seule table (étape "CONSOLIDATION
// PRODUIT", point 16) : la collection commune Real3DRender (assets livrés avec l'application +
// surcharges d'administration) et les produits appartenant aux vendeurs (CatalogProduct). Leurs
// règles de suppression ne sont pas les mêmes — un asset commun du code s'archive, un produit
// vendeur se supprime — les présenter ensemble rendrait cette différence illisible.
export default async function AdminCataloguePage() {
  const ui = await getTranslations();

  const [products, document, usages] = await Promise.all([catalogProductStore.listAll(), commonCatalogStore.read(), countCommonAssetUsagesByAsset()]);
  // Chaque asset est annoté de ce qui décide de sa suppression (point 12B) : `deletable` (ajouté
  // depuis l'admin — un asset livré dans le code n'est jamais supprimable) et le nombre de projets
  // qui en dépendent. La confirmation peut ainsi énoncer les conséquences RÉELLES avant le clic.
  const additions = new Set(document.additions.map((item) => item.id));
  // Étape "FINAL PRODUCT PASS" (point 11) : `deletable` ne dépend plus de l'ORIGINE de l'asset —
  // un asset livré avec l'application est désormais supprimable lui aussi. La seule condition est
  // l'absence de DÉPENDANCE : c'est elle qui protège les projets existants, pas la provenance du
  // fichier. `additions` reste utile pour dire à l'administrateur ce qui sera réellement effacé du
  // disque (voir la boîte de confirmation).
  const assets = resolveCommonCatalog(document).map((asset) => ({ ...asset, deletable: (usages[asset.id] ?? 0) === 0, filesOnDisk: additions.has(asset.id), usages: usages[asset.id] ?? 0 }));
  const categories = resolveCommonCategories(document);
  const published = assets.filter((asset) => asset.status === "published").length;

  return (
    <>
      <BackLink href="/admin" label={ui("Retour au dashboard admin")} />
      <PageHeader eyebrow={ui("Console Admin")} title={ui("Catalogue")} description={ui("{0} assets communs ({1} publiés) et {2} produit{3} vendeur — publier, masquer, archiver, réorganiser.", assets.length, published, products.length, products.length > 1 ? "s" : "")} />

      <section>
        <div className="library-section">
          <div><h2>{ui("Collection Real3DRender")}</h2><p>{ui("Assets livrés avec l'application et assets ajoutés depuis l'administration. Un asset du code s'archive, jamais ne se supprime.")}</p></div>
          <span className="library-section-count">{assets.length} {ui(" assets")}</span>
        </div>
        <AdminCommonCatalogManager initialAssets={assets} initialCategories={categories} />
      </section>

      <section>
        <div className="library-section">
          <div><h2>{ui("Produits vendeurs")}</h2><p>{ui("Les fiches produits créées par les comptes de la plateforme.")}</p></div>
          <span className="library-section-count">{products.length} {ui(" produit")}{ui(products.length > 1 ? "s" : "")}</span>
        </div>
        <AdminCatalogTable products={products} />
      </section>
    </>
  );
}
