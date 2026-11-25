import { resolveVideoCredentials } from "../video/video-credentials.ts";
// Implémentation RÉELLE du portail de crédits + estimation affichée avant le clic (ticket
// « CRÉDITS + ESTIMATION DU COÛT IA »).
//
// Ce module est le seul endroit qui relie les trois autorités déjà existantes :
//   - la grille de prix, configurée par le Super Admin (platform-settings.ts) ;
//   - le modèle RÉELLEMENT appliqué par chaque capacité (les describers de fournisseurs, les mêmes
//     que ceux affichés dans /admin/systeme — jamais une reconstitution parallèle) ;
//   - le ledger (credit-store.ts).
// Il n'invente donc aucun prix : sans grille, l'estimation est « indisponible » et rien n'est
// débité.
import { AccountLockTimeoutError, creditStore } from "./credit-store.ts";
import type { CreditGate, CreditHold } from "./credit-gate.ts";
import { committedCredits, estimateCredits, type CreditCapability, type CreditEstimate, type CreditPrices } from "./credit-pricing.ts";
import { getPlatformSettings } from "../ai-guard/provider-config-store.ts";
import { resolveCreditPrices } from "../admin/platform-settings.ts";
import { resolvePersonalProviderKey, type ProviderCapability } from "../ai-guard/provider-config-store.ts";
import { QUOTA_CAPABILITIES, QUOTA_CAPABILITY_LABELS } from "../quota/quota-types.ts";
import { quotaStore, currentQuotaLimits } from "../quota/quota-store.ts";
import { describeConfiguredProvider } from "../plan-analysis-provider.ts";
import { describeConfiguredImageRenderProvider } from "../render/image-render-provider.ts";
import { describeConfiguredPhotoRedesignProvider } from "../photo-redesign/photo-redesign-provider.ts";
import { describeConfiguredDesignSuggestionProvider } from "../design/design-suggestion-provider.ts";
import { describeConfiguredVideoGenerationProvider } from "../video/video-generation-provider.ts";
import { resolvePhotoRedesignCredentials } from "../photo-redesign/photo-redesign-provider.ts";
import { resolveImageRenderCredentials } from "../render/image-render-provider.ts";
import type { RenderKeySelection } from "../render/render-key-selection.ts";

export type CreditSelection = RenderKeySelection & { capability: "image-render" | "photo-redesign" | "video" };

/** La capacité « quota » et la capacité « fournisseur » ne portent pas le même nom depuis
 *  longtemps (imagine/design-suggestion, video/video-generation) : la correspondance est écrite ICI,
 *  une fois. */
export const PROVIDER_CAPABILITY_FOR_CREDIT: Record<CreditCapability, ProviderCapability> = {
  "plan-analysis": "plan-analysis",
  imagine: "design-suggestion",
  "image-render": "image-render",
  "photo-redesign": "photo-redesign",
  video: "video-generation",
};

export function currentCreditPrices(): CreditPrices {
  return resolveCreditPrices(getPlatformSettings());
}

/** Modèle qu'appliquerait un appel effectué MAINTENANT — lu chez le resolveur de la capacité,
 *  exactement comme /admin/systeme (voir platform-settings-deps.ts). */
export function effectiveModelForCredit(capability: CreditCapability): string | null {
  if (capability === "plan-analysis") return describeConfiguredProvider()?.model ?? null;
  if (capability === "imagine") return describeConfiguredDesignSuggestionProvider()?.model ?? null;
  if (capability === "image-render") return describeConfiguredImageRenderProvider()?.model ?? null;
  if (capability === "photo-redesign") return describeConfiguredPhotoRedesignProvider()?.model ?? null;
  return describeConfiguredVideoGenerationProvider()?.model ?? null;
}

/** L'utilisateur a-t-il enregistré SA clé pour cette capacité ? Une clé personnelle veut dire zéro
 *  crédit Real3DRender consommé — c'est la règle du ticket, appliquée ici et vérifiée côté serveur,
 *  jamais déduite d'une case cochée par le client. */
