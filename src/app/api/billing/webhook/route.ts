import { billingDeps } from "@/lib/billing/billing-deps";
import { createStripeWebhookHandler } from "@/lib/billing/billing-handler";

// SOURCE DE VÉRITÉ des crédits achetés (ticket « PAIEMENT RÉEL », point 5). Volontairement SANS
// authentification de session : l'appelant est Stripe, pas un navigateur connecté. Ce qui
// l'authentifie est la SIGNATURE de la charge utile, vérifiée contre STRIPE_WEBHOOK_SECRET avant
// toute lecture de l'événement (voir verifyStripeSignature).
//
// `dynamic = "force-dynamic"` : cette route lit le corps brut de la requête, elle ne doit jamais
// être mise en cache ni pré-rendue.
export const dynamic = "force-dynamic";

export const POST = createStripeWebhookHandler(billingDeps);
