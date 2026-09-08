import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

export const metadata: Metadata = { title: "Mentions légales — Real3DRender" };

// Placeholders explicites ([À compléter : ...]) pour toute information non disponible dans le
// projet — jamais une adresse, un numéro d'enregistrement ou un contact inventés.
export default function MentionsLegalesPage() {
  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">Informations légales</p>
          <h1 className="text-h1">Mentions légales</h1>

          <h2 className="text-h3">Éditeur</h2>
          <p>Le site et le service Real3DRender sont édités par <strong>Software4u LLC</strong>.</p>
          <p>Adresse légale : 30 N Gould St Ste R, Sheridan, WY 82801, États-Unis.</p>
          <p>EIN (Employer Identification Number) : 98-1874331.</p>
          <p>Contact : <a href="mailto:contact@real3drender.com">contact@real3drender.com</a></p>

          <h2 className="text-h3">Produit / service</h2>
          <p>Real3DRender est une plateforme de visualisation architecturale et de décoration intérieure assistée par IA, permettant d&apos;importer un plan, de générer une scène 3D, de l&apos;aménager et d&apos;en produire un rendu photoréaliste.</p>

          <h2 className="text-h3">Hébergement</h2>
          <p>Le service est hébergé par <strong>HOSTINGER operations, UAB</strong>, Švitrigailos str. 34, Vilnius 03230, Lituanie.</p>
          <p>Téléphone : <a href="tel:+37064503378">+370 645 03378</a> — Email : <a href="mailto:domains@hostinger.com">domains@hostinger.com</a></p>

          <h2 className="text-h3">Propriété intellectuelle</h2>
          <p>L&apos;ensemble des éléments du site (marque, logo, interface, textes) est la propriété de Software4u LLC, sauf mention contraire. Les plans, images et projets importés par les utilisateurs restent leur propriété.</p>

          <p className="legal-note">Ce document nécessite une validation juridique finale avant toute mise en production commerciale — les sections marquées « [À compléter] » doivent être renseignées avec des informations réelles et vérifiées.</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
