import type { ExteriorKind } from "./types";

// Routage d'un asset vers SON panneau du Studio (ticket « ASSETS IMPORTÉS → STUDIO »).
//
// Le problème réel : un asset importé arrivait TOUJOURS dans le panneau Mobilier, quelle que soit
// sa nature. Un palmier, une piscine ou une pergola s'y retrouvaient au milieu des canapés, et
// aucun d'eux n'était proposé là où l'utilisateur les cherche.
//
// Ce module ne fait qu'une chose : dire à quel panneau appartient un asset, et — quand c'est un
// objet d'extérieur — quelle nature d'ExteriorObject le représente (voir exterior-catalog.ts, les
// natures RÉELLEMENT rendues). Fonction pure, testable, unique autorité : les panneaux la
// consultent, aucun ne redéfinit sa propre règle.

export type StudioPanel = "mobilier" | "vegetation" | "exterieur" | "eclairage" | "facade";

export const STUDIO_PANEL_LABELS: Record<StudioPanel, string> = {
  mobilier: "Mobilier",
  vegetation: "Végétation",
  exterieur: "Extérieur",
  eclairage: "Éclairage",
  facade: "Façade",
};

export interface AssetRoute {
  panel: StudioPanel;
  /** Nature d'ExteriorObject à créer, pour tout panneau autre que « mobilier » — c'est elle qui
   *  décide du volume de repli et des bornes de dimensions réelles (exterior-catalog.ts). */
  exteriorKind?: ExteriorKind;
}

/** Règles ordonnées : la PREMIÈRE qui correspond gagne. L'ordre compte — « mur végétal » doit être
 *  reconnu avant « végétal », et « spa » avant « mobilier extérieur ». Chaque motif est cherché
 *  dans le nom ET la catégorie de l'asset : un modèle nommé « Piscine 8x4 » rangé dans une
 *  catégorie libre du catalogue commun doit atterrir au bon endroit, sans qu'un administrateur ait
 *  à choisir la bonne catégorie technique. */
const RULES: ReadonlyArray<{ pattern: RegExp; route: AssetRoute }> = [
  { pattern: /mur[\s-]*v[ée]g[ée]tal|green[\s-]*wall|v[ée]g[ée]talis/, route: { panel: "facade", exteriorKind: "green-wall" } },
  { pattern: /piscine|bassin|pool|spa|jacuzzi/, route: { panel: "exterieur", exteriorKind: "pool" } },
  { pattern: /pergola|tonnelle|pare[\s-]*soleil|carport/, route: { panel: "exterieur", exteriorKind: "pergola" } },
  { pattern: /palmier|palm/, route: { panel: "vegetation", exteriorKind: "palm" } },
  { pattern: /haie|hedge/, route: { panel: "vegetation", exteriorKind: "hedge" } },
  { pattern: /arbuste|buisson|shrub/, route: { panel: "vegetation", exteriorKind: "shrub" } },
  { pattern: /arbre|tree|olivier|ch[êe]ne|bouleau/, route: { panel: "vegetation", exteriorKind: "tree" } },
  { pattern: /massif|fleur/, route: { panel: "vegetation", exteriorKind: "flower-bed" } },
  { pattern: /gazon|herbe|touffe/, route: { panel: "vegetation", exteriorKind: "grass-tuft" } },
  { pattern: /pot |jardini[èe]re|bac /, route: { panel: "vegetation", exteriorKind: "pot" } },
  { pattern: /plante|plant|v[ée]g[ée]t/, route: { panel: "vegetation", exteriorKind: "plant" } },
  { pattern: /luminaire|lampe|suspension|lustre|applique|clairage/, route: { panel: "eclairage" } },
  { pattern: /terrasse|dalle|deck/, route: { panel: "exterieur", exteriorKind: "terrace" } },
  { pattern: /all[ée]e|chemin|path/, route: { panel: "exterieur", exteriorKind: "path" } },
  { pattern: /rocher|rocaille|rock/, route: { panel: "exterieur", exteriorKind: "rock" } },
  { pattern: /terrain|pelouse|parcelle/, route: { panel: "exterieur", exteriorKind: "ground" } },
  { pattern: /garde[\s-]*corps|balustrade|railing/, route: { panel: "exterieur", exteriorKind: "railing" } },
  { pattern: /ext[ée]rieur|jardin|transat|bain de soleil|barbecue|outdoor/, route: { panel: "exterieur", exteriorKind: "outdoor-furniture" } },
];

const normalize = (value: string): string => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Panneau d'un asset. Par défaut « mobilier » : c'est le comportement historique, et le seul
 *  honnête pour un objet dont rien n'indique qu'il appartient dehors — jamais un classement deviné
 *  au hasard. */
export function routeAssetToPanel(asset: { name: string; category?: string }): AssetRoute {
  const haystack = normalize(`${asset.name} ${asset.category ?? ""}`);
  for (const rule of RULES) {
    if (rule.pattern.test(haystack)) return rule.route;
  }
  return { panel: "mobilier" };
}

/** Un asset est-il posable depuis un panneau d'extérieur (Extérieur, Végétation, Façade) ? */
export function isExteriorAsset(asset: { name: string; category?: string }): boolean {
  return routeAssetToPanel(asset).panel !== "mobilier" && routeAssetToPanel(asset).panel !== "eclairage";
}
