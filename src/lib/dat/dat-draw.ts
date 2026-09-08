// Tracé des planches du DAT (ticket « COUPES / FAÇADES + DAT PDF », points 6 et 7).
//
// Ce module ne connaît ni les projets, ni les documents, ni le PDF final : il sait dessiner UNE
// figure dans UN cadre, à UNE échelle. Tout est vectoriel — murs, ouvertures, cotations, hachures
// de terrain, flèche du nord, échelle graphique — donc net à n'importe quel zoom et imprimable.
import type { PdfPage, RGB } from "./pdf-writer.ts";
import { measureText } from "./pdf-writer.ts";
import type { DatLevel, FacadeFigure, Pt, SectionFigure } from "./dat-geometry.ts";
import { pointsPerMeterAt } from "./dat-geometry.ts";

export const INK: RGB = [0.11, 0.12, 0.14];
export const LIGHT: RGB = [0.62, 0.64, 0.68];
export const HAIRLINE: RGB = [0.78, 0.79, 0.82];
export const ACCENT: RGB = [0.36, 0.45, 0.62];
export const PAPER_FILL: RGB = [0.94, 0.945, 0.95];

export interface Box { x: number; y: number; width: number; height: number }

/** Projection mètres -> points, centrée dans le cadre. Une seule instance sert à TOUTE une planche :
 *  c'est ce qui garantit que la cotation, la figure et l'échelle graphique parlent de la même chose. */
export interface Projection { toPage: (point: Pt) => { x: number; y: number }; pointsPerMeter: number; scale: number; box: Box }

export function createProjection(bounds: { minX: number; minY: number; maxX: number; maxY: number }, box: Box, scale: number): Projection {
  const pointsPerMeter = pointsPerMeterAt(scale);
  const width = (bounds.maxX - bounds.minX) * pointsPerMeter;
  const height = (bounds.maxY - bounds.minY) * pointsPerMeter;
  const offsetX = box.x + (box.width - width) / 2;
  const offsetY = box.y + (box.height - height) / 2;
  return {
    pointsPerMeter,
    scale,
    box,
    toPage: (point) => ({ x: offsetX + (point.x - bounds.minX) * pointsPerMeter, y: offsetY + (point.y - bounds.minY) * pointsPerMeter }),
  };
}

// --- Cotation -----------------------------------------------------------------------------------

/** Ligne de cote horizontale ou verticale avec ses deux extrémités marquées et sa valeur. Le
 *  format est celui d'un plan d'architecte : mètres à deux décimales. */
export function dimension(page: PdfPage, from: { x: number; y: number }, to: { x: number; y: number }, value: number, options: { vertical?: boolean; size?: number } = {}): void {
  const size = options.size ?? 6.5;
  page.line(from.x, from.y, to.x, to.y, { color: ACCENT, width: 0.4 });
  const tick = 2.4;
  if (options.vertical) {
    page.line(from.x - tick, from.y, from.x + tick, from.y, { color: ACCENT, width: 0.6 });
    page.line(to.x - tick, to.y, to.x + tick, to.y, { color: ACCENT, width: 0.6 });
    page.text(from.x - 3, (from.y + to.y) / 2 + size / 3, `${value.toFixed(2)}`, { size, color: ACCENT, align: "right" });
  } else {
    page.line(from.x, from.y - tick, from.x, from.y + tick, { color: ACCENT, width: 0.6 });
    page.line(to.x, to.y - tick, to.x, to.y + tick, { color: ACCENT, width: 0.6 });
    const label = `${value.toFixed(2)}`;
    const middle = (from.x + to.x) / 2;
    page.rect(middle - measureText(label, size) / 2 - 1.5, from.y - size + 1, measureText(label, size) + 3, size + 1, { fill: [1, 1, 1] });
    page.text(middle, from.y - 1.5, label, { size, color: ACCENT, align: "center" });
  }
}

/** Échelle graphique : la seule cotation qui reste vraie si le lecteur imprime la page à une autre
 *  taille — d'où sa présence sur toutes les planches, à côté de l'échelle nominale. */
