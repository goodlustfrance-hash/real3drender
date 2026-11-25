import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

// Finalisation "états loading/error/empty cohérents" : sans ce fichier, Next.js sert sa page 404
// générique non stylée pour toute route inconnue — remplacée ici par une page sur la charte du
// produit, même structure que les pages légales (Header/Footer + .shell/.section/.container).
export default async function NotFound() {
  const ui = await getTranslations();

  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container" style={{ textAlign: "center" }}>
          <p className="eyebrow">{ui("Erreur 404")}</p>
          <h1 className="text-h1">{ui("Cette page n'existe pas.")}</h1>
          <p className="page-description">{ui("La page que vous cherchez a peut-être été déplacée ou n'a jamais existé.")}</p>
          <Link href="/" className="button button-primary" style={{ display: "inline-flex", marginTop: 24 }}>{ui("Retour à l'accueil ↗")}</Link>
        </div>
      </section>
      <Footer />
    </div>
  );
}
