// Routes de la facturation (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS », points 3, 4, 5, 7 et 8) —
// même principe que tous les autres handlers du produit : aucune dépendance next/headers, testables
// en Node nu, les route.ts n'assemblent que les implémentations réelles.
import { AuthError, ForbiddenError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { isPackId, sanitizePack, type CreditPack, type PackInput } from "./credit-packs.ts";
import type { BillingStore, Purchase } from "./billing-store.ts";
import { applyStripeEvent, reconcilePurchaseWithProvider, type PurchaseServiceDeps } from "./purchase-service.ts";
import { parseStripeEvent, stripeStatus, verifyStripeSignature, type StripeClient, type StripeConfig } from "./stripe.ts";

function unauthorized(error: unknown): Response | null {
  if (error instanceof ForbiddenError) return Response.json({ error: "Réservé aux administrateurs.", code: "FORBIDDEN" }, { status: 403 });
  if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
  return null;
}

/** Vue PUBLIQUE d'une transaction : ce que l'utilisateur et l'administrateur ont besoin de voir.
 *  Aucune donnée interne du fournisseur n'en sort (point 7 : « Pas besoin d'exposer des données
 *  Stripe internes inutiles »). */
export interface PurchaseView {
  id: string;
  date: string;
  packName: string;
  credits: number;
  amountCents: number;
  currency: string;
  status: Purchase["status"];
  reference: string | null;
  mode: "test" | "live";
}

export function toPurchaseView(purchase: Purchase): PurchaseView {
  return {
    id: purchase.id,
    date: purchase.createdAt,
    packName: purchase.packName,
    credits: purchase.credits,
    amountCents: purchase.amountCents,
    currency: purchase.currency,
    status: purchase.status,
    // La référence montrée est celle du PAIEMENT quand elle existe, jamais un objet interne
    // supplémentaire ; à défaut, l'identifiant de la transaction, qui suffit à un support.
    reference: purchase.paymentReference ?? purchase.id,
    mode: purchase.mode,
  };
}

// ---------------------------------------------------------------------------------------------
// Utilisateur : packs disponibles, achats, création d'une session de paiement.
// ---------------------------------------------------------------------------------------------

export interface BillingUserDependencies extends PurchaseServiceDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  /** `null` quand Stripe n'est pas configuré sur cet environnement : l'interface le dit, et aucun
   *  bouton d'achat ne prétend fonctionner. */
  stripe: () => { client: StripeClient; config: StripeConfig } | null;
  appUrl: () => string;
  emailFor?: (userId: string) => Promise<string | null>;
}

/** GET /api/billing/packs — packs ACTIFS et historique d'achats du compte. */
export function createBillingOverviewHandler(deps: BillingUserDependencies) {
  return async function GET(): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const [packs, purchases] = await Promise.all([deps.billing.listActivePacks(), deps.billing.listPurchases(user.userId)]);
      const stripe = deps.stripe();
      return Response.json({
        packs,
        purchases: purchases.map(toPurchaseView),
        // Booléen et mode uniquement — jamais une clé, jamais un fragment de clé.
        payment: { available: Boolean(stripe), mode: stripe?.config.mode ?? null },
      });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "BILLING_OVERVIEW_FAILED" }, { status: 500 });
    }
  };
}

/** POST /api/billing/checkout — crée la session de paiement.
 *
 *  LE MONTANT NE VIENT JAMAIS DU NAVIGATEUR : le corps de la requête ne porte qu'un `packId`, et
 *  le prix comme le nombre de crédits sont relus dans la grille côté serveur. Un client qui
 *  enverrait un prix, un montant ou un nombre de crédits verrait ces champs purement ignorés. */
