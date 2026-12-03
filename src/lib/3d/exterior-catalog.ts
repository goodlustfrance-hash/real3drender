import type { ExteriorDimensions, ExteriorKind, ExteriorObject, SeasonPreset } from "./types";

// Catalogue des natures d'extérieur (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 2). Une seule
// table décrit, pour chaque nature : son libellé, son gabarit par défaut et ses bornes RÉELLES.
// Ces bornes sont appliquées à la validation (voir validateExteriorObject dans scene-edits.ts) et
// affichées dans l'inspecteur — jamais un curseur qui laisserait saisir une piscine de 400 m de
// profondeur puis planterait la géométrie.
//
// Rendu : toutes ces natures sont dessinées PROCÉDURALEMENT (boîtes, cylindres, sphères — voir
// ExteriorMesh.tsx), à une exception près : "outdoor-furniture", qui référence un asset réel du
// catalogue mobilier via `assetId`. Aucune de ces natures ne prétend donc être un modèle 3D
// détaillé : un arbre est un tronc + une couronne, pas un GLTF photoréaliste qui n'existe pas.

export interface ExteriorKindDefinition {
  kind: ExteriorKind;
  label: string;
  /** Regroupement affiché dans le panneau Extérieur. */
  group: "Terrain" | "Toiture" | "Eau" | "Végétation" | "Mobilier" | "Jardin";
  defaultDimensions: ExteriorDimensions;
  limits: { width: [number, number]; depth: [number, number]; height: [number, number] };
  /** Matériau proposé par défaut (identifiant du catalogue matériaux réel, voir material-catalog.ts).
   *  `null` quand la nature a sa propre couleur procédurale (végétation) et qu'aucun matériau du
   *  catalogue n'aurait de sens. */
  defaultMaterialId: string | null;
  /** Libellé de la 3e dimension : « Hauteur » partout, sauf la piscine où c'est une PROFONDEUR
   *  (creusée sous le niveau du sol) — l'inspecteur doit dire lequel des deux il édite. */
  heightLabel: "Hauteur" | "Profondeur";
  description: string;
}

