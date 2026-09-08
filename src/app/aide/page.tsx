import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { HelpBrowser } from "@/components/marketing/HelpBrowser";

export const metadata: Metadata = { title: "Aide — Real3DRender" };

// Page publique (étape "PASSE FONCTIONNELLE UX", page 13) : aucune session requise, contenu 100%
// réel (voir help-content.ts) — jamais un article documentant une fonctionnalité qui n'existe pas.
export default function HelpPage() {
  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">Centre d&apos;aide</p>
          <h1 className="text-h1">Comment pouvons-nous vous aider ?</h1>
          <p className="page-description">Les réponses aux questions les plus fréquentes sur Real3DRender, sans jargon technique.</p>
          <HelpBrowser />
          <p className="legal-note">Une question sans réponse ici ? <a href="/contact">Contactez-nous</a>, nous répondons personnellement.</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
