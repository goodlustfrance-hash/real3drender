// UN FICHIER CAD, PLUSIEURS DESSINS, UN BÂTIMENT (ticket « MOTEUR GÉNÉRAL PLAN → ARCHITECTURE → 3D »).
//
// Un DWG d'agence porte souvent, sur une ou plusieurs planches : le plan de chaque niveau (parfois
// en plusieurs copies), la terrasse, les fondations, les façades, les coupes, les détails. Rien de
// cela ne doit être extrudé ensemble.
//
// Ce module décide, en règle générale :
//   1. les RÉGIONS du document et leur rôle (cad-views.ts : titres, copies, votes) ;
//   2. les plans qui deviennent des NIVEAUX : pour chaque niveau, la famille de copies la plus
//      représentée ; façades, coupes, fondations, détails et plans de masse ne sont jamais
//      extrudés ;
//   3. si cette décision est SÛRE : niveau 0 présent, niveaux contigus, une famille nettement
//      majoritaire par niveau, emprises compatibles. Sinon, il ne produit rien et demande à
//      l'utilisateur de confirmer le rôle des plans — une interprétation incertaine n'est jamais
//      présentée comme un bâtiment ;
//   4. l'ORIENTATION du bâtiment, apprise de ses murs : un dessin tourné de quelques degrés sur la
//      planche est redressé, les mêmes angles pour tous les niveaux ;
//   5. l'ASSEMBLAGE vertical, par le même assemblage multi-niveaux que les dossiers PDF.
import { separateCadRoofRole } from "./cad-roof-role.ts";
import type { ProjectPlan } from "../../types";
import { assembleMultiLevelPlan, levelDisplayName, type LevelSource } from "../projects/multi-level-plan.ts";
import type { ProjectDocumentLevel } from "../projects/project-document.ts";
import { canonicalBounds, canonicalSummary, translateCanonicalDocument, type CADPoint, type CanonicalCADDocument } from "./canonical-cad.ts";
import { layerFilterOf } from "./cad-layers.ts";
import { createGrid, dilate, erode, gridIndex, stampPolygon } from "../building/grid.ts";
import { cadFurniture } from "./cad-furniture.ts";
import { canonicalToProjectPlan } from "./canonical-to-plan.ts";
import { detectCADViews, extractCADView, plainCadText, type CADView } from "./cad-views.ts";
import { labelledPolygons, readCadSite } from "./cad-site.ts";
import { cadRoofCandidates, keptRoofs, replaceCadRoofs } from "./cad-roofs.ts";
import type { Coordinate } from "../../types";

export interface RegionProposal {
  viewId: string;
  name: string;
  role: CADView["role"];
  level: CADView["level"];
  /** Nombre de copies du dessin sur la planche (lui compris). */
  copies: number;
  duplicateOf?: string;
  decision: "level" | "not-extruded" | "duplicate" | "needs-confirmation";
  reason: string;
}

export interface RegionDecision {
  views: CADView[];
  proposals: RegionProposal[];
  confident: boolean;
  /** Pourquoi la décision n'est pas sûre, en clair. Vide quand elle l'est. */
  ambiguities: string[];
  chosen: Array<{ view: CADView; level: Exclude<ProjectDocumentLevel, null> }>;
}

export class RegionConfirmationRequired extends Error {
  readonly decision: RegionDecision;
  constructor(decision: RegionDecision) {
    super("Nous avons détecté plusieurs plans dans ce fichier. Confirmez leur rôle.");
    this.name = "RegionConfirmationRequired";
    this.decision = decision;
  }
}

/** LE JUGE A REFUSÉ : un niveau reconstruit ne correspond pas à son dessin (voir cad-fidelity.ts).
 *  Rien n'est construit — un échec explicite, motivé, vaut mieux qu'une villa fausse. */
export class CadReconstructionRejected extends Error {
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super(`La reconstruction ne correspond pas au dessin, rien n'a été construit : ${reasons.join(" ; ")}.`);
    this.name = "CadReconstructionRejected";
    this.reasons = reasons;
  }
}

const levelRank = (level: Exclude<ProjectDocumentLevel, null>) => (level === "roof_terrace" ? 1000 : level === "roof" ? 1001 : level);
const sizeOf = (view: CADView) => ({ width: view.bounds.maxX - view.bounds.minX, height: view.bounds.maxY - view.bounds.minY });
/** Deux emprises de niveaux d'un même bâtiment : chaque dimension à ±40 % l'une de l'autre — ou
 *  bien le niveau TIENT dans l'emprise du rez-de-chaussée et en couvre une part réelle. Un sous-sol
 *  ou un étage en retrait est plus petit que le rez-de-chaussée (mesuré : un sous-sol de 45 × 49 m
 *  sous un rez-de-chaussée de 101 × 60 m, jardin compris) ; un détail de 4 m n'est jamais un niveau. */
