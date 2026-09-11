import { ProductAvailability } from "@/components/catalog/ProductAvailability";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { getSession } from "@/lib/auth/session";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { CATALOG_PRODUCT_CATEGORY_LABELS, toPublicCatalogProduct } from "@/lib/catalog/catalog-product-types";
import { PublicCatalogueBrowser } from "@/components/marketing/PublicCatalogueBrowser";
import { AssetLibraryBrowser } from "@/components/catalog/AssetLibraryBrowser";
import { productActions } from "@/lib/workspace/seller-journey";
import { projectStore } from "@/lib/projects/project-store";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { publicCommonCatalog, resolveCommonCategories } from "@/lib/catalog/common-catalog-resolve";

const STATUS_LABEL: Record<string, string> = { draft: "Brouillon", published: "Publié", hidden: "Masqué" };

// Bibliothèque Studio (étape "PASSE PRODUCT CREDIBILITY / PRO", point 1) : route PRIVÉE et
// distincte de /catalogue (public/marketing) — sert à ajouter des éléments réels à ses projets ET
// à gérer son propre catalogue produits (vendeur/architecte, voir CatalogProductEditor). Protégée
// par middleware.ts (/bibliotheque/:path*) ; getSession() reste une seconde ligne de défense.
export default async function BibliothequePage() {
  const user = await getSession();
  if (!user) redirect("/connexion?from=/bibliotheque");

  const [published, mine, document, projects] = await Promise.all([catalogProductStore.listPublished(), catalogProductStore.listByOwner(user.userId), commonCatalogStore.read(), projectStore.list(user.userId)]);
  // Destination de « Ajouter au projet » : le projet 3D le plus récent du compte, sinon la création
  // d'un projet — jamais une liste vide.
  const planProjectId = projects.find((project) => project.plan !== null)?.id ?? null;
  // Étape "CONSOLIDATION PRODUIT", points 16-18 : la bibliothèque affiche désormais la collection
  // commune RÉSOLUE (surcharges d'administration appliquées, assets masqués/archivés retirés) —
  // plus jamais assetCatalog brut, qui réafficherait un modèle que l'administrateur vient
  // d'archiver et ignorerait tout renommage ou reclassement.
  const commonAssets = publicCommonCatalog(document);
  const categories = resolveCommonCategories(document).filter((category) => !category.hidden);

  return (
    <AppShell>
      <PageHeader eyebrow="Bibliothèque Studio" title="Bibliothèque" description="Le catalogue public disponible pour vos projets, et vos propres produits." action={<Link href="/bibliotheque/nouveau" className="button button-primary">Ajouter un produit ↗</Link>} />

      {/* Bibliothèque commune du moteur (étape "PRIORITÉ ABSOLUE — REFONTE VISUELLE + FONCTIONS
         RÉELLES", point 3) : recherche + filtres par catégorie sur les 13 catégories réelles,
         mêmes données que le panneau "Ajouter" de Plan Studio (asset-catalog.ts, filterAssets),
         une seule source jamais dupliquée. Un placeholder reste visuellement distinct (icône de
         catégorie), jamais présenté comme un vrai modèle. */}
      <div className="library-section">
        <div><h2>Collection Real3DRender</h2><p>La bibliothèque commune, disponible dans tous vos projets. Collection Premium en premier.</p></div>
        <span className="library-section-count">{commonAssets.length} références</span>
      </div>
      <AssetLibraryBrowser assets={commonAssets} categories={categories} />

      <div className="library-section">
        <div><h2>Mes produits</h2><p>Votre catalogue PRIVÉ. Un produit n&apos;est visible des autres que si vous le passez vous-même en « Publié » depuis sa fiche — rien n&apos;est publié automatiquement.</p></div>
        <span className="library-section-count">{mine.length} produit{mine.length > 1 ? "s" : ""}</span>
      </div>
      {mine.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 50 }}><h3>Aucun produit pour l&apos;instant</h3><p>Ajoutez un canapé, un luminaire ou un matériau : une photo suffit pour le mettre ensuite dans la pièce d&apos;un client.</p><Link href="/bibliotheque/nouveau" className="button button-primary" style={{ marginTop: 16 }}>Ajouter mon premier produit ↗</Link></div>
      ) : (
        <div className="my-product-grid" data-testid="my-products">
          {mine.map((product) => {
            const thumbnail = product.files.thumbnail ? `/api/catalog/products/${product.id}/files/${encodeURIComponent(product.files.thumbnail)}` : null;
            return <article key={product.id} className="my-product-card" data-product={product.id}>
              <Link href={`/bibliotheque/${product.id}`} className="my-product-visual">
                {thumbnail
                  ? /* `loading="eager"` : la photo EST la fiche produit — en chargement différé, le vendeur voit
                       d'abord une grille de rectangles vides. */
                    <Image src={thumbnail} alt="" fill sizes="(max-width: 900px) 45vw, 240px" style={{ objectFit: "contain" }} unoptimized loading="eager" />
                  : <span className="my-product-noimage">Sans photo</span>}
              </Link>
              <div className="my-product-body">
                <strong>{product.name}</strong>
                <small>{CATALOG_PRODUCT_CATEGORY_LABELS[product.category]}{product.manufacturer ? ` · ${product.manufacturer}` : ""}{product.sku ? ` · ${product.sku}` : ""}</small>
                <ProductAvailability hasModel={Boolean(product.files.model && product.files.model.format !== "obj")} hasPhoto={Boolean(product.files.thumbnail)} />
                <small className="my-product-status">{STATUS_LABEL[product.status]}{product.variants && product.variants.length > 0 ? ` · ${product.variants.length} variante${product.variants.length > 1 ? "s" : ""}` : ""}</small>
                {/* Les actions COMMERCIALES du produit : chacune ouvre un écran réel, et « Ajouter
                   au projet » n'apparaît que si le produit a un modèle 3D — sans modèle, il n'est
                   pas plaçable dans une scène. */}
                <div className="my-product-actions">
                  {productActions({ id: product.id, hasThumbnail: Boolean(product.files.thumbnail), hasModel: Boolean(product.files.model && product.files.model.format !== "obj") }, planProjectId).map((action) => (
                    <Link key={action.id} href={action.href} className="my-product-action" data-action={action.id}>{action.label}</Link>
                  ))}
                </div>
              </div>
            </article>;
          })}
        </div>
      )}

      <div className="library-section">
        <div><h2>Catalogue public</h2><p>Les produits publiés par les vendeurs de la plateforme.</p></div>
        <span className="library-section-count">{published.length} publié{published.length > 1 ? "s" : ""}</span>
      </div>
      <PublicCatalogueBrowser products={published.map(toPublicCatalogProduct)} />

      <Card className="setting-row" style={{ marginTop: 40 }}>
        <div><h3>Matériaux et modèles 3D</h3><p>Un produit avec un modèle 3D validé (.glb/.gltf) devient réellement plaçable dans Plan Studio. Sans modèle, il reste utilisable comme référence photo dans Photo Studio → Produit → Pièce.</p></div>
      </Card>
    </AppShell>
  );
}
