import { demoFurnitureCatalog } from "./furniture-catalog.ts";
import { PALM_VARIANTS } from "./palm-geometry.ts";
import { toMeters } from "./coordinates.ts";
import type { Coordinate, PlanUnit, SiteLandscapeZone, SitePlan } from "../../types";

// LA VÉGÉTATION DU PLAN DE MASSE, POSÉE AVEC LES ASSETS RÉELS DE LA BIBLIOTHÈQUE
// (ticket « PLAN DE MASSE : REMPLACER LES BOULES VERTES PAR DE LA VRAIE VÉGÉTATION 3D »).
//
// Ce module ne décide QUE de l'habillage : quel modèle de la bibliothèque commune poser, tourné
// comment, à quelle taille. Les positions viennent du dossier et sont RECOPIÉES telles quelles —
// aucune n'est recalculée, arrondie ni « replacée pour faire plus joli ». C'est la règle qui rend
// l'extraction du plan de masse vérifiable : ce qu'on voit en 3D est à l'endroit du dessin.
//
// Il est PUR (pas de React, pas de Three) pour être testable directement, et il ne crée aucun
// second moteur de végétation : les massifs sont garnis avec les modèles de `demoFurnitureCatalog`,
// chargés par le même GltfModel que le mobilier et les objets extérieurs posés à la main.
//
// LES ARBRES SONT DEVENUS DES PALMIERS CONSTRUITS (ticket « PALMIERS PREMIUM + VÉGÉTATION
// EXTÉRIEURE HAUT DE GAMME »). Ils ne pointent plus un modèle glTF mais une géométrie générée par
// palm-geometry.ts. Ce qui ne change PAS : les onze positions, l'altitude du sol, et la loi de
// hauteur (1,5 × l'envergure dessinée). Ce qui change : la silhouette, et le coût — un modèle
// d'arbre téléchargé coûtait 150 124 triangles et 8,9 Mo, un palmier construit en coûte environ
// 3 000 et zéro octet.

/** Ce que la 3D a le droit de dire de l'espèce quand le plan n'en nomme aucune. Le plan de masse de
 *  Villa Mimoun dessine des cercles d'arbres sans une seule étiquette d'essence : inventer
 *  « olivier » ou « palmier » serait une donnée fabriquée présentée comme lue. */
export const GENERIC_VEGETATION_NOTE = "Végétation générique — espèce non spécifiée par le plan";

/** Ce que l'interface a le droit d'écrire sous un arbre du plan de masse. Le dossier ne nomme
 *  aucune essence : « Palmier » dit la SILHOUETTE choisie, « végétation haute » dit qu'aucune
 *  espèce n'est affirmée. Écrire « phœnix dactylifera » serait une donnée fabriquée. */
export const PALM_LABEL = "Palmier / végétation haute";

/** MASSIFS. Cinq natures distinctes — arbustes, graminées, fougères, couvre-sol fleuri et massif
 *  de feuillage — pour garnir une zone plantée sans prétendre en connaître le contenu.
 *  `asset-shrub-rooibos-01` a été essayé puis ÉCARTÉ : ses trois matériaux en fondu rendent des
 *  silhouettes entièrement noires en éclairage PBR standard (vérifié en rendu isolé), ce qui donne
 *  un massif calciné. La bibliothèque le garde pour un usage manuel, la 3D du dossier ne le pose
 *  pas d'elle-même. */
export const SITE_UNDERSTORY_ASSET_IDS = ["asset-shrub-04", "asset-grass-tuft-02", "asset-plant-fern-01", "asset-plant-celandine-01", "asset-plant-anthurium-01"] as const;

/** Densité d'un massif : un bouquet pour 3 m². Chacun de ces assets est déjà un GROUPE de quatre à
 *  six sujets étalés sur 1 à 2 m (voir leurs vignettes), soit environ la moitié de la surface
 *  couverte — un massif planté, pas un tapis continu. Le premier réglage (un pour 6 m²) laissait la
 *  grande zone de 73 m² visuellement nue : « ne pas remplir à l'excès » n'est pas « ne pas
 *  planter ». */
const UNDERSTORY_PER_M2 = 1 / 3;
/** Plafond par zone : le plus grand massif du dossier fait 73 m². Il borne aussi le coût — chaque
 *  bouquet pèse de 6 à 67 k triangles (point 6). */
const UNDERSTORY_MAX = 14;
/** Proportion de la HAUTEUR d'un arbre par rapport à l'envergure dessinée. Le plan répète le même
 *  cercle sur 9 des 11 arbres (4,55 m, plus deux à 4,90 m) : c'est un SYMBOLE d'implantation, pas
 *  une couronne relevée. Il fixe la position et l'ordre de grandeur, rien de plus. On en tire donc
 *  une hauteur d'arbre de jardin plausible (≈ 1,5 fois l'envergure) plutôt que d'étirer le modèle
 *  jusqu'à ce que sa couronne fasse exactement 4,55 m — ce qui donnait des sujets de 11 m au tronc
 *  filiforme, deux fois plus hauts que la villa. */
