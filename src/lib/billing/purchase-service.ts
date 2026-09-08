// Achat de crédits — la logique qui relie un paiement confirmé au ledger existant (ticket
// « PAIEMENT RÉEL + ACHAT DE CRÉDITS », points 5, 6 et 9).
//
// LA RÈGLE, celle dont tout le reste découle : les crédits ne sont JAMAIS ajoutés parce que
// quelqu'un est revenu sur une URL de succès. Ils le sont uniquement quand le SERVEUR a lui-même
// constaté le paiement — soit par un événement Stripe dont la signature a été vérifiée (chemin
// normal), soit en interrogeant directement l'API Stripe sur l'identifiant de session (chemin de
// rattrapage, si le webhook tarde). Dans les deux cas, c'est le serveur qui constate ; le
// navigateur ne fait jamais foi, il ne fournit qu'un identifiant.
//
// DEUX BARRIÈRES D'IDEMPOTENCE, et elles se couvrent mutuellement :
//   1. l'état de la TRANSACTION, muté sous verrou (billing-store.ts) : une transaction déjà
//      `paid` ne recrédite rien, quel que soit le nombre d'événements reçus ;
//   2. la RÉFÉRENCE au ledger (credit-store.ts, grant) : une attribution portant déjà cette
//      référence de paiement n'est pas réécrite.
// La seconde existe pour une raison précise : si le process meurt entre l'inscription au ledger et
// l'écriture de l'état « payé », la transaction reste `pending` alors que les crédits sont déjà
// là. Le rejeu suivant repasse par (1), retente l'attribution, et c'est (2) qui l'arrête. Aucune
// fenêtre ne permet donc de créditer deux fois — ni de perdre un paiement encaissé.
import type { CreditStore } from "../credits/credit-store.ts";
import type { BillingStore, Purchase } from "./billing-store.ts";
import type { StripeClient, StripeEvent } from "./stripe.ts";

/** Acteur inscrit sur la ligne du ledger : ce n'est pas un administrateur, c'est le système, à la
 *  suite d'un paiement. Le distinguer d'une attribution manuelle est demandé par le point 8. */
export const PURCHASE_ACTOR = "system:stripe";
export const PURCHASE_ENTRY_NOTE = "Achat de crédits";

export type SettleResult =
  | { status: "credited"; purchase: Purchase }
  | { status: "already-credited"; purchase: Purchase }
  | { status: "not-paid"; purchase: Purchase }
  | { status: "unknown" }
  /** Le ledger n'a pas pu être écrit maintenant : rien n'est marqué payé, l'appelant doit
   *  demander un nouvel essai (Stripe rejoue son événement pendant trois jours). */
  | { status: "retry"; reason: string };

export interface PurchaseServiceDeps {
  billing: BillingStore;
  /** Uniquement `grant` : ce service n'a aucune raison de réserver, débiter ou ajuster. */
  credits: Pick<CreditStore, "grant">;
  now?: () => number;
}

/** Statuts de paiement Stripe qui valent « encaissé ». `no_payment_required` couvre un montant
 *  ramené à zéro par un code promotionnel — le service est dû, les crédits aussi. */
const PAID_STATUSES = new Set(["paid", "no_payment_required"]);

/** Inscrit les crédits d'une transaction, une fois et une seule.
 *
 *  `paymentStatus` et `eventId` viennent d'une source SERVEUR vérifiée (webhook signé, ou lecture
 *  directe de la session chez Stripe) — jamais d'une requête du navigateur. */
