// Détection des VUES d'un fichier CAD (ticket « DWG PROFESSIONNEL : DÉTECTION DES VUES / CALQUES »).
//
// Le problème réel : une planche d'architecte porte couramment plusieurs dessins côte à côte — le
// plan du rez-de-chaussée, celui de l'étage, une façade, une coupe, des détails. Les convertir en
// bloc produit un « bâtiment » où l'étage est posé à dix mètres du RDC et la façade couchée à côté.
//
// Ce module est PUR (aucune lecture disque, aucun réseau, aucun appel IA) et ne décide jamais seul :
// il PROPOSE des vues, avec ce qui a produit la proposition (un titre lu dans le fichier, un
// layout, des calques), et laisse l'utilisateur corriger. Trois sources, dans cet ordre de
// confiance :
//
//   1. les LAYOUTS / espaces de présentation quand le fichier en porte (espace papier) ;
//   2. les GROUPES SPATIAUX distincts : des dessins séparés par du vide sur la planche ;
//   3. rien du tout — un seul dessin, et le parcours reste simple et automatique.
//
// Le rôle proposé vient d'abord des TITRES réellement écrits sur la planche (« GROUND FLOOR »,
// « FRONT ELEVATION », « COUPE A-A »), qui sont la façon dont un dessinateur nomme ses vues. À
// défaut, le rôle reste inconnu et l'interface demande — jamais une invention silencieuse.
import { canonicalBounds, type CADBounds, type CADPoint, type CADSpace, type CanonicalCADDocument } from "./canonical-cad.ts";
import { layerFilterOf } from "./cad-layers.ts";

export type CADViewRole = "floor_plan" | "roof_plan" | "site_plan" | "elevation" | "section" | "detail" | "unknown";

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
  layers: string[];
  counts: CADViewCounts;
  /** Identifiants des entités de géométrie de cette vue : c'est la PROVENANCE exacte, elle permet
   *  d'extraire la vue sans jamais re-deviner son emprise. */
  entityIds: string[];
}

// --- Titres ------------------------------------------------------------------------------------

interface TitleRule { pattern: RegExp; role: CADViewRole; level: CADViewLevel; confidence: number }

// Les titres d'un dessin sont remarquablement stables d'une agence à l'autre, en français comme en
// anglais. Une correspondance ici vaut une proposition FORTE : c'est le dessinateur lui-même qui a
// écrit ce que représente le dessin.
const TITLE_RULES: TitleRule[] = [
  { pattern: /terrasse[\s_-]*(de[\s_-]*)?toit|roof[\s_-]*terrace/i, role: "roof_plan", level: "roof_terrace", confidence: 0.9 },
  { pattern: /\btoiture\b|roof[\s_-]*plan|\bcouverture\b|\broof\b/i, role: "roof_plan", level: "roof", confidence: 0.88 },
  { pattern: /plan[\s_-]*(de[\s_-]*)?masse|site[\s_-]*plan|plot[\s_-]*plan|\bcadastre\b|\bsituation\b|\bimplantation\b/i, role: "site_plan", level: null, confidence: 0.88 },
  { pattern: /fa[cç]ade|elevation|\bpignon\b/i, role: "elevation", level: null, confidence: 0.9 },
  { pattern: /\bcoupe\b|cross[\s_-]*section|\bsection\b(?!\s*plan)/i, role: "section", level: null, confidence: 0.9 },
  { pattern: /sous[\s_-]*sol|\bbasement\b|\bcave\b|\bR-1\b/i, role: "floor_plan", level: -1, confidence: 0.88 },
  { pattern: /ground[\s_-]*floor|rez[\s_-]*de[\s_-]*chauss|\brdc\b|\bR\+?0\b|niveau[\s_-]*0|level[\s_-]*0/i, role: "floor_plan", level: 0, confidence: 0.9 },
  { pattern: /first[\s_-]*floor|\bR\+?1\b|1(er|re|st)?[\s_-]*[ée]tage|[ée]tage[\s_-]*1\b|niveau[\s_-]*1|level[\s_-]*1/i, role: "floor_plan", level: 1, confidence: 0.9 },
  { pattern: /second[\s_-]*floor|\bR\+?2\b|2(e|nd|ème|eme)?[\s_-]*[ée]tage|[ée]tage[\s_-]*2\b|niveau[\s_-]*2|level[\s_-]*2/i, role: "floor_plan", level: 2, confidence: 0.9 },
  { pattern: /third[\s_-]*floor|\bR\+?3\b|3(e|rd|ème|eme)?[\s_-]*[ée]tage|[ée]tage[\s_-]*3\b|niveau[\s_-]*3|level[\s_-]*3/i, role: "floor_plan", level: 3, confidence: 0.9 },
  { pattern: /\bd[ée]tails?\b|\bdetails?\b|nomenclature|schedule|\bcartouche\b|\bl[ée]gende\b/i, role: "detail", level: null, confidence: 0.7 },
  { pattern: /\bplan\b|\bfloor\b|\bniveau\b/i, role: "floor_plan", level: null, confidence: 0.5 },
];

