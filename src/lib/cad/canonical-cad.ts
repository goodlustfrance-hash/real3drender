// Format CANONIQUE d'import CAD de Real3DRender (ticket « IMPORT CAD INDÉPENDANT / DWG
// PROFESSIONNEL »).
//
// C'est la frontière du produit. Tout ce qui entre — DXF lu nativement, DWG converti par un moteur
// local, DWG traité par un SDK commercial, IFC — devient CE document, et rien d'autre. Le reste de
// l'application (ProjectPlan, SceneEdits, Studio, DAT, visite) ne voit jamais un type venant d'un
// fournisseur, ne connaît le nom d'aucun d'entre eux, et continuerait de fonctionner à l'identique
// si tous étaient remplacés demain.
//
// Ce module est PUR : aucune lecture disque, aucun appel réseau, aucune dépendance de parsing. Il
// ne décrit qu'une forme de données.
//
// Deux niveaux d'information coexistent volontairement :
//   - GÉOMÉTRIE BRUTE (lines, polylines, arcs, blocks, texts, dimensions) : ce qu'un DXF/DWG
//     classique contient réellement — des traits sur des calques, sans sémantique de bâtiment ;
//   - SÉMANTIQUE BIM (walls, doors, windows, levels) : ce qu'un IFC, ou un DWG AutoCAD Architecture
//     lu par un moteur qui en est capable, apporte EN PLUS.
// Un adapter ne remplit que ce qu'il sait réellement lire. On ne fabrique jamais un mur sémantique
// à partir d'un trait pour « faire riche » : cette promotion est faite plus loin, explicitement,
// par canonical-to-plan.ts, et elle est toujours signalée.

export type CADUnit = "m" | "cm" | "mm" | "in" | "ft" | "unknown";

/** Facteur de conversion vers le mètre. `unknown` vaut 1 : l'échelle est alors SUPPOSÉE, et
 *  l'adapter doit l'avoir dit dans `warnings` — jamais une conversion silencieuse. */
export const CAD_UNIT_TO_METERS: Record<CADUnit, number> = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048, unknown: 1 };

/** L'UNITÉ D'UN FICHIER QUI N'EN DÉCLARE AUCUNE, LUE SUR SES TEXTES. Un texte d'espace modèle est
 *  dimensionné comme le bâtiment : 5 mm sur le papier d'un 1/100 font 0,5 m dans le modèle — les
 *  hauteurs réelles se tiennent de 5 cm (petites annotations) à 2 m (gros titres de planche), et
 *  leur MÉDIANE vit autour du tiers de mètre. Parmi les unités connues, celle qui ramène la
 *  médiane observée dans cette bande gagne ; à égalité, la plus proche d'un tiers de mètre. Un
 *  fichier sans texte ne permet aucune mesure : l'unité reste inconnue (aucune invention).
 *  Mesuré : un DWG chinois converti par LibreDWG sans $INSUNITS, dessiné en millimètres, devenait
 *  un bâtiment de 15 000 « mètres » de long. */
export function inferredCadUnit(document: CanonicalCADDocument): Exclude<CADUnit, "unknown"> | null {
  const heights = document.texts.map((text) => text.height).filter((height) => Number.isFinite(height) && height > 0).sort((first, second) => first - second);
  if (heights.length < 3) return null;
  const median = heights[Math.floor(heights.length / 2)];
  const candidates: Array<Exclude<CADUnit, "unknown">> = ["m", "cm", "mm", "in", "ft"];
  const plausible = candidates.filter((unit) => {
    const metres = median * CAD_UNIT_TO_METERS[unit];
    return metres >= 0.05 && metres <= 2;
  });
  if (plausible.length === 0) return null;
  return plausible.sort((first, second) => Math.abs(median * CAD_UNIT_TO_METERS[first] - 0.33) - Math.abs(median * CAD_UNIT_TO_METERS[second] - 0.33))[0];
}

