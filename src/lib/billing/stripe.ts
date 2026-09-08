// Fournisseur de paiement (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS », point 1).
//
// AUCUNE CLÉ N'EST ÉCRITE ICI, ni nulle part dans le dépôt : tout vient de l'environnement, lu
// côté serveur uniquement. Ce module n'est jamais importé par un composant client — la page d'achat
// ne connaît que ses propres routes d'API, jamais Stripe.
//
// Pourquoi l'API REST plutôt que le paquet `stripe` : deux appels suffisent (créer une session,
// la relire) et la vérification de signature tient en quinze lignes de node:crypto. Ajouter une
// dépendance de plusieurs mégaoctets à une application en production pour cela aurait ajouté une
// surface qu'on ne peut ni lire ni tester ici. La contrepartie est assumée : le contrat couvert est
// exactement celui du ticket, rien de plus.
import { createHmac, timingSafeEqual } from "node:crypto";

export type StripeMode = "test" | "live";

export interface StripeConfig {
  secretKey: string;
  webhookSecret: string;
  mode: StripeMode;
}

/** Statut de configuration, tel qu'il est affiché à l'administrateur : des BOOLÉENS et un mode,
 *  jamais une clé, jamais un fragment de clé. */
export interface StripeStatus { configured: boolean; secretKeyPresent: boolean; webhookSecretPresent: boolean; mode: StripeMode | null }

/** Le mode se lit dans le PRÉFIXE de la clé, la seule source qui ne peut pas mentir : une clé
 *  `sk_live_` est une clé de production, quoi qu'affirme une variable annexe. */
export function stripeMode(secretKey: string | undefined): StripeMode | null {
  if (!secretKey) return null;
  if (secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_")) return "live";
  if (secretKey.startsWith("sk_test_") || secretKey.startsWith("rk_test_")) return "test";
  return null;
}

export function stripeStatus(env: NodeJS.ProcessEnv = process.env): StripeStatus {
  const mode = stripeMode(env.STRIPE_SECRET_KEY);
  const webhookSecretPresent = Boolean(env.STRIPE_WEBHOOK_SECRET);
  return { configured: Boolean(mode) && webhookSecretPresent, secretKeyPresent: Boolean(env.STRIPE_SECRET_KEY), webhookSecretPresent, mode };
}

/** `null` tant que la configuration est incomplète : aucun appel n'est tenté « au cas où », et
 *  l'utilisateur reçoit un message clair plutôt qu'une erreur de fournisseur. */
export function stripeConfig(env: NodeJS.ProcessEnv = process.env): StripeConfig | null {
  const mode = stripeMode(env.STRIPE_SECRET_KEY);
  if (!mode || !env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) return null;
  return { secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET, mode };
}

export class StripeError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.name = "StripeError"; this.code = code; }
}

export interface CheckoutSessionInput {
  /** Montant DÉCIDÉ PAR LE SERVEUR, en unités mineures. Il ne provient jamais du navigateur. */
  amountCents: number;
  currency: string;
  productName: string;
  description?: string;
  quantity?: number;
  successUrl: string;
  cancelUrl: string;
  /** Reportées telles quelles sur l'événement du webhook : c'est par elles qu'on retrouve à qui
   *  créditer quoi, sans jamais faire confiance à l'URL de retour. */
  metadata: Record<string, string>;
  clientReferenceId: string;
  customerEmail?: string;
  /** Rend l'appel REJOUABLE sans créer deux sessions : Stripe renvoie la session déjà créée. */
  idempotencyKey: string;
}

export interface CheckoutSession { id: string; url: string; amountTotal: number | null; currency: string | null; status: string | null; paymentStatus: string | null }

export interface StripeClient {
  createCheckoutSession(input: CheckoutSessionInput): Promise<CheckoutSession>;
  getCheckoutSession(sessionId: string): Promise<CheckoutSession | null>;
}

const STRIPE_API = "https://api.stripe.com/v1";

/** Encodage `application/x-www-form-urlencoded` avec la notation en crochets attendue par Stripe
 *  (`line_items[0][price_data][unit_amount]`). */
function formEncode(payload: Record<string, string | number | undefined>): string {
  return Object.entries(payload)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
}