export function scaleBar(page: PdfPage, x: number, y: number, projection: Projection): void {
  const meters = projection.pointsPerMeter * 5 > 120 ? 1 : projection.pointsPerMeter * 5 > 40 ? 5 : 10;
  const width = meters * projection.pointsPerMeter;
  page.rect(x, y, width / 2, 3.2, { fill: INK });
  page.rect(x + width / 2, y, width / 2, 3.2, { fill: [1, 1, 1], stroke: { color: INK, width: 0.4 } });
  page.text(x, y + 11, "0", { size: 6, color: LIGHT });
  page.text(x + width, y + 11, `${meters} m`, { size: 6, color: LIGHT, align: "center" });
  page.text(x, y - 3, `Échelle 1:${projection.scale}`, { size: 6.5, color: INK, weight: "bold" });
}

export function northArrow(page: PdfPage, x: number, y: number, radius = 11): void {
  page.circle(x, y, radius, { stroke: { color: LIGHT, width: 0.5 } });
  page.polygon([{ x, y: y - radius + 1 }, { x: x + radius * 0.42, y: y + radius * 0.55 }, { x, y: y + radius * 0.2 }], { fill: INK });
  page.polygon([{ x, y: y - radius + 1 }, { x: x - radius * 0.42, y: y + radius * 0.55 }, { x, y: y + radius * 0.2 }], { fill: [1, 1, 1], stroke: { color: INK, width: 0.4 } });
  page.text(x, y - radius - 3, "N", { size: 7, weight: "bold", align: "center", color: INK });
}

// --- Plan d'un niveau ---------------------------------------------------------------------------

/** Dessine le plan d'UN niveau : pièces, murs, ouvertures, noms et surfaces, puis les cotes
 *  d'encombrement. Ce qui n'existe pas dans le modèle n'est pas dessiné — un niveau sans pièce
 *  nommée sort sans étiquette, jamais avec des noms de pièces inventés. */
export function drawLevelPlan(page: PdfPage, level: DatLevel, projection: Projection, options: { showRoomLabels?: boolean } = {}): void {
  for (const room of level.rooms) {
    if (!room.polygon || room.polygon.length < 3) continue;
    page.polygon(room.polygon.map(projection.toPage), { fill: PAPER_FILL, stroke: { color: HAIRLINE, width: 0.3 } });
  }
  for (const wall of level.walls) {
    const a = projection.toPage(wall.a);
    const b = projection.toPage(wall.b);
    page.line(a.x, a.y, b.x, b.y, { color: INK, width: Math.max(1.1, wall.thickness * projection.pointsPerMeter) });
  }
  // Les ouvertures sont TRANCHÉES dans le mur (blanc), puis re-marquées : c'est la lecture normale
  // d'un plan — un trait fin pour une fenêtre, un quart de cercle pour le débattement d'une porte.
  for (const opening of level.openings) {
    const center = projection.toPage(opening.center);
    const half = (opening.width * projection.pointsPerMeter) / 2;
    const dx = Math.cos(opening.angle);
    const dy = Math.sin(opening.angle);
    const thickness = Math.max(1.4, 0.22 * projection.pointsPerMeter);
    page.line(center.x - dx * half, center.y - dy * half, center.x + dx * half, center.y + dy * half, { color: [1, 1, 1], width: thickness + 0.6 });
    if (opening.kind === "window") {
      page.line(center.x - dx * half, center.y - dy * half, center.x + dx * half, center.y + dy * half, { color: INK, width: 0.5 });
    } else if (opening.kind === "door") {
      const nx = -dy;
      const ny = dx;
      page.line(center.x - dx * half, center.y - dy * half, center.x - dx * half + nx * half * 2, center.y - dy * half + ny * half * 2, { color: LIGHT, width: 0.4 });
      const steps = 8;
      const arc = Array.from({ length: steps + 1 }, (_, index) => {
        const angle = (Math.PI / 2) * (index / steps);
        const radius = half * 2;
        return { x: center.x - dx * half + Math.cos(angle) * radius * dx + Math.sin(angle) * radius * nx, y: center.y - dy * half + Math.cos(angle) * radius * dy + Math.sin(angle) * radius * ny };
      });
      page.polygon(arc, { stroke: { color: LIGHT, width: 0.4, dash: [1.5, 1.5] }, close: false });
    } else {
      page.line(center.x - dx * half, center.y - dy * half, center.x + dx * half, center.y + dy * half, { color: LIGHT, width: 0.5, dash: [2, 2] });
    }
  }
  if (options.showRoomLabels !== false) {
    for (const room of level.rooms) {
      const center = projection.toPage(room.center);
      page.text(center.x, center.y, room.name, { size: 7, weight: "bold", align: "center", color: INK });
      if (room.area > 0.5) page.text(center.x, center.y + 8, `${room.area.toFixed(1)} m²`, { size: 6.2, align: "center", color: LIGHT });
    }
  }
  if (level.bounds) {
    const topLeft = projection.toPage({ x: level.bounds.minX, y: level.bounds.minY });
    const bottomRight = projection.toPage({ x: level.bounds.maxX, y: level.bounds.maxY });
    dimension(page, { x: topLeft.x, y: topLeft.y - 14 }, { x: bottomRight.x, y: topLeft.y - 14 }, level.bounds.maxX - level.bounds.minX);
    dimension(page, { x: topLeft.x - 16, y: topLeft.y }, { x: topLeft.x - 16, y: bottomRight.y }, level.bounds.maxY - level.bounds.minY, { vertical: true });
  }
}

