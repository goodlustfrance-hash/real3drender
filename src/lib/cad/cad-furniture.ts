// LE MOBILIER DESSINÉ SUR UN PLAN CAD.
//
// Un plan d'aménagement dessine ses tables, ses chaises et ses banquettes. L'application les
// écartait — à raison : promus en murs, ils donnaient un bâtiment fait de canapés — puis n'en faisait
// plus rien. La maquette sortait vide, à meubler entièrement à la main, alors que l'implantation
// était sur le plan.
//
// Ce module lit ce qui se reconnaît SANS ambiguïté :
//
//   - TABLE RONDE : un cercle de 50 cm à 2,20 m de diamètre, hors calques de murs et de menuiseries.
//     Trois cercles concentriques ou plus sont un symbole (bouche de soufflage, siphon), pas une table ;
//   - MEUBLE NOMMÉ : une insertion de bloc dont le NOM dit ce qu'elle est (« FAUTEUIL EXT »,
//     « CHAISE », « CANAPE 3P », « TABLE 180 », « LIT 160 »). C'est le dessinateur qui l'a nommé ;
//     ses dimensions sont mesurées sur le bloc développé, à l'emplacement de chaque insertion.
//
// CE QU'IL NE FAIT PLUS. Deviner un siège à sa seule taille sur un calque « mobilier » : sur le plan
// qui a servi de recette, ce calque portait les cuvettes de WC — de la taille exacte d'une chaise —
// et onze toilettes devenaient onze chaises.
//
// Il rend une position, une orientation et des dimensions MESURÉES. Le modèle 3D posé à cet
// emplacement vient du catalogue (voir lib/3d/drawn-furniture.ts) : c'est une proposition, que
// l'utilisateur déplace, remplace ou supprime comme tout autre meuble.
import type { CADPoint, CanonicalCADDocument } from "./canonical-cad.ts";
import type { LayerFilter } from "./cad-layers.ts";

export type DrawnFurnitureKind = "round-table" | "table" | "chair" | "armchair" | "sofa" | "bed";

export interface DrawnFurniture {
  id: string;
  kind: DrawnFurnitureKind;
  /** Centre, dans le repère et l'unité du plan. */
  position: { x: number; y: number };
  /** Orientation dans le plan, en radians : l'axe de la largeur. */
  rotationZ: number;
  /** Dimensions mesurées, en mètres. */
  width: number;
  depth: number;
  levelId?: string;
}

const MIN_TABLE_DIAMETER_M = 0.5;
const MAX_TABLE_DIAMETER_M = 2.2;
/** Portée à laquelle une chaise se tourne vers une table. */
const FACING_M = 1.2;
const MAX_ITEMS = 400;

const round = (value: number) => Math.round(value * 1000) / 1000;

function roundTables(document: CanonicalCADDocument, accept: (layer: string) => boolean, metre: number): DrawnFurniture[] {
  const tables: DrawnFurniture[] = [];
  const circles: Array<{ x: number; y: number; diameter: number }> = [];
  for (const polyline of document.polylines) {
    if (!polyline.closed || polyline.points.length < 8 || !accept(polyline.layer)) continue;
    const cx = polyline.points.reduce((sum, point) => sum + point.x, 0) / polyline.points.length;
    const cy = polyline.points.reduce((sum, point) => sum + point.y, 0) / polyline.points.length;
    const radii = polyline.points.map((point) => Math.hypot(point.x - cx, point.y - cy));
    const radius = radii.reduce((sum, value) => sum + value, 0) / radii.length;
    // Un cercle, pas un ovale ni un contour quelconque : tous ses points à 3 % du même rayon.
    if (radius === 0 || radii.some((value) => Math.abs(value - radius) > radius * 0.03)) continue;
    const diameter = radius * 2 * metre;
    if (diameter < 0.08 || diameter > MAX_TABLE_DIAMETER_M) continue;
    circles.push({ x: cx, y: cy, diameter });
  }
  // Les cercles de même centre vont ensemble. Deux (plateau et pied) font UNE table, la plus
  // grande ; trois ou plus sont un symbole technique, écarté.
  for (const circle of circles) {
    const same = circles.filter((other) => Math.hypot(other.x - circle.x, other.y - circle.y) * metre < 0.1);
    const distinct = new Set(same.map((other) => Math.round(other.diameter * 20))).size;
    if (distinct >= 3) continue;
    const diameter = Math.max(...same.map((other) => other.diameter));
    if (diameter < MIN_TABLE_DIAMETER_M || diameter > MAX_TABLE_DIAMETER_M) continue;
    if (tables.some((table) => Math.hypot(table.position.x - circle.x, table.position.y - circle.y) * metre < 0.1)) continue;
    tables.push({ id: `drawn-table-${tables.length}`, kind: "round-table", position: { x: circle.x, y: circle.y }, rotationZ: 0, width: round(diameter), depth: round(diameter) });
  }
  return tables;
}