const compatible = (first: CADView, second: CADView) => {
  const a = sizeOf(first), b = sizeOf(second);
  const close = (x: number, y: number) => Math.min(x, y) / Math.max(x, y, 1e-9) >= 0.6;
  if ((close(a.width, b.width) && close(a.height, b.height)) || (close(a.width, b.height) && close(a.height, b.width))) return true;
  const fits = (a.width <= b.width * 1.05 && a.height <= b.height * 1.05) || (a.width <= b.height * 1.05 && a.height <= b.width * 1.05);
  return fits && a.width * a.height >= b.width * b.height * 0.15;
};

/** Décide quels dessins deviennent des niveaux. Fonction pure. */
export function decideRegions(document: CanonicalCADDocument): RegionDecision {
  const views = detectCADViews(document);
  const families = views.filter((view) => !view.duplicateOf).map((view) => ({ view, copies: 1 + views.filter((other) => other.duplicateOf === view.id).length }));
  const ambiguities: string[] = [];
  const byLevel = new Map<string, Array<{ view: CADView; copies: number; weight: number }>>();
  for (const family of families) {
    const { view } = family;
    if ((view.role !== "floor_plan" && view.role !== "roof_plan") || view.level === null) continue;
    const key = String(view.level);
    const list = byLevel.get(key) ?? [];
    list.push({ ...family, weight: family.copies * view.confidence });
    byLevel.set(key, list);
  }
  const chosen: RegionDecision["chosen"] = [];
  const runnersUp = new Set<string>();
  /** Les dessins à l'origine d'une ambiguïté : ce sont eux que l'utilisateur doit confirmer. */
  const unsure = new Set<string>();
  for (const [, candidates] of byLevel) {
    candidates.sort((first, second) => second.weight - first.weight);
    const [best, second] = candidates;
    if (second && best.weight < second.weight * 2) {
      ambiguities.push(`Deux dessins différents se présentent comme « ${best.view.name} » (${best.copies} et ${second.copies} exemplaire(s)).`);
      for (const candidate of candidates) unsure.add(candidate.view.id);
      continue;
    }
    for (const other of candidates.slice(1)) runnersUp.add(other.view.id);
    chosen.push({ view: best.view, level: best.view.level as Exclude<ProjectDocumentLevel, null> });
  }
  chosen.sort((first, second) => levelRank(first.level) - levelRank(second.level));
  const numeric = chosen.filter((entry) => typeof entry.level === "number").map((entry) => entry.level as number);
  if (!numeric.includes(0) && !(numeric.length > 0 && Math.min(...numeric) < 0)) ambiguities.push("Aucun plan de rez-de-chaussée n'a été identifié avec certitude.");
  for (let level = Math.min(0, ...numeric); level <= Math.max(0, ...numeric); level += 1) {
    if (numeric.length > 0 && !numeric.includes(level)) ambiguities.push(`Le niveau ${levelDisplayName(level)} manque entre les plans identifiés.`);
  }
  const ground = chosen.find((entry) => entry.level === 0) ?? chosen[0];
  if (ground) for (const entry of chosen) if (entry !== ground && !compatible(entry.view, ground.view)) {
    ambiguities.push(`« ${entry.view.name} » n'a pas l'emprise du rez-de-chaussée : est-ce bien le même bâtiment ?`);
    unsure.add(entry.view.id);
  }
  // Un dessin sans titre reconnu, de la taille d'un niveau, pourrait en être un. Un dessin que son
  // titre dit « plan », de la taille d'un niveau, EST un niveau dont on ignore lequel : il n'est
  // jamais écarté en silence (mesuré : un « plan ETAGE » ainsi perdu, la villa réduite à son
  // rez-de-chaussée sans un mot).
  if (ground) {
    for (const family of families) {
      const untitledPlan = family.view.role === "floor_plan" && family.view.level === null;
      if ((family.view.role !== "unknown" && !untitledPlan) || !compatible(family.view, ground.view)) continue;
      const lines = family.view.counts.lines + family.view.counts.polylines;
      if (untitledPlan) ambiguities.push(`« ${family.view.name} » est un plan de niveau, mais aucun titre ne dit lequel.`);
      else if (lines >= (ground.view.counts.lines + ground.view.counts.polylines) * 0.5) ambiguities.push(`« ${family.view.name} » a la taille d'un plan de niveau mais aucun titre ne dit lequel.`);
      else continue;
      unsure.add(family.view.id);
    }
  }

  const chosenIds = new Set(chosen.map((entry) => entry.view.id));
  const proposals: RegionProposal[] = views.map((view) => {
    const copies = view.duplicateOf ? 0 : 1 + views.filter((other) => other.duplicateOf === view.id).length;
    if (view.duplicateOf) return { viewId: view.id, name: view.name, role: view.role, level: view.level, copies, duplicateOf: view.duplicateOf, decision: "duplicate", reason: "Copie d'un dessin déjà retenu : jamais extrudée une seconde fois." };
    if (chosenIds.has(view.id)) return { viewId: view.id, name: view.name, role: view.role, level: view.level, copies, decision: "level", reason: `Devient le niveau « ${levelDisplayName(view.level as Exclude<ProjectDocumentLevel, null>)} »${copies > 1 ? ` (${copies} exemplaires identiques sur la planche)` : ""}.` };
    if (runnersUp.has(view.id)) return { viewId: view.id, name: view.name, role: view.role, level: view.level, copies, decision: ambiguities.length > 0 ? "needs-confirmation" : "not-extruded", reason: "Variante moins représentée d'un plan déjà retenu pour ce niveau." };
    if (unsure.has(view.id)) return { viewId: view.id, name: view.name, role: view.role, level: view.level, copies, decision: "needs-confirmation", reason: "Rôle ou niveau à confirmer : la planche ne le dit pas avec certitude." };
    const label = view.role === "elevation" ? "façade" : view.role === "section" ? "coupe" : view.role === "foundation" ? "plan de fondations" : view.role === "detail" ? "détail" : view.role === "site_plan" ? "plan de masse" : view.role === "floor_plan" ? "plan sans niveau identifié" : "dessin non identifié";
    return { viewId: view.id, name: view.name, role: view.role, level: view.level, copies, decision: "not-extruded", reason: `Non extrudé : ${label}.` };
  });
  return { views, proposals, confident: chosen.length > 0 && ambiguities.length === 0, ambiguities, chosen };
}

