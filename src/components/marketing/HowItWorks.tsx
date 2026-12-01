import Link from "next/link";
import { getTranslations } from "@/lib/i18n/server";

// CE QUE FAIT L'APPLICATION, EN CLAIR (demande d'usage : « qu'on comprenne bien ce que l'application
// fait »). La page d'accueil était évocatrice mais ne disait nulle part, concrètement, ce qu'on
// dépose et ce qu'on obtient. Cette section le dit en quatre étapes, juste sous le film d'ouverture,
// avec des schémas dessinés en SVG (aucun média à charger) et un seul bouton.
const STEPS = [
  { title: "Déposez votre plan", text: "Un PDF, une image ou un fichier DWG. Pas de plan ? Tracez directement sur une grille au mètre.", icon: "plan" },
  { title: "Tracez les murs", text: "Le plan est posé en fond et mis à l’échelle. Vous cliquez les angles : murs, portes, fenêtres et escaliers se dessinent par-dessus.", icon: "trace" },
  { title: "Obtenez la maquette 3D", text: "Vos murs deviennent un bâtiment en 3D, niveau par niveau. Meublez, choisissez sols, peintures et matières.", icon: "model" },
  { title: "Présentez votre projet", text: "Images réalistes, visite à 360° et vidéo, prêtes à montrer à un client ou à un acheteur.", icon: "render" },
] as const;

function StepIcon({ name }: { name: (typeof STEPS)[number]["icon"] }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return <svg viewBox="0 0 64 48" aria-hidden="true" className="how-icon">
    {name === "plan" && <g {...common}><rect x="14" y="5" width="36" height="38" rx="3" /><path d="M20 14h14M20 21h24M20 28h18M20 35h10" /><path d="M42 5v9h8" /></g>}
    {name === "trace" && <g {...common}><path d="M10 38V12h30v12h14v14z" /><path d="M24 12v10M40 24v14" strokeDasharray="3 3" /><circle cx="10" cy="12" r="2.4" fill="currentColor" /><circle cx="40" cy="12" r="2.4" fill="currentColor" /><circle cx="54" cy="38" r="2.4" fill="currentColor" /></g>}
    {name === "model" && <g {...common}><path d="M8 30l24-10 24 10-24 10z" /><path d="M8 30V18l24-10 24 10v12" /><path d="M32 8v12M32 40V28" opacity=".55" /></g>}
    {name === "render" && <g {...common}><rect x="8" y="8" width="48" height="32" rx="3" /><path d="M8 32l12-10 10 8 8-6 18 12" /><circle cx="44" cy="17" r="3.5" /></g>}
  </svg>;
}

export async function HowItWorks() {
  const ui = await getTranslations();
  return <section id="comment-ca-marche" className="how container" aria-labelledby="how-title">
    <p className="eyebrow">{ui("Comment ça marche")}</p>
    <h2 id="how-title">{ui("Votre plan devient une maquette 3D, meublée et prête à présenter.")}</h2>
    <p className="how-lead">{ui("Real3DRender transforme un plan d’architecte en bâtiment 3D que vous aménagez, puis en images, visites et vidéos. Quatre étapes, sans logiciel à installer.")}</p>
    <ol className="how-steps">
      {STEPS.map((step, index) => <li key={step.title}>
        <StepIcon name={step.icon} />
        <span className="how-number">{String(index + 1).padStart(2, "0")}</span>
        <h3>{ui(step.title)}</h3>
        <p>{ui(step.text)}</p>
      </li>)}
    </ol>
    <div className="how-audience">
      <div><strong>{ui("Promoteurs et architectes")}</strong><span>{ui("Montrez un logement avant qu’il soit construit.")}</span></div>
      <div><strong>{ui("Vendeurs de meubles")}</strong><span>{ui("Mettez vos produits en situation dans une vraie pièce.")}</span></div>
      <div><strong>{ui("Particuliers")}</strong><span>{ui("Visualisez votre maison ou votre appartement avant les travaux.")}</span></div>
    </div>
    <Link href="/projets/nouveau" className="couture-cta">{ui("Commencer avec mon plan")} <span aria-hidden="true">↗</span></Link>
  </section>;
}

// CE QUE L'ON PEUT FAIRE, CONCRÈTEMENT. Remplace l'ancien texte d'intention de l'accueil (« Dessiner
// une intention. Composer un lieu. ») par six capacités réelles, chacune dite en une phrase.
const CAPABILITIES = [
  { title: "Tracer sur votre plan", text: "Plan en fond, mise à l’échelle, murs accrochés et d’équerre, portes, fenêtres, escaliers et niveaux." },
  { title: "Reprendre les murs du fichier", text: "Sur un DWG ou un PDF vectoriel, les murs mesurés dans le fichier se posent sur le plan. Vous corrigez, vous ne redessinez pas." },
  { title: "Aménager en 3D", text: "Plus de 100 meubles, sols, peintures et matières, lumière, jardin, piscine et terrasse." },
  { title: "Créer vos propres objets", text: "L’Atelier 3D façonne un meuble ou un objet à vos dimensions et à vos matières." },
  { title: "Partir d’une simple photo", text: "Redécorez une pièce, changez un sol ou un mur, remplacez un meuble, mettez un produit en situation." },
  { title: "Livrer une présentation", text: "Images réalistes, visite à 360°, vidéo et métré exportable, prêts pour votre client." },
] as const;

export async function Capabilities() {
  const ui = await getTranslations();
  return <section className="how how-capabilities container" aria-labelledby="capabilities-title">
    <p className="eyebrow">{ui("Un seul outil, du plan à la présentation")}</p>
    <h2 id="capabilities-title">{ui("Tout ce que vous pouvez faire avec Real3DRender.")}</h2>
    <ul className="how-grid">
      {CAPABILITIES.map((item) => <li key={item.title}><h3>{ui(item.title)}</h3><p>{ui(item.text)}</p></li>)}
    </ul>
    <Link href="/fonctionnalites" className="couture-text-link">{ui("Voir toutes les fonctionnalités")} ↗</Link>
  </section>;
}
