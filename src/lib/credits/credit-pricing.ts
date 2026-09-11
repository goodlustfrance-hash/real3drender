// Prix en CRÉDITS Real3DRender d'une génération (ticket « CRÉDITS + ESTIMATION DU COÛT IA »).
//
// RÈGLE FONDATRICE, écrite noir sur blanc dans le ticket : « Ne jamais inventer des prix. » Ce
// module n'a donc AUCUN tarif par défaut. Tant que le Super Admin n'a pas renseigné la grille,
// estimateCredits() répond « indisponible », l'interface affiche « Coût non disponible » et RIEN
// n'est débité — jamais un montant plausible inventé pour faire joli, jamais un prix en dollars
// déduit d'on ne sait quoi.
//
// Trois sources possibles, dans cet ordre (celui du ticket) :
//   1. le prix du MODÈLE réellement utilisé, s'il est renseigné dans la grille ;
//   2. le prix de la CAPACITÉ, sinon ;
//   3. rien — et on le dit.
// Le « prix réel du provider s'il est exposé » n'entre pas ici : les fournisseurs branchés
// n'annoncent leur coût qu'APRÈS l'appel (costUsd, voir ai-call-log.ts), et en dollars. Le
// convertir en crédits demanderait un taux — c'est-à-dire une décision commerciale, donc la
// grille du Super Admin. Le coût réel en dollars reste journalisé tel quel, séparément.
//
// Module PUR : aucune E/S, aucune dépendance next — testable en Node nu, et partagé sans
// duplication entre le serveur (réservation, débit) et l'affichage (estimation avant le clic).
import type { QuotaCapability } from "../quota/quota-types.ts";

/** Les capacités facturables sont EXACTEMENT celles qui portent déjà un quota mensuel : une
 *  seconde liste divergerait tôt ou tard de la première. */
export type CreditCapability = QuotaCapability;

export interface CapabilityCreditPrice {
  /** Prix de la capacité, tous modèles confondus. */
  credits?: number;
  /** Prix par modèle — c'est lui qui décide quand le modèle utilisé est connu. */
  models?: Record<string, number>;
}

export type CreditPrices = Partial<Record<CreditCapability, CapabilityCreditPrice>>;

/** 0 est un prix VALIDE et volontaire (« cette capacité ne coûte rien »), pas une valeur vide. Le
 *  plafond évite qu'une saisie accidentelle vide un compte d'un seul coup. */
export const CREDIT_PRICE_BOUNDS = { min: 0, max: 100_000 } as const;
export const MAX_PRICED_MODELS = 24;
const MAX_MODEL_ID_LENGTH = 120;

function sanitizePrice(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const credits = Math.round(value);
  if (credits < CREDIT_PRICE_BOUNDS.min || credits > CREDIT_PRICE_BOUNDS.max) return null;
  return credits;
}

/** Normalise une grille venue du disque OU du réseau — même exigence pour les deux (voir
 *  sanitizePlatformSettings, même principe) : capacité inconnue, modèle vide ou prix hors bornes
 *  sont ÉCARTÉS, jamais conservés « au cas où ». */
export function sanitizeCreditPrices(raw: unknown, capabilities: readonly CreditCapability[]): CreditPrices {
  const source = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const prices: CreditPrices = {};
  for (const capability of capabilities) {
    const entry = source[capability];
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as { credits?: unknown; models?: unknown };
    const result: CapabilityCreditPrice = {};
    const credits = sanitizePrice(candidate.credits);
    if (credits !== null) result.credits = credits;
    if (candidate.models && typeof candidate.models === "object") {
      const models: Record<string, number> = {};
      for (const [model, value] of Object.entries(candidate.models as Record<string, unknown>).slice(0, MAX_PRICED_MODELS)) {
        const id = model.trim().slice(0, MAX_MODEL_ID_LENGTH);
        const price = sanitizePrice(value);
        if (id.length > 0 && price !== null) models[id] = price;
      }
      if (Object.keys(models).length > 0) result.models = models;
    }
    if (result.credits !== undefined || result.models !== undefined) prices[capability] = result;
  }
  return prices;
}