/** Orientation dominante des murs d'un document, en radians dans [-45°, 45°[. */
export function dominantWallAngle(document: CanonicalCADDocument): number {
  const filter = layerFilterOf(document);
  let sin = 0, cos = 0;
  const add = (a: CADPoint, b: CADPoint, layer: string) => {
    const role = filter.role(layer);
    if (role !== "wall" && role !== "low_wall" && !(role === "other" && !filter.prefersNamedLayers)) return;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x) * 4;
    sin += Math.sin(angle) * length; cos += Math.cos(angle) * length;
  };
  for (const line of document.lines) add(line.start, line.end, line.layer);
  for (const polyline of document.polylines) for (let index = 0; index + 1 < polyline.points.length; index += 1) add(polyline.points[index], polyline.points[index + 1], polyline.layer);
  if (sin === 0 && cos === 0) return 0;
  return Math.atan2(sin, cos) / 4;
}

/** Tourne puis recadre un document : un changement de repère, jamais une déformation. */
export function orientCanonicalDocument(document: CanonicalCADDocument, angle: number): CanonicalCADDocument {
  if (Math.abs(angle) < (0.2 * Math.PI) / 180) return document;
  const cos = Math.cos(-angle), sin = Math.sin(-angle);
  const turn = <T extends CADPoint>(point: T): T => ({ ...point, x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos });
  const degrees = (-angle * 180) / Math.PI;
  const turned: CanonicalCADDocument = {
    ...document,
    fills: document.fills?.map(fill => ({ ...fill, points: fill.points.map(turn) })),
    lines: document.lines.map((line) => ({ ...line, start: turn(line.start), end: turn(line.end) })),
    polylines: document.polylines.map((polyline) => ({ ...polyline, points: polyline.points.map(turn) })),
    arcs: document.arcs.map((arc) => ({ ...arc, center: turn(arc.center), startAngle: arc.startAngle + degrees, endAngle: arc.endAngle + degrees })),
    blocks: document.blocks.map((block) => ({ ...block, position: turn(block.position), rotation: block.rotation + degrees })),
    texts: document.texts.map((text) => ({ ...text, position: turn(text.position) })),
    dimensions: document.dimensions.map((dimension) => ({ ...dimension, ...(dimension.start ? { start: turn(dimension.start) } : {}), ...(dimension.end ? { end: turn(dimension.end) } : {}) })),
    walls: document.walls.map((wall) => ({ ...wall, start: turn(wall.start), end: turn(wall.end) })),
    doors: document.doors.map((opening) => ({ ...opening, position: turn(opening.position) })),
    windows: document.windows.map((opening) => ({ ...opening, position: turn(opening.position) })),
    spaces: document.spaces.map((space) => ({ ...space, polygon: space.polygon.map(turn), ...(space.position ? { position: turn(space.position) } : {}) })),
    elements: document.elements.map((element) => ({ ...element, ...(element.polygon ? { polygon: element.polygon.map(turn) } : {}), ...(element.position ? { position: turn(element.position) } : {}) })),
    warnings: [...document.warnings, `Dessin redressé de ${((angle * 180) / Math.PI).toFixed(2)}° : l'orientation des murs est lue sur le dessin lui-même.`],
  };
  return turned;
}

