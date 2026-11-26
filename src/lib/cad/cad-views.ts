// Détection des VUES et RÉGIONS d'un fichier CAD (tickets « DWG PROFESSIONNEL : DÉTECTION DES VUES »
// et « MOTEUR GÉNÉRAL PLAN → ARCHITECTURE → 3D »).
//
// Le problème réel : une planche d'architecte porte couramment plusieurs dessins côte à côte — le
// plan du rez-de-chaussée, celui de l'étage, la terrasse, les fondations, les façades, les coupes,
// les détails, souvent plusieurs COPIES des mêmes plans sur plusieurs cartouches. Les convertir en
// bloc produit un « bâtiment » fait de dizaines d'îlots extrudés dans le vide.
//
// Ce module est PUR (aucune lecture disque, aucun réseau, aucun appel IA) et ne décide jamais seul :
// il PROPOSE des régions, avec ce qui a produit la proposition (un titre lu dans le fichier, un
// layout, des calques), repère les copies d'un même dessin, et laisse l'utilisateur corriger.
//
//   1. les LAYOUTS / espaces de présentation quand le fichier en porte (espace papier) ;
//   2. les GROUPES SPATIAUX distincts : des dessins séparés par du vide sur la planche — le vide est
//      mesuré en MÈTRES quand le fichier déclare son unité, jamais en proportion d'une planche
//      dont la taille ne dit rien de l'écart entre deux dessins ;
//   3. rien du tout — un seul dessin, et le parcours reste simple et automatique.
//
// Le rôle proposé vient des TITRES réellement écrits sur la planche, dans la langue du dessinateur
// (« GROUND FLOOR », « PLANTA BAJA », « COUPE A-A », « FACHADA PRINCIPAL »). Deux règles apprises
// du DOCUMENT LUI-MÊME, jamais d'un fichier connu :
//   - où ce dessinateur écrit ses titres (dessous, dessus, à côté) : la position observée sur les
//     dessins sans ambiguïté départage ceux où deux titres sont à égale distance ;
//   - les copies d'un même dessin portent le même rôle : un titre mal rattaché sur une copie est
//     corrigé par le vote de ses copies.
import { CAD_UNIT_TO_METERS, canonicalBounds, type CADBounds, type CADPoint, type CADSpace, type CanonicalCADDocument } from "./canonical-cad.ts";
import { layerFilterOf } from "./cad-layers.ts";

export type CADViewRole = "floor_plan" | "roof_plan" | "site_plan" | "elevation" | "section" | "foundation" | "detail" | "unknown";

/** Niveau visé quand le titre le dit (« GROUND FLOOR » -> 0). Volontairement identique aux niveaux
 *  d'un ProjectDocument, pour que la vue puisse en devenir un sans traduction. */
export type CADViewLevel = number | "roof" | "roof_terrace" | null;

export interface CADViewCounts { lines: number; polylines: number; arcs: number; blocks: number; texts: number; dimensions: number }

export interface CADView {
  id: string;
  /** Nom affiché : le titre lu sur la planche, sinon le layout, sinon « Vue n ». */
  name: string;
  origin: "layout" | "cluster" | "document";
  space: CADSpace;
  bounds: CADBounds;
  role: CADViewRole;
  level: CADViewLevel;
  /** Confiance de la PROPOSITION de rôle, 0 à 1. Basse = l'interface demande au lieu d'affirmer. */
  confidence: number;
  /** Ce qui a produit la proposition, en clair. Jamais vide. */
  reason: string;
  /** Titres réellement lus dans cette vue (les plus grands textes), conservés tels quels. */
  titles: string[];
  /** Le CADRE de planche qui contient ce dessin, quand la planche en trace : c'est dans ce cadre
   *  que vivent aussi le jardin, la piscine et les terrasses dessinés autour du bâtiment. */
  frame?: CADBounds;
  layers: string[];
  counts: CADViewCounts;
  /** Identifiants des entités de géométrie de cette vue : c'est la PROVENANCE exacte, elle permet
   *  d'extraire la vue sans jamais re-deviner son emprise. */
  entityIds: string[];
  /** Identifiant de la vue dont celle-ci est une COPIE (même géométrie de bâtiment ailleurs sur la
   *  planche). Une copie n'est jamais extrudée en plus de l'original. */
  duplicateOf?: string;
}

// --- Titres ------------------------------------------------------------------------------------

interface TitleRule { pattern: RegExp; role: CADViewRole; level: CADViewLevel; confidence: number }