/** L'UNITÉ DÉCLARÉE EST-ELLE CONTREDITE PAR LE DESSIN ? Un export peut écrire « millimètres » dans
 *  son en-tête et dessiner en centimètres (mesuré : un export ArchiCAD d'un restaurant, $INSUNITS=4,
 *  dont les murs cotés « 20 » font 20 cm — lu en millimètres, le bâtiment mesurait 2,5 m de large
 *  et ses neuf plans, séparés de moins d'un « mètre », fusionnaient en un seul).
 *
 *  Deux mesures INDÉPENDANTES doivent s'accorder pour passer outre la déclaration, jamais une
 *  seule : la hauteur médiane des textes (5 cm à 2 m dans le modèle) et la médiane des cotes (une
 *  cote de plan vit entre 30 cm et 30 m). Si l'unité déclarée les rend toutes deux invraisemblables
 *  et qu'une autre unité les rend toutes deux plausibles, c'est celle-ci que le dessin emploie.
 *  Sans cotes ou sans textes en nombre, la déclaration est conservée. */
export function contradictedCadUnit(document: CanonicalCADDocument): Exclude<CADUnit, "unknown"> | null {
  if (document.units === "unknown") return null;
  const median = (values: number[]) => values.sort((first, second) => first - second)[Math.floor(values.length / 2)];
  const heights = document.texts.map((text) => text.height).filter((height) => Number.isFinite(height) && height > 0);
  const measures = document.dimensions.map((dimension) => dimension.measurement ?? 0).filter((measure) => Number.isFinite(measure) && measure > 0);
  if (heights.length < 10 || measures.length < 10) return null;
  const height = median(heights), measure = median(measures);
  const plausible = (unit: CADUnit) => {
    const factor = CAD_UNIT_TO_METERS[unit];
    return height * factor >= 0.05 && height * factor <= 2 && measure * factor >= 0.3 && measure * factor <= 30;
  };
  const textOff = height * CAD_UNIT_TO_METERS[document.units] < 0.05 || height * CAD_UNIT_TO_METERS[document.units] > 2;
  const measureOff = measure * CAD_UNIT_TO_METERS[document.units] < 0.3 || measure * CAD_UNIT_TO_METERS[document.units] > 30;
  if (!textOff || !measureOff) return null;
  // On reste dans le SYSTÈME déclaré : un fichier métrique mal étiqueté est en mètres, centimètres
  // ou millimètres — jamais soudain en pouces, même si un pouce tombait par hasard dans la bande.
  const metric = document.units === "m" || document.units === "cm" || document.units === "mm";
  const family = metric ? (["m", "cm", "mm"] as const) : (["in", "ft"] as const);
  const candidates = family.filter((unit) => unit !== document.units && plausible(unit));
  if (candidates.length === 0) return null;
  return candidates.sort((first, second) => Math.abs(height * CAD_UNIT_TO_METERS[first] - 0.33) - Math.abs(height * CAD_UNIT_TO_METERS[second] - 0.33))[0];
}

/** Une surface PLEINE du dessin : un SOLID, ou le contour d'une hachure (HATCH). `solid` distingue
 *  l'aplat — de la matière coupée, un mur poché — du motif hachuré, qui n'est qu'un rendu. */
export interface CADFill { id: string; layer: string; points: CADPoint[]; sourceEntityType: "SOLID" | "HATCH"; solid?: boolean; space?: CADSpace; block?: string }

export interface CADPoint { x: number; y: number; z?: number }

/** Espace de présentation d'une entité : le dessin lui-même (modèle) ou une mise en page (papier).
 *  Absent = espace modèle, cas de l'immense majorité des entités. C'est une information LUE dans le
 *  fichier (indicateur 67 du DXF), jamais déduite. */
export type CADSpace = "model" | "paper";

