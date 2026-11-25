import { getTranslations } from "@/lib/i18n/server";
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

import { CatalogueGuard } from "@/components/catalog/CatalogueGuard";

export const metadata = { robots: { index: false, follow: false } };
export default function CommonProductSheetPage({ params }: { params: Promise<{ id: string }> }) {
  return <CatalogueGuard renderContent={() => MemberProductSheet({ params })} />;
}

async function MemberProductSheet({ params }: { params: Promise<{ id: string }> }) {
  const ui = await getTranslations();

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
        <nav className="product-breadcrumb"><Link href="/catalogue">{ui("← Catalogue commun")}</Link></nav>

        <div className="product-layout">
          <div className="product-visual">
            <ProductViewer sheet={sheet} />
          </div>

          <div className="product-info">
            <p className="eyebrow">{ui(sheet.categoryLabel)}</p>
            <h1 className="product-title">{sheet.name}</h1>
            <div className="product-badges">
              <span className={`badge ${sheet.published ? "badge-green" : "badge-neutral"}`} data-field="status">{ui(sheet.statusLabel)}</span>
              {sheet.premium && <span className="badge badge-warm">{ui("Premium")}</span>}
              <span className="badge badge-neutral" data-field="model">{ui(sheet.modelUrl ? "Modèle 3D · vue 360°" : "Photos du produit")}</span>
            </div>

            {sheet.description && <p className="product-description">{ui(sheet.description)}</p>}

            {sheet.facts.length > 0 && <dl className="product-facts" data-section="facts">
              {sheet.facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{ui(fact.label)}</dt>
                  <dd>{fact.href ? <a href={fact.href} target="_blank" rel="noreferrer noopener">{ui("Voir chez la marque ↗")}</a> : fact.value}</dd>
                </div>
              ))}
            </dl>}

            {sheet.measurements.length > 0 && <section className="product-block" data-section="measurements">
              <h2>{ui("Dimensions")}</h2>
              <dl className="product-measurements">
                {sheet.measurements.map((line) => <div key={line.id}><dt>{ui(line.label)}</dt><dd>{ui(line.value)}</dd></div>)}
              </dl>
            </section>}

            {sheet.sceneDimensions && <p className="product-scene-note">{ui("Encombrement dans une scène 3D : ")}{sheet.sceneDimensions.width} × {sheet.sceneDimensions.depth} × {sheet.sceneDimensions.height} m.</p>}

            {isAdmin && <p className="product-admin-note"><Link href="/admin/catalogue" className="text-link">{ui("Modifier cette fiche dans le catalogue commun ↗")}</Link></p>}
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