// Les titres d'un dessin sont remarquablement stables d'une agence à l'autre. Une correspondance ici
// vaut une proposition FORTE : c'est le dessinateur lui-même qui a écrit ce que représente le dessin.
// L'ordre compte : un plan de STRUCTURE de la dalle de toiture n'est pas le plan de la toiture, et
// un plan de FONDATIONS n'est pas un niveau habitable.
const TITLE_RULES: TitleRule[] = [
  { pattern: /cimentaci|fondations?\b|foundation|funda[cç][aã]o|fondazion|fundament|基础|桩基|地基/i, role: "foundation", level: null, confidence: 0.88 },
  { pattern: /estructural|structural|ferraillage|coffrage|\barmado\b|tragwerk|结构/i, role: "detail", level: null, confidence: 0.8 },
  { pattern: /terrasse[\s_-]*(de[\s_-]*)?toit|roof[\s_-]*terrace|\bazotea\b|terraza[\s_-]*(de[\s_-]*)?techo|屋顶花园|屋面花园/i, role: "roof_plan", level: "roof_terrace", confidence: 0.9 },
  { pattern: /\btoiture\b|roof[\s_-]*plan|\bcouverture\b|\broof\b|planta[\s_-]*de[\s_-]*techos?|\bcubiertas?\b|telhado|\bcobertura\b|\btetto\b|copertura|dachaufsicht|\bdach\b|屋面|屋顶/i, role: "roof_plan", level: "roof", confidence: 0.88 },
  { pattern: /plan[\s_-]*(de[\s_-]*)?masse|site[\s_-]*plan|plot[\s_-]*plan|\bcadastre\b|\bsituation\b|\bimplantation\b|\bconjunto\b|localizaci[oó]n|ubicaci[oó]n|lotificaci|emplazamiento|\bcroquis\b|implanta[cç][aã]o|planimetr|lageplan|总平面|区位/i, role: "site_plan", level: null, confidence: 0.88 },
  { pattern: /fa[cç]ade|elevation|\bpignon\b|fachada|alzado|elevaci[oó]n|prospetto|ansicht|\bgevel|立面/i, role: "elevation", level: null, confidence: 0.9 },
  { pattern: /\bcoupe\b|cross[\s_-]*section|\bsection\b(?!\s*plan)|\bcorte\b|secci[oó]n|sezione|schnitt|doorsnede|剖面|断面/i, role: "section", level: null, confidence: 0.9 },
  { pattern: /sous[\s_-]*sol|\bbasement\b|\bcave\b|\bR-1\b|s[oó]tano|subsuelo|keller|seminterrato|地下室/i, role: "floor_plan", level: -1, confidence: 0.88 },
  // LA MEZZANINE est un niveau à part, au-dessus de celui qui la porte. Placée AVANT le
  // rez-de-chaussée : « RDC — PLAN MEZZANINE » est le plan de la mezzanine, pas une copie du RDC.
  { pattern: /mezzanine|\bmezanine\b|entresol|entrepiso|entresuelo|soppalco|zwischengeschoss|tussenverdieping/i, role: "floor_plan", level: 1, confidence: 0.85 },
  { pattern: /ground[\s_-]*floor|rez[\s_-]*de[\s_-]*chauss|\brdc\b|\bR\+?0\b|niveau[\s_-]*0|level[\s_-]*0|planta[\s_-]*baja|t[eé]rreo|piano[\s_-]*terra|erdgeschoss|begane[\s_-]*grond|首层|一层/i, role: "floor_plan", level: 0, confidence: 0.9 },
  { pattern: /first[\s_-]*floor|\bR\+?1\b|1(er|re|st)?[\s_-]*[ée]tage|[ée]tage[\s_-]*1\b|niveau[\s_-]*1|level[\s_-]*1|planta[\s_-]*alta|piso[\s_-]*1\b|primer[\s_-]*(piso|nivel)|1er\.?[\s_-]*(piso|nivel)|primeiro[\s_-]*(andar|pavimento)|primo[\s_-]*piano|obergeschoss|eerste[\s_-]*verdieping|二层/i, role: "floor_plan", level: 1, confidence: 0.9 },
  { pattern: /second[\s_-]*floor|\bR\+?2\b|2(e|nd|ème|eme)?[\s_-]*[ée]tage|[ée]tage[\s_-]*2\b|niveau[\s_-]*2|level[\s_-]*2|piso[\s_-]*2\b|segundo[\s_-]*(piso|nivel|andar)|2do\.?[\s_-]*(piso|nivel)|secondo[\s_-]*piano|三层/i, role: "floor_plan", level: 2, confidence: 0.9 },
  { pattern: /third[\s_-]*floor|\bR\+?3\b|3(e|rd|ème|eme)?[\s_-]*[ée]tage|[ée]tage[\s_-]*3\b|niveau[\s_-]*3|level[\s_-]*3|piso[\s_-]*3\b|tercer[\s_-]*(piso|nivel)|terzo[\s_-]*piano|四层/i, role: "floor_plan", level: 3, confidence: 0.9 },
  // « PLAN ÉTAGE » SANS NUMÉRO : sur une maison à un étage, c'est LE premier étage. Placé après les
  // étages numérotés, qui l'emportent toujours ; deux plans qui se disent tous deux niveau 1 sont
  // signalés par decideRegions. Ni « étages » (plan des étages) ni « étagère » ne passent.
  { pattern: /(?<![A-Za-zÀ-ÿ])[ée]tage(?![A-Za-zÀ-ÿ])|upper[\s_-]*floor/i, role: "floor_plan", level: 1, confidence: 0.85 },
  { pattern: /\bd[ée]tails?\b|\bdetails?\b|nomenclature|schedule|\bcartouche\b|\bl[ée]gende\b|\bdetalles?\b|dettagli|detalhes?|详图|大样|节点|做法/i, role: "detail", level: null, confidence: 0.7 },
  { pattern: /\bplan\b|\bfloor\b|\bniveau\b|\bplanta\b|\bplano\b|\bpianta\b|grundriss|平面/i, role: "floor_plan", level: null, confidence: 0.5 },
];

/** Nettoie un texte CAD de son formatage MTEXT (« \pxqc;SALON\P3,2 x 4,1 ») : ces codes ne sont pas
 *  du contenu, et laissés tels quels ils empêchent toute reconnaissance de titre. */
