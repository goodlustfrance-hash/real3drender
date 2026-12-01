import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { CinematicHero } from "@/components/marketing/CinematicHero";
import { MutationStage } from "@/components/marketing/MutationStage";
import { StudioFeatures } from "@/components/marketing/StudioFeatures";
import { WorkshopShowcase } from "@/components/marketing/WorkshopShowcase";
import { Capabilities, HowItWorks } from "@/components/marketing/HowItWorks";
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
        <Capabilities />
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
          <p className="eyebrow">{ui("Commencez maintenant")}</p>
          <h2>{ui("Prêt à voir votre plan en 3D ?")}</h2>
          <div className="couture-invitation-actions">
            <Link href="/projets/nouveau" className="couture-cta">
              {ui("Commencer avec mon plan")} ↗
            </Link>
            <Link href="/contact" className="couture-text-link">
              {ui("Nous contacter")} ↗
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
