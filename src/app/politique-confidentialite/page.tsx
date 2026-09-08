import type { Metadata } from "next";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

export const metadata: Metadata = { title: "Politique de confidentialité — Real3DRender" };

// Rédigée à partir de ce qui est RÉELLEMENT implémenté aujourd'hui (voir CLAUDE.md et
// l'architecture du projet) — aucune promesse de conformité certifiée, aucune fonctionnalité
// (ex. suppression en libre-service) affirmée si elle n'existe pas encore.
export default function PolitiqueConfidentialitePage() {
  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">Vos données</p>
          <h1 className="text-h1">Politique de confidentialité</h1>
          <p className="page-description">Cette politique décrit, de façon simple et prudente, les données traitées par Real3DRender et pourquoi. Elle sera complétée et affinée à mesure que le produit évolue.</p>

          <h2 className="text-h3">Données de compte et d&apos;authentification</h2>
          <p>Nous conservons l&apos;adresse email associée à votre compte et les informations strictement nécessaires à l&apos;authentification (session de connexion sécurisée). Aucun mot de passe n&apos;est stocké en clair.</p>

          <h2 className="text-h3">Projets et plans importés</h2>
          <p>Les plans (PDF, PNG, JPG, WEBP, SVG, DXF, DWG, IFC) que vous importez, ainsi que les scènes 3D et modifications que vous effectuez, sont conservés pour vous permettre de retrouver vos projets. Ils ne sont utilisés que pour vous fournir le service.</p>

          <h2 className="text-h3">Images et rendus générés</h2>
          <p>Les rendus photoréalistes que vous générez sont conservés avec votre projet afin que vous puissiez les retrouver.</p>

          <h2 className="text-h3">Données techniques et journaux</h2>
          <p>Des journaux techniques (ex. succès/échec d&apos;un appel à un service d&apos;analyse ou de rendu, durée, code d&apos;erreur) peuvent être conservés côté serveur à des fins de diagnostic. Ces journaux ne contiennent jamais le contenu de vos images ou de vos plans.</p>

          <h2 className="text-h3">Fournisseurs d&apos;IA tiers</h2>
          <p>Certaines fonctionnalités (analyse automatique d&apos;un plan, génération d&apos;un rendu photoréaliste) font appel à un service tiers d&apos;acheminement vers des modèles d&apos;IA (OpenRouter). Le contenu strictement nécessaire à la fonction demandée (le plan importé, ou l&apos;image de la scène) est transmis à ce service pour cette seule fin.</p>

          <h2 className="text-h3">Durée de conservation</h2>
          <p>La durée de conservation précise n&apos;est pas encore formellement définie ; elle sera précisée ici avant tout lancement commercial. Vos projets restent aujourd&apos;hui conservés tant que votre compte est actif.</p>

          <h2 className="text-h3">Vos droits</h2>
          <p>Vous pouvez nous contacter pour demander l&apos;accès, la rectification ou la suppression de vos données. Un mécanisme de suppression en libre-service n&apos;est pas encore disponible dans l&apos;interface ; toute demande sera traitée manuellement en attendant.</p>

          <h2 className="text-h3">Contact</h2>
          <p>Pour toute question ou demande relative à vos données : <a href="mailto:goodlustfrance@gmail.com">goodlustfrance@gmail.com</a>.</p>

          <p className="legal-note">Cette politique ne constitue pas une certification de conformité RGPD/CCPA ou équivalente — un audit juridique est nécessaire avant tout lancement commercial, en particulier pour : la base légale de chaque traitement, la durée de conservation exacte, et le mécanisme réel de suppression des données.</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