export function plainCadText(value: string): string {
  return value
    // Bascules de soulignement, surlignement et barré : des codes SANS point-virgule, collés au mot
    // qu'ils décorent (« \\LRDC » est « RDC » souligné). Retirés d'abord — laissés, ils collaient un
    // « L » au titre et « RDC » n'était plus reconnu comme un niveau.
    .replace(/\\[LlOoKk]/g, "")
    .replace(/\\[A-Za-z][^;\\]*;/g, " ")
    .replace(/\\P|\\~/g, " ")
    .replace(/[{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const MAX_TITLE_LENGTH = 90;

export function roleFromTitle(title: string): { role: CADViewRole; level: CADViewLevel; confidence: number } | null {
  const text = plainCadText(title);
  // UN TITRE EST COURT. Une note de plusieurs phrases qui cite un lieu (« prévoir l'emplacement des
  // unités dans la cave ») n'intitule aucun dessin — elle faisait d'un rez-de-chaussée un sous-sol.
  if (text.length > MAX_TITLE_LENGTH) return null;
  for (const rule of TITLE_RULES) if (rule.pattern.test(text)) return { role: rule.role, level: rule.level, confidence: rule.confidence };
  return null;
}

// --- Groupes spatiaux --------------------------------------------------------------------------

interface Segment { id: string; x1: number; y1: number; x2: number; y2: number; layer: string }

function segmentsOf(document: CanonicalCADDocument, space: CADSpace): Segment[] {
  const inSpace = (entitySpace: CADSpace | undefined) => (entitySpace ?? "model") === space;
  const segments: Segment[] = [];
  for (const line of document.lines) if (inSpace(line.space)) segments.push({ id: line.id, x1: line.start.x, y1: line.start.y, x2: line.end.x, y2: line.end.y, layer: line.layer });
  for (const polyline of document.polylines) {
    if (!inSpace(polyline.space)) continue;
    for (let index = 1; index < polyline.points.length; index += 1) {
      segments.push({ id: polyline.id, x1: polyline.points[index - 1].x, y1: polyline.points[index - 1].y, x2: polyline.points[index].x, y2: polyline.points[index].y, layer: polyline.layer });
    }
  }
  for (const arc of document.arcs) {
    if (!inSpace(arc.space)) continue;
    segments.push({ id: arc.id, x1: arc.center.x - arc.radius, y1: arc.center.y - arc.radius, x2: arc.center.x + arc.radius, y2: arc.center.y + arc.radius, layer: arc.layer });
  }
  return segments;
}

/** Écart, en proportion de la diagonale de la planche, au-delà duquel deux traits n'appartiennent
 *  plus au même dessin, quand l'unité du fichier est inconnue. */
const GAP_RATIO = 0.02;
/** Le même écart en MÈTRES quand l'unité est connue : deux dessins d'une planche sont séparés d'au
 *  moins un mètre dans l'espace modèle, et les murs d'un même plan se touchent. */
const REGION_GAP_M = 1;
const MAX_VIEWS = 80;
const MIN_SEGMENTS_PER_VIEW = 6;
/** Un fragment plus petit (flèche du nord, échelle graphique) n'est pas un dessin. */
const MIN_VIEW_DIAGONAL_M = 2;
/** Deux dessins dont la géométrie de bâtiment coïncide à ce point sont deux copies. */
const DUPLICATE_SIMILARITY = 0.8;

function clusterSegments(segments: Segment[], gap: number): Segment[][] {
  const cells = new Map<string, number[]>();
  const key = (cx: number, cy: number) => `${cx}|${cy}`;
  segments.forEach((segment, index) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(segment.x2 - segment.x1, segment.y2 - segment.y1) / gap));
    for (let step = 0; step <= steps; step += 1) {
      const x = segment.x1 + ((segment.x2 - segment.x1) * step) / steps;
      const y = segment.y1 + ((segment.y2 - segment.y1) * step) / steps;
      const cell = key(Math.floor(x / gap), Math.floor(y / gap));
      const bucket = cells.get(cell);
      if (bucket) bucket.push(index); else cells.set(cell, [index]);
    }
  });
  const visited = new Set<string>();
  const groups: Segment[][] = [];
  for (const start of cells.keys()) {
    if (visited.has(start)) continue;
    visited.add(start);
    const stack = [start];
    const members = new Set<number>();
    while (stack.length > 0) {
      const current = stack.pop() as string;
      for (const index of cells.get(current) ?? []) members.add(index);
      const [cx, cy] = current.split("|").map(Number);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const neighbour = key(cx + dx, cy + dy);
          if (cells.has(neighbour) && !visited.has(neighbour)) { visited.add(neighbour); stack.push(neighbour); }
        }
      }
    }
    groups.push([...members].map((index) => segments[index]));
  }
  return groups;
}

function boundsOfSegments(segments: Segment[]): CADBounds {
  // Boucle plutôt qu'étalement : un dessin réel dépasse les ~100 000 arguments que la pile accepte.
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const segment of segments) {
    bounds.minX = Math.min(bounds.minX, segment.x1, segment.x2); bounds.maxX = Math.max(bounds.maxX, segment.x1, segment.x2);
    bounds.minY = Math.min(bounds.minY, segment.y1, segment.y2); bounds.maxY = Math.max(bounds.maxY, segment.y1, segment.y2);
  }
  return bounds;
}

function contains(bounds: CADBounds, point: CADPoint, margin: number): boolean {
  return point.x >= bounds.minX - margin && point.x <= bounds.maxX + margin && point.y >= bounds.minY - margin && point.y <= bounds.maxY + margin;
}

const insideBounds = (inner: CADBounds, outer: CADBounds, margin: number) => inner.minX >= outer.minX - margin && inner.maxX <= outer.maxX + margin && inner.minY >= outer.minY - margin && inner.maxY <= outer.maxY + margin;

const distanceToBounds = (bounds: CADBounds, point: CADPoint) => Math.hypot(Math.max(0, bounds.minX - point.x, point.x - bounds.maxX), Math.max(0, bounds.minY - point.y, point.y - bounds.maxY));

type Side = "inside" | "below" | "above" | "left" | "right";

/** Où un texte se trouve par rapport à un dessin (repère CAD : y vers le haut). */
function sideOf(bounds: CADBounds, point: CADPoint): Side {
  const dx = Math.max(bounds.minX - point.x, point.x - bounds.maxX, 0);
  const dy = Math.max(bounds.minY - point.y, point.y - bounds.maxY, 0);
  if (dx === 0 && dy === 0) return "inside";
  if (dy >= dx) return point.y < bounds.minY ? "below" : "above";
  return point.x < bounds.minX ? "left" : "right";
}

// --- Cadres ------------------------------------------------------------------------------------

/** LES CADRES D'UNE PLANCHE : bordures de feuille, quatre longs traits d'équerre ou un rectangle
 *  fermé, dont chacun range un ou plusieurs dessins et leur titre. Un titre écrit dans un cadre
 *  légende les dessins de CE cadre — jamais celui du cadre voisin, même plus proche en distance
 *  (mesuré sur une planche réelle à trois cadres : le titre « plan ETAGE », posé en bas à gauche de
 *  son cadre, était plus près du rez-de-chaussée voisin que de l'étage, et le titre du
 *  rez-de-chaussée plus près du sous-sol que le sien). Un rectangle ne vaut cadre que s'il contient
 *  vraiment un dessin, avec de la marge, et qu'aucun dessin ne le chevauche : le contour d'un
 *  bâtiment rectangulaire n'en est jamais un. Rendus seulement quand la planche en compte au moins
 *  deux — un cadre unique ne départage rien. */
