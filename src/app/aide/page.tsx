import { getTranslations } from "@/lib/i18n/server";
import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { HelpBrowser } from "@/components/marketing/HelpBrowser";

export async function generateMetadata(): Promise<Metadata> { const ui = await getTranslations(); return { title: ui("Aide — Real3DRender") }; }

// Page publique (étape "PASSE FONCTIONNELLE UX", page 13) : aucune session requise, contenu 100%
// réel (voir help-content.ts) — jamais un article documentant une fonctionnalité qui n'existe pas.
export default async function HelpPage() {
  const ui = await getTranslations();

  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">{ui("Centre d'aide")}</p>
          <h1 className="text-h1">{ui("Comment pouvons-nous vous aider ?")}</h1>
          <p className="page-description">{ui("Les réponses aux questions les plus fréquentes sur Real3DRender, sans jargon technique.")}</p>
          <HelpBrowser />
          <p className="legal-note">{ui("Une question sans réponse ici ? ")}<a href="/contact">{ui("Contactez-nous")}</a>{ui(", nous répondons personnellement.")}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