/** Une vue prête à devenir un niveau : extraite, redressée selon l'orientation du DOCUMENT (la même
 *  pour tous les niveaux), puis ramenée près de l'origine. */
export function levelDocumentOf(document: CanonicalCADDocument, view: CADView, angle = dominantWallAngle(document)): CanonicalCADDocument {
  const extracted = extractCADView(document, view);
  const oriented = orientCanonicalDocument(extracted, angle);
  const bounds = canonicalBounds(oriented);
  if (!bounds) return oriented;
  const dx = -bounds.minX, dy = -bounds.minY;
  const move = <T extends CADPoint>(point: T): T => ({ ...point, x: point.x + dx, y: point.y + dy });
  return {
    ...oriented,
    // Le point de la planche devenu l'origine du niveau : c'est lui qui permet de dire, plus tard,
    // où ce niveau était dessiné par rapport aux autres (voir buildingFromCadDocument).
    metadata: { ...oriented.metadata, sheetOriginX: bounds.minX, sheetOriginY: bounds.minY, sheetTurned: oriented !== extracted },
    fills: oriented.fills?.map(fill => ({ ...fill, points: fill.points.map(move) })),
    lines: oriented.lines.map((line) => ({ ...line, start: move(line.start), end: move(line.end) })),
    polylines: oriented.polylines.map((polyline) => ({ ...polyline, points: polyline.points.map(move) })),
    arcs: oriented.arcs.map((arc) => ({ ...arc, center: move(arc.center) })),
    blocks: oriented.blocks.map((block) => ({ ...block, position: move(block.position) })),
    texts: oriented.texts.map((text) => ({ ...text, position: move(text.position) })),
    dimensions: oriented.dimensions.map((dimension) => ({ ...dimension, ...(dimension.start ? { start: move(dimension.start) } : {}), ...(dimension.end ? { end: move(dimension.end) } : {}) })),
  };
}

/** LE CONTEXTE D'UN NIVEAU SUR SA PLANCHE : tout ce qui est dessiné dans le CADRE du dessin (ou, sans
 *  cadre, autour de son emprise), sur TOUS les calques, hors des autres dessins — le jardin, la
 *  piscine, les terrasses. Orienté et posé exactement comme le document du niveau (mêmes angle et
 *  origine), pour que ses polygones tombent dans le repère du plan de ce niveau. */
export function siteDocumentOf(document: CanonicalCADDocument, view: CADView, others: CADView[], angle = dominantWallAngle(document)): CanonicalCADDocument {
  const reach = view.frame ?? (() => { const width = view.bounds.maxX - view.bounds.minX, height = view.bounds.maxY - view.bounds.minY; return { minX: view.bounds.minX - width * 0.35, maxX: view.bounds.maxX + width * 0.35, minY: view.bounds.minY - height * 0.35, maxY: view.bounds.maxY + height * 0.35 }; })();
  const inside = (point: CADPoint) => point.x >= reach.minX && point.x <= reach.maxX && point.y >= reach.minY && point.y <= reach.maxY;
  const foreign = others.filter((other) => other.id !== view.id && (other.space ?? "model") === (view.space ?? "model"));
  const elsewhere = (point: CADPoint) => foreign.some((other) => point.x >= other.bounds.minX && point.x <= other.bounds.maxX && point.y >= other.bounds.minY && point.y <= other.bounds.maxY);
  const kept = (points: CADPoint[]) => points.every(inside) && !points.some(elsewhere);
  const level = levelDocumentOf(document, view, angle);
  const originX = level.metadata.sheetOriginX, originY = level.metadata.sheetOriginY;
  const oriented = orientCanonicalDocument({
    ...document,
    lines: document.lines.filter((line) => (line.space ?? "model") === (view.space ?? "model") && kept([line.start, line.end])),
    polylines: document.polylines.filter((polyline) => (polyline.space ?? "model") === (view.space ?? "model") && kept(polyline.points)),
    arcs: document.arcs.filter((arc) => (arc.space ?? "model") === (view.space ?? "model") && kept([arc.center])),
    texts: document.texts.filter((text) => (text.space ?? "model") === (view.space ?? "model") && kept([text.position])),
    // Les insertions de blocs voyagent avec le dessin : ce sont elles qui disent où sont plantés
    // les arbres (voir cad-site.ts).
    blocks: document.blocks.filter((block) => (block.space ?? "model") === (view.space ?? "model") && kept([block.position])),
    dimensions: [], fills: [],
  }, angle);
  const dx = typeof originX === "number" ? -originX : 0, dy = typeof originY === "number" ? -originY : 0;
  const move = <T extends CADPoint>(point: T): T => ({ ...point, x: point.x + dx, y: point.y + dy });
  return {
    ...oriented,
    lines: oriented.lines.map((line) => ({ ...line, start: move(line.start), end: move(line.end) })),
    polylines: oriented.polylines.map((polyline) => ({ ...polyline, points: polyline.points.map(move) })),
    arcs: oriented.arcs.map((arc) => ({ ...arc, center: move(arc.center) })),
    texts: oriented.texts.map((text) => ({ ...text, position: move(text.position) })),
    blocks: oriented.blocks.map((block) => ({ ...block, position: move(block.position) })),
  };
}