// --- Coupes et façades --------------------------------------------------------------------------

interface VerticalProjection { toX: (value: number) => number; toY: (elevation: number) => number; pointsPerMeter: number; scale: number }

export function createVerticalProjection(span: { min: number; max: number }, heights: { min: number; max: number }, box: Box, scale: number): VerticalProjection {
  const pointsPerMeter = pointsPerMeterAt(scale);
  const width = (span.max - span.min) * pointsPerMeter;
  const height = (heights.max - heights.min) * pointsPerMeter;
  const offsetX = box.x + (box.width - width) / 2;
  const baseline = box.y + (box.height + height) / 2;
  return { pointsPerMeter, scale, toX: (value) => offsetX + (value - span.min) * pointsPerMeter, toY: (elevation) => baseline - (elevation - heights.min) * pointsPerMeter };
}

function terrainLine(page: PdfPage, projection: VerticalProjection, span: { min: number; max: number }, terrain: number): void {
  const y = projection.toY(terrain);
  const from = projection.toX(span.min) - 26;
  const to = projection.toX(span.max) + 26;
  page.line(from, y, to, y, { color: INK, width: 1.1 });
  // Hachures de terrain : la convention de dessin qui distingue le sol du vide, tracée réellement
  // et non suggérée par un aplat.
  for (let x = from; x < to; x += 6) page.line(x, y, x - 4, y + 5, { color: LIGHT, width: 0.35 });
  page.text(from, y + 14, "Terrain naturel", { size: 6, color: LIGHT });
}

function roofProfile(page: PdfPage, projection: VerticalProjection, roof: SectionFigure["roof"]): void {
  if (!roof) return;
  const base = projection.toY(roof.base);
  const ridge = projection.toY(roof.ridge);
  const left = projection.toX(roof.from);
  const right = projection.toX(roof.to);
  if (roof.kind === "flat") {
    page.rect(left, ridge, right - left, base - ridge, { fill: [0.86, 0.87, 0.89], stroke: { color: INK, width: 0.8 } });
    return;
  }
  const middle = projection.toX(roof.ridgeAt);
  page.polygon([{ x: left, y: base }, { x: middle, y: ridge }, { x: right, y: base }], { fill: [0.86, 0.87, 0.89], stroke: { color: INK, width: 0.8 } });
}

/** Repère de niveau à la manière d'un dossier d'architecte : un triangle sur la ligne, l'altitude
 *  signée, le nom du niveau. Les altitudes sont celles du MODÈLE, jamais arrondies pour faire joli. */
