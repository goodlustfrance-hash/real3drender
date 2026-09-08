import Image from "next/image";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { Reveal } from "@/components/marketing/Reveal";
import { Parallax } from "@/components/marketing/Parallax";
import { portfolioStore } from "@/lib/portfolio/portfolio-store";
import { toPublicPortfolioItem } from "@/lib/portfolio/portfolio-types";
import { PortfolioGallery } from "@/components/marketing/PortfolioGallery";

// Portfolio repris à l'étape "REFONTE VISUELLE" (point 16) : "ne change pas leurs données — refais
// leur présentation". Les contenus publiés restent EXACTEMENT les mêmes (portfolioStore) ; ce qui
// change est le cadre — un hero pleine largeur bâti sur le premier média RÉELLEMENT publié, un
// compteur honnête, puis la même galerie masonry.
export default async function PortfolioPage() {
  const items = await portfolioStore.listPublished();
  const publicItems = items.map(toPublicPortfolioItem);
  // Média du hero : la première pièce publiée du portfolio, jamais une image d'illustration
  // choisie ailleurs — la page s'ouvre donc sur une vraie sortie du produit. Pour une vidéo, on
  // prend son POSTER : le hero reste une image fixe, jamais une lecture automatique en fond.
  const heroItem = publicItems.find((item) => item.mediaType === "image" || item.posterFile) ?? null;
  const heroMedia = heroItem ? `/api/portfolio/${heroItem.id}/${heroItem.mediaType === "image" ? "media" : "poster"}` : null;

  return (
    <div className="shell">
      <Header />

      <section className="portfolio-hero">
        {heroMedia && <div className="portfolio-hero-media" aria-hidden="true">
          <Parallax strength={14}>
            <Image src={heroMedia} alt="" fill sizes="100vw" priority style={{ objectFit: "cover" }} unoptimized />
          </Parallax>
          <span className="portfolio-hero-veil" />
        </div>}
        <div className="container portfolio-hero-inner">
          <Reveal><p className="eyebrow">Vitrine Real3DRender</p></Reveal>
          <Reveal delay={90}><h1 className="text-display portfolio-hero-title">Portfolio</h1></Reveal>
          <Reveal delay={180}><p className="portfolio-hero-copy">Intérieur, architecture, extérieur, mobilier, Photo Studio, rendu, vidéo — un aperçu de ce que le studio permet de produire.</p></Reveal>
          <Reveal delay={260}><p className="portfolio-hero-count text-numeric">{publicItems.length} contenus publiés</p></Reveal>
        </div>
      </section>

      <div className="container portfolio-body">
        <PortfolioGallery items={publicItems} />
      </div>
      <Footer />
    </div>
  );
}