export function sheetFrames(document: CanonicalCADDocument, space: CADSpace, drawings: CADBounds[], minSide: number): CADBounds[] {
  const horizontal: Array<{ y: number; x1: number; x2: number }> = [];
  const vertical: Array<{ x: number; y1: number; y2: number }> = [];
  const edge = (a: CADPoint, b: CADPoint) => {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (!(length >= minSide)) return;
    if (Math.abs(dy) <= length * 0.002) horizontal.push({ y: (a.y + b.y) / 2, x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x) });
    else if (Math.abs(dx) <= length * 0.002) vertical.push({ x: (a.x + b.x) / 2, y1: Math.min(a.y, b.y), y2: Math.max(a.y, b.y) });
  };
  for (const line of document.lines) if ((line.space ?? "model") === space) edge(line.start, line.end);
  for (const polyline of document.polylines) {
    if ((polyline.space ?? "model") !== space) continue;
    const points = polyline.closed && polyline.points.length > 2 ? [...polyline.points, polyline.points[0]] : polyline.points;
    for (let index = 1; index < points.length; index += 1) edge(points[index - 1], points[index]);
  }
  if (horizontal.length < 2 || vertical.length < 2 || horizontal.length * horizontal.length * vertical.length > 4_000_000) return [];
  const rectangles: CADBounds[] = [];
  for (const bottom of horizontal) {
    for (const top of horizontal) {
      if (top.y - bottom.y < minSide) continue;
      const minX = Math.max(bottom.x1, top.x1), maxX = Math.min(bottom.x2, top.x2);
      const width = maxX - minX;
      if (width < minSide || width < (bottom.x2 - bottom.x1) * 0.9 || width < (top.x2 - top.x1) * 0.9) continue;
      const tolerance = Math.min(width, top.y - bottom.y) * 0.01;
      const side = (x: number) => vertical.some((candidate) => Math.abs(candidate.x - x) <= tolerance && candidate.y1 <= bottom.y + tolerance && candidate.y2 >= top.y - tolerance);
      if (side(minX) && side(maxX)) rectangles.push({ minX, minY: bottom.y, maxX, maxY: top.y });
    }
  }
  const framed = rectangles.map((frame) => {
    const margin = Math.min(frame.maxX - frame.minX, frame.maxY - frame.minY) * 0.02;
    const inside = (bounds: CADBounds) => bounds.minX >= frame.minX + margin && bounds.maxX <= frame.maxX - margin && bounds.minY >= frame.minY + margin && bounds.maxY <= frame.maxY - margin;
    const outside = (bounds: CADBounds) => bounds.maxX <= frame.minX || bounds.minX >= frame.maxX || bounds.maxY <= frame.minY || bounds.minY >= frame.maxY;
    const holds = drawings.flatMap((bounds, index) => (inside(bounds) ? [index] : []));
    return { frame, holds: holds.join(","), valid: holds.length > 0 && drawings.every((bounds) => inside(bounds) || outside(bounds)) };
  }).filter((entry) => entry.valid);
  // Double bordure (trait extérieur et intérieur d'une même feuille, qui rangent les MÊMES
  // dessins) : on garde la plus serrée. Deux cadres imbriqués qui rangent des dessins différents
  // restent tous les deux, et chaque point prend le plus serré (frameOf).
  const area = (bounds: CADBounds) => (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
  const distinct = framed.filter((entry) => !framed.some((other) => other !== entry && other.holds === entry.holds && insideBounds(other.frame, entry.frame, 0) && area(other.frame) < area(entry.frame)));
  const unique = distinct.filter((entry, index) => !distinct.slice(0, index).some((other) => other.holds === entry.holds && area(other.frame) === area(entry.frame)));
  return unique.length >= 2 ? unique.map((entry) => entry.frame) : [];
}

/** Le cadre le plus serré qui contient entièrement une emprise (un point est une emprise nulle), ou
 *  `null` quand elle n'est dans aucun cadre. */
function frameOf(frames: CADBounds[], bounds: CADBounds | CADPoint): CADBounds | null {
  const box = "minX" in bounds ? bounds : { minX: bounds.x, maxX: bounds.x, minY: bounds.y, maxY: bounds.y };
  let best: CADBounds | null = null;
  for (const frame of frames) {
    if (!insideBounds(box, frame, 0)) continue;
    if (!best || (frame.maxX - frame.minX) * (frame.maxY - frame.minY) < (best.maxX - best.minX) * (best.maxY - best.minY)) best = frame;
  }
  return best;
}

// --- Détection ---------------------------------------------------------------------------------

function countsFor(document: CanonicalCADDocument, ids: Set<string>, bounds: CADBounds, margin: number): CADViewCounts {
  return {
    lines: document.lines.filter((line) => ids.has(line.id)).length,
    polylines: document.polylines.filter((polyline) => ids.has(polyline.id)).length,
    arcs: document.arcs.filter((arc) => ids.has(arc.id)).length,
    blocks: document.blocks.filter((block) => contains(bounds, block.position, margin)).length,
    texts: document.texts.filter((text) => contains(bounds, text.position, margin)).length,
    dimensions: document.dimensions.filter((dimension) => dimension.start !== undefined && contains(bounds, dimension.start, margin)).length,
  };
}

interface TitleCandidate { title: string; score: number; side: Side; guess: ReturnType<typeof roleFromTitle> }

/** Les textes rattachés à une vue, du plus probant au moins probant : un titre est grand, et posé
 *  dans le dessin ou juste à côté — jamais dans l'emprise d'un autre dessin. */
function titleCandidates(document: CanonicalCADDocument, bounds: CADBounds, margin: number, others: CADBounds[] = [], sheet: { frames: CADBounds[]; own: CADBounds | null } = { frames: [], own: null }): TitleCandidate[] {
  const size = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, Number.EPSILON);
  // Sur une planche À CADRES, le titre d'un dessin est cherché dans SON cadre — tout le cadre, à
  // n'importe quelle distance (le cartouche est souvent dans un coin) — et jamais dans un autre.
  const reachable = (point: CADPoint) => sheet.frames.length > 0
    ? frameOf(sheet.frames, point) === sheet.own && (sheet.own !== null || contains(bounds, point, margin))
    : contains(bounds, point, margin);
  return document.texts
    .filter((text) => reachable(text.position) && (contains(bounds, text.position, 0) || !others.some((other) => contains(other, text.position, 0))))
    .map((text) => {
      const title = plainCadText(text.value);
      // La distance punit doucement : sur une planche, le titre s'écrit SOUS les lignes de cotes,
      // à trois quarts de la taille du dessin de son emprise — le péniser huit fois laissait une
      // annotation interne (« 做法同楼梯栏杆 », 300 unités de haut, DANS le dessin) gagner contre
      // le vrai titre (« 三层平面图 », 800 unités, 9 000 unités plus bas).
      return { title, score: text.height / (1 + (distanceToBounds(bounds, text.position) / size) * 2.5), side: sideOf(bounds, text.position), guess: roleFromTitle(title) };
    })
    .filter((entry) => entry.title.length > 0)
    .sort((first, second) => second.score - first.score);
}

/** Signature de la géométrie de bâtiment d'une vue, indépendante de sa position sur la planche :
 *  chaque trait réduit à ses extrémités, relatives à l'emprise, quantifiées. */
