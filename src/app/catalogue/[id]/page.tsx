import Link from "next/link";
import { notFound } from "next/navigation";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { ProductViewer } from "@/components/catalog/ProductViewer";
import { commonCatalogStore } from "@/lib/catalog/common-catalog-store";
import { resolveCommonCatalog } from "@/lib/catalog/common-catalog-resolve";
import { buildProductSheet } from "@/lib/catalog/product-sheet";
import { getSession } from "@/lib/auth/session";
import { isAdminUser } from "@/lib/auth/users";

// FICHE PRODUIT du catalogue commun (ticket « CATALOGUE COMMUN PRODUITS »).
//
// Publique pour un produit PUBLIÉ, comme le catalogue lui-même. Un produit masqué ou archivé n'est
// visible que du super-administrateur, qui doit pouvoir relire sa fiche avant de la publier — pour
// tout le monde d'autre, il n'existe pas (404), jamais une page « produit indisponible » qui
// révélerait son existence.
//
// Tout ce qui s'affiche vient du document du catalogue commun résolu (même source que
// /bibliotheque et /catalogue) : aucune donnée n'est recomposée ici, aucune valeur inventée.
export default async function CommonProductSheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const document = await commonCatalogStore.read();
  const asset = resolveCommonCatalog(document).find((item) => item.id === id);
  if (!asset) notFound();

  const user = await getSession();
  const isAdmin = user ? await isAdminUser(user.userId) : false;
  if (asset.status !== "published" && !isAdmin) notFound();

  const sheet = buildProductSheet(asset);

  return (
    <div className="shell">
      <Header />
      <div className="container product-sheet">
        <nav className="product-breadcrumb"><Link href="/catalogue">← Catalogue commun</Link></nav>

        <div className="product-layout">
          <div className="product-visual">
            <ProductViewer sheet={sheet} />
          </div>

          <div className="product-info">
            <p className="eyebrow">{sheet.categoryLabel}</p>
            <h1 className="product-title">{sheet.name}</h1>
            <div className="product-badges">
              <span className={`badge ${sheet.published ? "badge-green" : "badge-neutral"}`} data-field="status">{sheet.statusLabel}</span>
              {sheet.premium && <span className="badge badge-warm">Premium</span>}
              <span className="badge badge-neutral" data-field="model">{sheet.modelUrl ? "Modèle 3D · vue 360°" : "Photos du produit"}</span>
            </div>

            {sheet.description && <p className="product-description">{sheet.description}</p>}

            {sheet.facts.length > 0 && <dl className="product-facts" data-section="facts">
              {sheet.facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.href ? <a href={fact.href} target="_blank" rel="noreferrer noopener">Voir chez la marque ↗</a> : fact.value}</dd>
                </div>
              ))}
            </dl>}

            {sheet.measurements.length > 0 && <section className="product-block" data-section="measurements">
              <h2>Dimensions</h2>
              <dl className="product-measurements">
                {sheet.measurements.map((line) => <div key={line.id}><dt>{line.label}</dt><dd>{line.value}</dd></div>)}
              </dl>
            </section>}

            {sheet.sceneDimensions && <p className="product-scene-note">Encombrement dans une scène 3D : {sheet.sceneDimensions.width} × {sheet.sceneDimensions.depth} × {sheet.sceneDimensions.height} m.</p>}

            {isAdmin && <p className="product-admin-note"><Link href="/admin/catalogue" className="text-link">Modifier cette fiche dans le catalogue commun ↗</Link></p>}
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
