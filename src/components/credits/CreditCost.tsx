"use client";
import { useEffect, useState } from "react";
import type { RenderKeySelection } from "@/lib/render/render-key-selection";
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
export function CreditCost({ capability, refreshKey, personalOverride, selection, onAvailabilityChange }: { capability: CreditCapability; refreshKey?: unknown; personalOverride?: boolean; selection?: RenderKeySelection; onAvailabilityChange?: (reason: string | null) => void }) {
  const [attempt, setAttempt] = useState(0);
  const { loading, error, balance, estimate, personalKey, model } = useCreditEstimate(capability, [refreshKey ?? null, attempt], selection);
  const personal = personalOverride ?? personalKey;
  const cost = estimate?.kind === "exact" ? estimate.credits : estimate?.kind === "range" ? estimate.max : null;
  const short = cost !== null && balance !== null && cost > balance;
  const problem = personal ? null : loading ? "Vérification du coût…" : error ?? (short ? "Crédits insuffisants pour cette génération." : null);
  useEffect(() => { onAvailabilityChange?.(problem); }, [onAvailabilityChange, problem]);
  if (loading && !personal) return <p className="edit-hint" role="status">Vérification du coût…</p>;
  if (error && !personal) return <div role="alert" data-testid="credit-estimate-error"><p>{error}</p><button type="button" className="button button-secondary" onClick={() => setAttempt(current => current + 1)}>Réessayer l’estimation</button></div>;

  if (personal) return <p className="credit-cost credit-cost-personal" data-credit-cost="personal">{PERSONAL_KEY_NOTICE}</p>;
  if (!estimate || balance === null) return null;

  // Solde après génération : seulement quand le montant est CONNU. Pour une fourchette, c'est le
  // plafond qui est retenu — c'est ce qui sera réservé, et le reliquat est restitué.
  const after = cost === null ? null : Math.max(0, balance - cost);

  return (
    <div className={`credit-cost${short ? " is-short" : ""}`} data-credit-cost={estimate.kind} data-credit-model={model ?? undefined}>
      <p className="credit-cost-line"><span>Coût estimé</span><strong>{formatCreditEstimate(estimate)}</strong></p>
      {after !== null && !short && <p className="credit-cost-line credit-cost-after"><span>Solde après génération</span><strong>{formatCredits(after)}</strong></p>}
      {short && <p className="credit-cost-line credit-cost-after"><span>Votre solde</span><strong>{formatCredits(balance)} — insuffisant</strong></p>}
      {estimate.kind === "unavailable" && <p className="credit-cost-note">Aucun tarif n&apos;est encore configuré pour cette génération : aucun crédit ne sera débité.</p>}
    </div>
  );
}
