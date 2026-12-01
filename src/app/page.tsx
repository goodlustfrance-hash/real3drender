import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { CinematicHero } from "@/components/marketing/CinematicHero";
import { MutationStage } from "@/components/marketing/MutationStage";
import { StudioFeatures } from "@/components/marketing/StudioFeatures";
import { WorkshopShowcase } from "@/components/marketing/WorkshopShowcase";
import { HowItWorks } from "@/components/marketing/HowItWorks";
import { PortfolioGrid } from "@/components/marketing/PortfolioGrid";
import { getTranslations } from "@/lib/i18n/server";
import { resolveArchitectureFormats } from "@/lib/plan-import/architecture-formats-server";

/** Editorial entry point. Interactive clients are small isolated islands; no 3D renderer,
 * auth secrets or AI requests are loaded by the public showcase. */
export default async function Home() {
  const ui = await getTranslations();
  const formats = await resolveArchitectureFormats();
  return (
    <div className="shell couture-public">
      <Header />
      <main id="main-content">
        <CinematicHero />
        <HowItWorks />
        <WorkshopShowcase />
        <section className="couture-manifesto container">
          <p className="eyebrow">{ui("Un studio. Des possibles infinis.")}</p>
          <h2>
            {ui("Dessiner une intention.")}
            <br />
            {ui("Composer un lieu.")}
            <br />
            <em>{ui("Faire naître une émotion.")}</em>
          </h2>
          <div>
            <span className="couture-fine-rule" />
            <p>
              {ui(
                "Architecture, design d’intérieur, mobilier. Real3DRender réunit les outils pour passer du plan à une présentation qui raconte votre projet.",
              )}
            </p>
            <p>
              {ui(
                "Avec l’Atelier 3D, créez vos propres meubles, canapés, tables, luminaires et objets décoratifs. Personnalisez leurs formes, leurs dimensions et leurs matières.",
              )}
            </p>
            <Link href="/fonctionnalites" className="couture-text-link">
              {ui("Découvrir le studio")} ↗
            </Link>
          </div>
        </section>
        <MutationStage />
        <div id="formats" className="couture-formats container">
          <span>{ui("Vos plans sont le point de départ")}</span>
          <div>
            {formats.map((format) => (
              <span
                key={format.id}
                title={ui(format.note)}
                className={
                  format.status === "disponible" ? "" : "is-unavailable"
                }
              >
                {ui(format.label)}
                {format.status !== "disponible"
                  ? " · " + ui("Selon configuration")
                  : ""}
              </span>
            ))}
          </div>
        </div>
        <StudioFeatures />
        <PortfolioGrid />
        <section className="couture-invitation container">
          <p className="eyebrow">{ui("Votre prochain chapitre")}</p>
          <h2>
            {ui("Les beaux projets")}
            <br />
            {ui("commencent par")} <em>{ui("une idée.")}</em>
          </h2>
          <div className="couture-invitation-actions">
            <Link href="/projets/nouveau" className="couture-cta">
              {ui("Donner vie à mon projet")} ↗
            </Link>
            <Link href="/contact" className="couture-text-link">
              {ui("Parlons de votre vision")} ↗
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
