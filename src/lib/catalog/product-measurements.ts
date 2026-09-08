// DIMENSIONS DÉTAILLÉES d'un produit (ticket « CATALOGUE COMMUN PRODUITS »).
//
// Le besoin, mot pour mot : « Je veux des champs clairs, pas seulement 3 cases vagues » — Longueur,
// Largeur, Profondeur d'assise, Hauteur d'assise, Hauteur totale. Et « garder une structure
// extensible pour d'autres catégories ».
//
// D'où ce choix : les mesures sont stockées dans un dictionnaire `{ champ: valeur }`, et c'est
// CETTE liste qui décrit les champs proposés, leur libellé et leur ordre d'affichage. Ajouter une
// mesure pour une autre famille de produits (diamètre d'une table ronde, épaisseur d'un tapis) se
// fait ici, en une ligne, sans migration de données ni changement de type.
//
// Ces mesures sont COMMERCIALES, en centimètres, et n'ont rien à voir avec `defaultDimensions`
// (mètres), qui dimensionne le modèle 3D dans la scène — confondre les deux ferait entrer un canapé
// de 340 mètres dans un salon. Elles cohabitent volontairement : l'une se lit sur une fiche
// produit, l'autre sert au moteur.
//
// Module PUR : aucune E/S, aucune dépendance next — partagé par le formulaire d'administration, la
// fiche produit et les tests.

export interface MeasurementField {
  id: string;
  label: string;
  /** Familles de produits où ce champ est proposé EN PREMIER. Les autres restent accessibles :
   *  aucune mesure n'est interdite, seul l'ordre de saisie s'adapte. */
  families: ReadonlyArray<"assise" | "table" | "rangement" | "couchage" | "tapis" | "luminaire">;
  hint?: string;
}

/** Unité unique et affichée partout : le centimètre. Un produit commercial ne se décrit pas en
 *  mètres, et proposer un choix d'unité par champ produirait des fiches incomparables entre elles. */
export const MEASUREMENT_UNIT = "cm";
export const MAX_MEASUREMENT_CM = 2000;

export const PRODUCT_MEASUREMENT_FIELDS: readonly MeasurementField[] = [
  { id: "length", label: "Longueur", families: ["assise", "table", "rangement", "couchage", "tapis"] },
  { id: "width", label: "Largeur", families: ["assise", "table", "rangement", "couchage", "tapis"] },
  { id: "depth", label: "Profondeur totale", families: ["assise", "table", "rangement"] },
  { id: "seatDepth", label: "Profondeur d'assise", families: ["assise"], hint: "Du dossier au bord du coussin" },
  { id: "seatHeight", label: "Hauteur d'assise", families: ["assise"], hint: "Du sol au dessus du coussin" },
  { id: "totalHeight", label: "Hauteur totale", families: ["assise", "table", "rangement", "couchage", "luminaire"] },
  { id: "armHeight", label: "Hauteur d'accoudoir", families: ["assise"] },
  { id: "diameter", label: "Diamètre", families: ["table", "tapis", "luminaire"] },
  { id: "thickness", label: "Épaisseur", families: ["tapis"] },
] as const;

export const MEASUREMENT_FIELD_IDS: readonly string[] = PRODUCT_MEASUREMENT_FIELDS.map((field) => field.id);

/** Champs proposés pour une famille, les plus pertinents d'abord — les autres restent affichés
 *  ensuite, jamais masqués : un produit atypique doit pouvoir porter n'importe quelle mesure. */
export function measurementFieldsFor(family: MeasurementField["families"][number]): MeasurementField[] {
  const primary = PRODUCT_MEASUREMENT_FIELDS.filter((field) => field.families.includes(family));
  const rest = PRODUCT_MEASUREMENT_FIELDS.filter((field) => !field.families.includes(family));
  return [...primary, ...rest];
}

/** Famille déduite de la catégorie du produit. Inconnue = « assise » : c'est la famille la plus
 *  demandée (canapés, fauteuils, chaises) et celle dont le ticket donne l'exemple. */
export function measurementFamilyFor(categoryId: string): MeasurementField["families"][number] {
  const key = categoryId.toLowerCase();
  if (/table|bureau|console/.test(key)) return "table";
  if (/rangement|armoire|biblioth|commode|meuble/.test(key)) return "rangement";
  if (/lit|couchage|matelas/.test(key)) return "couchage";
  if (/tapis/.test(key)) return "tapis";
  if (/luminaire|lampe|suspension/.test(key)) return "luminaire";
  return "assise";
}

/** Normalise ce qui vient d'un formulaire OU du disque — même exigence pour les deux. Un champ
 *  inconnu, vide, négatif ou démesuré est ÉCARTÉ plutôt que conservé : une fiche produit ne doit
 *  jamais afficher « Longueur 0 cm » ni une valeur qu'aucun humain n'a saisie. */
export function sanitizeMeasurements(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const measurements: Record<string, number> = {};
  for (const field of PRODUCT_MEASUREMENT_FIELDS) {
    const value = source[field.id];
    const numeric = typeof value === "number" ? value : typeof value === "string" && value.trim().length > 0 ? Number(value.replace(",", ".")) : NaN;
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > MAX_MEASUREMENT_CM) continue;
    measurements[field.id] = Math.round(numeric * 10) / 10;
  }
  return measurements;
}

export interface MeasurementLine { id: string; label: string; value: string }

/** Les mesures RENSEIGNÉES, dans l'ordre d'affichage, prêtes à être lues : « Longueur · 340 cm ».
 *  Un champ vide n'apparaît pas — une fiche ne montre que ce qui a réellement été mesuré. */
export function measurementLines(measurements: Record<string, number> | undefined): MeasurementLine[] {
  if (!measurements) return [];
  return PRODUCT_MEASUREMENT_FIELDS
    .filter((field) => typeof measurements[field.id] === "number")
    .map((field) => ({ id: field.id, label: field.label, value: `${measurements[field.id]} ${MEASUREMENT_UNIT}` }));
}