export const EXTERIOR_KINDS: ExteriorKindDefinition[] = [
  {
    kind: "ground", label: "Terrain", group: "Terrain",
    defaultDimensions: { width: 20, depth: 20, height: 0.1 },
    limits: { width: [1, 200], depth: [1, 200], height: [0.02, 2] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Une parcelle plane sous le bâtiment. Volontairement plate : aucun relief ni courbe de niveau n'est modélisé.",
  },
  {
    kind: "terrace", label: "Dalle / terrasse", group: "Terrain",
    defaultDimensions: { width: 5, depth: 3, height: 0.15 },
    limits: { width: [0.5, 60], depth: [0.5, 60], height: [0.03, 1.5] },
    defaultMaterialId: "wood-oak-natural", heightLabel: "Hauteur",
    description: "Une dalle rectangulaire posée sur le terrain — terrasse bois, béton ou carrelage selon le matériau choisi.",
  },
  {
    kind: "railing", label: "Garde-corps", group: "Toiture",
    defaultDimensions: { width: 4, depth: 0.06, height: 1.1 },
    limits: { width: [0.5, 40], depth: [0.03, 0.4], height: [0.5, 2] },
    defaultMaterialId: "glass-clear", heightLabel: "Hauteur",
    description: "Panneau de garde-corps, à poser en bord de terrasse ou de toiture. Volume plein : un panneau vitré ou plein selon le matériau, jamais une balustrade à barreaux modélisée barreau par barreau.",
  },
  {
    kind: "pool", label: "Piscine", group: "Eau",
    defaultDimensions: { width: 8, depth: 4, height: 1.5 },
    limits: { width: [1, 40], depth: [1, 40], height: [0.4, 4] },
    defaultMaterialId: "tile-ceramic-grey", heightLabel: "Profondeur",
    description: "Bassin rectangulaire creusé sous le niveau du sol, avec une surface d'eau distincte du matériau de bassin.",
  },
  {
    kind: "tree", label: "Arbre", group: "Végétation",
    defaultDimensions: { width: 4, depth: 4, height: 6 },
    limits: { width: [0.5, 20], depth: [0.5, 20], height: [1, 30] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Tronc et couronne, dessinés procéduralement. Représentation de volume — jamais un arbre photoréaliste feuille par feuille.",
  },
  {
    kind: "shrub", label: "Arbuste", group: "Végétation",
    defaultDimensions: { width: 1.2, depth: 1.2, height: 1 },
    limits: { width: [0.2, 8], depth: [0.2, 8], height: [0.2, 6] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Massif arrondi bas, pour habiller un pied de mur ou border une allée.",
  },
  {
    kind: "plant", label: "Plante", group: "Végétation",
    defaultDimensions: { width: 0.6, depth: 0.6, height: 0.9 },
    limits: { width: [0.1, 4], depth: [0.1, 4], height: [0.1, 4] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Plante en pot, à poser sur une terrasse ou de part et d'autre d'une entrée.",
  },
  {
    kind: "outdoor-furniture", label: "Mobilier extérieur", group: "Mobilier",
    defaultDimensions: { width: 1.6, depth: 0.8, height: 0.75 },
    limits: { width: [0.2, 12], depth: [0.2, 12], height: [0.1, 4] },
    defaultMaterialId: "outdoor-deck-wood", heightLabel: "Hauteur",
    description: "Table, banc ou transat d'extérieur. Peut porter un modèle réel du catalogue mobilier lorsqu'un asset est choisi.",
  },

  // Natures ajoutées à l'étape "PASSE CIBLÉE STUDIO 3D" (point 2) : haies, rochers, pots,
  // pergolas et allées. Même mécanique que les précédentes — un volume paramétrique validé, jamais
  // un GLTF inexistant : une haie est un prisme végétal, pas un buisson feuille par feuille.
  // --- Ajouts de l'étape "FINAL PRODUCT PASS" (point 15) ---------------------------------------
  {
    kind: "palm", label: "Palmier", group: "Végétation",
    defaultDimensions: { width: 5, depth: 5, height: 7 },
    limits: { width: [1, 16], depth: [1, 16], height: [2, 25] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Stipe élancé et couronne de palmes retombantes. La silhouette qui distingue immédiatement un extérieur méditerranéen ou tropical d'un jardin tempéré.",
  },
  {
    kind: "grass-tuft", label: "Graminée", group: "Végétation",
    defaultDimensions: { width: 0.7, depth: 0.7, height: 1.1 },
    limits: { width: [0.2, 4], depth: [0.2, 4], height: [0.2, 3] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Touffe de graminées légère et verticale, pour ponctuer une bordure ou un massif contemporain.",
  },
  {
    kind: "flower-bed", label: "Massif fleuri", group: "Végétation",
    defaultDimensions: { width: 3, depth: 1.2, height: 0.5 },
    limits: { width: [0.4, 30], depth: [0.3, 12], height: [0.15, 2] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Bande plantée basse et dense, aux volumes irréguliers — la transition entre une allée et une pelouse.",
  },
  {
    // Mur végétal : posé CONTRE une façade, jamais à la place. Le mur reste un mur.
    kind: "green-wall", label: "Mur végétal", group: "Végétation",
    defaultDimensions: { width: 4, depth: 0.35, height: 2.6 },
    limits: { width: [0.5, 40], depth: [0.15, 1.2], height: [0.5, 12] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Panneau de végétation dense appliqué sur une façade. Il s'ajoute DEVANT le mur : la géométrie du bâtiment, ses ouvertures et ses proportions ne sont jamais modifiées.",
  },
  {
    kind: "hedge", label: "Haie", group: "Végétation",
    defaultDimensions: { width: 4, depth: 0.6, height: 1.4 },
    limits: { width: [0.3, 60], depth: [0.2, 4], height: [0.2, 5] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Bande végétale continue, pour délimiter une parcelle ou border une allée. Longueur, épaisseur et hauteur réglables.",
  },
  {
    kind: "pot", label: "Pot / jardinière", group: "Végétation",
    defaultDimensions: { width: 0.5, depth: 0.5, height: 0.55 },
    limits: { width: [0.1, 4], depth: [0.1, 4], height: [0.1, 3] },
    defaultMaterialId: null, heightLabel: "Hauteur",
    description: "Contenant seul (sans plante) : bac ou jardinière à poser sur une terrasse. Ajoutez une plante par-dessus si vous voulez la garnir.",
  },
  {
    kind: "rock", label: "Rocher", group: "Jardin",
    defaultDimensions: { width: 1.1, depth: 0.9, height: 0.7 },
    limits: { width: [0.1, 10], depth: [0.1, 10], height: [0.1, 6] },
    defaultMaterialId: "outdoor-stone", heightLabel: "Hauteur",
    description: "Bloc minéral irrégulier, pour un massif ou une rocaille. Volume simplifié, jamais un scan de rocher.",
  },
  {
    kind: "pergola", label: "Pergola", group: "Jardin",
    defaultDimensions: { width: 4, depth: 3, height: 2.4 },
    limits: { width: [1, 20], depth: [1, 20], height: [1.8, 5] },
    defaultMaterialId: "outdoor-deck-wood", heightLabel: "Hauteur",
    description: "Structure ouverte à quatre poteaux et lames de couverture — l'élément de terrasse le plus courant.",
  },
  {
    kind: "surface", label: "Sol dessiné", group: "Terrain",
    defaultDimensions: { width: 4, depth: 4, height: 0.05 },
    limits: { width: [0.3, 300], depth: [0.3, 300], height: [0.01, 2] },
    defaultMaterialId: "outdoor-grass-natural", heightLabel: "Hauteur",
    description: "Un sol en forme libre, dessiné point par point dans la scène : gazon, terrasse, route, sable… Il se déplace, se tourne et se redimensionne comme les autres sols.",
  },
  {
    kind: "path", label: "Allée", group: "Jardin",
    defaultDimensions: { width: 8, depth: 1.2, height: 0.06 },
    limits: { width: [0.3, 80], depth: [0.3, 20], height: [0.02, 0.5] },
    defaultMaterialId: "outdoor-gravel", heightLabel: "Hauteur",
    description: "Bande de circulation posée sur le terrain — gravier, dallage ou béton selon le revêtement choisi.",
  },
];

/** LES SOLS (demande d'usage : « je veux pouvoir ajouter un sol : terrasse, route, gazon, sable »).
 *  Chaque sol est une nature d'extérieur déjà validée et rendue — dalle (`terrace`), bande de
 *  circulation (`path`) ou terrain (`ground`) — avec son revêtement réel du catalogue et un gabarit
 *  à la taille de l'usage. Il se pose où l'on clique, au niveau choisi, puis se règle comme tout
 *  objet d'extérieur. */
export interface GroundPreset { id: string; label: string; kind: "terrace" | "path" | "ground"; materialId: string; dimensions: ExteriorDimensions }
export const GROUND_PRESETS: GroundPreset[] = [
  { id: "terrasse-bois", label: "Terrasse bois", kind: "terrace", materialId: "outdoor-deck-wood", dimensions: { width: 5, depth: 3, height: .15 } },
  { id: "terrasse-dallee", label: "Terrasse dallée", kind: "terrace", materialId: "outdoor-paving", dimensions: { width: 5, depth: 3, height: .15 } },
  { id: "terrasse-pierre", label: "Terrasse pierre", kind: "terrace", materialId: "outdoor-travertine", dimensions: { width: 5, depth: 3, height: .15 } },
  { id: "dalle-beton", label: "Dalle béton", kind: "terrace", materialId: "outdoor-concrete", dimensions: { width: 4, depth: 4, height: .15 } },
  { id: "route", label: "Route", kind: "path", materialId: "outdoor-asphalt", dimensions: { width: 20, depth: 6, height: .08 } },
  { id: "parking", label: "Parking", kind: "path", materialId: "outdoor-asphalt", dimensions: { width: 10, depth: 5, height: .08 } },
  { id: "allee-pavee", label: "Allée pavée", kind: "path", materialId: "outdoor-cobblestone", dimensions: { width: 8, depth: 1.4, height: .06 } },
  { id: "allee-gravier", label: "Allée en gravier", kind: "path", materialId: "outdoor-gravel", dimensions: { width: 8, depth: 1.2, height: .06 } },
  { id: "gazon", label: "Gazon", kind: "ground", materialId: "outdoor-grass-natural", dimensions: { width: 12, depth: 10, height: .05 } },
  { id: "prairie", label: "Prairie", kind: "ground", materialId: "outdoor-meadow", dimensions: { width: 15, depth: 12, height: .05 } },
  { id: "sable", label: "Sable", kind: "ground", materialId: "outdoor-sand", dimensions: { width: 8, depth: 6, height: .05 } },
  { id: "terre", label: "Terre", kind: "ground", materialId: "outdoor-soil", dimensions: { width: 8, depth: 6, height: .05 } },
];
/** Un sol prêt à poser : la nature et ses bornes viennent d'EXTERIOR_KINDS, le revêtement du catalogue. */
export function createGroundObject(presetId: string, entityId: string, position: { x: number; y: number }, elevationZ: number): ExteriorObject | null {
  const preset = GROUND_PRESETS.find((item) => item.id === presetId), object = preset ? createExteriorObject(preset.kind, entityId, position) : null;
  return preset && object ? { ...object, name: preset.label, materialId: preset.materialId, dimensions: { ...preset.dimensions }, elevationZ } : null;
}

export function findExteriorKind(kind: string): ExteriorKindDefinition | undefined {
  return EXTERIOR_KINDS.find((definition) => definition.kind === kind);
}

/** Couleurs procédurales de la végétation : elles ne viennent PAS du catalogue matériaux (aucun
 *  matériau « feuillage » n'y existe, et en inventer un qui ne servirait qu'ici serait une seconde
 *  source de vérité). Elles sont volontairement sobres, jamais saturées. */
export const VEGETATION_COLORS = { trunk: "#6b533c", foliage: "#5f7f52", shrub: "#6d8f5c", plant: "#6f9160", pot: "#a8917a" };

/** Palette de végétation RÉELLEMENT appliquée au rendu : celle de la saison active si une saison
 *  est choisie, sinon la palette neutre par défaut (VEGETATION_COLORS) — c'est-à-dire exactement
 *  l'aspect d'avant l'introduction des saisons pour tout projet qui n'en a jamais choisi une. */
export function vegetationPalette(season: SeasonPreset | null | undefined): typeof VEGETATION_COLORS {
  if (!season) return VEGETATION_COLORS;
  return { trunk: season.trunk, foliage: season.foliage, shrub: season.shrub, plant: season.plant, pot: VEGETATION_COLORS.pot };
}
/** Eau de piscine : une couleur unie légèrement transparente, jamais une simulation de vagues. */
export const POOL_WATER = { color: "#4f93a8", opacity: 0.72 };

export function describeExteriorProblem(object: ExteriorObject): string | null {
  const definition = findExteriorKind(object.kind);
  if (!definition) return "nature d'extérieur inconnue";
  if (typeof object.entityId !== "string" || object.entityId.length === 0) return "identifiant invalide";
  if (typeof object.name !== "string" || object.name.length === 0) return "nom invalide";
  if (!object.position || !Number.isFinite(object.position.x) || !Number.isFinite(object.position.y)) return "position non finie";
  if (!Number.isFinite(object.elevationZ)) return "élévation non finie";
  if (!Number.isFinite(object.rotationZ)) return "rotation non finie";
  const dimensions = object.dimensions;
  if (!dimensions) return "dimensions manquantes";
  for (const axis of ["width", "depth", "height"] as const) {
    const value = dimensions[axis];
    const [min, max] = definition.limits[axis];
    if (!Number.isFinite(value)) return "dimension non finie";
    if (value < min || value > max) return `${axis === "width" ? "largeur" : axis === "depth" ? "longueur" : definition.heightLabel.toLowerCase()} attendue entre ${min} et ${max} m`;
  }
  if (object.materialId !== null && (typeof object.materialId !== "string" || object.materialId.length === 0)) return "identifiant de matériau invalide";
  if (object.assetId !== undefined && (typeof object.assetId !== "string" || object.assetId.length === 0)) return "identifiant d'asset invalide";
  if (object.outline !== undefined) {
    if (object.kind !== "surface") return "seul un sol dessiné porte un contour";
    const outline = object.outline;
    if (!Array.isArray(outline) || outline.length < 3 || outline.length > MAX_OUTLINE_POINTS) return `un contour compte de 3 à ${MAX_OUTLINE_POINTS} points`;
    if (!outline.every((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && Math.abs(point.x) <= 300 && Math.abs(point.y) <= 300)) return "point de contour invalide";
    if (Math.abs(polygonArea(outline)) < MIN_OUTLINE_AREA) return "contour trop petit";
    if (outlineCrosses(outline)) return "le contour se recoupe";
  }
  if (object.holes !== undefined) {
    if (!object.outline) return "seul un sol dessiné porte des trous";
    const problem = holesProblem(object.outline, object.holes);
    if (problem) return problem;
  }
  return null;
}

// --- Sols dessinés en forme libre (demande d'usage : « je veux pouvoir dessiner un sol en forme libre »)
export const MAX_OUTLINE_POINTS = 200;
const MIN_OUTLINE_AREA = 0.05;
const METRES: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001 };
type Point = { x: number; y: number };
/** Aire signée d'un polygone (formule du lacet). */
export function polygonArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) sum += points[j]!.x * points[i]!.y - points[i]!.x * points[j]!.y;
  return sum / 2;
}
const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Deux côtés NON voisins du contour se coupent-ils ? Un sol « en huit » n'a pas de surface définie. */
export function outlineCrosses(points: Point[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i += 1) for (let j = i + 1; j < n; j += 1) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    const a = points[i]!, b = points[(i + 1) % n]!, c = points[j]!, d = points[(j + 1) % n]!;
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}
/** UN SOL DESSINÉ à partir des points cliqués (en unités du plan) : la position est le centre de
 *  l'emprise, le contour est gardé en mètres autour de lui, les dimensions sont l'emprise. Le
 *  revêtement et l'épaisseur viennent du sol choisi (voir GROUND_PRESETS). Refusé avec sa raison
 *  quand le dessin n'a pas de surface utilisable. */
export function createDrawnSurface(presetId: string, entityId: string, points: Point[], unit: string, elevationZ: number): { object: ExteriorObject } | { error: string } {
  const preset = GROUND_PRESETS.find((item) => item.id === presetId), metre = METRES[unit] ?? 1;
  if (!preset) return { error: "Ce sol n'existe pas." };
  const kept = points.filter((point, index) => index === 0 || Math.hypot(point.x - points[index - 1]!.x, point.y - points[index - 1]!.y) * metre >= 0.02);
  if (kept.length > 3 && Math.hypot(kept[0]!.x - kept[kept.length - 1]!.x, kept[0]!.y - kept[kept.length - 1]!.y) * metre < 0.02) kept.pop();
  if (kept.length < 3) return { error: "Placez au moins trois points pour fermer un sol." };
  const xs = kept.map((point) => point.x), ys = kept.map((point) => point.y);
  const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const outline = kept.map((point) => ({ x: Math.round((point.x - centre.x) * metre * 1000) / 1000, y: Math.round((point.y - centre.y) * metre * 1000) / 1000 }));
  const width = Math.max(0.3, (Math.max(...xs) - Math.min(...xs)) * metre), depth = Math.max(0.3, (Math.max(...ys) - Math.min(...ys)) * metre);
  const object: ExteriorObject = { entityId, kind: "surface", name: preset.label, position: centre, elevationZ, rotationZ: 0, dimensions: { width, depth, height: Math.min(2, Math.max(0.01, preset.dimensions.height)) }, materialId: preset.materialId, outline };
  if (outlineCrosses(outline)) return { error: "Le contour se recoupe : dessinez le tour du sol sans croiser vos traits." };
  const problem = describeExteriorProblem(object);
  return problem ? { error: problem === "contour trop petit" ? "Ce sol est trop petit : écartez davantage les points." : `Ce sol ne peut pas être posé : ${problem}.` } : { object };
}
// --- Trous dans un sol dessiné (demande d'usage : « je veux pouvoir ajouter des trous dans un sol »)
export const MAX_HOLES = 20, MAX_HOLE_POINTS = 100;
const MIN_HOLE_AREA = 0.02;
export function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** Deux contours fermés ont-ils deux côtés qui se coupent ? */
function ringsCross(first: Point[], second: Point[]): boolean {
  for (let i = 0; i < first.length; i += 1) for (let j = 0; j < second.length; j += 1) {
    const a = first[i]!, b = first[(i + 1) % first.length]!, c = second[j]!, d = second[(j + 1) % second.length]!;
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}
/** Les trous d'un sol : chacun fermé, sans se recouper, ENTIÈREMENT dans le sol, sans en chevaucher un autre. */
export function holesProblem(outline: Point[], holes: unknown): string | null {
  if (!Array.isArray(holes) || holes.length > MAX_HOLES) return `${MAX_HOLES} trous au plus`;
  for (const hole of holes as Point[][]) {
    if (!Array.isArray(hole) || hole.length < 3 || hole.length > MAX_HOLE_POINTS) return `un trou compte de 3 à ${MAX_HOLE_POINTS} points`;
    if (!hole.every((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return "point de trou invalide";
    if (Math.abs(polygonArea(hole)) < MIN_HOLE_AREA) return "trou trop petit";
    if (outlineCrosses(hole)) return "un trou se recoupe";
    if (!hole.every((point) => pointInPolygon(point, outline)) || ringsCross(hole, outline)) return "un trou dépasse du sol";
  }
  const list = holes as Point[][];
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
    if (ringsCross(list[i]!, list[j]!) || pointInPolygon(list[i]![0]!, list[j]!) || pointInPolygon(list[j]![0]!, list[i]!)) return "deux trous se chevauchent";
  }
  return null;
}
/** Les raisons d'un refus, dites à l'utilisateur. */
export const HOLE_MESSAGES: Record<string, string> = {
  "trou trop petit": "Ce trou est trop petit : écartez davantage les points.",
  "un trou se recoupe": "Le contour du trou se recoupe : dessinez-le sans croiser vos traits.",
  "un trou dépasse du sol": "Le trou doit être entièrement à l’intérieur du sol.",
  "deux trous se chevauchent": "Ce trou chevauche un autre trou du sol.",
};

/** L'échelle du contour : ses dimensions réelles sur son emprise propre. */
function scaleOf(object: ExteriorObject): { sx: number; sy: number } {
  const xs = object.outline!.map((point) => point.x), ys = object.outline!.map((point) => point.y);
  return { sx: object.dimensions.width / Math.max(1e-6, Math.max(...xs) - Math.min(...xs)), sy: object.dimensions.depth / Math.max(1e-6, Math.max(...ys) - Math.min(...ys)) };
}
/** LES CONTOURS d'un sol dessiné sur le plan (unités du plan) — son tour et ses trous, sa taille et sa
 *  rotation appliquées : ce que l'on voit, et ce que l'on modifie point par point. La rotation est
 *  celle du groupe 3D (autour de l'axe vertical) : x' = x cos θ + y sin θ, y' = −x sin θ + y cos θ. */
export function surfaceRings(object: ExteriorObject, unit: string): { outline: Point[]; holes: Point[][] } {
  if (!object.outline || object.outline.length < 3) return { outline: [], holes: [] };
  const metre = METRES[unit] ?? 1, { sx, sy } = scaleOf(object), c = Math.cos(object.rotationZ), s = Math.sin(object.rotationZ);
  const place = (point: Point) => { const x = point.x * sx, y = point.y * sy; return { x: object.position.x + (x * c + y * s) / metre, y: object.position.y + (-x * s + y * c) / metre }; };
  return { outline: object.outline.map(place), holes: (object.holes ?? []).map((hole) => hole.map(place)) };
}
export function surfaceVertices(object: ExteriorObject, unit: string): Point[] { return surfaceRings(object, unit).outline; }
/** L'INVERSE : le sol dont les contours (unités du plan) ont été modifiés. Sa rotation est gardée ;
 *  tour et trous sont recentrés sur la nouvelle emprise, à l'échelle réelle. `holes` est toujours
 *  rendu : une liste vide retire les trous. */
export function surfaceFromRings(object: ExteriorObject, outline: Point[], holes: Point[][], unit: string): { position: Point; dimensions: ExteriorDimensions; outline: Point[]; holes: Point[][] } {
  const metre = METRES[unit] ?? 1, c = Math.cos(object.rotationZ), s = Math.sin(object.rotationZ);
  const local = (point: Point) => { const x = (point.x - object.position.x) * metre, y = (point.y - object.position.y) * metre; return { x: x * c - y * s, y: x * s + y * c }; };
  const ring = outline.map(local), xs = ring.map((point) => point.x), ys = ring.map((point) => point.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const centred = (point: Point) => ({ x: Math.round((point.x - cx) * 1000) / 1000, y: Math.round((point.y - cy) * 1000) / 1000 });
  return {
    position: { x: object.position.x + (cx * c + cy * s) / metre, y: object.position.y + (-cx * s + cy * c) / metre },
    dimensions: { width: Math.max(0.3, Math.max(...xs) - Math.min(...xs)), depth: Math.max(0.3, Math.max(...ys) - Math.min(...ys)), height: object.dimensions.height },
    outline: ring.map(centred),
    holes: holes.map((hole) => hole.map(local).map(centred)),
  };
}
/** Le sol dont seul le TOUR a changé : ses trous restent où ils sont sur le plan. */
export function surfaceFromVertices(object: ExteriorObject, vertices: Point[], unit: string) { return surfaceFromRings(object, vertices, surfaceRings(object, unit).holes, unit); }
/** AJOUTER UN TROU dessiné point par point (unités du plan) dans un sol dessiné. Rend les trous du
 *  sol, le nouveau compris, dans le repère de son contour — ou la raison du refus. */
export function addSurfaceHole(object: ExteriorObject, points: Point[], unit: string): { holes: Point[][] } | { error: string } {
  if (!object.outline || object.outline.length < 3) return { error: "Seul un sol dessiné en forme libre peut recevoir un trou." };
  const metre = METRES[unit] ?? 1;
  const kept = points.filter((point, index) => index === 0 || Math.hypot(point.x - points[index - 1]!.x, point.y - points[index - 1]!.y) * metre >= 0.02);
  if (kept.length > 3 && Math.hypot(kept[0]!.x - kept[kept.length - 1]!.x, kept[0]!.y - kept[kept.length - 1]!.y) * metre < 0.02) kept.pop();
  if (kept.length < 3) return { error: "Placez au moins trois points pour fermer un trou." };
  if (kept.length > MAX_HOLE_POINTS) return { error: `Un trou compte au plus ${MAX_HOLE_POINTS} points.` };
  if ((object.holes?.length ?? 0) >= MAX_HOLES) return { error: `Un sol porte au plus ${MAX_HOLES} trous.` };
  const { sx, sy } = scaleOf(object), c = Math.cos(object.rotationZ), s = Math.sin(object.rotationZ);
  const hole = kept.map((point) => { const x = (point.x - object.position.x) * metre, y = (point.y - object.position.y) * metre; return { x: Math.round(((x * c - y * s) / sx) * 1000) / 1000, y: Math.round(((x * s + y * c) / sy) * 1000) / 1000 }; });
  const holes = [...(object.holes ?? []), hole], problem = holesProblem(object.outline, holes);
  return problem ? { error: HOLE_MESSAGES[problem] ?? `Ce trou ne peut pas être posé : ${problem}.` } : { holes };
}
const RESHAPE_MESSAGES: Record<string, string> = {
  "le contour se recoupe": "Ce changement ferait se recouper le contour du sol : il est annulé.",
  "contour trop petit": "Le sol deviendrait trop petit : le changement est annulé.",
  "un trou se recoupe": "Ce changement ferait se recouper le contour d’un trou : il est annulé.",
  "trou trop petit": "Le trou deviendrait trop petit : le changement est annulé.",
  "un trou dépasse du sol": "Un trou sortirait du sol : le changement est annulé.",
  "deux trous se chevauchent": "Deux trous se chevaucheraient : le changement est annulé.",
};
/** REMODELER un sol dessiné à partir de ses contours sur le plan (tour et trous) : le changement
 *  prêt à enregistrer, ou la raison pour laquelle il est refusé. */
export function reshapeSurface(object: ExteriorObject, outline: Point[], holes: Point[][], unit: string): { patch: { position: Point; dimensions: ExteriorDimensions; outline: Point[]; holes: Point[][] } } | { error: string } {
  if (outline.length < 3) return { error: "Un sol garde au moins trois points." };
  const patch = surfaceFromRings(object, outline, holes, unit);
  const problem = describeExteriorProblem({ ...object, ...patch, holes: patch.holes.length ? patch.holes : undefined });
  return problem ? { error: RESHAPE_MESSAGES[problem] ?? `Ce changement est refusé : ${problem}.` } : { patch };
}
/** RETIRER UN POINT d'un contour du sol : `ring` 0 pour son tour, 1, 2… pour ses trous. Un trou réduit
 *  à deux points disparaît ; le tour du sol garde toujours trois points. */
export function removeSurfacePoint(object: ExteriorObject, ring: number, index: number, unit: string) {
  const rings = surfaceRings(object, unit);
  if (ring === 0) return rings.outline.length <= 3 ? { error: "Un sol garde au moins trois points." } : reshapeSurface(object, rings.outline.filter((_, at) => at !== index), rings.holes, unit);
  return reshapeSurface(object, rings.outline, rings.holes.map((hole, at) => (at === ring - 1 ? hole.filter((_, point) => point !== index) : hole)).filter((hole) => hole.length >= 3), unit);
}
/** L'aire réelle d'un sol dessiné, trous déduits, contour mis à l'échelle de ses dimensions (m²). */
export function surfaceArea(object: ExteriorObject): number | null {
  if (!object.outline || object.outline.length < 3) return null;
  const { sx, sy } = scaleOf(object);
  return (Math.abs(polygonArea(object.outline)) - (object.holes ?? []).reduce((sum, hole) => sum + Math.abs(polygonArea(hole)), 0)) * sx * sy;
}

/** Objet extérieur par défaut d'une nature donnée, prêt à être ajouté à la scène. La position est
 *  décidée par l'appelant (point cliqué, ou centre du plan) — jamais devinée ici. */
export function createExteriorObject(kind: ExteriorKind, entityId: string, position: { x: number; y: number }): ExteriorObject | null {
  const definition = findExteriorKind(kind);
  if (!definition) return null;
  return {
    entityId, kind, name: definition.label,
    position: { x: position.x, y: position.y },
    // Une piscine est CREUSÉE : son élévation reste 0 et sa profondeur descend sous le sol (voir
    // ExteriorMesh, qui place le bassin sous le plan de sol) — jamais un bassin posé en surélévation.
    elevationZ: 0, rotationZ: 0,
    dimensions: { ...definition.defaultDimensions },
    materialId: definition.defaultMaterialId,
  };
}