export type CreditEstimate =
  /** Prix connu exactement : c'est ce qui sera débité. */
  | { kind: "exact"; credits: number; reserve: number }
  /** Plusieurs modèles possibles, prix différents : le ticket demande « Estimation : 18–24
   *  crédits ». On RÉSERVE le plafond (le solde ne peut donc jamais devenir négatif) et on ne
   *  débite que le prix du modèle réellement utilisé, la différence étant restituée. */
  | { kind: "range"; min: number; max: number; reserve: number }
  /** Aucun prix renseigné : « Coût non disponible ». Aucun crédit n'est réservé ni débité. */
  | { kind: "unavailable" };

export function estimateCredits(prices: CreditPrices, capability: CreditCapability, options: { model?: string | null } = {}): CreditEstimate {
  const entry = prices[capability];
  if (!entry) return { kind: "unavailable" };
  const model = options.model ?? null;
  const perModel = model && entry.models ? entry.models[model] : undefined;
  if (perModel !== undefined) return { kind: "exact", credits: perModel, reserve: perModel };
  if (entry.credits !== undefined) return { kind: "exact", credits: entry.credits, reserve: entry.credits };
  // Un modèle explicitement choisi mais non tarifé ne prend pas le prix des autres.
  if (model) return { kind: "unavailable" };
  const values = Object.values(entry.models ?? {});
  if (values.length === 0) return { kind: "unavailable" };
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? { kind: "exact", credits: min, reserve: min } : { kind: "range", min, max, reserve: max };
}

/** Prix RÉELLEMENT débité pour une génération terminée : le modèle qui a répondu fait foi. Sans
 *  prix connu pour lui, on retombe sur l'estimation initiale — jamais sur un montant inventé, et
 *  jamais sur plus que ce qui avait été annoncé et réservé. */
export function committedCredits(prices: CreditPrices, capability: CreditCapability, reserved: number, model: string | null | undefined): number {
  const estimate = estimateCredits(prices, capability, { model });
  if (estimate.kind !== "exact") return reserved;
  return Math.min(estimate.credits, reserved);
}

const NUMBER_FORMAT = new Intl.NumberFormat("fr-FR");

export function formatCredits(credits: number): string {
  return `${NUMBER_FORMAT.format(Math.round(credits))} crédit${Math.abs(Math.round(credits)) > 1 ? "s" : ""}`;
}

/** Texte affiché AVANT le bouton. Les trois formes du ticket, et rien d'autre. */
export function formatCreditEstimate(estimate: CreditEstimate): string {
  if (estimate.kind === "exact") return `≈ ${formatCredits(estimate.credits)}`;
  if (estimate.kind === "range") return `Estimation : ${NUMBER_FORMAT.format(estimate.min)}–${NUMBER_FORMAT.format(estimate.max)} crédits`;
  return "Coût non disponible";
}

/** Libellé du bouton : « Générer — 18 crédits ». Sans prix connu, le bouton garde son libellé
 *  d'origine : il ne promet pas un coût qu'on ne connaît pas. */
export function creditCtaLabel(base: string, estimate: CreditEstimate, personalKey: boolean): string {
  if (personalKey) return base;
  if (estimate.kind === "exact") return `${base} — ${formatCredits(estimate.credits)}`;
  if (estimate.kind === "range") return `${base} — ${NUMBER_FORMAT.format(estimate.min)}–${NUMBER_FORMAT.format(estimate.max)} crédits`;
  return base;
}

/** Phrase EXACTE du ticket pour une clé personnelle. Elle est ici, en un seul endroit, pour être
 *  identique dans les trois écrans. */
export const PERSONAL_KEY_NOTICE = "Votre clé personnelle sera utilisée — aucun crédit Real3DRender consommé.";
