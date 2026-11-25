import { getTranslations } from "@/lib/i18n/server";
import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { OPTIONAL_TRACKING } from "@/lib/privacy/tracking-config";

export async function generateMetadata(): Promise<Metadata> { const ui = await getTranslations(); return { title: ui("Politique de confidentialité — Real3DRender") }; }

// Rédigée à partir de ce qui est RÉELLEMENT implémenté aujourd'hui (voir CLAUDE.md et
// l'architecture du projet) — aucune promesse de conformité certifiée, aucune fonctionnalité
// (ex. suppression en libre-service) affirmée si elle n'existe pas encore.
export default async function PolitiqueConfidentialitePage() {
  const ui = await getTranslations();

  return (
    <div className="shell">
      <Header />
      <section className="section legal-page">
        <div className="container legal-container">
          <p className="eyebrow">{ui("Vos données")}</p>
          <h1 className="text-h1">{ui("Politique de confidentialité")}</h1>
          <p className="page-description">{ui("Cette politique décrit, de façon simple et prudente, les données traitées par Real3DRender et pourquoi. Elle sera complétée et affinée à mesure que le produit évolue.")}</p>

          <h2 className="text-h3">{ui("Données de compte et d'authentification")}</h2>
          <p>{ui("Nous conservons l'adresse email associée à votre compte et les informations strictement nécessaires à l'authentification (session de connexion sécurisée). Aucun mot de passe n'est stocké en clair.")}</p>

          <h2 className="text-h3">{ui("Projets et plans importés")}</h2>
          <p>{ui("Les plans (PDF, PNG, JPG, WEBP, SVG, DXF, DWG, IFC) que vous importez, ainsi que les scènes 3D et modifications que vous effectuez, sont conservés pour vous permettre de retrouver vos projets. Ils ne sont utilisés que pour vous fournir le service.")}</p>

          <h2 className="text-h3">{ui("Images et rendus générés")}</h2>
          <p>{ui("Les rendus photoréalistes que vous générez sont conservés avec votre projet afin que vous puissiez les retrouver.")}</p>

          <h2 className="text-h3">{ui("Données techniques et journaux")}</h2>
          <p>{ui("Des journaux techniques (ex. succès/échec d'un appel à un service d'analyse ou de rendu, durée, code d'erreur) peuvent être conservés côté serveur à des fins de diagnostic. Ces journaux ne contiennent jamais le contenu de vos images ou de vos plans.")}</p>

          <section id="cookies" aria-labelledby="cookies-heading">
            <h2 id="cookies-heading" className="text-h3">{ui("Cookies et choix de confidentialité")}</h2>
            <p>{ui("Les cookies strictement nécessaires permettent de vous connecter, de sécuriser les formulaires et de conserver votre langue. Ils ne dépendent pas de votre accord aux outils de mesure d’audience.")}</p>
            <p>{ui("Les scripts de mesure d’audience optionnels ne sont chargés qu’après un clic sur « Accepter tout ». « Refuser tout » permet de continuer à utiliser le site sans ces outils.")}</p>
            <p>{ui("Votre acceptation ou votre refus est enregistré dans le stockage local de ce navigateur pendant 180 jours (environ six mois). Si ce stockage est indisponible, le choix vaut uniquement pour la page ouverte. Un autre navigateur ou l’effacement du stockage vous fera choisir à nouveau.")}</p>
            <p>{ui("Le bouton « Gérer mes cookies », en bas de chaque page, permet de revoir votre choix et de retirer votre consentement à tout moment. Lorsqu’un outil de suivi était actif, le retrait supprime ses données accessibles sur ce site et recharge la page pour arrêter son exécution. Les cookies de connexion sont conservés.")}</p>
            <p>{OPTIONAL_TRACKING.length
              ? <>{ui("Outils concernés : ")}{OPTIONAL_TRACKING.map(script => `${script.provider} — ${ui(script.purpose)}`).join(" · ")}</>
              : ui("Aucun outil de mesure d’audience n’est actuellement configuré.")}</p>
          </section>

          <h2 className="text-h3">{ui("Fournisseurs d'IA tiers")}</h2>
          <p>{ui("Les fonctions d’IA, notamment l’analyse de plans et la génération d’images ou de vidéos, transmettent les contenus nécessaires au fournisseur configuré pour la demande. Selon l’outil et votre choix, il peut s’agir d’OpenRouter ou d’un fournisseur connecté directement. Le fournisseur et le modèle choisis sont indiqués dans les réglages de la fonction.")}</p>

          <h2 className="text-h3">{ui("Durée de conservation")}</h2>
          <p>{ui("La durée de conservation précise n'est pas encore formellement définie ; elle sera précisée ici avant tout lancement commercial. Vos projets restent aujourd'hui conservés tant que votre compte est actif.")}</p>

          <h2 className="text-h3">{ui("Vos droits")}</h2>
          <p>{ui("Vous pouvez nous contacter pour demander l’accès, la rectification ou la suppression de vos données. La suppression de votre compte est également accessible dans ")}<Link href="/parametres?tab=compte">{ui("Paramètres → Votre compte")}</Link>{ui(", avec une confirmation et les protections indiquées pour les comptes administrateurs.")}</p>

          <h2 className="text-h3">{ui("Contact")}</h2>
          <p>{ui("Pour toute question ou demande relative à vos données : ")}<a href="mailto:goodlustfrance@gmail.com">{ui("goodlustfrance@gmail.com")}</a>.</p>

          <p className="legal-note">{ui("Cette politique ne constitue pas une certification de conformité RGPD/CCPA ou équivalente — un audit juridique est nécessaire avant tout lancement commercial, en particulier pour : la base légale de chaque traitement, la durée de conservation exacte, et le mécanisme réel de suppression des données.")}</p>
        </div>
      </section>
      <Footer />
    </div>
  );
}
