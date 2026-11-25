import { getTranslations } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

export async function generateMetadata(): Promise<Metadata> { const ui = await getTranslations(); return { title: ui("Mentions légales — Real3DRender") }; }

// Placeholders explicites ([À compléter : ...]) pour toute information non disponible dans le
// projet — jamais une adresse, un numéro d'enregistrement ou un contact inventés.
export default async function MentionsLegalesPage() {
  const ui = await getTranslations();

  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">{ui("Informations légales")}</p>
          <h1 className="text-h1">{ui("Mentions légales")}</h1>

          <h2 className="text-h3">{ui("Éditeur")}</h2>
          <p>{ui("Le site et le service Real3DRender sont édités par ")}<strong>{ui("Software4u LLC")}</strong>.</p>
          <p>{ui("Adresse légale : 30 N Gould St Ste R, Sheridan, WY 82801, États-Unis.")}</p>
          <p>{ui("EIN (Employer Identification Number) : 98-1874331.")}</p>
          <p>{ui("Contact : ")}<a href="mailto:contact@real3drender.com">{ui("contact@real3drender.com")}</a></p>

          <h2 className="text-h3">{ui("Produit / service")}</h2>
          <p>{ui("Real3DRender est une plateforme de visualisation architecturale et de décoration intérieure assistée par IA, permettant d'importer un plan, de générer une scène 3D, de l'aménager et d'en produire un rendu photoréaliste.")}</p>

          <h2 className="text-h3">{ui("Hébergement")}</h2>
          <p>{ui("Le service est hébergé par ")}<strong>{ui("HOSTINGER operations, UAB")}</strong>{ui(", Švitrigailos str. 34, Vilnius 03230, Lituanie.")}</p>
          <p>{ui("Téléphone : ")}<a href="tel:+37064503378">+370 645 03378</a> {ui(" — Email : ")}<a href="mailto:domains@hostinger.com">{ui("domains@hostinger.com")}</a></p>

          <h2 className="text-h3">{ui("Propriété intellectuelle")}</h2>
          <p>{ui("L'ensemble des éléments du site (marque, logo, interface, textes) est la propriété de Software4u LLC, sauf mention contraire. Les plans, images et projets importés par les utilisateurs restent leur propriété.")}</p>

          <p className="legal-note">{ui("Ce document nécessite une validation juridique finale avant toute mise en production commerciale — les sections marquées « [À compléter] » doivent être renseignées avec des informations réelles et vérifiées.")}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