export function hasPersonalKey(userId: string, capability: CreditCapability): boolean {
  return resolvePersonalProviderKey(PROVIDER_CAPABILITY_FOR_CREDIT[capability], userId) !== null;
}

export function estimateFor(capability: CreditCapability, options: { model?: string | null } = {}): CreditEstimate {
  return estimateCredits(currentCreditPrices(), capability, { model: options.model ?? effectiveModelForCredit(capability) });
}

export interface CreditCapabilityView {
  capability: CreditCapability;
  label: string;
  estimate: CreditEstimate;
  model: string | null;
  /** Clé personnelle enregistrée : la génération ne consomme aucun crédit Real3DRender. */
  personalKey: boolean;
  /** Quota mensuel ANTI-ABUS — volontairement affiché à côté du solde, jamais confondu avec lui. */
  quota: { used: number; limit: number; remaining: number };
}

export interface CreditSnapshot {
  balance: number;
  held: number;
  entries: Awaited<ReturnType<typeof creditStore.get>>["entries"];
  capabilities: CreditCapabilityView[];
  period: string;
}

/** Tout ce qu'un écran a besoin de savoir : le solde, l'historique, et pour chaque capacité le coût
 *  estimé, le modèle réellement utilisé, la présence d'une clé personnelle et le quota anti-abus. */
export async function creditSnapshot(userId: string, entryLimit = 50, selection?: CreditSelection): Promise<CreditSnapshot> {
  const settings = getPlatformSettings();
  const prices = resolveCreditPrices(settings);
  const limits = currentQuotaLimits(userId);
  const [account, usage] = await Promise.all([creditStore.get(userId), quotaStore.getUsage(userId, limits)]);
  const selected = selection ? (selection.capability === "video" ? resolveVideoCredentials : selection.capability === "photo-redesign" ? resolvePhotoRedesignCredentials : resolveImageRenderCredentials)(selection, userId) : null;
  return {
    balance: account.balance,
    held: account.held,
    entries: account.entries.slice(0, entryLimit),
    period: usage.period,
    capabilities: QUOTA_CAPABILITIES.map((capability) => {
      if (selection?.capability === capability && selected) {
        const available = !("error" in selected);
        const model = available ? selected.model : selection.model ?? null;
        return {
          capability, label: QUOTA_CAPABILITY_LABELS[capability], model,
          estimate: available ? estimateCredits(prices, capability, { model }) : { kind: "unavailable" as const },
          personalKey: available && selection.source === "personal", quota: usage.capabilities[capability],
        };
      }
      const model = effectiveModelForCredit(capability);
      return {
        capability,
        label: QUOTA_CAPABILITY_LABELS[capability],
        estimate: estimateCredits(prices, capability, { model }),
        model,
        personalKey: hasPersonalKey(userId, capability),
        quota: usage.capabilities[capability],
      };
    }),
  };
}

/** Délais de reprise, en mémoire du process : quelques secondes suffisent presque toujours (la
 *  section critique du ledger dure quelques millisecondes). Ce qui n'aurait pas abouti au bout de
 *  ces trois tentatives reste dans le journal sur disque et sera repris au prochain démarrage —
 *  jamais perdu. */
const RECONCILIATION_DELAYS_MS = [2_000, 10_000, 30_000];
let reconciliationScheduled = false;

/** Relance la réconciliation sans bloquer l'appelant. Un seul enchaînement à la fois : dix débits
 *  reportés ne déclenchent pas dix séries de minuteurs. Les minuteurs sont `unref` : ils ne
 *  maintiennent jamais le process en vie à eux seuls. */
export function scheduleReconciliation(delays: number[] = RECONCILIATION_DELAYS_MS): void {
  if (reconciliationScheduled) return;
  reconciliationScheduled = true;
  void (async () => {
    try {
      for (const delay of delays) {
        await new Promise<void>((resolve) => { const timer = setTimeout(resolve, delay); timer.unref?.(); });
        const tally = await creditStore.reconcileSettlements().catch(() => null);
        if (!tally || tally.pending === 0) return;
      }
    } finally {
      reconciliationScheduled = false;
    }
  })();
}

