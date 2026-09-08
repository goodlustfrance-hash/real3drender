import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { PromoterJourney as Journey } from "@/lib/workspace/promoter-journey";

// Le parcours d'un PROMOTEUR (ticket « PARCOURS PROMOTEUR / IMMOBILIER »).
//
// Cinq étapes — importer le programme, créer les logements en 3D, valoriser, produire les supports
// commerciaux, présenter aux clients — une seule action recommandée, les accès rapides du métier,
// et, quand ils existent VRAIMENT, les supports déjà produits. Rien n'est affiché tant qu'il n'y a
// rien à montrer : pas de lien vers une liste vide, pas de faux partage public.
//
// Réutilise l'habillage des autres parcours (classes .journey*) : même objet d'interface, aucun
// second style à maintenir.
export function PromoterJourney({ journey }: { journey: Journey }) {
  return <section className="workspace-section journey" data-testid="promoter-journey">
    <div className="subhead">
      <h2>Du plan au support de vente</h2>
      <Link href="/aide" className="text-link">Besoin d&apos;aide ? ↗</Link>
    </div>

    <Link href={journey.next.href} className="journey-next" data-testid="promoter-next">
      <span className="journey-next-body">
        <span className="eyebrow">Prochaine action</span>
        <strong>{journey.next.label}</strong>
        {journey.summary
          ? <small data-field="promoter-summary">{journey.summary}</small>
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

    <div className="design-strip" data-testid="promoter-quick">
      <p className="design-strip-title">Accès rapides</p>
      <div className="design-chip-row">
        {journey.quickAccess.map((entry) => (
          <Link key={entry.id} href={entry.href} className="design-chip" data-quick={entry.id}>{entry.label}</Link>
        ))}
      </div>
    </div>

    {journey.deliverables.length > 0 && (
      <div className="design-strip" data-testid="promoter-deliverables">
        <p className="design-strip-title">Prêt à montrer</p>
        <div className="design-chip-row">
          {journey.deliverables.map((deliverable) => (
            <Link key={deliverable.id} href={deliverable.href} className="design-chip" data-deliverable={deliverable.id}>{deliverable.label} ↗</Link>
          ))}
        </div>
      </div>
    )}
  </section>;
}
