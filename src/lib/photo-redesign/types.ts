// Abstraction du redesign visuel d'une PHOTO réelle (étape "Photo → Imagine"), indépendante du
// provider de rendu 3D (image-render-provider.ts, qui transforme une CAPTURE de scène 3D déjà
// architecturée, jamais une photo) et du provider Imagine 3D (design-suggestion-provider.ts, qui
// ne produit que des identifiants structurés, jamais une image) — le reste de l'application ne
// dépend jamais directement d'un fournisseur particulier, uniquement de cette interface (voir
// photo-redesign-provider.ts pour la résolution réelle).

import type { PhotoZone, PhotoZoneAction } from "./photo-zone.ts";

// Une référence produit RÉELLE fournie par l'utilisateur (étape "Produit → Pièce") — canapé,
// fauteuil, table, luminaire, tapis, décoration ou revêtement/sol. `image` est LA référence visuelle
// prioritaire (voir buildPhotoRedesignInstruction) : jamais redessinée, jamais réinventée.
// brandId/productId/variantId/sku (FACULTATIFS) préparent le futur rattachement d'une génération au
// vrai catalogue d'un vendeur (même principe que AssetDefinition, 3d/types.ts) — AUCUNE marketplace
// n'existe encore, ces champs restent vides tant qu'aucune UI catalogue ne les alimente.
// `name`/`category`/`source` (étape "CONSOLIDATION PRODUIT", points 11-13) : renseignés UNIQUEMENT
// quand le produit vient réellement d'un catalogue (résolu côté serveur, voir
// photo-product-resolver.ts) — jamais devinés pour une image simplement importée par l'utilisateur.
// Ils servent à nommer chaque produit dans l'instruction ("Produit 2 — Canapé cuir 3 places") et à
// en déduire un emplacement naturel (voir naturalPlacementFor).
// `zone` (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES ») : zone de destination PROPRE à cette référence,
// indépendante de celle des autres et de la zone globale. Absente = placement automatique pour CET
// objet — jamais une zone héritée d'un autre objet.
// `dimensions` / `views` (parcours « remplacer un meuble ») : les DEUX catalogues enregistrent déjà
// l'encombrement réel d'un produit et ses vues supplémentaires — ils ne quittaient simplement jamais
// le serveur. Sans l'encombrement, l'échelle du meuble inséré est laissée à la devinette du modèle ;
// sans une seconde vue, il doit inventer les faces que la miniature ne montre pas. Ils restent
// FACULTATIFS : un produit qui ne les déclare pas n'en fabrique aucun (voir photo-product-resolver).
export interface PhotoProductDimensions { width?: number; depth?: number; height?: number; unit: "cm" | "m" }
export interface PhotoGlbReference { modelUrl: string; rgb: string; silhouette: string; dimensions: { width: number; depth: number; height: number }; camera: { azimuth: number; elevation: number; fov: number }; renderMs: number }
export interface PhotoProductReference { modelUrl?: string; glb?: PhotoGlbReference; image: string; name?: string; category?: string; source?: "common" | "user" | "upload"; zone?: PhotoZone; dimensions?: PhotoProductDimensions; views?: string[]; brandId?: string; productId?: string; variantId?: string; sku?: string; }

/** Nombre de vues supplémentaires réellement envoyées par produit. Chaque vue est une image de plus
 *  dans l'appel : au-delà d'une, le coût et la latence montent sans que la fidélité suive. */
export const MAX_PRODUCT_VIEWS = 1;

/** `photo` : la photo ACTIVE de la pièce (l'originale, ou une version déjà générée pour une édition
 *  progressive — voir photo-redesign-history.ts), jamais une capture 3D. `prompt` : la description
 *  libre de l'utilisateur ("Que souhaitez-vous imaginer ?") — obligatoire SAUF si `product` est
 *  fourni (étape "Produit → Pièce" : "consigne facultative", le produit + une zone éventuelle
 *  suffisent à exprimer l'intention). `zone`/`zoneAction` (étape "édition ciblée par zone") :
 *  FACULTATIFS — une sélection rectangulaire de l'utilisateur (voir photo-zone.ts) et l'action
 *  demandée dessus (Changer/Ajouter/Supprimer), ou la ZONE DE DESTINATION du produit si `product`
 *  est fourni. Aucun masque pixel réel n'est appliqué (voir buildPhotoRedesignInstruction) :
 *  uniquement une description textuelle de la zone envoyée au fournisseur — une approximation
 *  documentée, jamais une précision garantie. `product` (FACULTATIF, étape "Produit → Pièce") :
 *  une SECONDE image de référence envoyée au fournisseur en plus de `photo` (audit confirmé : l'API
 *  chat completions utilisée ici accepte plusieurs blocs image_url dans un même message — voir
 *  photo-redesign-provider.ts). */
export interface PhotoRedesignInput {
  edits?: import("./photo-edits.ts").PhotoEdit[];
  designBrief?: import("./photo-design-brief.ts").PhotoDesignBrief;
  signal?: AbortSignal; timeoutMs?: number; photo: string; prompt: string; zone?: PhotoZone; zoneAction?: PhotoZoneAction; product?: PhotoProductReference; products?: PhotoProductReference[]; }

