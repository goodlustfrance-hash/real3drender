import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { ArchitectJourney as Journey } from "@/lib/workspace/architect-journey";

// Le PARCOURS de l'architecte, en un seul écran (ticket « PARCOURS ARCHITECTE SIMPLE ET LUDIQUE »).
//
// Six étapes numérotées, une image par étape, une ligne de texte, et UN gros bouton : l'action
// recommandée maintenant. Rien d'inventé — l'état de chaque étape vient du projet réel, et chaque
// carte pointe vers la destination qui fonctionne à ce moment-là.
//
// Ce composant n'ajoute aucune capacité : il rend visible, dans l'ordre, ce que le produit sait
// déjà faire.
export function ArchitectJourney({ journey }: { journey: Journey }) {
  return <section className="workspace-section journey" data-testid="architect-journey">
    <div className="subhead">
      <h2>Votre parcours</h2>
      <Link href="/aide" className="text-link">Besoin d&apos;aide ? ↗</Link>
    </div>

    {/* L'ACTION RECOMMANDÉE : le seul endroit où regarder quand on ne sait pas quoi faire. */}
    <Link href={journey.next.href} className="journey-next" data-testid="journey-next">
      <span className="journey-next-body">
        <span className="eyebrow">Prochaine étape</span>
        <strong>{journey.next.label}</strong>
        {journey.summary
          ? <small data-field="journey-summary">{journey.summary}</small>
          : <small>{journey.next.copy}</small>}
        {journey.chips.length > 0 && (
          <span className="journey-chips" data-field="journey-chips">
            {journey.chips.map((chip, index) => (
              <span key={`${chip.label}-${index}`} className={`journey-chip${chip.confirmed ? " is-confirmed" : ""}`}>
                {chip.label}{chip.confirmed ? " ✓" : " ?"}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="journey-next-go" aria-hidden="true"><Icon name="arrow-right" size={20} /></span>
    </Link>

    <ol className="journey-grid">
      {journey.steps.map((step) => (
        <li key={step.id} className={`journey-card is-${step.state}`} data-step={step.id} data-state={step.state}>
          <Link href={step.href}>
            <span className="journey-visual">
              <Image src={step.media} alt="" fill sizes="(max-width: 900px) 100vw, 320px" style={{ objectFit: "cover" }} />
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
