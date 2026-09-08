// Validation d'une fiche produit (étape "REFONTE VISUELLE", point 1 : "ajouter une validation
// claire côté client ET serveur").
//
// UNE seule définition des règles, importée par le formulaire (@/lib/…) ET par le store
// (chemin relatif, testable sous Node nu). Sans ce partage, "côté client et serveur" voudrait dire
// deux jeux de règles qui divergent : un champ accepté par le formulaire mais refusé par l'API,
// ou l'inverse — exactement le genre d'échec silencieux que ce point demande d'éliminer.
//
// Les erreurs sont RATTACHÉES À UN CHAMP (`field`), pas à un message global : c'est ce qui permet
// de les afficher sous l'input concerné plutôt qu'en bandeau, et à l'API de dire lequel manque.
import type { CatalogProductCategory, CatalogProductDimensions } from "./catalog-product-types.ts";
import { CATALOG_PRODUCT_CATEGORIES } from "./catalog-product-types.ts";

export type CatalogProductField = "name" | "category" | "description" | "manufacturer" | "sku" | "price" | "productUrl" | "dimensions";

export interface CatalogProductFieldError { field: CatalogProductField; code: string; message: string; }

/** Champs réellement OBLIGATOIRES (point 1). Tout le reste est facultatif — en particulier le
 *  modèle 3D : "ne bloque pas inutilement la création si aucun modèle 3D n'est fourni", un produit
 *  avec une simple photo doit rester utilisable comme référence dans Photo Studio → Produit → Pièce. */
export const CATALOG_PRODUCT_REQUIRED_FIELDS: CatalogProductField[] = ["name", "category"];

export const NAME_MAX_LENGTH = 140;
export const DESCRIPTION_MAX_LENGTH = 1200;
export const MAX_DIMENSION_CM = 3000;

/** Entrée brute d'un formulaire : tout est optionnel et de type inconnu, comme ce qui arrive
 *  réellement sur l'API. La validation ne suppose jamais qu'un champ est présent ou typé. */
export interface CatalogProductDraft {
  name?: unknown;
  category?: unknown;
  description?: unknown;
  manufacturer?: unknown;
  sku?: unknown;
  price?: unknown;
  productUrl?: unknown;
  dimensions?: unknown;
}

function asString(value: unknown): string | null { return typeof value === "string" ? value : null; }

function validateDimension(value: unknown, label: string, errors: CatalogProductFieldError[]): void {
  if (value === undefined || value === null || value === "") return;
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) { errors.push({ field: "dimensions", code: "DIMENSION_NOT_A_NUMBER", message: `${label} : indiquez un nombre, ou laissez vide.` }); return; }
  if (numeric <= 0) errors.push({ field: "dimensions", code: "DIMENSION_NOT_POSITIVE", message: `${label} : la valeur doit être supérieure à 0.` });
  else if (numeric > MAX_DIMENSION_CM) errors.push({ field: "dimensions", code: "DIMENSION_TOO_LARGE", message: `${label} : ${MAX_DIMENSION_CM} cm maximum (les dimensions sont en centimètres).` });
}

/** Valide une fiche produit complète (création) ou les champs présents (édition, `partial`).
 *  Renvoie TOUTES les erreurs, jamais seulement la première : l'utilisateur corrige en une passe
 *  plutôt qu'en découvrant les problèmes un par un. Fonction pure. */