/** Liste EFFECTIVE des produits d'une génération (étape "CONSOLIDATION PRODUIT", point 11 :
 *  multi-sélection) : `product` (une image importée à la main, parcours historique "Produit →
 *  Pièce") puis `products` (les produits du catalogue résolus côté serveur), dans cet ordre —
 *  l'ordre porte la sémantique "image 2, image 3, ..." de l'instruction et de l'appel fournisseur,
 *  qui doivent toujours concorder. Fonction pure, une seule autorité pour cette liste : ni le
 *  fournisseur, ni le service, ni l'instruction ne la recalculent séparément. */
export function photoProductList(input: Pick<PhotoRedesignInput, "product" | "products">): PhotoProductReference[] {
  return [...(input.product ? [input.product] : []), ...(input.products ?? [])];
}

/** UNE SEULE AUTORITÉ POUR L'ORDRE DES IMAGES ENVOYÉES, et donc pour leur NUMÉROTATION dans
 *  l'instruction. L'instruction écrit « Image 2, Image 3… » et le fournisseur reçoit des blocs
 *  image dans un ordre : si les deux étaient calculés séparément, ils divergeraient au premier
 *  ajout (c'est exactement ce qui est arrivé avec le masque et les vues produit). Le texte et les
 *  blocs dérivent donc tous deux de cette liste. Fonction pure.
 *
 *  Ordre : la pièce, puis son masque s'il existe, puis chaque produit suivi de ses vues. */
export interface PhotoImageSlot { image: string; role: "room" | "mask" | "product" | "view" | "silhouette"; product?: PhotoProductReference }

/** Nombre de références à préparer, avant le chargement des images. Un produit 3D
 * placé dans sa propre zone utilise aussi le guide, même sans zone globale. */
export function photoReferenceImageCount(input: {
  zone: boolean; zoneAction: PhotoZoneAction;
  references: Array<{ origin: string; hasModel?: boolean; referenceImages?: number; zone?: PhotoZone | null }>;
}): number {
  const erasing = input.zoneAction === "change" || input.zoneAction === "remove";
  const guide = (input.zone || input.references.some(reference => reference.zone)) ? erasing : input.references.some(reference => reference.hasModel);
  return 1 + Number(guide) + input.references.reduce((sum, reference) => sum + (reference.hasModel ? 2 : reference.origin === "upload" ? 1 : reference.referenceImages ?? 2), 0);
}

export function photoImageSlots(input: { photo: string; mask?: string | null; products: PhotoProductReference[] }): PhotoImageSlot[] {
  const slots: PhotoImageSlot[] = [{ image: input.photo, role: "room" }];
  if (input.mask) slots.push({ image: input.mask, role: "mask" });
  for (const product of input.products) {
    slots.push({ image: product.glb?.rgb ?? product.image, role: "product", product });
    if (product.glb) { slots.push({ image: product.glb.silhouette, role: "silhouette", product }); continue; }
    for (const view of (product.views ?? []).slice(0, MAX_PRODUCT_VIEWS)) slots.push({ image: view, role: "view", product });
  }
  return slots;
}

// costUsd (facultatif) : coût réel renvoyé par le fournisseur pour CET appel — jamais un tarif
// catalogue estimé, même principe que ImageRenderResult (image-render/types.ts).
/** LE CADRAGE EST REVENU AUTRE. Un modèle d'image rend dans son échelle de formats, pas dans celui
 *  de la photo : mesuré sur un appel réel, une photo 2046 × 1149 (1,78) est revenue en 1792 × 576
 *  (3,11) — le plafond et le sol de la pièce avaient disparu. Contrairement à un rendu Studio, ce
 *  recadrage-là n'est PAS réparable : ce qui a été coupé n'existe plus dans l'image. On le DIT,
 *  plutôt que de rendre discrètement une pièce amputée. */
export interface PhotoFramingChange { source: string; result: string }
export interface PhotoRedesignResult { framingChanged?: PhotoFramingChange; resolution?: string; referenceImageCount?: number; productIntegration?: import("./product-glb-integration.ts").ProductIntegrationProof[]; validationFailure?: string; timings?: Record<string, number>; image: string; providerName?: string; model?: string; costUsd?: number; }

export interface PhotoRedesignProvider { redesign(input: PhotoRedesignInput): Promise<PhotoRedesignResult>; readonly providerName?: string; readonly model?: string; }

export type PhotoRedesignErrorCode = "PHOTO_REDESIGN_CANCELLED" | "PHOTO_REDESIGN_INVALID_INPUT" | "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED" | "PHOTO_REDESIGN_PROVIDER_FAILED" | "PHOTO_REDESIGN_PROVIDER_TIMEOUT" | "PHOTO_REDESIGN_INVALID_RESULT";

export class PhotoRedesignError extends Error { readonly code: PhotoRedesignErrorCode; constructor(code: PhotoRedesignErrorCode, message: string) { super(message); this.name = "PhotoRedesignError"; this.code = code; } }