interface Signature { segments: Array<[number, number, number, number]>; keys: Set<string> }

function signatureOf(segments: Segment[], bounds: CADBounds, quantum: number): Signature {
  const q = (value: number) => Math.floor(value / quantum);
  const result: Signature = { segments: [], keys: new Set() };
  for (const segment of segments) {
    const quantized: [number, number, number, number] = [q(segment.x1 - bounds.minX), q(segment.y1 - bounds.minY), q(segment.x2 - bounds.minX), q(segment.y2 - bounds.minY)];
    result.segments.push(quantized);
    result.keys.add(quantized.join(":"));
  }
  return result;
}

/** Part des traits d'une signature retrouvés dans l'autre, à UNE MAILLE près sur chaque extrémité et
 *  dans les deux sens de parcours : une coordonnée qui tombe pile sur une limite d'arrondi n'empêche
 *  plus de reconnaître le même trait. La similarité est la plus faible des deux parts. */
function similarityOf(first: Signature, second: Signature): number {
  const found = (segment: [number, number, number, number], keys: Set<string>) => {
    const [ax, ay, bx, by] = segment;
    for (let dax = -1; dax <= 1; dax += 1) for (let day = -1; day <= 1; day += 1) for (let dbx = -1; dbx <= 1; dbx += 1) for (let dby = -1; dby <= 1; dby += 1) {
      if (keys.has(`${ax + dax}:${ay + day}:${bx + dbx}:${by + dby}`) || keys.has(`${bx + dbx}:${by + dby}:${ax + dax}:${ay + day}`)) return true;
    }
    return false;
  };
  const share = (from: Signature, into: Signature) => from.segments.length === 0 ? 0 : from.segments.filter((segment) => found(segment, into.keys)).length / from.segments.length;
  return Math.min(share(first, second), share(second, first));
}

export interface DetectCADViewsOptions {
  /** Écart relatif de séparation des dessins. Exposé pour les tests, jamais pour deviner. */
  gapRatio?: number;
}

interface ViewDraft { id: string; space: CADSpace; bounds: CADBounds; segments: Segment[]; candidates: TitleCandidate[]; margin: number; frame: CADBounds | null }

/** Analyse la planche et propose les vues qu'elle porte RÉELLEMENT. Une seule vue = le fichier ne
 *  contient qu'un dessin : l'appelant garde alors le parcours simple et automatique. */
