import type { PhotoZone } from "./photo-zone.ts";
import { isValidPhotoZone } from "./photo-zone.ts";

// Références multiples du Photo Studio (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES »). Logique PURE,
// partagée par le client (liste de références), le handler HTTP (coercition du corps) et le service
// (validation stricte) — une seule définition de ce qu'est une référence, jamais trois.
//
// Une référence est ce que l'utilisateur ajoute À CÔTÉ de la photo principale de la pièce :
//  - "common" / "user" : un produit d'un catalogue, décrit par son SEUL identifiant. Son image est
//    lue côté serveur (photo-product-resolver.ts) — un client ne peut donc jamais faire passer une
//    image arbitraire pour un produit du catalogue ;
//  - "upload"          : une image de référence importée à la main, qui n'existe que dans la
//    requête. Elle est transmise au fournisseur puis oubliée : elle n'est JAMAIS écrite dans
//    l'historique (voir photo-redesign-handler.ts, aucune image dans les métadonnées persistées).
//
// `zone` est FACULTATIVE et INDÉPENDANTE par référence : chaque objet peut avoir sa propre zone de
// destination, ou aucune — auquel cas son emplacement est laissé au placement automatique (voir
// naturalPlacementFor et buildProductsParagraph).

export type PhotoReferenceOrigin = "common" | "user" | "upload";

export type PhotoReferenceRequest =
  | { origin: "common" | "user"; id: string; zone?: PhotoZone }
  | { origin: "upload"; image: string; name?: string; zone?: PhotoZone };

/** Plafond TOTAL de références (photo principale non comprise). Chaque référence est une image
 *  supplémentaire réellement envoyée au fournisseur : au-delà, la requête devient très lourde et la
 *  fidélité de chaque objet se dégrade nettement. Refusé explicitement plutôt que promis puis raté. */
export const MAX_PHOTO_REFERENCES = 8;

/** Longueur maximale du nom affiché d'une référence importée — un nom de fichier, pas un texte. */
export const MAX_REFERENCE_NAME_LENGTH = 120;

const CATALOG_ORIGINS = new Set<string>(["common", "user"]);

function parseZoneShape(raw: unknown): PhotoZone | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as Record<string, unknown>;
  const { x, y, width, height } = candidate;
  if (![x, y, width, height].every((value) => typeof value === "number" && Number.isFinite(value))) return undefined;
  return { x: x as number, y: y as number, width: width as number, height: height as number };
}

/** Coercition de FORME uniquement (jamais de validation métier ici, voir
 *  isValidPhotoReferenceList) : une entrée qui n'a même pas la forme d'une référence est ignorée
 *  plutôt que transmise plus loin. Déduplique les produits catalogue sur (origin, id) —
 *  sélectionner deux fois le même canapé n'envoie qu'une image — mais jamais les imports : deux
 *  photos de référence différentes peuvent parfaitement se ressembler. Tronque à
 *  MAX_PHOTO_REFERENCES. */
export function parsePhotoReferences(raw: unknown): PhotoReferenceRequest[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const references: PhotoReferenceRequest[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    const origin = candidate.origin;
    const zone = parseZoneShape(candidate.zone);
    if (typeof origin === "string" && CATALOG_ORIGINS.has(origin)) {
      if (typeof candidate.id !== "string" || candidate.id.length === 0) continue;
      const key = `${origin}:${candidate.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      references.push({ origin: origin as "common" | "user", id: candidate.id, ...(zone ? { zone } : {}) });
      continue;
    }
    if (origin === "upload") {
      if (typeof candidate.image !== "string" || candidate.image.length === 0) continue;
      const name = typeof candidate.name === "string" ? candidate.name.trim().slice(0, MAX_REFERENCE_NAME_LENGTH) : "";
      references.push({ origin: "upload", image: candidate.image, ...(name ? { name } : {}), ...(zone ? { zone } : {}) });
    }
  }
  return references.slice(0, MAX_PHOTO_REFERENCES);
}

/** Validation STRICTE, appliquée après coercition : plafond respecté et, quand une zone est
 *  présente, une zone réellement contenue dans l'image. Une zone hors cadre est refusée, jamais
 *  corrigée en silence — même règle que la zone globale (isValidPhotoZone). */
export function isValidPhotoReferenceList(references: PhotoReferenceRequest[]): boolean {
  if (references.length > MAX_PHOTO_REFERENCES) return false;
  return references.every((reference) => reference.zone === undefined || isValidPhotoZone(reference.zone));
}

export const REFERENCE_ORIGIN_LABELS: Record<PhotoReferenceOrigin, string> = {
  common: "Bibliothèque commune",
  user: "Mes objets",
  upload: "Photo importée",
};