interface Stroke { a: CADPoint; b: CADPoint }

/** Ce que le NOM d'un bloc dit du meuble, dans les langues où les plans sont dessinés. L'ordre
 *  compte : « table de chevet » n'est pas une table de repas, « fauteuil » n'est pas une chaise. */
const NAMED: Array<{ pattern: RegExp; kind: Exclude<DrawnFurnitureKind, "round-table"> | null }> = [
  { pattern: /chevet|nightstand|console|basse|coffee|appoint|side[\s_-]*table|bureau|desk|plan[\s_-]*de[\s_-]*travail|[ée]vier|sink|lavabo|vasque|baignoire|bath|douche|shower|\bwc\b|toilet|cuvette/i, kind: null },
  { pattern: /canap|sofa|sof[aá]\b|couch|divan|banquette/i, kind: "sofa" },
  { pattern: /faute[a-z]*l|armchair|sill[oó]n|sessel|poltron|berg[eè]re|lounge/i, kind: "armchair" },
  { pattern: /chaise|chair|\bsillas?\b|stuhl|\bsedi[ae]\b|\bstoel|tabouret|stool/i, kind: "chair" },
  { pattern: /\blits?\b|\bbeds?\b|\bcamas?\b|\bbett\b|\bletto\b/i, kind: "bed" },
  { pattern: /\btables?\b|\bmesas?\b|\btisch\b|\btavol[oi]\b|\btafel\b/i, kind: "table" },
];

export function furnitureKindOfBlock(name: string): Exclude<DrawnFurnitureKind, "round-table"> | null {
  const cleaned = name.replace(/[_.]+/g, " ");
  for (const rule of NAMED) if (rule.pattern.test(cleaned)) return rule.kind;
  return null;
}

/** Dimensions plausibles d'un meuble de chaque nature (m) : un bloc mal nommé, ou qui contient
 *  toute une salle, n'est pas posé. [petit côté min, petit côté max, grand côté min, grand côté max]. */
const PLAUSIBLE: Record<Exclude<DrawnFurnitureKind, "round-table">, [number, number, number, number]> = {
  chair: [0.3, 0.75, 0.35, 0.85],
  armchair: [0.45, 1.2, 0.5, 1.3],
  sofa: [0.6, 1.3, 1.1, 4],
  bed: [0.7, 2.2, 1.8, 2.3],
  table: [0.5, 1.6, 0.6, 4],
};