export function detectCADViews(document: CanonicalCADDocument, options: DetectCADViewsOptions = {}): CADView[] {
  const filter = layerFilterOf(document);
  const spaces: CADSpace[] = [];
  const hasSpace = (space: CADSpace) => segmentsOf(document, space).length > 0;
  if (hasSpace("model")) spaces.push("model");
  if (hasSpace("paper")) spaces.push("paper");
  if (spaces.length === 0) return [];

  const whole = canonicalBounds(document);
  // LA DIAGONALE QUI MESURE L'ÉCART ENTRE DESSINS EST ROBUSTE, PAS TOTALE : quelques entités
  // perdues très loin de la planche (un cadre de fenêtre, un point de bloc oublié) gonflent
  // min/max au point de rendre l'écart relatif PLUS GRAND que la planche elle-même — mesuré sur
  // un DWG réel : 180 000 unités de dessins déclarées 53 000 000 par trois entités satellites,
  // un « 2 % de la diagonale » valait alors la largeur d'un quartier et recollait tous les
  // dessins en un seul. La diagonale est prise sur les PERCENTILES des milieux des traits
  // structurels — les vrais dessins — jamais sur min/max.
  const robustDiagonalOf = (): number => {
    const midpoints: Array<[number, number]> = [];
    for (const space of spaces) {
      for (const segment of segmentsOf(document, space)) {
        if (!filter.keeps(segment.layer)) continue;
        midpoints.push([(segment.x1 + segment.x2) / 2, (segment.y1 + segment.y2) / 2]);
      }
    }
    const full = whole ? Math.hypot(whole.maxX - whole.minX, whole.maxY - whole.minY) : 0;
    if (midpoints.length < 4) return full;
    // Rejet des entités perdues par ÉCRÊTAGE AUTOUR DU CENTRE MÉDIAN : la médiane tombe dans la
    // partie dense de la planche même si elle est plurimodale (dessins en grille), et un point à
    // plus de dix fois le rayon médian n'est pas un dessin — c'est un cadre de fenêtre oublié à
    // des kilomètres. Le pourcentage seul ne suffit pas : deux traits perdus sur vingt restent
    // dans les percentiles extrêmes.
    const median = (values: number[]) => values.slice().sort((first, second) => first - second)[Math.floor(values.length / 2)];
    const centreX = median(midpoints.map((point) => point[0])), centreY = median(midpoints.map((point) => point[1]));
    const medianRadius = median(midpoints.map((point) => Math.hypot(point[0] - centreX, point[1] - centreY))) || Number.EPSILON;
    const kept = midpoints.filter((point) => Math.hypot(point[0] - centreX, point[1] - centreY) <= medianRadius * 10);
    if (kept.length < 4) return full;
    const sorted = (axis: 0 | 1) => kept.map((point) => point[axis]).sort((first, second) => first - second);
    const xs = sorted(0), ys = sorted(1);
    const at = (values: number[], share: number) => values[Math.min(values.length - 1, Math.max(0, Math.floor(values.length * share)))];
    return Math.hypot(at(xs, 0.995) - at(xs, 0.005), at(ys, 0.995) - at(ys, 0.005));
  };
  const diagonal = robustDiagonalOf();
  const metre = document.units === "unknown" ? null : CAD_UNIT_TO_METERS[document.units];
  const ratioGap = (options.gapRatio ?? GAP_RATIO) * diagonal;
  const gap = Math.max(metre ? Math.min(ratioGap, REGION_GAP_M / metre) : ratioGap, Number.EPSILON);
  // SANS UNITÉ DÉCLARÉE (le DXF d'une conversion LibreDWG n'a pas toujours son $INSUNITS), la
  // taille minimale d'un dessin ne peut pas être en mètres : elle est RELATIVE à la planche. Un
  // dessin réel occupe au moins ~7 % de la diagonale d'une planche (mesuré : 7,5 à 15 % sur une
  // planche réelle à huit dessins — un plan de TOITURE est le plus maigre, quelques murs et ses
  // cages) ; une flèche du nord ou une échelle graphique, une fraction de pour cent. Le filtre
  // garde alors sa forme « deux fois le minimum en diagonale ».
  const minDiagonal = metre ? MIN_VIEW_DIAGONAL_M / metre : diagonal * 0.035;

  // 1. DESSINS : groupes spatiaux de géométrie de bâtiment et de façade.
  const drafts: ViewDraft[] = [];
  for (const space of spaces) {
    // La géométrie de BÂTIMENT — et celle des façades et coupes, qui sont aussi des dessins — sert
    // à découper la planche : une flèche de cote ou un cadre de cartouche relie visuellement deux
    // dessins et les ferait fusionner en un seul.
    const all = segmentsOf(document, space);
    const structural = all.filter((segment) => filter.keeps(segment.layer) || filter.role(segment.layer) === "elevation");
    const segments = structural.length > 0 ? structural : all;
    let groups = clusterSegments(segments, gap).filter((group) => group.length >= MIN_SEGMENTS_PER_VIEW);
    if (groups.length === 0) groups = [segments];
    groups.sort((first, second) => second.length - first.length);
    // Un fragment isolé DANS l'emprise d'un dessin (un poteau, un escalier détaché) lui appartient.
    const merged: Array<{ segments: Segment[]; bounds: CADBounds }> = [];
    for (const group of groups) {
      const bounds = boundsOfSegments(group);
      const host = merged.find((candidate) => insideBounds(bounds, candidate.bounds, gap));
      if (host) { host.segments.push(...group); continue; }
      // … ET DANS L'AUTRE SENS : un dessin dont l'emprise CONTIENT des groupes déjà retenus les
      // reprend. Les groupes sont parcourus du plus fourni au plus maigre ; or un bloc sanitaire
      // très détaillé compte plus de traits que les murs du plan qui l'entoure (mesuré : 650
      // traits de portes et de cloisons de WC contre 85 traits de murs porteurs) — il passait
      // donc en premier, et le plan entier devenait une SECONDE vue autour de lui.
      const contained = merged.filter((candidate) => insideBounds(candidate.bounds, bounds, gap));
      if (contained.length > 0) {
        const first = merged.indexOf(contained[0]);
        const segments = [...group, ...contained.flatMap((candidate) => candidate.segments)];
        for (const candidate of contained) merged.splice(merged.indexOf(candidate), 1);
        merged.splice(first, 0, { segments, bounds });
        continue;
      }
      merged.push({ segments: group, bounds });
    }
    // LES TITRES SÛRS RATTACHENT LEURS BANDES : sur une planche, le titre s'écrit SOUS les lignes
    // de cotes — assez loin du dessin pour que la bande de titres et d'échelles se détache en un
    // groupe SPATIAL à part (mesuré : « 首层平面图 » posé 9 000 unités sous son plan, devenu une
    // « vue » à lui seul, doublon du niveau 0). Chaque titre sûr choisit le dessin dont l'emprise
    // lui est la plus proche ; si ce titre vit DANS une bande, le second dessin le plus proche —
    // celui que la bande légende — lui est soudé.
    const sizeOf = (bounds: CADBounds) => Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    const anchors = document.texts
      .filter((text) => (text.space ?? "model") === space)
      .map((text) => ({ text, guess: roleFromTitle(plainCadText(text.value)) }))
      .filter((entry) => entry.guess !== null && entry.guess.confidence >= 0.85 && plainCadText(entry.text.value).length > 0);
    for (const anchor of anchors) {
      const point = anchor.text.position;
      const ranked = merged
        .map((entry) => ({ entry, distance: distanceToBounds(entry.bounds, point) }))
        .sort((first, second) => first.distance - second.distance);
      const nearest = ranked[0];
      if (!nearest || nearest.distance > sizeOf(nearest.entry.bounds)) continue;
      const second = ranked[1];
      // La SOUDURE ne s'applique qu'à une BANDE : un groupe bien plus maigre que le dessin qu'il
      // légende. Un titre posé DANS un vrai dessin (le plus proche, pleine taille) n'y touche
      // pas — sinon deux dessins voisins fusionnaient (mesuré : une planche anglaise perdait son
      // rez-de-chaussée dans l'étage au-dessus).
      if (second && nearest.distance <= gap * 2 && nearest.entry.segments.length < second.entry.segments.length * 0.25 && second.distance <= sizeOf(nearest.entry.bounds) * 0.7) {
        second.entry.segments.push(...nearest.entry.segments);
        nearest.entry.segments.length = 0;
      }
    }
    const bandsAbsorbed = merged.filter((entry) => entry.segments.length > 0).map((entry) => ({ ...entry, bounds: boundsOfSegments(entry.segments) }));
    // UN CADRE DE FEUILLE, UN DESSIN. Sur une planche où chaque plan a son propre cadre, les murs
    // d'un même plan ne se touchent pas toujours : une salle ouverte portée par des poteaux laisse
    // sa file de façade à dix mètres de ses murs du fond. Le découpage spatial en faisait deux
    // groupes, n'en gardait qu'un, et le niveau entier devenait une bande de 27 × 3,6 m (mesuré :
    // la mezzanine d'un restaurant). Les groupes rangés dans le MÊME cadre — le plus serré, celui
    // qui ne contient aucun autre cadre — sont les morceaux d'un seul dessin.
    {
      const preFrames = sheetFrames(document, space, bandsAbsorbed.map((entry) => entry.bounds), Math.max(minDiagonal * 2, diagonal * 0.08));
      const isLeaf = (frame: CADBounds) => !preFrames.some((other) => other !== frame && insideBounds(other, frame, 0));
      const hosts = new Map<CADBounds, (typeof bandsAbsorbed)[number]>();
      for (const entry of [...bandsAbsorbed]) {
        const frame = frameOf(preFrames, entry.bounds);
        if (!frame || !isLeaf(frame)) continue;
        const host = hosts.get(frame);
        if (!host) { hosts.set(frame, entry); continue; }
        host.segments.push(...entry.segments);
        host.bounds = boundsOfSegments(host.segments);
        bandsAbsorbed.splice(bandsAbsorbed.indexOf(entry), 1);
      }
    }
    // Une bande étroite (un escalier de détail, une échelle graphique) ou un fragment de moins de
    // quatre mètres n'est pas un dessin de bâtiment.
    const kept = bandsAbsorbed
      .map((entry) => ({ ...entry, bounds: boundsOfSegments(entry.segments) }))
      .filter((entry, _, list) => {
        if (list.length === 1) return true;
        const width = entry.bounds.maxX - entry.bounds.minX, height = entry.bounds.maxY - entry.bounds.minY;
        return Math.hypot(width, height) >= minDiagonal * 2 && Math.min(width, height) >= minDiagonal * 0.75;
      })
      .slice(0, MAX_VIEWS);
    const frames = sheetFrames(document, space, kept.map((entry) => entry.bounds), Math.max(minDiagonal * 2, diagonal * 0.08));
    kept.forEach((group, index) => {
      const size = Math.max(group.bounds.maxX - group.bounds.minX, group.bounds.maxY - group.bounds.minY);
      // Le titre d'un dessin est écrit à côté de lui, souvent SOUS ses lignes de cotes — mesuré sur
      // une planche réelle : jusqu'à 0,75 × la taille du dessin plus bas que son emprise. Il est
      // cherché à cette portée, mais jamais dans l'emprise d'un autre dessin, et un titre lointain
      // compte moins qu'un titre proche (le score tient la distance).
      const titleMargin = Math.max(size * 1.0, metre ? 3 / metre : 0);
      const others = kept.filter((other) => other !== group).map((other) => other.bounds);
      drafts.push({ id: `view-${space}-${index + 1}`, space, bounds: group.bounds, segments: group.segments, candidates: titleCandidates(document, group.bounds, titleMargin, others, { frames, own: frameOf(frames, group.bounds) }), margin: size * 0.12, frame: frameOf(frames, group.bounds) });
    });
  }

  // 2. OÙ CE DOCUMENT ÉCRIT SES TITRES : appris sur les dessins qui n'ont qu'un seul titre possible.
  const sides = new Map<Side, number>();
  for (const draft of drafts) {
    const specific = draft.candidates.filter((entry) => entry.guess && entry.guess.confidence >= 0.85);
    if (specific.length === 1 && specific[0].side !== "inside") sides.set(specific[0].side, (sides.get(specific[0].side) ?? 0) + 1);
  }
  const observed = [...sides.entries()].sort((first, second) => second[1] - first[1]);
  const total = observed.reduce((sum, [, count]) => sum + count, 0);
  const dominant = observed.length > 0 && observed[0][1] >= 3 && observed[0][1] / total >= 0.6 ? observed[0][0] : null;
  const placement = (side: Side) => (dominant === null || side === "inside" ? 1 : side === dominant ? 1.5 : 0.4);

  const views: CADView[] = drafts.map((draft) => {
    const matched = draft.candidates
      .filter((entry) => entry.guess !== null)
      .sort((first, second) => second.score * second.guess!.confidence * placement(second.side) - first.score * first.guess!.confidence * placement(first.side))[0];
    const layers = [...new Set(draft.segments.map((segment) => segment.layer))];
    const ids = new Set(draft.segments.map((segment) => segment.id));
    const spaceLabel = draft.space === "paper" ? "Présentation" : "Vue";
    const index = Number(draft.id.split("-").pop());
    return {
      id: draft.id,
      name: matched ? matched.title : `${spaceLabel} ${index}`,
      origin: draft.space === "paper" ? "layout" : "cluster",
      space: draft.space,
      bounds: draft.bounds,
      role: matched?.guess?.role ?? "unknown",
      level: matched?.guess?.level ?? null,
      confidence: matched?.guess?.confidence ?? 0.25,
      reason: matched
        ? `Titre lu sur la planche : « ${matched.title} ».`
        : `Aucun titre reconnu près de ce dessin — calques présents : ${layers.slice(0, 4).join(", ")}${layers.length > 4 ? "…" : ""}.`,
      titles: draft.candidates.slice(0, 6).map((entry) => entry.title),
      layers,
      counts: countsFor(document, ids, draft.bounds, draft.margin),
      entityIds: [...ids],
      ...(draft.frame ? { frame: draft.frame } : {}),
    };
  });

  if (views.length === 1) {
    return [{ ...views[0], id: "view-1", origin: "document", name: views[0].name.startsWith("Vue ") || views[0].name.startsWith("Présentation ") ? "Dessin unique" : views[0].name }];
  }

  // 3. COPIES : la même géométrie de bâtiment ailleurs sur la planche. L'original est la vue la plus
  //    documentée (le plus de textes et de cotes) ; les autres le désignent.
  const quantum = metre ? 0.05 / metre : Math.max(diagonal * 1e-4, Number.EPSILON);
  const signatures = new Map(drafts.map((draft) => [draft.id, signatureOf(draft.segments.filter((segment) => filter.keeps(segment.layer)), draft.bounds, quantum)] as const));
  const ordered = [...views].sort((first, second) => (second.counts.texts + second.counts.dimensions) - (first.counts.texts + first.counts.dimensions));
  for (const view of ordered) {
    if (view.duplicateOf) continue;
    const own = signatures.get(view.id) as Signature;
    if (own.segments.length < MIN_SEGMENTS_PER_VIEW) continue;
    for (const other of ordered) {
      if (other === view || other.duplicateOf || views.some((candidate) => candidate.duplicateOf === other.id)) continue;
      const width = view.bounds.maxX - view.bounds.minX, height = view.bounds.maxY - view.bounds.minY;
      const otherWidth = other.bounds.maxX - other.bounds.minX, otherHeight = other.bounds.maxY - other.bounds.minY;
      if (Math.abs(width - otherWidth) > Math.max(width, otherWidth) * 0.05 || Math.abs(height - otherHeight) > Math.max(height, otherHeight) * 0.05) continue;
      // Deux niveaux IDENTIQUES existent (étages courants) : deux dessins que leurs titres désignent
      // avec certitude comme deux niveaux différents ne sont jamais des copies l'un de l'autre.
      const titledLevel = (candidate: CADView) => (candidate.role === "floor_plan" || candidate.role === "roof_plan") && candidate.level !== null && candidate.confidence >= 0.85;
      if (titledLevel(view) && titledLevel(other) && view.level !== other.level) continue;
      const similarity = similarityOf(own, signatures.get(other.id) as Signature);
      if (similarity < DUPLICATE_SIMILARITY) continue;
      other.duplicateOf = view.id;
      other.reason = `Copie de « ${view.name} » : même géométrie ailleurs sur la planche (${Math.round(similarity * 100)} %). ${other.reason}`;
    }
  }
  // MÊME TITRE, MÊME NIVEAU, DONC MÊME DESSIN : deux vues que leurs titres désignent avec
  // certitude comme LE même niveau ne sont jamais deux étages — c'est une copie, ou un fragment
  // détaché par le découpage spatial (mesuré : la terrasse d'un rez-de-chaussée chinoise, 88
  // traits à part sous le même titre « 首层平面图 »). La vue la plus documentée est l'originale ;
  // l'autre la désigne, et n'est jamais importée comme un second niveau identique.
  for (const original of ordered.filter((view) => !view.duplicateOf && (view.role === "floor_plan" || view.role === "roof_plan") && view.level !== null && view.confidence >= 0.85)) {
    if (original.duplicateOf) continue;
    for (const other of ordered) {
      if (other === original || other.duplicateOf) continue;
      if (other.role !== original.role || other.level !== original.level || other.confidence < 0.85) continue;
      // … mais seulement si c'en est VRAIMENT un morceau ou une copie. Un dessin de pleine taille,
      // de géométrie différente, sous le même titre a été mal légendé (mesuré : un sous-sol sous le
      // titre du rez-de-chaussée voisin, écarté comme « copie » — un niveau entier perdu sans un
      // mot). Il reste une vue à part, et decideRegions signale les deux candidats.
      const lines = (view: CADView) => view.counts.lines + view.counts.polylines;
      const area = (view: CADView) => (view.bounds.maxX - view.bounds.minX) * (view.bounds.maxY - view.bounds.minY);
      const fragment = lines(other) < lines(original) * 0.25 || area(other) < area(original) * 0.25;
      if (!fragment && similarityOf(signatures.get(original.id) as Signature, signatures.get(other.id) as Signature) < 0.5) continue;
      other.duplicateOf = original.id;
      other.reason = `Même titre sûr « ${original.name} » : copie ou morceau du même dessin, jamais un second niveau ${original.level}. ${other.reason}`;
    }
  }

  // 4. LES COPIES D'UN MÊME DESSIN ONT LE MÊME RÔLE. Chaque titre vote avec sa confiance ; un rôle
  //    majoritaire s'impose aux copies qui en portent un autre, et le dit.
  for (const original of views.filter((view) => !view.duplicateOf)) {
    const family = views.filter((view) => view === original || view.duplicateOf === original.id);
    if (family.length < 2) continue;
    const votes = new Map<string, { weight: number; role: CADViewRole; level: CADViewLevel; name: string }>();
    for (const member of family) {
      if (member.role === "unknown") continue;
      const key = `${member.role}|${String(member.level)}`;
      const entry = votes.get(key) ?? { weight: 0, role: member.role, level: member.level, name: member.name };
      entry.weight += member.confidence;
      votes.set(key, entry);
    }
    const tally = [...votes.values()].sort((first, second) => second.weight - first.weight);
    const weight = tally.reduce((sum, entry) => sum + entry.weight, 0);
    const winner = tally[0];
    if (!winner || winner.weight <= weight / 2) continue;
    for (const member of family) {
      if (member.role === winner.role && member.level === winner.level) continue;
      const previous = member.role === "unknown" ? "sans titre reconnu" : `« ${member.name} »`;
      member.reason = `Rôle harmonisé avec ses ${family.length - 1} copie(s) : « ${winner.name} » (ce dessin était ${previous}). ${member.reason}`;
      member.role = winner.role;
      member.level = winner.level;
      member.name = winner.name;
      member.confidence = Math.min(0.8, winner.weight / Math.max(weight, 1e-9));
    }
  }
  return views;
}

