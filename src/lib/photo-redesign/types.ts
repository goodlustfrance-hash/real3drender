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
export interface PhotoProductReference { image: string; name?: string; category?: string; source?: "common" | "user" | "upload"; zone?: PhotoZone; brandId?: string; productId?: string; variantId?: string; sku?: string; }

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
export interface PhotoRedesignInput { photo: string; prompt: string; zone?: PhotoZone; zoneAction?: PhotoZoneAction; product?: PhotoProductReference; products?: PhotoProductReference[]; }

/** Liste EFFECTIVE des produits d'une génération (étape "CONSOLIDATION PRODUIT", point 11 :
 *  multi-sélection) : `product` (une image importée à la main, parcours historique "Produit →
 *  Pièce") puis `products` (les produits du catalogue résolus côté serveur), dans cet ordre —
 *  l'ordre porte la sémantique "image 2, image 3, ..." de l'instruction et de l'appel fournisseur,
 *  qui doivent toujours concorder. Fonction pure, une seule autorité pour cette liste : ni le
 *  fournisseur, ni le service, ni l'instruction ne la recalculent séparément. */
export function photoProductList(input: Pick<PhotoRedesignInput, "product" | "products">): PhotoProductReference[] {
  return [...(input.product ? [input.product] : []), ...(input.products ?? [])];
}

// costUsd (facultatif) : coût réel renvoyé par le fournisseur pour CET appel — jamais un tarif
// catalogue estimé, même principe que ImageRenderResult (image-render/types.ts).
export interface PhotoRedesignResult { image: string; providerName?: string; model?: string; costUsd?: number; }

export interface PhotoRedesignProvider { redesign(input: PhotoRedesignInput): Promise<PhotoRedesignResult>; readonly providerName?: string; readonly model?: string; }

export type PhotoRedesignErrorCode = "PHOTO_REDESIGN_INVALID_INPUT" | "PHOTO_REDESIGN_PROVIDER_NOT_CONFIGURED" | "PHOTO_REDESIGN_PROVIDER_FAILED" | "PHOTO_REDESIGN_PROVIDER_TIMEOUT" | "PHOTO_REDESIGN_INVALID_RESULT";