export function createCheckoutHandler(deps: BillingUserDependencies) {
  return async function POST(request: Request): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const body = (await request.json().catch(() => null)) as { packId?: unknown } | null;
      if (!body || !isPackId(body.packId)) return Response.json({ error: "Pack inconnu.", code: "INVALID_PACK" }, { status: 400 });

      const stripe = deps.stripe();
      if (!stripe) return Response.json({ error: "Le paiement n'est pas encore disponible sur cet environnement.", code: "PAYMENT_NOT_CONFIGURED" }, { status: 503 });

      const pack = await deps.billing.getPack(body.packId);
      if (!pack || !pack.active) return Response.json({ error: "Ce pack n'est plus disponible.", code: "PACK_UNAVAILABLE" }, { status: 404 });

      const appUrl = deps.appUrl();
      const email = deps.emailFor ? await deps.emailFor(user.userId).catch(() => null) : null;
      const session = await stripe.client.createCheckoutSession({
        amountCents: pack.priceCents,
        currency: pack.currency,
        productName: `${pack.credits} crédits Real3DRender — ${pack.name}`,
        ...(pack.description ? { description: pack.description } : {}),
        successUrl: `${appUrl}/credits/succes?session={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${appUrl}/credits/annule`,
        clientReferenceId: user.userId,
        metadata: { userId: user.userId, packId: pack.id, credits: String(pack.credits) },
        ...(email ? { customerEmail: email } : {}),
        // Deux clics sur « Acheter » à quelques secondes d'intervalle ne créent pas deux sessions.
        idempotencyKey: `checkout:${user.userId}:${pack.id}:${Math.floor(Date.now() / 60_000)}`,
      });

      // La transaction est enregistrée EN ATTENTE, avant tout encaissement : c'est elle que le
      // webhook retrouvera, et c'est sa copie figée du pack qui fera foi dans l'historique.
      await deps.billing.createPurchase({
        id: session.id,
        userId: user.userId,
        packId: pack.id,
        packName: pack.name,
        credits: pack.credits,
        amountCents: pack.priceCents,
        currency: pack.currency,
        status: "pending",
        mode: stripe.config.mode,
      });

      return Response.json({ url: session.url, purchaseId: session.id });
    } catch (error) {
      const failure = unauthorized(error);
      if (failure) return failure;
      // Le message du fournisseur ne remonte jamais tel quel à l'utilisateur.
      return Response.json({ error: "La page de paiement n'a pas pu être ouverte. Réessayez dans quelques instants.", code: "CHECKOUT_FAILED" }, { status: 502 });
    }
  };
}

/** GET /api/billing/purchases/[id] — état d'une transaction, pour la page de retour.
 *
 *  Elle peut déclencher un RATTRAPAGE si le webhook n'est pas encore passé : le serveur interroge
 *  alors Stripe lui-même. Le navigateur ne fournit qu'un identifiant, il n'affirme jamais un
 *  paiement — et la transaction demandée doit appartenir au compte connecté. */
export function createPurchaseStatusHandler(deps: BillingUserDependencies) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const purchase = await deps.billing.getPurchase(id);
      if (!purchase || purchase.userId !== user.userId) return Response.json({ error: "Transaction introuvable.", code: "PURCHASE_NOT_FOUND" }, { status: 404 });
      if (purchase.status === "paid") return Response.json({ purchase: toPurchaseView(purchase) });

      const stripe = deps.stripe();
      if (!stripe) return Response.json({ purchase: toPurchaseView(purchase) });
      await reconcilePurchaseWithProvider({ ...deps, stripe: stripe.client }, id);
      const refreshed = await deps.billing.getPurchase(id);
      return Response.json({ purchase: toPurchaseView(refreshed ?? purchase) });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Lecture impossible.", code: "PURCHASE_STATUS_FAILED" }, { status: 500 });
    }
  };
}

// ---------------------------------------------------------------------------------------------
// Webhook — SOURCE DE VÉRITÉ (point 5).
// ---------------------------------------------------------------------------------------------

export interface WebhookDependencies extends PurchaseServiceDeps {
  stripe: () => { client: StripeClient; config: StripeConfig } | null;
  /** Injectable pour les tests de fenêtre temporelle. */
  now?: () => number;
}

