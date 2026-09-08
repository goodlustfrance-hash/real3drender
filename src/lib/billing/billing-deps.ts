// Assemblage des dépendances RÉELLES de la facturation, isolé ici pour être partagé par les routes
// ET par les pages serveur (page d'achat, console d'administration) — une seule autorité, jamais
// deux chemins qui pourraient diverger.
import { billingStore } from "./billing-store.ts";
import { creditStore } from "../credits/credit-store.ts";
import { createStripeClient, stripeConfig, type StripeClient, type StripeConfig } from "./stripe.ts";
import { resolveAppUrl } from "../app-url.ts";
import { userStore } from "../auth/user-store.ts";

/** `null` tant que STRIPE_SECRET_KEY et STRIPE_WEBHOOK_SECRET ne sont pas tous deux présents dans
 *  l'environnement du serveur. Aucune clé n'est lue ailleurs, aucune n'est journalisée, aucune ne
 *  traverse jamais la frontière serveur → navigateur. */
export function resolveStripe(): { client: StripeClient; config: StripeConfig } | null {
  const config = stripeConfig();
  return config ? { client: createStripeClient(config), config } : null;
}

export const emailForUser = async (userId: string): Promise<string | null> => (await userStore.getAccount(userId))?.email ?? null;

export const billingDeps = {
  billing: billingStore,
  credits: creditStore,
  stripe: resolveStripe,
  appUrl: () => resolveAppUrl(),
  emailFor: emailForUser,
};
