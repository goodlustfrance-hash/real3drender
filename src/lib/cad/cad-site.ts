// LE SITE LU SUR LA PLANCHE CAD (ticket « DERET COMPLET : TOIT, PISCINE ET CONTEXTE »).
//
// Le problème réel : sur un vrai DWG, la piscine, les terrasses et les massifs ne sont PAS sur des
// calques qui les nomment. Sur le dossier de recette, le bassin de 25 × 24 m est une polyligne
// fermée d'un calque « Arbre-2 », sa margelle est sur « P1TXT3 », et « PISCINE » est écrit dedans.
// Le nom du calque ne dit rien ; la GÉOMÉTRIE FERMÉE et le MOT ÉCRIT DEDANS disent tout.
//
// Ce module est PUR : il reçoit le dessin du niveau de référence (rez-de-chaussée) et son cadre,
// et rend un SitePlan — bassins, plages, terrasses, jardins, parcelle — ou dit pourquoi il n'a rien
// retenu. Il ne crée jamais un mur, et n'invente ni profondeur ni parcelle.
import type { CanonicalCADDocument, CADPoint } from "./canonical-cad.ts";
import type { Coordinate, SiteLandscapeZone, SiteParcel, SitePlan, SitePool, SiteSurface } from "../../types/index.ts";
import { plainCadText } from "./cad-views.ts";

export const CAD_SITE = {
  /** Bassin : entre un jacuzzi et une piscine de villa. Au-delà, c'est un plan d'eau ou la parcelle. */
  minPoolM2: 4, maxPoolM2: 800,
  /** Bassin d'agrément (« BASSIN ») : plus petit qu'une piscine. */
  maxBasinM2: 400,
  minSurfaceM2: 2, maxSurfaceM2: 3000,
  /** La margelle ou la plage entourant un bassin : un contour qui le contient sans être la parcelle. */
  deckMaxRatio: 3,
  minParcelM2: 800,
  /** Envergure d'un palmier dessiné : mesurée sur son symbole, bornée à celle d'un sujet réel. */
  minPalmSpreadM: 1.5, maxPalmSpreadM: 8, defaultPalmSpreadM: 3.5,
  /** Portée à laquelle les traits d'un symbole appartiennent à SON insertion. */
  palmSymbolReachM: 6,
  /** Un bac de plantation : le plus petit contour fermé autour d'un sujet. */
  minPlanterM2: 1, maxPlanterM2: 40,
};

/** Le nom d'un bloc de PALMIER (« Modèle palmier 19 », « Palm Tree 02 »). Seule essence que la
 *  maquette sait planter : un arbre quelconque n'est pas rendu en palmier. */
const PALM_BLOCK = /palmier|palm(?:[ _-]?tree)?\b|cocotier|dattier|phoenix|washingtonia/i;

const POOL = /^piscine$/i;
/** « L/T piscine sous sol » parle du local technique, pas du bassin. */
const POOL_EXCLUDE = /l\s*[./]\s*t|local|technique|b[âa]che|d[ée]tail/i;
const BASIN = /^bassin(\s+(froid|chaud|d'agr[ée]ment))?$/i;
const TERRACE = /^terrasse$/i;
const LAWN = /^jardin$/i;
const DECK = /^plage(\s+de)?\s+piscine$/i;
const DEPTH = /^[-−]\s*(\d{1,3})\s*cm$|^[-−]\s*(\d)[.,](\d{1,2})\s*m?$/i;

export interface LabelledPolygon { label: string; polygon: Coordinate[]; areaM2: number; layer: string; sourceId: string }
interface PlanText { text: string; position: Coordinate; height: number }
interface ClosedShape { polygon: Coordinate[]; areaM2: number; layer: string; sourceId: string }

const round = (value: number) => Math.round(value * 1000) / 1000;

export function polygonArea(points: Coordinate[]): number {
  let area = 0;
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index], next = points[(index + 1) % points.length];
    area += current.x * next.y - next.x * current.y;
  }
  return Math.abs(area) / 2;
}