/** Portail RÉEL branché dans les routes de génération. Le cycle complet du ticket :
 *  estimate (ici) → reserve → generate (le handler) → commit, avec release en cas d'échec. */
export const creditGate: CreditGate = {
  async reserve({ userId, capability, reference, personalKey, model }): Promise<CreditHold> {
    // Clé personnelle : aucun crédit Real3DRender, jamais. Quand l'appelant a tranché (Render
    // Studio, où l'utilisateur choisit sa source), c'est SA décision qui fait foi — sinon, on
    // regarde si une clé personnelle existe, puisque c'est elle que le fournisseur utilisera
    // (voir resolveProviderKey : le personnel prime sur la plateforme).
    const usesPersonalKey = personalKey === undefined ? hasPersonalKey(userId, capability) : personalKey;
    if (usesPersonalKey) return { status: "skipped", reason: "personal-key", credits: 0 };
    const estimate = estimateFor(capability, { model });
    if (estimate.kind === "unavailable") return { status: "skipped", reason: "no-price", credits: 0 };
    const outcome = await creditStore.reserve({ userId, capability, credits: estimate.reserve, reference }).catch((error) => {
      // Compte verrouillé trop longtemps : on refuse la génération. Laisser passer sans retenue
      // serait précisément la dépense non comptabilisée que le verrou existe pour empêcher.
      if (error instanceof AccountLockTimeoutError) return { status: "locked" as const };
      throw error;
    });
    if (outcome.status === "locked") return { status: "busy" };
    if (outcome.status === "insufficient") return { status: "insufficient", required: outcome.required, balance: outcome.balance };
    if (outcome.status === "already-committed") return { status: "skipped", reason: "already-paid", credits: outcome.credits };
    return { status: "reserved", reservationId: outcome.reservationId, credits: outcome.credits };
  },

  // commit : la génération a RÉUSSI. Cet appel ne doit donc jamais échouer bruyamment — ni faire
  // échouer la requête de l'utilisateur, ni laisser le débit se perdre.
  //
  // Si le débit ne peut pas être écrit maintenant (compte verrouillé par une autre opération), on
  // enregistre un RÈGLEMENT EN ATTENTE et on retente : rembourser une génération réellement
  // délivrée serait faux, et c'était le comportement d'avant ce ticket. La réservation concernée
  // est alors protégée de l'expiration (voir credit-store.ts), et la reprise se poursuit après un
  // redémarrage.
  async commit({ userId, reservationId, capability, provider, model }) {
    const account = await creditStore.get(userId);
    const reservation = account.reservations.find((item) => item.id === reservationId);
    // Plus de retenue : déjà débitée (rejeu) ou déjà régularisée — rien à faire, surtout pas un
    // second débit.
    if (!reservation) return;
    // Le modèle qui a RÉPONDU décide du montant, plafonné par ce qui avait été annoncé et réservé.
    const credits = committedCredits(currentCreditPrices(), capability, reservation.credits, model ?? null);
    try {
      await creditStore.commit({ userId, reservationId, credits, ...(provider ? { provider } : {}), ...(model ? { model } : {}) });
    } catch (error) {
      const reason = error instanceof AccountLockTimeoutError ? "compte verrouillé" : String(error);
      await creditStore.recordPendingSettlement({
        userId, reservationId, reference: reservation.reference, capability, credits,
        ...(provider ? { provider } : {}), ...(model ? { model } : {}), lastError: reason,
      }).catch(() => undefined);
      console.warn(`[credits] débit en attente de régularisation (${reason}) — réservation ${reservationId}.`);
      scheduleReconciliation();
    }
  },

  async release({ userId, reservationId, note }) {
    await creditStore.release({ userId, reservationId, ...(note ? { note } : {}) }).catch((error) => {
      if (error instanceof AccountLockTimeoutError) { console.warn("[credits] restitution reportée : compte verrouillé, la réservation expirera d'elle-même."); return; }
      throw error;
    });
  },
};