export async function settlePurchase(
  deps: PurchaseServiceDeps,
  input: { purchaseId: string; paymentStatus: string | null; eventId?: string; paymentReference?: string | null },
): Promise<SettleResult> {
  const outcome = await deps.billing.mutatePurchase<SettleResult>(input.purchaseId, async (purchase) => {
    // (1) Déjà honorée : on ne touche à rien. C'est le cas du webhook rejoué.
    if (purchase.status === "paid" && purchase.creditedAt) {
      return { purchase, result: { status: "already-credited", purchase } };
    }
    // Paiement non confirmé : aucun crédit, et la transaction reste telle qu'elle est. Une session
    // simplement abandonnée sera marquée annulée par son propre événement (voir markPurchaseFailed).
    if (!input.paymentStatus || !PAID_STATUSES.has(input.paymentStatus)) {
      return { purchase, result: { status: "not-paid", purchase } };
    }

    // (2) Inscription au ledger, À L'INTÉRIEUR du verrou de la transaction, par la primitive
    // atomique existante — jamais une écriture directe du solde. `reference` porte l'identifiant
    // de la transaction : c'est la clé d'idempotence côté ledger.
    try {
      await deps.credits.grant(purchase.userId, purchase.credits, {
        actor: PURCHASE_ACTOR,
        note: `${PURCHASE_ENTRY_NOTE} — ${purchase.packName}`,
        reference: purchase.id,
      });
    } catch (error) {
      // Le compte est momentanément verrouillé par une autre opération : on ne marque RIEN comme
      // payé. Le paiement est encaissé et la transaction reste `pending` : le prochain rejeu du
      // webhook — ou la page de retour — reprendra exactement ici.
      return { purchase, result: { status: "retry", reason: error instanceof Error ? error.message : "ledger indisponible" } };
    }

    const credited: Purchase = {
      ...purchase,
      status: "paid",
      creditedAt: new Date((deps.now ?? Date.now)()).toISOString(),
      ...(input.eventId ? { eventId: input.eventId } : {}),
      ...(input.paymentReference ? { paymentReference: input.paymentReference } : {}),
    };
    return { purchase: credited, result: { status: "credited", purchase: credited } };
  });
  return outcome ?? { status: "unknown" };
}

/** Marque une transaction annulée ou échouée. N'ajoute jamais de crédit, et ne DÉFAIT jamais un
 *  achat déjà honoré : un événement d'expiration arrivé après un paiement réussi (Stripe peut les
 *  livrer dans le désordre) ne doit pas effacer des crédits légitimement acquis. */
export async function markPurchaseFailed(
  deps: Pick<PurchaseServiceDeps, "billing">,
  input: { purchaseId: string; status: "cancelled" | "failed"; reason?: string },
): Promise<Purchase | null> {
  return deps.billing.mutatePurchase<Purchase>(input.purchaseId, async (purchase) => {
    if (purchase.status === "paid") return { purchase, result: purchase };
    const updated: Purchase = { ...purchase, status: input.status, ...(input.reason ? { failureReason: input.reason } : {}) };
    return { purchase: updated, result: updated };
  });
}

/** Traduit un événement Stripe VÉRIFIÉ en action. Les types non pertinents sont ignorés
 *  explicitement — jamais traités « par défaut ». */
export async function applyStripeEvent(deps: PurchaseServiceDeps, event: StripeEvent): Promise<SettleResult> {
  const purchaseId = event.sessionId;
  if (!purchaseId) return { status: "unknown" };

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    return settlePurchase(deps, { purchaseId, paymentStatus: event.paymentStatus, eventId: event.id, paymentReference: event.paymentIntentId ?? event.sessionId });
  }
  if (event.type === "checkout.session.expired") {
    const purchase = await markPurchaseFailed(deps, { purchaseId, status: "cancelled", reason: "Session de paiement expirée" });
    return purchase ? { status: "not-paid", purchase } : { status: "unknown" };
  }
  if (event.type === "checkout.session.async_payment_failed") {
    const purchase = await markPurchaseFailed(deps, { purchaseId, status: "failed", reason: "Paiement refusé par la banque" });
    return purchase ? { status: "not-paid", purchase } : { status: "unknown" };
  }
  return { status: "unknown" };
}

/** Rattrapage SERVEUR d'une transaction restée en attente : on demande son état à Stripe, on ne le
 *  déduit jamais du retour de l'utilisateur. Sert à la page de succès, quand le webhook n'est pas
 *  encore arrivé — et ne peut rien créditer qui ne soit pas réellement payé. */
export async function reconcilePurchaseWithProvider(
  deps: PurchaseServiceDeps & { stripe: StripeClient },
  purchaseId: string,
): Promise<SettleResult> {
  const purchase = await deps.billing.getPurchase(purchaseId);
  if (!purchase) return { status: "unknown" };
  if (purchase.status === "paid" && purchase.creditedAt) return { status: "already-credited", purchase };
  const session = await deps.stripe.getCheckoutSession(purchaseId);
  if (!session) return { status: "not-paid", purchase };
  return settlePurchase(deps, { purchaseId, paymentStatus: session.paymentStatus, paymentReference: purchaseId });
}