export function pointInPolygon(point: Coordinate, polygon: Coordinate[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const a = polygon[index], b = polygon[previous];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** `outer` contient `inner` quand tous les sommets d'`inner` sont dans `outer`. */
export const polygonContains = (outer: Coordinate[], inner: Coordinate[]): boolean => inner.every((point) => pointInPolygon(point, outer));

const samePolygon = (a: Coordinate[], b: Coordinate[]) => a.length === b.length && a.every((point, index) => Math.abs(point.x - b[index].x) < 0.001 && Math.abs(point.y - b[index].y) < 0.001);

/** LE CADRE D'UNE PLANCHE N'EST PAS UN TERRAIN. Un rectangle exact aux proportions d'une feuille
 *  ISO (1 : √2) entourant le dessin est son format papier — pris pour la parcelle, il posait le
 *  bâtiment au milieu d'un « terrain » de 2 800 m² et la vue 3D cadrait ce terrain, pas le bâtiment
 *  (mesuré : un cadre de 63 × 44,55 m autour d'un restaurant de 27 m). */
export function isSheetFrame(polygon: Coordinate[]): boolean {
  const points = polygon.length === 5 && Math.hypot(polygon[0].x - polygon[4].x, polygon[0].y - polygon[4].y) < 0.001 ? polygon.slice(0, 4) : polygon;
  if (points.length !== 4) return false;
  const edge = (index: number) => ({ x: points[(index + 1) % 4].x - points[index].x, y: points[(index + 1) % 4].y - points[index].y });
  const [a, b, c] = [edge(0), edge(1), edge(2)];
  const la = Math.hypot(a.x, a.y), lb = Math.hypot(b.x, b.y), lc = Math.hypot(c.x, c.y);
  if (la === 0 || lb === 0) return false;
  if (Math.abs(a.x * b.x + a.y * b.y) > la * lb * 0.002 || Math.abs(la - lc) > la * 0.002) return false;
  return Math.abs(Math.max(la, lb) / Math.min(la, lb) - Math.SQRT2) < 0.012;
}

export interface CadSiteInput {
  document: CanonicalCADDocument;
  /** Du repère du document au repère du plan (mètres). */
  toPlan: (point: CADPoint) => Coordinate;
  /** Emprises (repère du DOCUMENT) à ignorer : les autres dessins de la planche (détails, autres niveaux). */
  exclude?: Array<{ minX: number; minY: number; maxX: number; maxY: number }>;
  source: { filename: string };
  /** Un point du bâtiment (repère du plan) : la parcelle, si elle est dessinée, le contient. */
  buildingHint?: Coordinate;
}

export interface CadSiteEvidence { poolLabels: number; basinLabels: number; terraceLabels: number; lawnLabels: number }
export interface CadSiteResult { site: SitePlan | null; evidence: CadSiteEvidence; refused: Array<{ label: string; reason: string }> }

/** Les polygones fermés du document, en mètres, hors des emprises exclues. */
function closedShapes(input: CadSiteInput): ClosedShape[] {
  const excluded = (point: CADPoint) => (input.exclude ?? []).some((box) => point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY);
  const shapes: ClosedShape[] = [];
  for (const polyline of input.document.polylines) {
    if (!polyline.closed || polyline.points.length < 3) continue;
    if (polyline.points.some(excluded)) continue;
    const polygon = polyline.points.map((point) => { const planPoint = input.toPlan(point); return { x: round(planPoint.x), y: round(planPoint.y) }; });
    const areaM2 = polygonArea(polygon);
    if (areaM2 < CAD_SITE.minSurfaceM2) continue;
    shapes.push({ polygon, areaM2, layer: polyline.layer, sourceId: polyline.id });
  }
  return shapes;
}

function planTexts(input: CadSiteInput): PlanText[] {
  const excluded = (point: CADPoint) => (input.exclude ?? []).some((box) => point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY);
  return input.document.texts.filter((text) => !excluded(text.position)).map((text) => ({ text: plainCadText(text.value), position: input.toPlan(text.position), height: text.height }));
}

/** Les polygones qui contiennent un point, du plus petit au plus grand, dans une fourchette d'aire. */
const containing = (shapes: ClosedShape[], point: Coordinate, minArea: number, maxArea: number) =>
  shapes.filter((shape) => shape.areaM2 >= minArea && shape.areaM2 <= maxArea && pointInPolygon(point, shape.polygon)).sort((first, second) => first.areaM2 - second.areaM2);

/** Les polygones fermés PORTANT UN MOT (« TERRASSE », « JARDIN »…) : le plus petit contour qui
 *  contient le texte. Réutilisé par les toitures (terrasses d'étage) et par le site. */
export function labelledPolygons(input: CadSiteInput, pattern: RegExp, maxArea = CAD_SITE.maxSurfaceM2): LabelledPolygon[] {
  const shapes = closedShapes(input);
  const found: LabelledPolygon[] = [];
  for (const text of planTexts(input)) {
    if (!pattern.test(text.text)) continue;
    const shape = containing(shapes, text.position, CAD_SITE.minSurfaceM2, maxArea)[0];
    if (!shape || found.some((entry) => samePolygon(entry.polygon, shape.polygon))) continue;
    found.push({ label: text.text, polygon: shape.polygon, areaM2: round(shape.areaM2), layer: shape.layer, sourceId: shape.sourceId });
  }
  return found;
}

const dimensions = (polygon: Coordinate[]) => {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of polygon) { if (point.x < minX) minX = point.x; if (point.x > maxX) maxX = point.x; if (point.y < minY) minY = point.y; if (point.y > maxY) maxY = point.y; }
  return { length: round(Math.max(maxX - minX, maxY - minY)), width: round(Math.min(maxX - minX, maxY - minY)) };
};

const depthOf = (text: string): number | null => {
  const match = DEPTH.exec(text.trim());
  if (!match) return null;
  if (match[1]) return Number(match[1]) / 100;
  return Number(`${match[2]}.${match[3]}`);
};

export function readCadSite(input: CadSiteInput): CadSiteResult {
  const shapes = closedShapes(input);
  const texts = planTexts(input);
  const refused: Array<{ label: string; reason: string }> = [];
  const pools: SitePool[] = [];
  const surfaces: SiteSurface[] = [];
  const usedShapes = new Set<string>();

  // --- 1. LA PISCINE : le contour fermé qui contient le plus de repères « PISCINE » ------------
  // Un bassin long porte souvent son nom à chaque bout ; le contour du bassin les contient tous, la
  // zone profonde ou l'escalier n'en contient qu'un, et la margelle est un contour de plus autour.
  const poolLabels = texts.filter((text) => POOL.test(text.text) && !POOL_EXCLUDE.test(text.text));
  const poolCandidates = new Map<string, { shape: ClosedShape; labels: PlanText[] }>();
  for (const label of poolLabels) {
    for (const shape of containing(shapes, label.position, CAD_SITE.minPoolM2, CAD_SITE.maxPoolM2)) {
      const entry = poolCandidates.get(shape.sourceId) ?? { shape, labels: [] };
      entry.labels.push(label);
      poolCandidates.set(shape.sourceId, entry);
    }
  }
  const claimed = new Set<PlanText>();
  for (const candidate of [...poolCandidates.values()].sort((first, second) => second.labels.length - first.labels.length || first.shape.areaM2 - second.shape.areaM2)) {
    if (candidate.labels.every((label) => claimed.has(label))) continue;
    if (pools.some((pool) => polygonContains(candidate.shape.polygon, pool.polygon) || polygonContains(pool.polygon, candidate.shape.polygon))) continue;
    candidate.labels.forEach((label) => claimed.add(label));
    pools.push(poolRecord(candidate.shape, texts, candidate.labels[0].text, pools.length));
    usedShapes.add(candidate.shape.sourceId);
  }
  for (const label of poolLabels) if (!claimed.has(label)) refused.push({ label: label.text, reason: "Aucun contour fermé de taille de bassin (4 à 800 m²) autour de ce repère." });

  // --- 2. LES BASSINS D'AGRÉMENT : même preuve, plus petits --------------------------------------
  const basinLabels = texts.filter((text) => BASIN.test(text.text));
  for (const label of basinLabels) {
    const shape = containing(shapes, label.position, CAD_SITE.minPoolM2, CAD_SITE.maxBasinM2).find((entry) => !usedShapes.has(entry.sourceId));
    if (!shape) { refused.push({ label: label.text, reason: "Aucun contour fermé autour de ce repère." }); continue; }
    if (pools.some((pool) => polygonContains(pool.polygon, shape.polygon))) continue;
    pools.push(poolRecord(shape, texts, label.text, pools.length));
    usedShapes.add(shape.sourceId);
  }

  // --- 3. LA PLAGE / MARGELLE : le contour qui entoure le bassin sans être la parcelle -----------
  const deckLabels = texts.filter((text) => DECK.test(text.text));
  for (const pool of pools.filter((entry) => POOL.test(entry.label ?? ""))) {
    const deck = shapes
      .filter((shape) => !usedShapes.has(shape.sourceId) && shape.areaM2 <= pool.length * pool.width * CAD_SITE.deckMaxRatio && polygonContains(shape.polygon, pool.polygon))
      .sort((first, second) => second.areaM2 - first.areaM2)[0];
    if (!deck) continue;
    const named = deckLabels.some((label) => pointInPolygon(label.position, deck.polygon));
    surfaces.push({ id: `site-surface-${surfaces.length}`, kind: "pool_deck", polygon: deck.polygon, holes: [pool.polygon], elevationZ: 0, label: named ? "Plage de piscine" : "Margelle", confidence: named ? 0.85 : 0.7 });
    usedShapes.add(deck.sourceId);
  }
  for (const label of deckLabels) if (!surfaces.some((surface) => surface.kind === "pool_deck" && pointInPolygon(label.position, surface.polygon))) refused.push({ label: label.text, reason: "Le mot est écrit hors de tout contour fermé : la plage n'est pas délimitée sur le dessin." });

  // --- 4. TERRASSES ET JARDINS : un mot dans un contour fermé --------------------------------------
  const addSurfaces = (labels: PlanText[], kind: SiteSurface["kind"], name: string) => {
    for (const label of labels) {
      const shape = containing(shapes, label.position, CAD_SITE.minSurfaceM2, CAD_SITE.maxSurfaceM2).find((entry) => !usedShapes.has(entry.sourceId) || surfaces.some((surface) => surface.kind === kind && samePolygon(surface.polygon, entry.polygon)));
      if (!shape) { refused.push({ label: label.text, reason: "Aucun contour fermé autour de ce mot : la surface n'est pas délimitée sur le dessin." }); continue; }
      if (surfaces.some((surface) => samePolygon(surface.polygon, shape.polygon))) continue;
      surfaces.push({ id: `site-surface-${surfaces.length}`, kind, polygon: shape.polygon, holes: pools.filter((pool) => polygonContains(shape.polygon, pool.polygon)).map((pool) => pool.polygon), elevationZ: 0, label: name, confidence: 0.8 });
      usedShapes.add(shape.sourceId);
    }
  };
  const terraceLabels = texts.filter((text) => TERRACE.test(text.text));
  const lawnLabels = texts.filter((text) => LAWN.test(text.text));
  addSurfaces(terraceLabels, "terrace", "Terrasse");
  addSurfaces(lawnLabels, "lawn", "Jardin");

  // --- 5. LA PARCELLE : une enceinte fermée autour du bâtiment, jamais un rectangle inventé --------
  let parcel: SiteParcel | undefined;
  if (input.buildingHint) {
    const enclosure = shapes.filter((shape) => shape.areaM2 >= CAD_SITE.minParcelM2 && !isSheetFrame(shape.polygon) && pointInPolygon(input.buildingHint!, shape.polygon)).sort((first, second) => second.areaM2 - first.areaM2)[0];
    if (enclosure) parcel = { polygon: enclosure.polygon, holes: pools.map((pool) => pool.polygon), areaM2: round(enclosure.areaM2), elevationZ: 0, platform: null, boundaryThickness: null, sourceDocument: input.source.filename, page: 1, confidence: 0.7 };
    else refused.push({ label: "Parcelle", reason: "Aucune limite de parcelle fermée n'est dessinée autour du bâtiment : le terrain n'est pas délimité — les jardins nommés restent des surfaces." });
  }

  // --- 6. LES PALMIERS DESSINÉS ET LEURS BACS -----------------------------------------------------
  // Un architecte plante ses sujets par des BLOCS nommés. Leur point d'insertion est le pied du
  // palmier ; l'envergure est celle du symbole ; le plus petit contour fermé autour de lui est son
  // bac — l'îlot planté d'une piscine, la fosse d'une terrasse. Un contour déjà nommé (bassin,
  // terrasse, jardin) n'est jamais un bac : le palmier y est planté, la surface garde son nom.
  const landscape = readPalms(input, shapes.filter((shape) => !usedShapes.has(shape.sourceId)));

  const evidence: CadSiteEvidence = { poolLabels: poolLabels.length, basinLabels: basinLabels.length, terraceLabels: terraceLabels.length, lawnLabels: lawnLabels.length };
  if (pools.length === 0 && surfaces.length === 0 && !parcel && landscape.length === 0) return { site: null, evidence, refused };
  const drawn = { width: 0, height: 0 };
  return {
    evidence, refused,
    site: {
      documentId: input.source.filename, documentName: input.source.filename, page: 1,
      metresPerPoint: 1, scaleMatches: 0, nominalMetresPerPoint: null, nominalDeviation: null,
      registration: { offset: { x: 0, y: 0 }, matchRatio: 1, margin: 1, drawn, built: drawn },
      datumOffset: 0,
      ...(parcel ? { parcel } : {}),
      pools, surfaces, landscape, pergolas: [], refused,
    },
  };
}

/** Les palmiers (un par insertion de bloc) et les bacs qui les portent. */
function readPalms(input: CadSiteInput, shapes: ClosedShape[]): SiteLandscapeZone[] {
  const excluded = (point: CADPoint) => (input.exclude ?? []).some((box) => point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY);
  const palms = (input.document.blocks ?? []).filter((block) => PALM_BLOCK.test(block.name) && !excluded(block.position));
  if (palms.length === 0) return [];
  // Les traits de chaque symbole, par nom de bloc : ils donnent son envergure.
  const inkByBlock = new Map<string, Coordinate[]>();
  const remember = (block: string | undefined, point: CADPoint) => { if (!block || !PALM_BLOCK.test(block)) return; const list = inkByBlock.get(block); const planPoint = input.toPlan(point); if (list) list.push(planPoint); else inkByBlock.set(block, [planPoint]); };
  for (const line of input.document.lines) { remember(line.block, line.start); remember(line.block, line.end); }
  for (const polyline of input.document.polylines) for (const point of polyline.points) remember(polyline.block, point);
  const zones: SiteLandscapeZone[] = [];
  const planters = new Map<string, ClosedShape>();
  const seen: Coordinate[] = [];
  for (const block of palms) {
    const foot = input.toPlan(block.position);
    const position = { x: round(foot.x), y: round(foot.y) };
    // Deux insertions superposées (le même sujet posé deux fois) ne font qu'un palmier.
    if (seen.some((other) => Math.hypot(other.x - position.x, other.y - position.y) < 0.3)) continue;
    seen.push(position);
    let radius = 0;
    for (const point of inkByBlock.get(block.name) ?? []) { const distance = Math.hypot(point.x - foot.x, point.y - foot.y); if (distance <= CAD_SITE.palmSymbolReachM && distance > radius) radius = distance; }
    const spread = round(Math.max(CAD_SITE.minPalmSpreadM, Math.min(CAD_SITE.maxPalmSpreadM, radius > 0 ? radius * 2 : CAD_SITE.defaultPalmSpreadM)));
    const polygon = Array.from({ length: 8 }, (_, index) => ({ x: round(position.x + (Math.cos((index * Math.PI) / 4) * spread) / 2), y: round(position.y + (Math.sin((index * Math.PI) / 4) * spread) / 2) }));
    zones.push({ id: `site-palm-${zones.length}`, kind: "tree", polygon, position, spread, confidence: 0.8 });
    const planter = containing(shapes, position, CAD_SITE.minPlanterM2, CAD_SITE.maxPlanterM2)[0];
    if (planter && ![...planters.values()].some((other) => samePolygon(other.polygon, planter.polygon))) planters.set(planter.sourceId, planter);
  }
  let index = 0;
  for (const planter of planters.values()) {
    const centre = { x: round(planter.polygon.reduce((sum, point) => sum + point.x, 0) / planter.polygon.length), y: round(planter.polygon.reduce((sum, point) => sum + point.y, 0) / planter.polygon.length) };
    zones.push({ id: `site-planter-${index++}`, kind: "planting", polygon: planter.polygon, position: centre, spread: dimensions(planter.polygon).width, confidence: 0.7 });
  }
  return zones;
}

function poolRecord(shape: ClosedShape, texts: PlanText[], label: string, index: number): SitePool {
  const marks = texts.map((text) => depthOf(text.text)).filter((value): value is number => value !== null && value > 0 && value < 5);
  const inside = texts.filter((text) => pointInPolygon(text.position, shape.polygon)).map((text) => depthOf(text.text)).filter((value): value is number => value !== null && value > 0 && value < 5).sort((first, second) => first - second);
  void marks;
  const { length, width } = dimensions(shape.polygon);
  return {
    id: `site-pool-${index}`, polygon: shape.polygon, length, width,
    depth: inside.length ? inside[inside.length - 1] : null,
    depthStatus: inside.length ? "measured" : "undocumented",
    depthMarks: inside, waterElevationZ: 0,
    label: label.replace(/\s+/g, " ").trim().replace(/^./, (first) => first.toUpperCase()).replace(/[A-Z]{2,}/g, (word) => word.charAt(0) + word.slice(1).toLowerCase()),
    confidence: 0.8,
  };
}