export function createStripeClient(config: StripeConfig, fetchImpl: typeof fetch = fetch): StripeClient {
  async function call(path: string, init: { method: "GET" | "POST"; body?: string; idempotencyKey?: string }): Promise<Record<string, unknown>> {
    const response = await fetchImpl(`${STRIPE_API}${path}`, {
      method: init.method,
      headers: {
        // La clé ne quitte jamais le serveur, et n'est jamais journalisée : elle n'existe que dans
        // cet en-tête, le temps de l'appel.
        Authorization: `Bearer ${config.secretKey}`,
        ...(init.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        ...(init.idempotencyKey ? { "Idempotency-Key": init.idempotencyKey } : {}),
      },
      ...(init.body ? { body: init.body } : {}),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const error = payload.error as { message?: string; code?: string } | undefined;
      // Le message du fournisseur n'est PAS renvoyé tel quel à l'utilisateur (voir les handlers) :
      // il sert au diagnostic serveur.
      throw new StripeError(error?.code ?? `STRIPE_HTTP_${response.status}`, error?.message ?? `Stripe a refusé la requête (${response.status}).`);
    }
    return payload;
  }

  function toSession(payload: Record<string, unknown>): CheckoutSession {
    return {
      id: String(payload.id ?? ""),
      url: typeof payload.url === "string" ? payload.url : "",
      amountTotal: typeof payload.amount_total === "number" ? payload.amount_total : null,
      currency: typeof payload.currency === "string" ? payload.currency : null,
      status: typeof payload.status === "string" ? payload.status : null,
      paymentStatus: typeof payload.payment_status === "string" ? payload.payment_status : null,
    };
  }

  return {
    async createCheckoutSession(input) {
      const body = formEncode({
        mode: "payment",
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        client_reference_id: input.clientReferenceId,
        "line_items[0][quantity]": input.quantity ?? 1,
        "line_items[0][price_data][currency]": input.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": input.amountCents,
        "line_items[0][price_data][product_data][name]": input.productName,
        ...(input.description ? { "line_items[0][price_data][product_data][description]": input.description } : {}),
        ...(input.customerEmail ? { customer_email: input.customerEmail } : {}),
        ...Object.fromEntries(Object.entries(input.metadata).map(([key, value]) => [`metadata[${key}]`, value])),
        ...Object.fromEntries(Object.entries(input.metadata).map(([key, value]) => [`payment_intent_data[metadata][${key}]`, value])),
      });
      const session = toSession(await call("/checkout/sessions", { method: "POST", body, idempotencyKey: input.idempotencyKey }));
      if (!session.id || !session.url) throw new StripeError("STRIPE_NO_SESSION", "Stripe n'a pas renvoyé de session exploitable.");
      return session;
    },
    async getCheckoutSession(sessionId) {
      try { return toSession(await call(`/checkout/sessions/${encodeURIComponent(sessionId)}`, { method: "GET" })); }
      catch { return null; }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Vérification de signature — LE point de sécurité du webhook.
//
// Schéma Stripe : l'en-tête `Stripe-Signature` porte `t=<horodatage>,v1=<signature>[,v1=…]`, et la
// signature est un HMAC-SHA256 de `<t>.<corps brut>` avec le secret du endpoint. Trois exigences,
// toutes appliquées ci-dessous :
//   1. le HMAC est calculé sur le corps BRUT, jamais sur un JSON re-sérialisé (un espace de
//      différence invaliderait tout) ;
//   2. la comparaison est à temps constant — une comparaison naïve laisserait fuiter la signature
//      attendue, octet par octet ;
//   3. l'horodatage est vérifié : sans fenêtre de tolérance, un événement authentique capté un jour
//      pourrait être rejoué indéfiniment.
// ---------------------------------------------------------------------------------------------

export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export type SignatureCheck = { ok: true } | { ok: false; reason: "MISSING" | "MALFORMED" | "TIMESTAMP" | "MISMATCH" };

export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, now: number = Date.now(), toleranceSeconds = STRIPE_SIGNATURE_TOLERANCE_SECONDS): SignatureCheck {
  if (!header || !secret) return { ok: false, reason: "MISSING" };
  const parts = Object.create(null) as Record<string, string[]>;
  for (const chunk of header.split(",")) {
    const [key, value] = chunk.split("=", 2);
    if (!key || !value) continue;
    (parts[key.trim()] ??= []).push(value.trim());
  }
  const timestamp = parts.t?.[0];
  const signatures = parts.v1 ?? [];
  if (!timestamp || signatures.length === 0 || !/^\d+$/.test(timestamp)) return { ok: false, reason: "MALFORMED" };

  const age = Math.abs(now / 1000 - Number(timestamp));
  if (age > toleranceSeconds) return { ok: false, reason: "TIMESTAMP" };

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");
  // Plusieurs `v1` peuvent coexister pendant une rotation de secret : il suffit qu'UNE corresponde.
  const matches = signatures.some((candidate) => {
    const candidateBuffer = Buffer.from(candidate, "utf8");
    return candidateBuffer.length === expectedBuffer.length && timingSafeEqual(candidateBuffer, expectedBuffer);
  });
  return matches ? { ok: true } : { ok: false, reason: "MISMATCH" };
}

/** Événement Stripe, réduit à ce dont ce produit a besoin. Rien d'autre n'est conservé : le ticket
 *  demande de ne pas exposer « des données Stripe internes inutiles ». */
export interface StripeEvent {
  id: string;
  type: string;
  sessionId: string | null;
  clientReferenceId: string | null;
  metadata: Record<string, string>;
  amountTotal: number | null;
  currency: string | null;
  paymentStatus: string | null;
  paymentIntentId: string | null;
  livemode: boolean;
}

export function parseStripeEvent(rawBody: string): StripeEvent | null {
  try {
    const parsed = JSON.parse(rawBody) as Record<string, unknown>;
    const id = typeof parsed.id === "string" ? parsed.id : null;
    const type = typeof parsed.type === "string" ? parsed.type : null;
    if (!id || !type) return null;
    const object = ((parsed.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<string, unknown>;
    const rawMetadata = (object.metadata ?? {}) as Record<string, unknown>;
    return {
      id,
      type,
      sessionId: typeof object.id === "string" ? object.id : null,
      clientReferenceId: typeof object.client_reference_id === "string" ? object.client_reference_id : null,
      metadata: Object.fromEntries(Object.entries(rawMetadata).filter(([, value]) => typeof value === "string")) as Record<string, string>,
      amountTotal: typeof object.amount_total === "number" ? object.amount_total : null,
      currency: typeof object.currency === "string" ? object.currency : null,
      paymentStatus: typeof object.payment_status === "string" ? object.payment_status : null,
      paymentIntentId: typeof object.payment_intent === "string" ? object.payment_intent : null,
      livemode: parsed.livemode === true,
    };
  } catch {
    return null;
  }
}