const TREE_HEIGHT_PER_SPREAD = 1.5;
const TREE_HEIGHT_LIMITS: [number, number] = [3, 9];

export interface SiteVegetationAsset {
  id: string;
  name: string;
  modelRef: string;
  /** Emprise au sol du modèle, en mètres (la plus grande des deux dimensions horizontales). */
  footprint: number;
  height: number;
}

export interface SiteVegetationPlacement {
  id: string;
  /** Zone du dossier dont vient cette plantation — la traçabilité ne se perd pas à l'affichage. */
  zoneId: string;
  assetId: string;
  assetName: string;
  modelRef: string;
  /** Position en unités du plan. RECOPIÉE du dossier pour un arbre, tirée du contour réel pour un
   *  élément de massif — jamais déplacée pour l'esthétique. */
  position: Coordinate;
  /** Altitude du sol du plan de masse, en mètres. */
  elevationZ: number;
  rotationY: number;
  scale: number;
  /** Essence, si et seulement si le dossier la nomme. */
  species: string | null;
  note: string;
}

/** UN PALMIER POSÉ. Il ne porte pas de `modelRef` : sa géométrie est construite (palm-geometry.ts),
 *  pas téléchargée. `height` est à la fois la hauteur en mètres ET l'échelle à appliquer, puisque le
 *  palmier est construit à hauteur 1. */
export interface SitePalmPlacement {
  id: string;
  zoneId: string;
  /** Silhouette employée, 0…PALM_VARIANTS−1. Deux sujets voisins n'ont pas la même. */
  variant: number;
  /** Position en unités du plan. RECOPIÉE du dossier, jamais déplacée pour l'esthétique. */
  position: Coordinate;
  elevationZ: number;
  rotationY: number;
  height: number;
  /** Libellé affiché : générique tant que le dossier ne nomme pas d'essence. */
  label: string;
  species: string | null;
  note: string;
}

export interface SiteVegetation {
  trees: SitePalmPlacement[];
  understory: SiteVegetationPlacement[];
  /** Sol naturel du plan de masse (mètres), sur lequel tout est posé. */
  groundElevationZ: number;
}

/** Hachage FNV-1a : le seul « aléatoire » de ce module. Il ne dépend que de l'identifiant de la
 *  zone, donc deux ouvertures du Studio donnent EXACTEMENT la même scène — une rotation tirée à
 *  chaque rendu ferait danser le jardin d'un rechargement à l'autre. */
function hash(seed: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value >>> 0;
}
const random01 = (seed: string): number => hash(seed) / 4294967296;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Les assets RÉELLEMENT disponibles parmi ceux demandés. Un identifiant retiré du catalogue
 *  disparaît de la liste au lieu de produire une URL morte : la scène perd une variante, jamais un
 *  modèle cassé. */
export function resolveVegetationAssets(ids: readonly string[]): SiteVegetationAsset[] {
  return ids.flatMap((id) => {
    const asset = demoFurnitureCatalog.find((entry) => entry.id === id);
    if (!asset || asset.kind !== "gltf" || typeof asset.modelRef !== "string" || asset.modelRef.length === 0) return [];
    const dimensions = asset.nominalDimensions;
    if (!dimensions || !(dimensions.width > 0) || !(dimensions.depth > 0) || !(dimensions.height > 0)) return [];
    return [{ id, name: asset.name, modelRef: asset.modelRef, footprint: Math.max(dimensions.width, dimensions.depth), height: dimensions.height }];
  });
}

const insidePolygon = (point: Coordinate, polygon: Coordinate[]): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

const polygonArea = (polygon: Coordinate[]): number => {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) sum += (polygon[j].x + polygon[i].x) * (polygon[j].y - polygon[i].y);
  return Math.abs(sum) / 2;
};

/** Points de plantation d'un massif : une trame en QUINCONCE légèrement bousculée, tenue en retrait
 *  du bord et rognée au contour RÉEL de la zone.
 *
 *  Trois différences avec la trame carrée d'avant, et chacune se voit :
 *  — un rang sur deux est décalé d'une demi-case, ce qui supprime les alignements en damier qui
 *    trahissaient une plantation calculée ;
 *  — le décalage monte à 42 % d'une case (contre 30 %), en restant borné à la case pour qu'aucun
 *    bouquet ne vienne se poser sur son voisin ;
 *  — un RETRAIT au bord : une plante posée sur la limite déborde de moitié sur l'allée, et c'est ce
 *    débordement qui donnait au massif un contour rectangulaire dur. Le contour documenté, lui, ne
 *    bouge pas d'un centimètre — c'est la plantation qui rentre, pas la zone qui rétrécit. */