/** Nettoie un texte CAD de son formatage MTEXT (« \pxqc;SALON\P3,2 x 4,1 ») : ces codes ne sont pas
 *  du contenu, et laissés tels quels ils empêchent toute reconnaissance de titre. */
export function plainCadText(value: string): string {
  return value
    .replace(/\\[A-Za-z][^;\\]*;/g, " ")
    .replace(/\\P|\\~/g, " ")
    .replace(/[{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function roleFromTitle(title: string): { role: CADViewRole; level: CADViewLevel; confidence: number } | null {
  const text = plainCadText(title);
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
 *  plus au même dessin. 2 % : mesuré sur des planches réelles — plus fin, une pièce se détache de
 *  son plan ; plus large, deux dessins voisins fusionnent. */
const GAP_RATIO = 0.02;
/** Au-delà, le fichier n'est visiblement pas une planche de vues mais un dessin éparpillé : on
 *  préfère UNE vue honnête à quarante fragments ingérables. */
const MAX_VIEWS = 12;
const MIN_SEGMENTS_PER_VIEW = 6;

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
  const xs = segments.flatMap((segment) => [segment.x1, segment.x2]);
  const ys = segments.flatMap((segment) => [segment.y1, segment.y2]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

function contains(bounds: CADBounds, point: CADPoint, margin: number): boolean {
  return point.x >= bounds.minX - margin && point.x <= bounds.maxX + margin && point.y >= bounds.minY - margin && point.y <= bounds.maxY + margin;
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

/** Les textes rattachés à une vue : ceux posés DANS son emprise, ou juste au-dessus/au-dessous —
 *  un titre de dessin est presque toujours écrit sous le dessin, légèrement en dehors. */
function titlesFor(document: CanonicalCADDocument, bounds: CADBounds, margin: number): string[] {
  return document.texts
    .filter((text) => contains(bounds, text.position, margin))
    .slice()
    .sort((first, second) => second.height - first.height)
    .map((text) => plainCadText(text.value))
    .filter((value) => value.length > 0);
}

export interface DetectCADViewsOptions {
  /** Écart relatif de séparation des dessins. Exposé pour les tests, jamais pour deviner. */
  gapRatio?: number;
}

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
  const diagonal = whole ? Math.hypot(whole.maxX - whole.minX, whole.maxY - whole.minY) : 0;
  const gap = Math.max((options.gapRatio ?? GAP_RATIO) * diagonal, Number.EPSILON);

  const views: CADView[] = [];
  for (const space of spaces) {
    // La géométrie de BÂTIMENT seule sert à découper la planche : une flèche de cote ou un cadre de
    // cartouche relie visuellement deux dessins et les ferait fusionner en un seul.
    const structural = segmentsOf(document, space).filter((segment) => filter.keeps(segment.layer));
    const segments = structural.length > 0 ? structural : segmentsOf(document, space);
    let groups = clusterSegments(segments, gap).filter((group) => group.length >= MIN_SEGMENTS_PER_VIEW);
    if (groups.length === 0) groups = [segments];
    if (groups.length > MAX_VIEWS) groups = [segments];
    groups.sort((first, second) => second.length - first.length);

    groups.forEach((group, index) => {
      const bounds = boundsOfSegments(group);
      const margin = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * 0.12;
      const ids = new Set(group.map((segment) => segment.id));
      const titles = titlesFor(document, bounds, margin);
      // Le titre RETENU est le plus grand texte qui ressemble à un titre de vue : sur une planche,
      // les noms de pièces sont écrits plus petit que le titre du dessin.
      const matched = titles.map((title) => ({ title, guess: roleFromTitle(title) })).find((entry) => entry.guess !== null);
      const layers = [...new Set(group.map((segment) => segment.layer))];
      const spaceLabel = space === "paper" ? "Présentation" : "Vue";
      views.push({
        id: `view-${space}-${index + 1}`,
        name: matched ? matched.title : `${spaceLabel} ${index + 1}`,
        origin: space === "paper" ? "layout" : "cluster",
        space,
        bounds,
        role: matched?.guess?.role ?? "unknown",
        level: matched?.guess?.level ?? null,
        confidence: matched?.guess?.confidence ?? 0.25,
        reason: matched
          ? `Titre lu sur la planche : « ${matched.title} ».`
          : `Aucun titre reconnu près de ce dessin — calques présents : ${layers.slice(0, 4).join(", ")}${layers.length > 4 ? "…" : ""}.`,
        titles: titles.slice(0, 6),
        layers,
        counts: countsFor(document, ids, bounds, margin),
        entityIds: [...ids],
      });
    });
  }

  if (views.length === 1) {
    return [{ ...views[0], id: "view-1", origin: "document", name: views[0].name.startsWith("Vue ") || views[0].name.startsWith("Présentation ") ? "Dessin unique" : views[0].name }];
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
  const lines = document.lines.filter((line) => ids.has(line.id));
  const polylines = document.polylines.filter((polyline) => ids.has(polyline.id));
  const arcs = document.arcs.filter((arc) => ids.has(arc.id));
  const usedLayers = new Set([...lines.map((line) => line.layer), ...polylines.map((polyline) => polyline.layer), ...arcs.map((arc) => arc.layer)]);
  return {
    ...document,
    lines, polylines, arcs,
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
