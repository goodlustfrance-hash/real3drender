import { parsePhotoEdits } from "./photo-edits.ts";
import { isPhotoDesignBrief } from "./photo-design-brief.ts";
import type { PhotoRedesignInput, PhotoRedesignProvider, PhotoRedesignResult } from "./types";
import { getPhotoRedesignProvider } from "./photo-redesign-provider.ts";
import { isValidPhotoZone } from "./photo-zone.ts";
import { MAX_PHOTO_REFERENCES } from "./photo-references.ts";
import { PhotoRedesignError, photoProductList } from "./types.ts";
import { PHOTO_ZONE_ACTION_LABELS } from "./photo-zone.ts";

// Dérivé des libellés, jamais réécrit à la main : ajouter une action à PHOTO_ZONE_ACTION_LABELS
// sans l'ajouter ici la ferait refuser par ce garde-fou, sans aucun message utile.
const VALID_ZONE_ACTIONS = new Set(Object.keys(PHOTO_ZONE_ACTION_LABELS));

export { PhotoRedesignError } from "./types.ts";

const MAX_PROMPT_LENGTH = 600;
// jpeg/png/webp (voir l'étape : "JPG / PNG / WebP d'une pièce réelle") — contrairement à
// isDataImageUrl (render-input.ts), qui n'autorise que png/jpeg pour une CAPTURE 3D interne
// (jamais webp, un format qu'aucune capture Canvas ne produit).
const isDataPhotoUrl = (value: unknown): value is string => typeof value === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(value);

// `name`/`category`/`source` (étape "CONSOLIDATION PRODUIT") : métadonnées catalogue résolues côté
// serveur, jamais fournies par le client — validées ici comme les autres, au même titre.
const OPTIONAL_PRODUCT_STRING_FIELDS = ["brandId", "productId", "variantId", "sku", "name", "category", "source"] as const;

// Référence produit (étape "Produit → Pièce") : `image` doit être une image encodée reconnue, même
// contrainte que `photo` — les identifiants catalogue (brandId/productId/variantId/sku) restent
// FACULTATIFS mais, une fois présents, doivent être des chaînes (jamais un type forgé).
function isValidPhotoProductReference(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (!isDataPhotoUrl(candidate.image)) return false;
  return OPTIONAL_PRODUCT_STRING_FIELDS.every((field) => candidate[field] === undefined || typeof candidate[field] === "string");
}

/** Garde-fou d'entrée avant tout appel provider (voir PhotoRedesignService) : une forme
 *  structurée minimale — la photo doit être une image encodée reconnue, le prompt une intention
 *  réellement exprimée (jamais vide, jamais démesuré) SAUF quand un produit est fourni (étape
 *  "Produit → Pièce" : "consigne facultative", le produit + une zone éventuelle suffisent). */
export function isValidPhotoRedesignInput(value: unknown): value is PhotoRedesignInput {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (!isDataPhotoUrl(candidate.photo)) return false;
  if (candidate.designBrief !== undefined && (!isPhotoDesignBrief(candidate.designBrief) || candidate.zone !== undefined || candidate.product !== undefined || (Array.isArray(candidate.products) && candidate.products.length > 0))) return false;
  if (typeof candidate.prompt !== "string") return false;
  const trimmed = candidate.prompt.trim();
  if (trimmed.length > MAX_PROMPT_LENGTH) return false;
  // `products` (étape "CONSOLIDATION PRODUIT", point 11) : multi-sélection facultative, en plus du
  // `product` unique historique. Une fois présente, strictement validée — un tableau vide n'est PAS
  // une sélection (il ne rend pas la consigne facultative), un tableau trop long est refusé plutôt
  // que tronqué silencieusement, et chaque entrée doit être une référence produit valide.
  const products = candidate.products;
  if (products !== undefined) {
    if (!Array.isArray(products) || products.length > MAX_PHOTO_REFERENCES) return false;
    if (!products.every(isValidPhotoProductReference)) return false;
  }
  const hasProduct = candidate.product !== undefined || (Array.isArray(products) && products.length > 0);
  if (candidate.edits !== undefined) {
    if (candidate.designBrief !== undefined || candidate.zone !== undefined || candidate.zoneAction !== undefined || candidate.product !== undefined) return false;
    try { parsePhotoEdits(candidate.edits, Array.isArray(products) ? products.length : 0); } catch { return false; }
  }
  if (!hasProduct && !candidate.designBrief && !candidate.edits && trimmed.length === 0) return false;
  if (candidate.product !== undefined && !isValidPhotoProductReference(candidate.product)) return false;
  // zone/zoneAction (étape "édition ciblée par zone") : FACULTATIFS, mais une fois présents,
  // strictement validés — une zone hors cadre ou une action inconnue est refusée ici, jamais
  // envoyée au fournisseur telle quelle (voir isValidPhotoZone, photo-zone.ts).
  if (candidate.zone !== undefined && !isValidPhotoZone(candidate.zone)) return false;
  // Plafond TOTAL de références (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : imports + produits
  // catalogue confondus. Chaque référence est une image réellement envoyée au fournisseur.
  if (photoProductList(candidate as unknown as PhotoRedesignInput).length > MAX_PHOTO_REFERENCES) return false;
  if (candidate.zoneAction !== undefined && !VALID_ZONE_ACTIONS.has(candidate.zoneAction as string)) return false;
  return true;
}

// Mêmes principes que ImageRenderService (image-render-service.ts) : une seule autorité pour
// valider l'entrée, résoudre le fournisseur et traduire toute erreur de fournisseur (message/erreur
// brute) en un des 5 codes métier stables ci-dessus — jamais un message ou un statut HTTP de
// fournisseur ne remonte au-delà de ce point.
export class PhotoRedesignService {
  private readonly providerFactory: () => PhotoRedesignProvider | null;
  constructor(providerFactory: () => PhotoRedesignProvider | null = getPhotoRedesignProvider) { this.providerFactory = providerFactory; }

  async redesign(input: PhotoRedesignInput): Promise<PhotoRedesignResult> {
    const validationAt = Date.now();
    if (!isValidPhotoRedesignInput(input)) throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_INPUT", "Les données transmises pour le redesign photo sont invalides.");
    const validationMs = Date.now() - validationAt;
    const provider = this.providerFactory();
    if (!provider) throw new PhotoRedesignError("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED", "Le redesign photo n'est pas encore configuré.");
    try {
      const result = await provider.redesign(input);
      return result.timings ? { ...result, timings: { ...result.timings, validation: (result.timings.validation ?? 0) + validationMs } } : result;
    } catch (error) {
      if (error instanceof PhotoRedesignError) throw error;
      if (error instanceof Error && error.message === "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED") throw new PhotoRedesignError("PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED", "Le redesign photo n'est pas encore configuré.");
      if (error instanceof Error && error.message === "PHOTO_REDESIGN_INVALID_RESULT") throw new PhotoRedesignError("PHOTO_REDESIGN_INVALID_RESULT", "Le résultat du fournisseur est invalide ou incomplet.");
      if (input.signal?.aborted && input.signal.reason?.name !== "TimeoutError") throw new PhotoRedesignError("PHOTO_REDESIGN_CANCELLED", "Génération annulée à votre demande.");
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) throw new PhotoRedesignError("PHOTO_REDESIGN_PROVIDER_TIMEOUT", "Le fournisseur de redesign a dépassé le délai autorisé.");
      throw new PhotoRedesignError("PHOTO_REDESIGN_PROVIDER_FAILED", "Cette IA a échoué. Aucun autre modèle n’a été appelé. Réessayez ou choisissez une autre IA.");
    }
  }
}