export function createStripeWebhookHandler(deps: WebhookDependencies) {
  return async function POST(request: Request): Promise<Response> {
    const stripe = deps.stripe();
    if (!stripe) return Response.json({ error: "Webhook non configuré.", code: "PAYMENT_NOT_CONFIGURED" }, { status: 503 });

    // Le corps BRUT, tel qu'il est arrivé : la signature porte sur ces octets exacts.
    const rawBody = await request.text();
    const check = verifyStripeSignature(rawBody, request.headers.get("stripe-signature"), stripe.config.webhookSecret, (deps.now ?? Date.now)());
    if (!check.ok) {
      // 400 sans détail : un appelant non signé n'apprend rien de la raison du refus.
      return Response.json({ error: "Signature invalide.", code: "INVALID_SIGNATURE" }, { status: 400 });
    }

    const event = parseStripeEvent(rawBody);
    if (!event) return Response.json({ error: "Événement illisible.", code: "INVALID_EVENT" }, { status: 400 });
    // Un événement de production ne doit jamais être traité par un serveur en mode test, ni
    // l'inverse : les deux mondes ne partagent ni les mêmes paiements ni les mêmes comptes.
    if (event.livemode !== (stripe.config.mode === "live")) {
      return Response.json({ received: true, ignored: "mode-mismatch" });
    }

    const outcome = await applyStripeEvent(deps, event);
    // « retry » : le paiement est encaissé mais le ledger n'a pas pu être écrit à cet instant. On
    // renvoie une erreur EXPRÈS pour que Stripe rejoue l'événement — c'est le mécanisme de reprise
    // demandé par le point 9, et il est sans risque puisque le rejeu est idempotent.
    if (outcome.status === "retry") return Response.json({ error: "Reprise nécessaire.", code: "SETTLEMENT_RETRY" }, { status: 500 });
    return Response.json({ received: true, outcome: outcome.status });
  };
}

// ---------------------------------------------------------------------------------------------
// Super Admin (point 8).
// ---------------------------------------------------------------------------------------------

export interface BillingAdminDependencies {
  requireAdmin: () => Promise<AuthenticatedUser>;
  billing: BillingStore;
  emailFor: (userId: string) => Promise<string | null>;
  env?: NodeJS.ProcessEnv;
}

/** GET /api/admin/billing — packs (actifs ET inactifs), transactions, état du fournisseur. */
export function createAdminBillingListHandler(deps: BillingAdminDependencies) {
  return async function GET(): Promise<Response> {
    try {
      await deps.requireAdmin();
      const [packs, purchases] = await Promise.all([deps.billing.listPacks(), deps.billing.listPurchases()]);
      const emails = new Map<string, string | null>();
      for (const purchase of purchases) {
        if (!emails.has(purchase.userId)) emails.set(purchase.userId, await deps.emailFor(purchase.userId).catch(() => null));
      }
      return Response.json({
        packs,
        transactions: purchases.map((purchase) => ({ ...toPurchaseView(purchase), user: emails.get(purchase.userId) ?? purchase.userId, creditedAt: purchase.creditedAt ?? null })),
        // Statut du fournisseur : des booléens et un mode. Aucune clé n'apparaît ici, ni dans les
        // journaux (point 1).
        stripe: stripeStatus(deps.env ?? process.env),
      });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Chargement impossible.", code: "ADMIN_BILLING_FAILED" }, { status: 500 });
    }
  };
}

/** POST /api/admin/billing/packs — crée ou met à jour un pack. Aucun moyen, ici ou ailleurs dans
 *  l'interface, de fabriquer une transaction : cette route n'écrit que des packs. */
export function createAdminPackSaveHandler(deps: BillingAdminDependencies) {
  return async function POST(request: Request): Promise<Response> {
    try {
      await deps.requireAdmin();
      const body = (await request.json().catch(() => null)) as (PackInput & { id?: unknown }) | null;
      if (!body) return Response.json({ error: "Corps de requête invalide.", code: "INVALID_BODY" }, { status: 400 });
      const validated = sanitizePack(body);
      if (!validated.ok) return Response.json({ error: validated.error, code: "INVALID_PACK" }, { status: 400 });
      const id = body.id !== undefined && isPackId(body.id) ? body.id : undefined;
      const pack: CreditPack = await deps.billing.savePack({ ...validated.value, ...(id ? { id } : {}) } as Omit<CreditPack, "createdAt" | "updatedAt">);
      return Response.json({ pack });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Enregistrement impossible.", code: "PACK_SAVE_FAILED" }, { status: 500 });
    }
  };
}

/** DELETE /api/admin/billing/packs/[id] — retire un pack de la grille. Les transactions déjà
 *  passées gardent leur copie figée du pack : l'historique ne change jamais. */
export function createAdminPackDeleteHandler(deps: BillingAdminDependencies) {
  return async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
    try {
      await deps.requireAdmin();
      const { id } = await context.params;
      if (!isPackId(id)) return Response.json({ error: "Pack inconnu.", code: "INVALID_PACK" }, { status: 400 });
      await deps.billing.deletePack(id);
      return Response.json({ deleted: true });
    } catch (error) {
      return unauthorized(error) ?? Response.json({ error: "Suppression impossible.", code: "PACK_DELETE_FAILED" }, { status: 500 });
    }
  };
}