function levelMarker(page: PdfPage, x: number, y: number, elevation: number, name: string): void {
  page.polygon([{ x, y: y - 4 }, { x: x + 4, y }, { x: x - 4, y }], { fill: INK });
  // Altitude et nom sur UNE ligne : posé dessous, le nom du niveau bas tombait sur la ligne de
  // terrain et devenait illisible.
  const label = `${elevation >= 0 ? "+" : "−"}${Math.abs(elevation).toFixed(2)}`;
  page.text(x + 8, y - 1, label, { size: 6.6, weight: "bold", color: INK });
  page.text(x + 12 + measureText(label, 6.6, "bold"), y - 1, name, { size: 6, color: LIGHT });
}

export function drawSection(page: PdfPage, section: SectionFigure, box: Box, scale: number): VerticalProjection {
  const minHeight = Math.min(section.terrain, 0) - 0.4;
  const maxHeight = Math.max(section.roof?.ridge ?? 0, ...section.levels.map((level) => level.elevation + level.height)) + 0.3;
  const projection = createVerticalProjection(section.span, { min: minHeight, max: maxHeight }, box, scale);

  roofProfile(page, projection, section.roof);
  // Les murs vus de face passent en premier, en fond clair : ils situent le volume sans jamais
  // recouvrir ce que la coupe montre réellement.
  for (const face of section.faces) {
    const top = projection.toY(face.top);
    const bottom = projection.toY(face.base);
    page.rect(projection.toX(face.from), top, (face.to - face.from) * projection.pointsPerMeter, bottom - top, { fill: [0.955, 0.958, 0.965], stroke: { color: HAIRLINE, width: 0.4 } });
  }
  for (const level of section.levels) {
    const top = projection.toY(level.elevation + level.height);
    const floor = projection.toY(level.elevation);
    const left = projection.toX(level.from);
    const right = projection.toX(level.to);
    // Dalle : épaisseur RÉELLE quand une coupe l'a donnée (voir slabByLevel), tracé standard sinon.
    page.rect(left, floor, right - left, level.slab * projection.pointsPerMeter, { fill: [0.72, 0.73, 0.76], stroke: { color: INK, width: 0.5 } });
    page.line(left, top, right, top, { color: HAIRLINE, width: 0.4, dash: [3, 2] });
  }
  for (const cut of section.cuts) {
    const top = projection.toY(cut.to);
    const bottom = projection.toY(cut.from);
    page.rect(projection.toX(cut.x) - (cut.thickness * projection.pointsPerMeter) / 2, top, Math.max(1.4, cut.thickness * projection.pointsPerMeter), bottom - top, { fill: [0.3, 0.31, 0.34], stroke: { color: INK, width: 0.5 } });
  }
  for (const opening of section.openings) {
    const top = projection.toY(opening.top);
    const bottom = projection.toY(opening.bottom);
    page.rect(projection.toX(opening.x), top, opening.width * projection.pointsPerMeter, bottom - top, { fill: [1, 1, 1], stroke: { color: ACCENT, width: 0.5 } });
  }
  terrainLine(page, projection, section.span, section.terrain);
  // Repères de niveau tracés EN DERNIER : posés dans la boucle des niveaux, le nom du niveau bas
  // passait sous la ligne de terrain et devenait illisible.
  for (const level of section.levels) levelMarker(page, projection.toX(level.to) + 6, projection.toY(level.elevation), level.elevation, level.name);

  // Chaîne de cotes verticales à gauche : hauteur de chaque niveau, puis hauteur totale.
  const chainX = projection.toX(section.span.min) - 34;
  for (const level of section.levels) {
    dimension(page, { x: chainX, y: projection.toY(level.elevation) }, { x: chainX, y: projection.toY(level.elevation + level.height) }, level.height, { vertical: true });
  }
  const totalX = chainX - 30;
  dimension(page, { x: totalX, y: projection.toY(section.terrain) }, { x: totalX, y: projection.toY(section.roof?.ridge ?? maxHeight) }, (section.roof?.ridge ?? maxHeight) - section.terrain, { vertical: true });
  return projection;
}