/** Part de la longueur d'un mur prise dans l'eau au-delà de laquelle il n'est pas un mur. */
const WATER_SHARE = 0.5;
/** Rayon de fermeture d'un bassin : une échancrure de moins de 3 m dans son contour (le dessin
 *  d'une passerelle, d'une île, d'un pas japonais) est de l'eau autour d'un ouvrage. */
const WATER_CLOSE_M = 1.5;

/** RIEN N'EST EXTRUDÉ DANS L'EAU. Un « mur » dont plus de la moitié de la longueur est dans un
 *  bassin que le plan nomme — passerelle, pas japonais, plongeoir, marche — n'est pas un mur du
 *  bâtiment : extrudé, il dressait une paroi de pleine hauteur au milieu de l'eau (mesuré : les
 *  dalles d'une passerelle partant de la galerie, treize « murs » dans un bassin). Le contour du
 *  bassin contourne souvent l'ouvrage : il est d'abord refermé sur ses échancrures étroites. Le mur
 *  est retiré avec ses baies et gardé comme élément vu, à interpréter. Un mur qui LONGE un bassin,
 *  ou l'angle d'un bâtiment qu'un bassin enveloppe, n'est pas touché. */
export function withoutWallsInWater(plan: ProjectPlan, warnings: string[] = []): ProjectPlan {
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  const pools = (plan.site?.pools ?? []).map((pool) => pool.polygon.map((point) => ({ x: point.x * metre, y: point.y * metre }))).filter((polygon) => polygon.length >= 3);
  if (pools.length === 0 || plan.walls.length === 0) return plan;
  const all = pools.flat();
  const grid = createGrid({ minX: Math.min(...all.map((point) => point.x)), minY: Math.min(...all.map((point) => point.y)), maxX: Math.max(...all.map((point) => point.x)), maxY: Math.max(...all.map((point) => point.y)) }, 0.1, WATER_CLOSE_M + 0.5);
  const water = new Uint8Array(grid.cols * grid.rows);
  for (const polygon of pools) {
    const own = new Uint8Array(water.length);
    stampPolygon(grid, own, [polygon]);
    const closed = erode(grid, dilate(grid, own, WATER_CLOSE_M), WATER_CLOSE_M);
    for (let index = 0; index < water.length; index += 1) if (closed[index] || own[index]) water[index] = 1;
  }
  const wetAt = (x: number, y: number) => {
    const col = Math.floor((x * metre - grid.minX) / grid.cell), row = Math.floor((y * metre - grid.minY) / grid.cell);
    return col >= 0 && row >= 0 && col < grid.cols && row < grid.rows && water[gridIndex(grid, col, row)] === 1;
  };
  const wet = plan.walls.filter((wall) => {
    let inWater = 0;
    for (let step = 0; step < 9; step += 1) { const t = (step + 0.5) / 9; if (wetAt(wall.start.x + (wall.end.x - wall.start.x) * t, wall.start.y + (wall.end.y - wall.start.y) * t)) inWater += 1; }
    return inWater / 9 > WATER_SHARE;
  });
  if (wet.length === 0) return plan;
  const ids = new Set(wet.map((wall) => wall.id));
  const keep = (opening: { hostWallId?: string }) => !opening.hostWallId || !ids.has(opening.hostWallId);
  warnings.push(`${wet.length} tracé(s) dans l'eau d'un bassin (passerelle, pas japonais, marche) : non extrudé(s) en mur(s).`);
  return {
    ...plan,
    walls: plan.walls.filter((wall) => !ids.has(wall.id)),
    doors: plan.doors.filter(keep), windows: plan.windows.filter(keep), openings: plan.openings.filter(keep),
    detectedElements: [...plan.detectedElements, ...wet.map((wall) => ({
      id: `${wall.id}:in-water`, type: "other" as const, name: "Ouvrage dans un bassin (passerelle, pas japonais, marche) : non extrudé",
      position: { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, confidence: wall.confidence, provenance: wall.provenance,
    }))],
  };
}

/** Les traits de menuiserie d'un niveau (calques de portes et de fenêtres), dans le repère du plan. */
function joineryInk(document: CanonicalCADDocument, toPlan: (point: CADPoint) => Coordinate): Array<{ a: Coordinate; b: Coordinate }> {
  const filter = layerFilterOf(document);
  const ink: Array<{ a: Coordinate; b: Coordinate }> = [];
  const add = (start: CADPoint, end: CADPoint) => { const a = toPlan(start), b = toPlan(end); if (Math.hypot(b.x - a.x, b.y - a.y) >= 0.3) ink.push({ a, b }); };
  for (const line of document.lines) if (filter.role(line.layer) === "opening") add(line.start, line.end);
  for (const polyline of document.polylines) {
    if (filter.role(polyline.layer) !== "opening") continue;
    for (let index = 0; index + 1 < polyline.points.length; index += 1) add(polyline.points[index], polyline.points[index + 1]);
    if (polyline.closed && polyline.points.length > 2) add(polyline.points[polyline.points.length - 1], polyline.points[0]);
  }
  return ink;
}

/** UN NIVEAU D'UNE PLANCHE CAD, converti avec tout ce que son dessin dit : ses murs et ses baies
 *  (canonical-to-plan.ts), les TOITS que son plan dessine au-dessus du niveau inférieur (cad-roofs.ts)
 *  et, pour le rez-de-chaussée, le SITE autour du bâtiment (cad-site.ts). C'est LA conversion d'une
 *  vue de planche : le parcours par régions confirmées (rebuild-runner.ts) et la lecture d'un fichier
 *  entier (buildingFromCadDocument) passent tous deux ici — jamais deux lectures différentes. */
export function cadLevelPlan(document: CanonicalCADDocument, view: CADView, options: { views: CADView[]; ground: boolean; roofs: boolean; source: { filename: string; mimeType: string }; angle?: number }): { plan: ProjectPlan; warnings: string[] } {
  const angle = options.angle ?? dominantWallAngle(document);
  const levelDocument = levelDocumentOf(document, view, angle);
  const converted = canonicalToProjectPlan(levelDocument, options.source);
  const warnings = [...converted.warnings];
  let plan = converted.plan;
  const geometry = converted.geometry;
  if (!geometry) return { plan, warnings };
  // LE MOBILIER DU NIVEAU vient du CADRE du dessin, tous calques confondus — comme ses noms et son
  // site : le document du niveau ne garde que les calques de bâtiment, et c'est précisément sur les
  // autres que le mobilier est dessiné.
  {
    const around = siteDocumentOf(document, view, options.views, angle);
    const furniture = cadFurniture(translateCanonicalDocument(around, { x: -geometry.offset.x, y: -geometry.offset.y }), layerFilterOf(document), geometry.scale);
    if (furniture.length > 0) plan = { ...plan, drawnFurniture: furniture };
  }
  if (!options.roofs && !options.ground) return { plan, warnings };
  const toPlan = (point: CADPoint): Coordinate => ({ x: (point.x - geometry.offset.x) * geometry.scale, y: (point.y - geometry.offset.y) * geometry.scale });
  // Les mots et les polygones nommés viennent du CADRE du dessin, tous calques confondus : sur le
  // dossier de recette, les terrasses d'étage et la piscine sont des polygones d'un calque
  // « Arbre-2 » que le filtre des calques de bâtiment écarte, à raison, du document du niveau.
  const context = siteDocumentOf(document, view, options.views, angle);
  // CE QUE LE PLAN D'ÉTAGE DESSINE AU-DESSUS DU NIVEAU INFÉRIEUR : ses traits vus, lus comme toits.
  // Le rez-de-chaussée n'en dessine pas : il couvre le sous-sol par sa propre dalle, et ses terrasses
  // nommées appartiennent au site.
  if (options.roofs) {
    const candidates = cadRoofCandidates({
      seenInk: geometry.seenInk,
      // L'ENVELOPPE DE CE NIVEAU ferme les toits du niveau inférieur qui butent contre lui : ses
      // faces coupées, les axes de ses murs reconstruits, et ses MENUISERIES telles que dessinées —
      // une façade vitrée dont seuls quelques panneaux deviennent des parois laissait l'étage ouvert,
      // et son salon passait pour une terrasse (mesuré : écarts de 1,5 m entre panneaux coulissants).
      cutInk: [...(geometry.cutInk ?? []), ...plan.walls.map((wall) => ({ a: wall.start, b: wall.end })), ...joineryInk(levelDocument, toPlan)],
      labels: context.texts.map((text) => ({ text: plainCadText(text.value), position: toPlan(text.position) })),
      labelledPolygons: labelledPolygons({ document: context, toPlan, source: options.source }, /terrasse/i),
    });
    plan = { ...plan, cadRoofs: candidates };
    warnings.push(`${candidates.length} emprise(s) de toiture lue(s) dans les traits vus (${candidates.filter((roof) => roof.kind === "pitched").length} à pans).`);
  }
  // LE SITE AUTOUR DU REZ-DE-CHAUSSÉE : piscine, bassins, terrasses, jardins, parcelle.
  if (options.ground) {
    const hint = plan.walls.length ? { x: plan.walls.reduce((sum, wall) => sum + wall.start.x, 0) / plan.walls.length, y: plan.walls.reduce((sum, wall) => sum + wall.start.y, 0) / plan.walls.length } : undefined;
    const site = readCadSite({ document: context, toPlan, source: options.source, buildingHint: hint });
    if (site.site) plan = withoutWallsInWater({ ...plan, site: site.site }, warnings);
    // Un rez-de-chaussée sans toit dessiné porte tout de même la marque d'une planche CAD lue en entier.
    if (plan.cadRoofs === undefined) plan = { ...plan, cadRoofs: [] };
    warnings.push(`site lu autour du bâtiment — ${site.site?.pools.length ?? 0} bassin(s), ${site.site?.surfaces.length ?? 0} surface(s) nommée(s)${site.site?.parcel ? ", parcelle" : ""}${site.refused.length ? ` ; écarté : ${site.refused.map((entry) => entry.label).join(", ")}` : ""}.`);
  }
  return { plan, warnings };
}

/** Le bâtiment d'un document CAD. Un document sémantique (IFC) ou d'un seul dessin est converti
 *  directement ; un document à plusieurs dessins passe par la décision des régions, et lève
 *  RegionConfirmationRequired quand elle n'est pas sûre. */
export function buildingFromCadDocument(document: CanonicalCADDocument, source: { filename: string; mimeType: string }): { plan: ProjectPlan; warnings: string[]; decision: RegionDecision | null } {
  if (canonicalSummary(document).semantic) {
    const { plan, warnings } = canonicalToProjectPlan(document, source);
    return { plan, warnings, decision: null };
  }
  const decision = decideRegions(document);
  if (decision.views.length <= 1) {
    const angle = dominantWallAngle(document);
    const { plan, warnings } = canonicalToProjectPlan(orientCanonicalDocument(document, angle), source);
    return { plan, warnings, decision };
  }
  if (!decision.confident) throw new RegionConfirmationRequired(decision);
  const angle = dominantWallAngle(document);
  const warnings: string[] = [];
  const lowestRank = Math.min(...decision.chosen.map((entry) => levelRank(entry.level)));
  const groundEntry = decision.chosen.find((entry) => entry.level === 0) ?? decision.chosen.find((entry) => levelRank(entry.level) === lowestRank);
  const sources: LevelSource[] = decision.chosen.map((entry) => {
    const converted = cadLevelPlan(document, entry.view, { views: decision.views, angle, source, ground: entry === groundEntry, roofs: !!groundEntry && levelRank(entry.level) > levelRank(groundEntry.level) });
    warnings.push(...converted.warnings.filter((warning) => /mur\(s\) reconstruit|redressé|needs_confirmation|éléments VUS|toiture|site lu|Hauteur sous plafond|repères écrits|dans l'eau/.test(warning)).map((warning) => `${entry.view.name} : ${warning}`));
    return { level: entry.level, name: levelDisplayName(entry.level), plan: converted.plan };
  });
  // LE JUGE A LE DERNIER MOT : un niveau dont la reconstruction ne correspond pas à son dessin ne
  // devient jamais un bâtiment présenté comme celui du dossier (mesuré : un jardin extrudé en vingt
  // îlots de murs autour d'un rez-de-chaussée, affiché comme « la villa »).
  const rejected = sources.flatMap((entry) => (entry.plan.sourceFidelity?.status === "mismatch" ? entry.plan.sourceFidelity.reasons.map((reason) => `${entry.name} : ${reason}`) : []));
  if (rejected.length > 0) throw new CadReconstructionRejected(rejected);
  const assembled = assembleMultiLevelPlan(sources);
  const ignored = decision.proposals.filter((proposal) => proposal.decision !== "level");
  warnings.push(`${decision.views.length} dessin(s) détecté(s) : ${decision.chosen.length} niveau(x) retenu(s) (${decision.chosen.map((entry) => entry.view.name).join(", ")}), ${ignored.filter((proposal) => proposal.decision === "duplicate").length} copie(s) écartée(s), ${ignored.filter((proposal) => proposal.decision === "not-extruded").length} dessin(s) non extrudé(s) (façades, coupes, fondations, détails).`);
  const datums = levelDatums(document, decision);
  // Des altitudes lues sur les coupes déplacent les planchers : les toits, posés sur eux, suivent.
  const stacked = datums ? replaceCadRoofs(withLevelDatums(assembled.plan, datums)) : assembled.plan;
  const plan = separateCadRoofRole(stacked, new Set(decision.chosen.flatMap((entry,index) => entry.level === "roof" ? [`level-${index}`] : [])));
  { const kept = keptRoofs(plan.cadRoofs); if (plan.cadRoofs?.length) warnings.push(`Toitures : ${kept.length} retenue(s) sur ${plan.cadRoofs.length} (${plan.cadRoofs.length - kept.length} écartée(s) hors du bâtiment).`); }
  if (datums) warnings.push(`Altitudes des planchers lues sur les coupes et façades : ${datums.map((value) => `+${value.toFixed(2)}`).join(", ")} m.`);
  return { plan: { ...plan, source: { filename: source.filename, mimeType: source.mimeType, page: 1, pdfFirstPageOnly: false } }, warnings, decision };
}

/** COTES DE NIVEAU écrites sur les coupes et les façades (« NPT +3.20 », « NIV. +2.90 », « FFL
 *  +3.00 », « Niveau +6.10 »). Les valeurs à moins de 1,80 m l'une de l'autre décrivent un même
 *  plancher (terrain puis dalle finie) : la plus haute est retenue. Rendues seulement quand leur
 *  nombre correspond exactement aux planchers retenus — sinon rien n'est appliqué. */
export function levelDatums(document: CanonicalCADDocument, decision: RegionDecision): number[] | null {
  const MARK = /(?:N\.?\s?P\.?\s?T\.?|NIV(?:EAU)?\.?|F\.?F\.?L\.?|LEVEL|COTA|N\.?F\.?P\.?)\s*(%%P|±|\+|-)?\s*(\d{1,2}[.,]\d{2})\b/i;
  const drawings = decision.views.filter((view) => (view.role === "section" || view.role === "elevation") && !view.duplicateOf);
  if (drawings.length === 0) return null;
  const values = new Set<number>();
  for (const text of document.texts) {
    if (!drawings.some((view) => {
      const margin = Math.max(view.bounds.maxX - view.bounds.minX, view.bounds.maxY - view.bounds.minY) * 0.12;
      return text.position.x >= view.bounds.minX - margin && text.position.x <= view.bounds.maxX + margin && text.position.y >= view.bounds.minY - margin && text.position.y <= view.bounds.maxY + margin;
    })) continue;
    const match = MARK.exec(text.value.replace(/\\[A-Za-z][^;\\]*;|[{}]/g, " "));
    if (!match) continue;
    const value = Number(match[2].replace(",", ".")) * (match[1] === "-" ? -1 : 1);
    if (Number.isFinite(value) && value > -5 && value < 60) values.add(Math.round(value * 100) / 100);
  }
  const sorted = [...values].sort((a, b) => a - b);
  const floors: number[] = [];
  for (const value of sorted) {
    if (floors.length > 0 && value - floors[floors.length - 1] < 1.8) floors[floors.length - 1] = value;
    else floors.push(value);
  }
  return floors.length === decision.chosen.length && floors.length >= 2 ? floors : null;
}

/** Applique les altitudes lues : chaque plancher à sa cote (le rez-de-chaussée à 0), la hauteur de
 *  chaque niveau jusqu'au plancher suivant moins la dalle, et les murs sans hauteur lue à cette
 *  hauteur. Le dernier niveau garde la sienne. */
function withLevelDatums(plan: ProjectPlan, datums: number[]): ProjectPlan {
  const SLAB_M = 0.25;
  const ordered = [...plan.levels].sort((a, b) => a.index - b.index);
  const levels = plan.levels.map((level) => {
    const index = ordered.indexOf(level);
    const elevationZ = Math.round((datums[index] - datums[0]) * 1000) / 1000;
    const height = index + 1 < datums.length ? Math.round((datums[index + 1] - datums[index] - SLAB_M) * 1000) / 1000 : level.height;
    return { ...level, elevationZ, height, heightStatus: index + 1 < datums.length ? ("known" as const) : level.heightStatus, slabThickness: SLAB_M };
  });
  const heightOf = new Map(levels.map((level) => [level.id, level] as const));
  return {
    ...plan,
    levels,
    walls: plan.walls.map((wall) => {
      const level = wall.levelId ? heightOf.get(wall.levelId) : undefined;
      if (!level || wall.heightStatus === "known" || level.heightStatus !== "known" || wall.height < 1.5) return wall;
      return { ...wall, height: level.height, heightStatus: "derived-from-level" as const };
    }),
  };
}