export interface CADLayer { name: string; visible: boolean; color?: string }
/** `block` : nom du bloc dont le trait provient quand il a été DÉVELOPPÉ depuis une insertion
 *  (porte, fenêtre, symbole) — absent pour un trait dessiné directement. */
/** `weight` : épaisseur de trait RÉSOLUE, en millimètres (code DXF 370, « ByLayer » et « ByBlock »
 *  résolus), absente quand le fichier ne la dit pas. C'est elle qui sépare, sur un plan, le trait
 *  COUPÉ d'un mur du trait VU d'un muret, d'une pergola ou d'un toit du niveau inférieur (voir
 *  cad-walls.ts, projectedWallWeight). */
export interface CADLine { id: string; layer: string; start: CADPoint; end: CADPoint; space?: CADSpace; block?: string; weight?: number }
export interface CADPolyline { id: string; layer: string; points: CADPoint[]; closed: boolean; space?: CADSpace; block?: string; weight?: number }
/** Angles en DEGRÉS, sens trigonométrique. */
export interface CADArc { id: string; layer: string; center: CADPoint; radius: number; startAngle: number; endAngle: number; space?: CADSpace; block?: string; weight?: number }
/** Insertion d'un bloc/symbole (porte, fenêtre, mobilier…). Le NOM du bloc est conservé tel quel :
 *  c'est souvent la seule sémantique disponible dans un DWG d'agence. */
export interface CADBlockInstance { id: string; name: string; layer: string; position: CADPoint; rotation: number; scale: { x: number; y: number }; space?: CADSpace }
export interface CADText { id: string; layer: string; position: CADPoint; value: string; height: number; space?: CADSpace }
/** Cote lue telle qu'elle est écrite dans le fichier. `measurement` est la valeur mesurée par le
 *  logiciel d'origine ; `text` l'éventuel texte forcé par le dessinateur. */
export interface CADDimension { id: string; layer: string; measurement?: number; text?: string; start?: CADPoint; end?: CADPoint }

/** Provenance BIM d'un objet (ticket « IMPORT IFC BIM RÉEL »). Elle est conservée intacte pour que
 *  n'importe quel objet Real3DRender puisse toujours être relié à son élément d'origine : mêmes
 *  GlobalId, même type IFC, même étage, mêmes propriétés lues. Jamais inventée : absente quand le
 *  fichier ne la porte pas. */
export interface CADBimSource {
  globalId?: string;
  ifcType?: string;
  name?: string;
  storey?: string;
  material?: string;
  /** Propriétés RÉELLEMENT lues dans le fichier (Pset/Qto), telles quelles. */
  properties?: Record<string, string | number>;
}

export interface CADWall { id: string; layer: string; start: CADPoint; end: CADPoint; thickness?: number; height?: number; levelId?: string; bim?: CADBimSource }
export interface CADOpening { id: string; kind: "door" | "window"; layer: string; position: CADPoint; width?: number; height?: number; sillHeight?: number; hostWallId?: string; levelId?: string; bim?: CADBimSource }
export interface CADLevel { id: string; name: string; elevation: number; height?: number; bim?: CADBimSource }

/** Un ESPACE au sens BIM (IfcSpace) : une pièce nommée, avec sa surface et son contour réels. C'est
 *  ce qui distingue un import BIM d'un import de dessin — un DXF ne sait pas ce qu'est une pièce. */
/** `area` est TOUJOURS en mètres carrés, quelle que soit l'unité du fichier : en IFC l'unité d'aire
 *  est déclarée indépendamment de l'unité de longueur, et c'est le lecteur qui fait la conversion —
 *  une seule unité de surface dans le modèle canonique, jamais deux conventions à départager. */
export interface CADSpace2 { id: string; name: string; reference?: string; levelId?: string; area?: number; height?: number; polygon: CADPoint[]; position?: CADPoint; bim?: CADBimSource }