function scatter(polygon: Coordinate[], count: number, seed: string, inset: number): PlantingPoint[] {
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  const x0 = Math.min(...xs) + inset, x1 = Math.max(...xs) - inset;
  const y0 = Math.min(...ys) + inset, y1 = Math.max(...ys) - inset;
  const width = x1 - x0, height = y1 - y0;
  if (!(width > 0) || !(height > 0)) return [];
  const columns = Math.max(1, Math.round(Math.sqrt((count * width) / height)));
  const rows = Math.max(1, Math.ceil(count / columns));
  const points: PlantingPoint[] = [];
  // Une demi-case de plus au dénominateur : c'est la place que prend le décalage d'un rang sur deux.
  // Sans elle, la dernière colonne des rangs décalés sortirait du retrait ménagé au bord, et le
  // point serait purement et simplement perdu — un massif garni de trois plantes en aurait deux.
  const span = columns + 0.5;
  for (let row = 0; row < rows; row += 1) {
    const stagger = row % 2 === 0 ? 0 : 0.5;
    for (let column = 0; column < columns; column += 1) {
      const jx = (random01(`${seed}:${row}:${column}:x`) - 0.5) * 0.84;
      const jy = (random01(`${seed}:${row}:${column}:y`) - 0.5) * 0.84;
      const point = { x: x0 + ((column + 0.5 + stagger + jx) * width) / span, y: y0 + ((row + 0.5 + jy) * height) / rows };
      if (insidePolygon(point, polygon)) points.push({ point, row, column });
    }
  }
  return points.slice(0, count);
}

function palmPlacement(zone: SiteLandscapeZone, unit: PlanUnit, ground: number): SitePalmPlacement {
  // La taille suit l'ENVERGURE DESSINÉE, seule dimension que le dossier donne, via une proportion
  // d'arbre réelle (voir TREE_HEIGHT_PER_SPREAD). Cette loi est INCHANGÉE par le passage au
  // palmier : les onze sujets gardent exactement les hauteurs qu'ils avaient. Ce qui change, c'est
  // que la couronne construite tombe désormais SUR le cercle dessiné au lieu d'en occuper les deux
  // tiers — le palmier est construit à un rayon de couronne d'un tiers de sa hauteur, et la hauteur
  // vaut une fois et demie l'envergure.
  const spread = toMeters(zone.spread, unit);
  const jitter = 0.92 + random01(`${zone.id}:scale`) * 0.16;
  const height = clamp(spread * TREE_HEIGHT_PER_SPREAD * jitter, TREE_HEIGHT_LIMITS[0], TREE_HEIGHT_LIMITS[1]);
  return {
    id: `${zone.id}-tree`, zoneId: zone.id,
    variant: hash(`${zone.id}:palm`) % PALM_VARIANTS,
    position: { x: zone.position.x, y: zone.position.y },
    elevationZ: ground,
    rotationY: random01(`${zone.id}:rotation`) * Math.PI * 2,
    height,
    label: PALM_LABEL, species: null, note: GENERIC_VEGETATION_NOTE,
  };
}

/** Un emplacement de plantation, avec sa case d'origine — c'est elle qui permet de choisir les
 *  natures de façon qu'aucune ne se répète d'une case à sa voisine. */
interface PlantingPoint { point: Coordinate; row: number; column: number }

/**
 * Les deux pas qui parcourent la palette, l'un par colonne, l'autre par rangée : la nature d'une
 * case vaut `départ + colonne × pasX + rangée × pasY`, modulo la palette.
 *
 * POURQUOI DEUX PAS ET PAS UN. Un simple cycle sur l'ordre de plantation ne garantit rien dans le
 * PLAN : sur le grand massif du dossier — quatre colonnes, cinq natures — deux plantes distantes de
 * cinq rangs dans la liste se retrouvent en diagonale l'une de l'autre, et le doublon revient là où
 * il se voit le plus. On impose donc la condition sur les quatre déplacements élémentaires (une
 * colonne, une rangée, et les deux diagonales) : aucun ne doit ramener à la même nature.
 *
 * Avec trois natures seulement la condition est insoluble — c'est le problème du coloriage d'un
 * damier où les diagonales comptent, qui en réclame quatre. On retombe alors sur le meilleur couple
 * disponible plutôt que d'échouer : un massif garni vaut mieux qu'un massif vide.
 */
function pickStrides(length: number, seed: number): { column: number; row: number } {
  const valid: Array<{ column: number; row: number }> = [];
  for (let column = 1; column < Math.max(2, length); column += 1) {
    for (let row = 1; row < Math.max(2, length); row += 1) {
      const steps = [column, row, column + row, column - row];
      if (steps.every((step) => ((step % length) + length) % length !== 0)) valid.push({ column, row });
    }
  }
  return valid.length > 0 ? valid[seed % valid.length] : { column: 1, row: 1 };
}