export function validateCatalogProductDraft(draft: CatalogProductDraft, options: { partial?: boolean } = {}): CatalogProductFieldError[] {
  const errors: CatalogProductFieldError[] = [];
  const partial = options.partial === true;

  if (!partial || draft.name !== undefined) {
    const name = asString(draft.name)?.trim() ?? "";
    if (name.length === 0) errors.push({ field: "name", code: "MISSING_NAME", message: "Le nom du produit est obligatoire." });
    else if (name.length > NAME_MAX_LENGTH) errors.push({ field: "name", code: "NAME_TOO_LONG", message: `Le nom dépasse ${NAME_MAX_LENGTH} caractères.` });
  }

  if (!partial || draft.category !== undefined) {
    const category = asString(draft.category) ?? "";
    if (category.length === 0) errors.push({ field: "category", code: "MISSING_CATEGORY", message: "La catégorie est obligatoire." });
    else if (!CATALOG_PRODUCT_CATEGORIES.includes(category as CatalogProductCategory)) errors.push({ field: "category", code: "UNKNOWN_CATEGORY", message: "Cette catégorie n'existe pas." });
  }

  if (draft.description !== undefined && draft.description !== null) {
    const description = asString(draft.description);
    if (description === null) errors.push({ field: "description", code: "INVALID_DESCRIPTION", message: "Description invalide." });
    else if (description.length > DESCRIPTION_MAX_LENGTH) errors.push({ field: "description", code: "DESCRIPTION_TOO_LONG", message: `La description dépasse ${DESCRIPTION_MAX_LENGTH} caractères.` });
  }

  for (const field of ["manufacturer", "sku"] as const) {
    const value = draft[field];
    if (value === undefined || value === null || value === "") continue;
    const text = asString(value);
    if (text === null) errors.push({ field, code: "INVALID_TEXT", message: "Valeur invalide." });
    else if (text.trim().length > NAME_MAX_LENGTH) errors.push({ field, code: "TEXT_TOO_LONG", message: `${NAME_MAX_LENGTH} caractères maximum.` });
  }

  if (draft.price !== undefined && draft.price !== null && draft.price !== "") {
    const price = typeof draft.price === "number" ? draft.price : Number(draft.price);
    if (!Number.isFinite(price)) errors.push({ field: "price", code: "PRICE_NOT_A_NUMBER", message: "Indiquez un prix numérique, ou laissez vide." });
    else if (price < 0) errors.push({ field: "price", code: "PRICE_NEGATIVE", message: "Le prix ne peut pas être négatif." });
  }

  if (draft.productUrl !== undefined && draft.productUrl !== null && draft.productUrl !== "") {
    const url = asString(draft.productUrl)?.trim() ?? "";
    // Seuls http/https : une `javascript:` ou `data:` stockée puis rendue comme lien produit serait
    // un vecteur d'injection dans chaque page qui affiche la fiche.
    let parsed: URL | null = null;
    try { parsed = new URL(url); } catch { parsed = null; }
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      errors.push({ field: "productUrl", code: "INVALID_URL", message: "L'URL doit commencer par http:// ou https://, ou rester vide." });
    }
  }

  const dimensions = draft.dimensions;
  if (dimensions !== undefined && dimensions !== null) {
    if (typeof dimensions !== "object") errors.push({ field: "dimensions", code: "INVALID_DIMENSIONS", message: "Dimensions invalides." });
    else {
      const record = dimensions as Record<string, unknown>;
      validateDimension(record.width, "Largeur", errors);
      validateDimension(record.depth, "Profondeur", errors);
      validateDimension(record.height, "Hauteur", errors);
    }
  }

  return errors;
}

/** Regroupe les erreurs par champ pour un affichage inline : un message par champ (le premier),
 *  affiché sous l'input concerné. */
export function errorsByField(errors: CatalogProductFieldError[]): Partial<Record<CatalogProductField, string>> {
  const map: Partial<Record<CatalogProductField, string>> = {};
  for (const error of errors) if (!map[error.field]) map[error.field] = error.message;
  return map;
}

/** Construit les dimensions à partir des trois champs texte du formulaire : `undefined` si les
 *  trois sont vides (aucune dimension déclarée), jamais un objet vide qui écraserait des
 *  dimensions déjà enregistrées. Les dimensions restent facultatives (point 1). */
export function dimensionsFromInputs(width: string, depth: string, height: string): CatalogProductDimensions | undefined {
  const parse = (value: string) => (value.trim().length > 0 ? Number(value) : undefined);
  const parsed = { width: parse(width), depth: parse(depth), height: parse(height) };
  if (parsed.width === undefined && parsed.depth === undefined && parsed.height === undefined) return undefined;
  return { ...parsed, unit: "cm" };
}