/** Tout autre objet de bâtiment lu dans le fichier (dalle, toiture, escalier, poteau, poutre). Sa
 *  géométrie n'est reprise que lorsqu'elle existe : rien n'est fabriqué pour « faire complet ». */
export interface CADBuildingElement {
  id: string;
  category: "slab" | "roof" | "stair" | "column" | "beam" | "other";
  name: string;
  levelId?: string;
  position?: CADPoint;
  polygon?: CADPoint[];
  thickness?: number;
  height?: number;
  bim?: CADBimSource;
}

export interface CanonicalCADDocument {
  /** Version du format canonique lui-même : elle change si CETTE structure change, jamais parce
   *  qu'un fournisseur change de version. */
  formatVersion: "1.0";
  /** Format du fichier d'origine ("dxf", "dwg", "ifc") — une information, pas un branchement. */
  sourceFormat: string;
  /** Identifiant de l'adapter qui a produit ce document. Purement traçable (journal, écran
   *  d'administration) : aucun code métier ne doit s'en servir pour décider quoi que ce soit. */
  producedBy: string;
  units: CADUnit;
  layers: CADLayer[];
  lines: CADLine[];
  polylines: CADPolyline[];
  arcs: CADArc[];
  blocks: CADBlockInstance[];
  texts: CADText[];
  dimensions: CADDimension[];
  walls: CADWall[];
  doors: CADOpening[];
  windows: CADOpening[];
  levels: CADLevel[];
  /** Pièces LUES dans le fichier (IFC). Vide pour un DXF/DWG : un dessin ne nomme pas ses pièces. */
  spaces: CADSpace2[];
  /** Dalles, toitures, escaliers, poteaux, poutres — la sémantique BIM au-delà des murs. */
  elements: CADBuildingElement[];
  /** Filled CAD faces are evidence, excluded from region segmentation. */
  fills?: CADFill[];
  metadata: Record<string, string | number | boolean>;
  warnings: string[];
}

/** Document vide NEUF à chaque appel. Une constante partagée serait un piège : ses tableaux
 *  seraient les MÊMES objets dans tous les documents produits (le spread ne copie que le premier
 *  niveau), et le contenu d'un fichier se retrouverait dans le suivant. */
function emptyDocument(): Omit<CanonicalCADDocument, "sourceFormat" | "producedBy"> {
  return { formatVersion: "1.0", units: "unknown", layers: [], lines: [], polylines: [], arcs: [], blocks: [], texts: [], dimensions: [], walls: [], doors: [], windows: [], levels: [], spaces: [], elements: [], metadata: {}, warnings: [] };
}

/** Construit un document canonique complet à partir de ce qu'un adapter a RÉELLEMENT lu. Tout ce
 *  qui n'est pas fourni reste vide — jamais rempli par défaut avec des données plausibles. */
export function createCanonicalDocument(input: Partial<CanonicalCADDocument> & { sourceFormat: string; producedBy: string }): CanonicalCADDocument {
  return { ...emptyDocument(), ...input };
}

export interface CanonicalSummary {
  layers: number; lines: number; polylines: number; arcs: number; blocks: number; texts: number; dimensions: number;
  walls: number; doors: number; windows: number; levels: number; spaces: number; elements: number;
  /** `true` si le document porte une sémantique de bâtiment (murs/ouvertures/niveaux), et pas
   *  seulement des traits. C'est ce qui distingue un IFC d'un DXF de dessin. */
  semantic: boolean;
  geometry: boolean;
}

export function canonicalSummary(document: CanonicalCADDocument): CanonicalSummary {
  const semantic = document.walls.length > 0 || document.doors.length > 0 || document.windows.length > 0 || document.levels.length > 0 || document.spaces.length > 0;
  const geometry = document.lines.length > 0 || document.polylines.length > 0 || document.arcs.length > 0;
  return {
    layers: document.layers.length, lines: document.lines.length, polylines: document.polylines.length, arcs: document.arcs.length,
    blocks: document.blocks.length, texts: document.texts.length, dimensions: document.dimensions.length,
    walls: document.walls.length, doors: document.doors.length, windows: document.windows.length, levels: document.levels.length,
    spaces: document.spaces.length, elements: document.elements.length,
    semantic, geometry,
  };
}

