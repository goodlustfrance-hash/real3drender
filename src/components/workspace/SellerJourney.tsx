import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { SellerJourney as Journey } from "@/lib/workspace/seller-journey";

// Le parcours d'un VENDEUR / FABRICANT (ticket « PARCOURS VENDEUR / FABRICANT »).
//
// Cinq étapes commerciales — ajouter ses produits, organiser son catalogue, les mettre dans une
// pièce, produire ses visuels, en faire une vidéo — et UNE seule action recommandée, calculée sur
// le contenu réel du compte.
//
// Réutilise volontairement l'habillage du parcours Architecte (classes .journey*) : c'est le même
// objet d'interface, il n'a aucune raison d'avoir un second style à maintenir.
export function SellerJourney({ journey }: { journey: Journey }) {
  return <section className="workspace-section journey" data-testid="seller-journey">
    <div className="subhead">
      <h2>Vendre avec Real3DRender</h2>
      <Link href="/aide" className="text-link">Besoin d&apos;aide ? ↗</Link>
    </div>

    <Link href={journey.next.href} className="journey-next" data-testid="seller-next">
      <span className="journey-next-body">
        <span className="eyebrow">Prochaine action</span>
        <strong>{journey.next.label}</strong>
        {journey.summary
          ? <small data-field="seller-summary">{journey.summary}</small>
          : <small>{journey.next.copy}</small>}
      </span>
      <span className="journey-next-go" aria-hidden="true"><Icon name="arrow-right" size={20} /></span>
    </Link>

    <ol className="journey-grid">
      {journey.steps.map((step) => (
        <li key={step.id} className={`journey-card is-${step.state}`} data-step={step.id} data-state={step.state}>
          <Link href={step.href}>
            <span className="journey-visual">
              <Image src={step.media} alt="" fill sizes="(max-width: 900px) 100vw, 320px" style={{ objectFit: "cover" }} loading="eager" />
              <span className="journey-num" aria-hidden="true">{String(step.index).padStart(2, "0")}</span>
              {step.state === "done" && <span className="journey-done" aria-label="Étape faite">✓</span>}
            </span>
            <span className="journey-body">
              <strong>{step.title}</strong>
              <small>{step.copy}</small>
              {step.detail && <small className="journey-detail">{step.detail}</small>}
              <span className="journey-cta">{step.cta} →</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  </section>;
}