function namedFurniture(document: CanonicalCADDocument, metre: number, tables: DrawnFurniture[]): DrawnFurniture[] {
  // Chaque INSERTION est un meuble : ses traits développés partagent l'identifiant de l'insertion
  // (voir dxf-native.ts), et portent le nom du bloc.
  const groups = new Map<string, { kind: Exclude<DrawnFurnitureKind, "round-table">; strokes: Stroke[] }>();
  const add = (id: string, block: string | undefined, strokes: Stroke[]) => {
    if (!block || !id.includes("/")) return;
    const kind = furnitureKindOfBlock(block);
    if (!kind) return;
    const key = id.slice(0, id.indexOf("/"));
    const group = groups.get(key);
    if (group) group.strokes.push(...strokes); else groups.set(key, { kind, strokes: [...strokes] });
  };
  for (const line of document.lines) add(line.id, line.block, [{ a: line.start, b: line.end }]);
  for (const polyline of document.polylines) {
    const points = polyline.closed && polyline.points.length > 2 ? [...polyline.points, polyline.points[0]] : polyline.points;
    add(polyline.id, polyline.block, points.slice(1).map((point, index) => ({ a: points[index], b: point })));
  }
  const items: DrawnFurniture[] = [];
  for (const [key, group] of groups) {
    if (group.strokes.length < 2) continue;
    // L'emprise est mesurée dans l'axe du plus long trait du bloc : un meuble posé de biais garde
    // ses vraies dimensions.
    const longest = group.strokes.reduce((best, stroke) => (Math.hypot(stroke.b.x - stroke.a.x, stroke.b.y - stroke.a.y) > Math.hypot(best.b.x - best.a.x, best.b.y - best.a.y) ? stroke : best));
    const length = Math.hypot(longest.b.x - longest.a.x, longest.b.y - longest.a.y);
    if (length === 0) continue;
    const ux = (longest.b.x - longest.a.x) / length, uy = (longest.b.y - longest.a.y) / length;
    const ends = group.strokes.flatMap((stroke) => [stroke.a, stroke.b]);
    const along = ends.map((point) => point.x * ux + point.y * uy), across = ends.map((point) => -point.x * uy + point.y * ux);
    const spanAlong = (Math.max(...along) - Math.min(...along)) * metre, spanAcross = (Math.max(...across) - Math.min(...across)) * metre;
    const midAlong = (Math.max(...along) + Math.min(...along)) / 2, midAcross = (Math.max(...across) + Math.min(...across)) / 2;
    const centre = { x: midAlong * ux - midAcross * uy, y: midAlong * uy + midAcross * ux };
    const wide = Math.max(spanAlong, spanAcross), narrow = Math.min(spanAlong, spanAcross);
    const [minNarrow, maxNarrow, minWide, maxWide] = PLAUSIBLE[group.kind];
    if (narrow < minNarrow || narrow > maxNarrow || wide < minWide || wide > maxWide) continue;
    // L'axe de la LARGEUR est le grand côté. Un siège regarde la table la plus proche quand il y
    // en a une à portée : c'est elle qui dit de quel côté est son assise.
    let rotation = spanAlong >= spanAcross ? Math.atan2(uy, ux) : Math.atan2(ux, -uy);
    if (group.kind === "chair" || group.kind === "armchair") {
      const table = tables.map((candidate) => ({ candidate, distance: Math.hypot(candidate.position.x - centre.x, candidate.position.y - centre.y) * metre }))
        .filter((entry) => entry.distance <= FACING_M + entry.candidate.width / 2).sort((first, second) => first.distance - second.distance)[0];
      if (table) rotation = Math.atan2(table.candidate.position.y - centre.y, table.candidate.position.x - centre.x) - Math.PI / 2;
    }
    items.push({ id: `drawn-${group.kind}-${key}`, kind: group.kind, position: centre, rotationZ: round(rotation), width: round(wide), depth: round(narrow) });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

/** Le mobilier dessiné sur un niveau. `document` : le dessin du niveau AVANT filtrage des calques,
 *  déjà recadré dans le repère du plan ; `metre` : mètres par unité du document. */
export function cadFurniture(document: CanonicalCADDocument, filter: LayerFilter, metre: number): DrawnFurniture[] {
  // Les cercles sont cherchés hors des calques de bâtiment et d'annotation.
  const loose = (layer: string) => { const role = filter.role(layer); return role === "furniture" || role === "other"; };
  const tables = roundTables(document, loose, metre);
  const toPlan = (item: DrawnFurniture): DrawnFurniture => ({ ...item, position: { x: round(item.position.x * metre), y: round(item.position.y * metre) } });
  return [...tables, ...namedFurniture(document, metre, tables)].slice(0, MAX_ITEMS).map(toPlan);
}
