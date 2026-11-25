import { getTranslations } from "@/lib/i18n/server";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { toPublicPortfolioItem } from "@/lib/portfolio/portfolio-types";
import { PortfolioGallery } from "@/components/marketing/PortfolioGallery";
import { PortfolioGrid } from "@/components/marketing/PortfolioGrid";

export const metadata = { title: "Portfolio — Real3DRender" };
/** Editorial inspirations never replace the media of actual published work. */
export default async function PortfolioPage() {
  const ui = await getTranslations();
  const publicItems = (await portfolioStore.listPublished()).map(
    toPublicPortfolioItem,
  );
  return (
    <div className="shell couture-public">
      <Header />
      <main id="main-content">
        <div className="couture-page-intro container">
          <p className="eyebrow">{ui("Real3DRender · Portfolio")}</p>
          <h1>
            {ui("Des espaces")}
            <br />
            <em>{ui("qui restent en mémoire.")}</em>
          </h1>
          <p>
            {ui(
              "Matières, perspectives et lumière. Explorez notre sélection d’inspirations, puis les réalisations publiées du studio.",
            )}
          </p>
        </div>
        <PortfolioGrid />
        {publicItems.length > 0 && (
          <section className="couture-published container">
            <div className="couture-section-head">
              <div>
                <p className="eyebrow">{ui("Dans le studio")}</p>
                <h2>
                  {ui("Les réalisations")} <em>{ui("publiées.")}</em>
                </h2>
              </div>
              <p>
                {publicItems.length} {ui("contenus publiés")}
              </p>
            </div>
            <PortfolioGallery items={publicItems} />
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
