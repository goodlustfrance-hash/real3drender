// Sélection MULTIPLE de produits du catalogue pour une génération Photo Studio (étape
// "CONSOLIDATION PRODUIT", points 10-14) — logique pure, aucun accès disque ni React : partagée par
// le client (panneau de sélection), le handler HTTP (coercition du corps) et le service (validation
// stricte). Un "choix" est une RÉFÉRENCE (source + identifiant), jamais une image : c'est le
// serveur qui résout l'image RÉELLE du produit (voir photo-product-resolver.ts) — un client ne peut
// donc pas faire passer une image arbitraire pour un produit du catalogue, et l'image envoyée au
// fournisseur est toujours celle réellement stockée pour ce produit.

/** Origine d'un produit sélectionné : `common` = collection Real3DRender (assets 3D livrés avec le
 *  produit, voir asset-catalog.ts) ; `user` = "Mes produits" (CatalogProduct du vendeur connecté,
 *  voir catalog-product-store.ts). Aucune autre origine n'est acceptée. */
import { MAX_PHOTO_REFERENCES } from "./photo-references.ts";

export type PhotoProductSource = "common" | "user";

export interface PhotoProductSelection { source: PhotoProductSource; id: string }

/** Plafond de produits catalogue. Depuis le ticket « PHOTO STUDIO MULTI-RÉFÉRENCES », c'est le
 *  MÊME plafond que celui des références en général (imports compris) : chaque entrée, quelle que
 *  soit son origine, ajoute une IMAGE réellement envoyée au fournisseur, et c'est ce total qui doit
 *  être borné. Le total effectif est revérifié côté service (isValidPhotoRedesignInput) — refusé
 *  explicitement, jamais tronqué en silence. */
export const MAX_PHOTO_PRODUCTS = MAX_PHOTO_REFERENCES;

const SOURCES = new Set<string>(["common", "user"]);

/** Coercition de forme (jamais de validation métier ici, voir photo-redesign-handler.ts) : toute
 *  entrée qui n'a MÊME PAS la forme d'une sélection est ignorée, jamais transmise plus loin.
 *  Déduplique sur (source, id) : sélectionner deux fois le même canapé n'envoie qu'une image. */
export function parsePhotoProductSelections(raw: unknown): PhotoProductSelection[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const selections: PhotoProductSelection[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.id !== "string" || candidate.id.length === 0) continue;
    if (typeof candidate.source !== "string" || !SOURCES.has(candidate.source)) continue;
    const key = `${candidate.source}:${candidate.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    selections.push({ source: candidate.source as PhotoProductSource, id: candidate.id });
  }
  return selections.slice(0, MAX_PHOTO_PRODUCTS);
}

/** Emplacement NATUREL d'un produit dans une pièce, déduit de sa catégorie réelle (étape
 *  "CONSOLIDATION PRODUIT", point 14 : "canapé → salon, table → espace repas, suspension → zone
 *  repas, mobilier extérieur → terrasse"). Sert uniquement à enrichir l'instruction texte quand
 *  AUCUNE zone n'a été tracée — une zone explicite prime toujours sur cette heuristique. `null`
 *  pour une catégorie dont l'emplacement n'a rien d'évident : jamais une consigne inventée qui
 *  contraindrait le fournisseur sans raison. */
export function naturalPlacementFor(category: string | undefined, name?: string): string | null {
  if (!category && !name) return null;
  // Le NOM est examiné en même temps que la catégorie : "Table basse pierre" est classé dans
  // "Tables", mais sa place n'est pas l'espace repas — sans le nom, l'heuristique enverrait toutes
  // les tables au même endroit.
  const normalized = `${name ?? ""} ${category ?? ""}`.toLowerCase();
  if (/canap|fauteuil|sofa|assise|banquette/.test(normalized)) return "dans l'espace salon";
  if (/table basse/.test(normalized)) return "devant l'assise principale du salon";
  if (/table|chaise/.test(normalized)) return "dans l'espace repas";
  if (/lumin|suspension|lampe|lustre/.test(normalized)) return "au-dessus de la table ou dans l'axe de l'espace principal";
  if (/tapis/.test(normalized)) return "au sol, sous le mobilier de l'espace principal";
  if (/lit|couchage/.test(normalized)) return "dans l'espace nuit";
  if (/rangement|bureau|cuisine/.test(normalized)) return "contre un mur libre";
  if (/plante|décoration|decoration/.test(normalized)) return "en appoint, sans masquer le mobilier principal";
  if (/extérieur|exterieur|jardin|terrasse/.test(normalized)) return "sur la terrasse ou l'espace extérieur visible";
  return null;
}