export function drawFacade(page: PdfPage, facade: FacadeFigure, box: Box, scale: number): VerticalProjection {
  const minHeight = Math.min(facade.terrain, 0) - 0.4;
  const maxHeight = Math.max(facade.roof?.ridge ?? 0, ...facade.levels.map((level) => level.elevation + level.height)) + 0.3;
  const projection = createVerticalProjection(facade.span, { min: minHeight, max: maxHeight }, box, scale);

  roofProfile(page, projection, facade.roof);
  const left = projection.toX(facade.span.min);
  const right = projection.toX(facade.span.max);
  const top = projection.toY(Math.max(...facade.levels.map((level) => level.elevation + level.height)));
  const bottom = projection.toY(Math.min(...facade.levels.map((level) => level.elevation)));
  page.rect(left, top, right - left, bottom - top, { fill: [0.96, 0.965, 0.97], stroke: { color: INK, width: 1 } });
  for (const level of facade.levels) {
    const y = projection.toY(level.elevation);
    page.line(left, y, right, y, { color: HAIRLINE, width: 0.4, dash: [3, 2] });
  }
  for (const opening of facade.openings) {
    const openingTop = projection.toY(opening.top);
    const openingBottom = projection.toY(opening.bottom);
    const width = opening.width * projection.pointsPerMeter;
    const x = projection.toX(opening.x);
    page.rect(x, openingTop, width, openingBottom - openingTop, { fill: [0.87, 0.9, 0.94], stroke: { color: INK, width: 0.6 } });
    if (opening.kind === "window") page.line(x + width / 2, openingTop, x + width / 2, openingBottom, { color: INK, width: 0.4 });
  }
  terrainLine(page, projection, facade.span, facade.terrain);
  for (const level of facade.levels) levelMarker(page, right + 6, projection.toY(level.elevation), level.elevation, level.name);
  const chainX = projection.toX(facade.span.min) - 30;
  dimension(page, { x: chainX, y: projection.toY(facade.terrain) }, { x: chainX, y: projection.toY(facade.roof?.ridge ?? maxHeight) }, (facade.roof?.ridge ?? maxHeight) - facade.terrain, { vertical: true });
  return projection;
}

// --- Plan masse ---------------------------------------------------------------------------------

export interface SitePlanInput { footprint: Array<{ a: Pt; b: Pt; thickness: number }>; exterior: Array<{ kind: string; name: string; x: number; y: number; width: number; depth: number; rotation: number }> }

const EXTERIOR_FILLS: Record<string, RGB> = { pool: [0.72, 0.85, 0.92], terrace: [0.9, 0.87, 0.82], ground: [0.9, 0.93, 0.88], path: [0.91, 0.9, 0.88], tree: [0.82, 0.88, 0.8], hedge: [0.82, 0.88, 0.8], shrub: [0.84, 0.89, 0.82] };

/** Plan masse : l'emprise du bâtiment et ce qui l'entoure RÉELLEMENT dans le projet (terrain,
 *  terrasse, piscine, végétation posés dans le Studio). Aucun parcellaire, aucune limite de
 *  propriété, aucun voisinage : ces données ne sont pas dans le projet, elles ne sont donc pas
 *  dessinées. */
export function drawSitePlan(page: PdfPage, site: SitePlanInput, projection: Projection): void {
  for (const object of site.exterior) {
    const center = projection.toPage({ x: object.x, y: object.y });
    const width = object.width * projection.pointsPerMeter;
    const depth = object.depth * projection.pointsPerMeter;
    const fill = EXTERIOR_FILLS[object.kind] ?? [0.9, 0.91, 0.92];
    if (object.kind === "tree" || object.kind === "palm" || object.kind === "shrub" || object.kind === "plant") {
      page.circle(center.x, center.y, Math.max(2, width / 2), { fill, stroke: { color: LIGHT, width: 0.3 } });
      continue;
    }
    page.rect(center.x - width / 2, center.y - depth / 2, width, depth, { fill, stroke: { color: LIGHT, width: 0.35 } });
  }
  for (const wall of site.footprint) {
    const a = projection.toPage(wall.a);
    const b = projection.toPage(wall.b);
    page.line(a.x, a.y, b.x, b.y, { color: INK, width: Math.max(1.4, wall.thickness * projection.pointsPerMeter) });
  }
}
