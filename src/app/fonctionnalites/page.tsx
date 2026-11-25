import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { StudioFeatures } from "@/components/marketing/StudioFeatures";
import { WorkshopShowcase } from "@/components/marketing/WorkshopShowcase";
import { getTranslations } from "@/lib/i18n/server";

export async function generateMetadata() {
  const ui = await getTranslations();
  return {
    title: ui("Le studio — Real3DRender"),
    description: ui("Plan 2D, scène 3D, Atelier 3D pour créer vos meubles, canapés et objets personnalisés, Photo Studio et vidéo : découvrez votre espace de création."),
  };
}
export default async function FeaturesPage() {
  const ui = await getTranslations();
  return (
    <div className="shell couture-public">
      <Header />
      <main id="main-content">
        <div className="couture-page-intro container">
          <p className="eyebrow">{ui("Real3DRender · Les ateliers")}</p>
          <h1>
            {ui("Votre vision.")}
            <br />
            <em>{ui("Toutes ses dimensions.")}</em>
          </h1>
          <p>
            {ui(
              "Du plan à la vidéo, retrouvez tous vos outils dans le même espace. Avec l’Atelier 3D, créez des meubles, canapés, tables, luminaires et objets personnalisés, puis ajustez leurs formes, leurs dimensions et leurs matières.",
            )}
          </p>
        </div>
        <WorkshopShowcase />
        <StudioFeatures />
        <section className="couture-invitation container">
          <p className="eyebrow">{ui("À vous de créer")}</p>
          <h2>
            {ui("Le prochain espace")}
            <br />
            <em>{ui("sera le vôtre.")}</em>
          </h2>
          <Link href="/projets/nouveau" className="couture-cta">
            {ui("Ouvrir mon studio")} ↗
          </Link>
          <p>
            {ui(
              "Les générations IA dépendent du fournisseur choisi. Le coût est présenté avant votre confirmation.",
            )}
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
}
