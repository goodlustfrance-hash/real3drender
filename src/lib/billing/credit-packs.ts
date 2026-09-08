// Packs de crédits (ticket « PAIEMENT RÉEL + ACHAT DE CRÉDITS », point 2) — types PURS, aucune
// dépendance node:fs ni next/* : réutilisables côté serveur (store, checkout, webhook) ET côté
// client (page d'achat, console d'administration).
//
// AUCUN MONTANT N'EST CODÉ ICI. Le ticket est explicite : « NE PAS coder les prix définitivement
// dans les composants », « les montants réels doivent être configurables ». Ce fichier ne décrit
// donc que la FORME d'un pack et les règles qui le rendent valide ; la grille elle-même vit dans un
// document administrable (voir credit-pack-store.ts) et part VIDE. Tant qu'un Super Admin n'a rien
// configuré, la page d'achat le dit franchement plutôt que d'afficher un prix d'illustration.

/** Devises acceptées. Stripe en accepte bien d'autres ; on s'en tient à celles qui ont un sens pour
 *  ce produit, et dont on connaît la subdivision (100 unités mineures). */
export const PACK_CURRENCIES = ["EUR", "USD", "CHF", "GBP", "CAD"] as const;
export type PackCurrency = (typeof PACK_CURRENCIES)[number];

export interface CreditPack {
  /** Identifiant STABLE, jamais réutilisé, jamais dérivé du nom : il relie une transaction passée à
   *  son pack même après un changement de libellé ou de prix. */
  id: string;
  name: string;
  /** Crédits ajoutés au solde après paiement confirmé. */
  credits: number;
  /** Prix AFFICHÉ, en unités mineures (centimes) — jamais un flottant : 19,90 € vaut 1990. Un
   *  flottant introduirait des arrondis dans un montant facturé, ce qui est inacceptable. */
  priceCents: number;
  currency: PackCurrency;
  active: boolean;
  order: number;
  /** Badge éditorial facultatif (« Populaire »). Purement décoratif — il n'a aucun effet sur le
   *  prix ni sur les crédits. */
  badge?: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export const MAX_PACK_CREDITS = 1_000_000;
/** 10 000,00 dans la devise du pack. Plafond d'un ACHAT UNIQUE : il empêche qu'une faute de frappe
 *  dans l'administration produise une session de paiement à cinq chiffres. */
export const MAX_PACK_PRICE_CENTS = 1_000_000;
export const MAX_PACK_NAME_LENGTH = 60;

export interface PackInput {
  name?: unknown;
  credits?: unknown;
  priceCents?: unknown;
  currency?: unknown;
  active?: unknown;
  order?: unknown;
  badge?: unknown;
  description?: unknown;
}

export type PackValidation = { ok: true; value: Omit<CreditPack, "id" | "createdAt" | "updatedAt"> } | { ok: false; error: string };

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

/** Valide un pack REÇU d'une interface. Tout est vérifié ici, côté serveur : un pack invalide n'est
 *  jamais enregistré, et donc jamais proposé à l'achat. */
export function sanitizePack(input: PackInput): PackValidation {
  const name = text(input.name, MAX_PACK_NAME_LENGTH);
  if (!name) return { ok: false, error: "Le nom du pack est requis." };

  const credits = typeof input.credits === "number" ? Math.round(input.credits) : NaN;
  if (!Number.isFinite(credits) || credits <= 0) return { ok: false, error: "Le nombre de crédits doit être un entier positif." };
  if (credits > MAX_PACK_CREDITS) return { ok: false, error: `Maximum ${MAX_PACK_CREDITS} crédits par pack.` };

  const priceCents = typeof input.priceCents === "number" ? Math.round(input.priceCents) : NaN;
  if (!Number.isFinite(priceCents) || priceCents <= 0) return { ok: false, error: "Le prix doit être supérieur à zéro." };
  if (priceCents > MAX_PACK_PRICE_CENTS) return { ok: false, error: "Prix trop élevé pour un achat unique." };
  // Stripe refuse un montant sous le minimum facturable (~0,50 € / 0,50 $). Le dire ici évite une
  // erreur illisible renvoyée par le fournisseur au moment du clic de l'utilisateur.
  if (priceCents < 50) return { ok: false, error: "Le prix doit être d'au moins 0,50 dans la devise choisie." };

  const currency = PACK_CURRENCIES.find((entry) => entry === String(input.currency).toUpperCase());
  if (!currency) return { ok: false, error: `Devise non prise en charge (${PACK_CURRENCIES.join(", ")}).` };

  const order = typeof input.order === "number" && Number.isFinite(input.order) ? Math.round(input.order) : 0;

  return {
    ok: true,
    value: {
      name,
      credits,
      priceCents,
      currency,
      active: input.active !== false,
      order,
      ...(text(input.badge, 24) ? { badge: text(input.badge, 24)! } : {}),
      ...(text(input.description, 200) ? { description: text(input.description, 200)! } : {}),
    },
  };
}

/** Prix lisible : « 19,90 € ». Le formatage est fait à partir des unités mineures, jamais d'un
 *  flottant reconstitué à la volée. */
export function formatPackPrice(priceCents: number, currency: PackCurrency, locale = "fr-FR"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(priceCents / 100);
}

/** Prix unitaire indicatif, affiché sous le prix total (« 0,08 € le crédit »). Purement informatif
 *  et calculé, jamais saisi — il ne peut donc pas contredire le prix réellement facturé. */
export function formatCreditUnitPrice(pack: Pick<CreditPack, "priceCents" | "credits" | "currency">, locale = "fr-FR"): string | null {
  if (pack.credits <= 0) return null;
  const perCredit = pack.priceCents / pack.credits / 100;
  // Sous le dixième de centime, l'affichage n'apprend plus rien : on préfère ne rien dire.
  if (perCredit < 0.001) return null;
  return `${new Intl.NumberFormat(locale, { style: "currency", currency: pack.currency, maximumFractionDigits: 3 }).format(perCredit)} le crédit`;
}

export function sortPacks(packs: CreditPack[]): CreditPack[] {
  return [...packs].sort((a, b) => a.order - b.order || a.priceCents - b.priceCents || a.name.localeCompare(b.name));
}

/** Identifiant de pack : lettres, chiffres, tirets — la forme qu'on peut transporter dans une URL et
 *  dans les métadonnées Stripe sans échappement. */
export function isPackId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value);
}
