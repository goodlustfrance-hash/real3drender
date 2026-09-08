"use client";
import { formatCreditEstimate, formatCredits, PERSONAL_KEY_NOTICE, type CreditCapability } from "@/lib/credits/credit-pricing";
import { useCreditEstimate } from "./use-credit-estimate";

// Bloc « Coût estimé / Solde après génération » affiché AVANT le bouton, sur les trois écrans
// nommés par le ticket : rendu photoréaliste, Photo Studio, vidéo.
//
// Il n'affiche que des faits :
//   - le coût vient de la grille du Super Admin, résolue côté serveur pour le modèle réellement
//     utilisé — sans grille, il dit « Coût non disponible », jamais un montant plausible ;
//   - aucun prix en dollars n'est jamais montré ici ;
//   - avec une clé personnelle, il dit exactement ce que le ticket demande : aucun crédit
//     Real3DRender consommé.
/** `personalOverride` : quand l'écran laisse choisir la source (Render Studio, « Crédits
 *  Real3DRender » ou « Ma clé API »), c'est CE choix qui décide de ce qui est écrit — posséder une
 *  clé personnelle ne veut pas dire qu'on l'utilise pour cette génération-ci. */
export function CreditCost({ capability, refreshKey, personalOverride }: { capability: CreditCapability; refreshKey?: unknown; personalOverride?: boolean }) {
  const { loading, balance, estimate, personalKey } = useCreditEstimate(capability, refreshKey ?? null);
  if (loading) return null;

  if (personalOverride ?? personalKey) return <p className="credit-cost credit-cost-personal" data-credit-cost="personal">{PERSONAL_KEY_NOTICE}</p>;
  if (!estimate || balance === null) return null;

  // Solde après génération : seulement quand le montant est CONNU. Pour une fourchette, c'est le
  // plafond qui est retenu — c'est ce qui sera réservé, et le reliquat est restitué.
  const cost = estimate.kind === "exact" ? estimate.credits : estimate.kind === "range" ? estimate.max : null;
  const after = cost === null ? null : Math.max(0, balance - cost);
  const short = cost !== null && cost > balance;

  return (
    <div className={`credit-cost${short ? " is-short" : ""}`} data-credit-cost={estimate.kind}>
      <p className="credit-cost-line"><span>Coût estimé</span><strong>{formatCreditEstimate(estimate)}</strong></p>
      {after !== null && !short && <p className="credit-cost-line credit-cost-after"><span>Solde après génération</span><strong>{formatCredits(after)}</strong></p>}
      {short && <p className="credit-cost-line credit-cost-after"><span>Votre solde</span><strong>{formatCredits(balance)} — insuffisant</strong></p>}
      {estimate.kind === "unavailable" && <p className="credit-cost-note">Aucun tarif n&apos;est encore configuré pour cette génération : aucun crédit ne sera débité.</p>}
    </div>
  );
}