export interface CADBounds { minX: number; minY: number; maxX: number; maxY: number }

/** Emprise réelle du dessin, tous types d'entités confondus. `null` quand le document ne porte
 *  aucun point — il n'y a alors rien à cadrer. */
export function canonicalBounds(document: CanonicalCADDocument): CADBounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (point: CADPoint | undefined): void => {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
  };
  for (const line of document.lines) { visit(line.start); visit(line.end); }
  for (const polyline of document.polylines) polyline.points.forEach(visit);
  // L'emprise d'un arc, c'est son cercle englobant : son centre seul laisserait sortir le tracé.
  for (const arc of document.arcs) { visit({ x: arc.center.x - arc.radius, y: arc.center.y - arc.radius }); visit({ x: arc.center.x + arc.radius, y: arc.center.y + arc.radius }); }
  for (const block of document.blocks) visit(block.position);
  for (const text of document.texts) visit(text.position);
  for (const dimension of document.dimensions) { visit(dimension.start); visit(dimension.end); }
  for (const wall of document.walls) { visit(wall.start); visit(wall.end); }
  for (const opening of [...document.doors, ...document.windows]) visit(opening.position);
  for (const space of document.spaces) { space.polygon.forEach(visit); visit(space.position); }
  for (const element of document.elements) { element.polygon?.forEach(visit); visit(element.position); }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/** Translate TOUT le dessin d'un même vecteur, dans ses propres unités. C'est un changement de
 *  repère, jamais une déformation : aucune distance, aucun angle, aucune surface ne change. */
export function translateCanonicalDocument(document: CanonicalCADDocument, offset: { x: number; y: number }): CanonicalCADDocument {
  if (offset.x === 0 && offset.y === 0) return document;
  const move = <T extends CADPoint>(point: T): T => ({ ...point, x: point.x + offset.x, y: point.y + offset.y });
  const moveOptional = (point: CADPoint | undefined): CADPoint | undefined => (point ? move(point) : undefined);
  return {
    ...document,
    fills: document.fills?.map(fill => ({ ...fill, points: fill.points.map(move) })),
    lines: document.lines.map((line) => ({ ...line, start: move(line.start), end: move(line.end) })),
    polylines: document.polylines.map((polyline) => ({ ...polyline, points: polyline.points.map(move) })),
    arcs: document.arcs.map((arc) => ({ ...arc, center: move(arc.center) })),
    blocks: document.blocks.map((block) => ({ ...block, position: move(block.position) })),
    texts: document.texts.map((text) => ({ ...text, position: move(text.position) })),
    dimensions: document.dimensions.map((dimension) => ({ ...dimension, ...(dimension.start ? { start: moveOptional(dimension.start) as CADPoint } : {}), ...(dimension.end ? { end: moveOptional(dimension.end) as CADPoint } : {}) })),
    walls: document.walls.map((wall) => ({ ...wall, start: move(wall.start), end: move(wall.end) })),
    doors: document.doors.map((opening) => ({ ...opening, position: move(opening.position) })),
    windows: document.windows.map((opening) => ({ ...opening, position: move(opening.position) })),
    spaces: document.spaces.map((space) => ({ ...space, polygon: space.polygon.map(move), ...(space.position ? { position: move(space.position) } : {}) })),
    elements: document.elements.map((element) => ({ ...element, ...(element.polygon ? { polygon: element.polygon.map(move) } : {}), ...(element.position ? { position: move(element.position) } : {}) })),
  };
}

export function hasUsableContent(document: CanonicalCADDocument): boolean {
  const summary = canonicalSummary(document);
  return summary.semantic || summary.geometry;
}