/** Le document canonique RESTREINT à une vue. Rien n'est supprimé de la vue elle-même : ses traits,
 *  ses textes, ses cotes, ses blocs et ses calques sont conservés, et la provenance (vue, layout,
 *  espace, calques) est écrite dans les métadonnées — pour qu'on puisse toujours dire d'où vient
 *  chaque mur du bâtiment final. */
export function extractCADView(document: CanonicalCADDocument, view: CADView): CanonicalCADDocument {
  const ids = new Set(view.entityIds);
  const margin = Math.max(view.bounds.maxX - view.bounds.minX, view.bounds.maxY - view.bounds.minY) * 0.12;
  const inside = (point: CADPoint | undefined) => point !== undefined && contains(view.bounds, point, margin);
  // Les traits de menuiserie, de structure et de muret posés DANS l'emprise d'un dessin lui
  // appartiennent, même s'ils n'ont pas servi à le découper : c'est eux qui prouvent les portes.
  const tight = (point: CADPoint) => contains(view.bounds, point, 0);
  const filter = layerFilterOf(document);
  // Le MOBILIER dessiné dans l'emprise suit son dessin lui aussi : il n'entre jamais dans les murs
  // (le filtre des calques l'en écarte), mais il est lu ensuite pour meubler la maquette — sans
  // lui, un plan d'aménagement arrivait vide.
  const belongs = (id: string, layer: string, points: CADPoint[]) => ids.has(id) || ((filter.keeps(layer) || filter.role(layer) === "other" || filter.role(layer) === "furniture") && points.every(tight));
  const lines = document.lines.filter((line) => belongs(line.id, line.layer, [line.start, line.end]));
  const polylines = document.polylines.filter((polyline) => belongs(polyline.id, polyline.layer, polyline.points));
  const arcs = document.arcs.filter((arc) => belongs(arc.id, arc.layer, [arc.center]));
  const usedLayers = new Set([...lines.map((line) => line.layer), ...polylines.map((polyline) => polyline.layer), ...arcs.map((arc) => arc.layer)]);
  return {
    ...document,
    lines, polylines, arcs,
    fills: document.fills?.filter(fill => (fill.space ?? "model") === view.space && fill.points.every(inside)),
    blocks: document.blocks.filter((block) => inside(block.position)),
    texts: document.texts.filter((text) => inside(text.position)),
    dimensions: document.dimensions.filter((dimension) => inside(dimension.start)),
    layers: document.layers.filter((layer) => usedLayers.has(layer.name)),
    metadata: {
      ...document.metadata,
      viewId: view.id, viewName: view.name, viewSpace: view.space, viewOrigin: view.origin,
      viewRole: view.role, viewLayers: view.layers.join(", "),
    },
    warnings: [...document.warnings, `Vue « ${view.name} » extraite de la planche (${view.counts.lines} ligne(s), ${view.counts.polylines} polyligne(s), calques : ${view.layers.join(", ")}).`],
  };
}