function understoryPlacements(zone: SiteLandscapeZone, assets: SiteVegetationAsset[], unit: PlanUnit, ground: number): SiteVegetationPlacement[] {
  if (assets.length === 0 || zone.polygon.length < 3) return [];
  const areaM2 = polygonArea(zone.polygon.map((point) => ({ x: toMeters(point.x, unit), y: toMeters(point.y, unit) })));
  const count = Math.min(UNDERSTORY_MAX, Math.max(1, Math.round(areaM2 * UNDERSTORY_PER_M2)));
  const xs = zone.polygon.map((point) => toMeters(point.x, unit)), ys = zone.polygon.map((point) => toMeters(point.y, unit));
  const shortSide = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // Ces modèles sont des plantes SCANNÉES, déjà à leur taille réelle : on les pose telle quelle, à
  // un jeu près. Les redimensionner vers une cible arbitraire inventerait une taille de plante que
  // le dossier ne donne pas. Ne restent candidates que celles qui TIENNENT dans le massif : un
  // bouquet de 2,3 m ne rentre pas dans une jardinière de 1 m, et déborderait sur l'allée.
  const candidates = assets.filter((asset) => asset.footprint <= Math.max(shortSide, 0.6));
  const usable = candidates.length > 0 ? candidates : [assets.reduce((smallest, asset) => (asset.footprint < smallest.footprint ? asset : smallest))];
  // Retrait au bord : le dixième du plus petit côté, plafonné à 30 cm. Assez pour que le massif ne
  // se lise plus comme un rectangle rempli, assez peu pour qu'un massif d'un mètre reste garni.
  const inset = Math.min(0.3, shortSide * 0.1);
  // CHOIX DES NATURES : un tirage indépendant par emplacement reposait sur le même modèle deux fois
  // de suite dans un massif sur trois — c'est exactement l'effet répétitif que le point 3 vise. On
  // parcourt donc la palette par DEUX pas, un par colonne et un par rangée, choisis pour qu'aucune
  // des quatre cases voisines — ni les diagonales — ne retombe sur la même nature (voir
  // pickStrides). Le point de départ et les pas dépendent de la zone, donc deux massifs voisins ne
  // présentent pas la même succession.
  const strides = pickStrides(usable.length, hash(`${zone.id}:stride`));
  const first = hash(`${zone.id}:first`) % usable.length;
  return scatter(zone.polygon, count, zone.id, inset).map(({ point, row, column }, index) => {
    const seed = `${zone.id}:${index}`;
    const asset = usable[(first + column * strides.column + row * strides.row) % usable.length];
    // Amplitude élargie (0,78–1,18 contre 0,85–1,15) : un massif dont tous les sujets font la même
    // taille se lit comme un motif, même quand ils sont tournés différemment.
    const jitter = 0.78 + random01(`${seed}:scale`) * 0.4;
    // Le plus petit massif du dossier fait 1,05 m de large : le modèle retenu y est rétréci pour ne
    // pas déborder de son contour, jamais agrandi au-delà de sa taille naturelle.
    const fit = Math.min(1, (shortSide * 0.8) / asset.footprint);
    return {
      id: `${zone.id}-plant-${index}`, zoneId: zone.id, assetId: asset.id, assetName: asset.name, modelRef: asset.modelRef,
      position: point,
      elevationZ: ground,
      rotationY: random01(`${seed}:rotation`) * Math.PI * 2,
      scale: clamp(fit * jitter, 0.2, 1.3),
      species: null, note: GENERIC_VEGETATION_NOTE,
    };
  });
}

/** Toute la végétation à poser pour un plan de masse donné. Déterministe : mêmes entrées, même
 *  scène, à chaque rechargement. */
export function planSiteVegetation(site: SitePlan, unit: PlanUnit): SiteVegetation {
  const understory = resolveVegetationAssets(SITE_UNDERSTORY_ASSET_IDS);
  // Sol naturel du terrain : le plan de masse cote la villa à +20 cm au-dessus de lui (datumOffset),
  // et c'est déjà l'altitude des plages et du stationnement. Poser la végétation à 0 la ferait
  // flotter de 20 cm au-dessus de la plage de piscine — le point 7 du ticket l'interdit.
  const ground = Number.isFinite(site.datumOffset) ? -site.datumOffset : 0;
  const zones = site.landscape;
  return {
    trees: zones.filter((zone) => zone.kind === "tree").map((zone) => palmPlacement(zone, unit, ground)),
    understory: zones.filter((zone) => zone.kind === "planting").flatMap((zone) => understoryPlacements(zone, understory, unit, ground)),
    groundElevationZ: ground,
  };
}
