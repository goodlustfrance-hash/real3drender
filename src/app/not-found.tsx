import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

// Finalisation "états loading/error/empty cohérents" : sans ce fichier, Next.js sert sa page 404
// générique non stylée pour toute route inconnue — remplacée ici par une page sur la charte du
// produit, même structure que les pages légales (Header/Footer + .shell/.section/.container).
export default function NotFound() {
  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container" style={{ textAlign: "center" }}>
          <p className="eyebrow">Erreur 404</p>
          <h1 className="text-h1">Cette page n&apos;existe pas.</h1>
          <p className="page-description">La page que vous cherchez a peut-être été déplacée ou n&apos;a jamais existé.</p>
          <Link href="/" className="button button-primary" style={{ display: "inline-flex", marginTop: 24 }}>Retour à l&apos;accueil ↗</Link>
        </div>
      </section>
      <Footer />
    </div>
  );
}
