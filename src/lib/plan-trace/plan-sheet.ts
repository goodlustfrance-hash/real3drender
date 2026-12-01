import type { Coordinate } from '../../types/index.ts';
import { facadeViews, sectionPlane, sectionView, type SectionPlane, type ViewDrawing, type ViewMaterial } from './plan-views.ts';
import { hatchSegments, JOINERY, materialOf, type JoineryFinish } from './facade-materials.ts';
import { isSheetImage, openingFits, pointOnWall, wallLength, type TraceDocument, type TraceLevel, type TraceRoom } from './trace-model.ts';

/** LA PLANCHE D'ARCHITECTE D'UN TRACÉ : les plans de niveaux À L'ÉCHELLE, cotés, avec leur cartouche,
 *  leur légende et leur tableau des surfaces — ce qu'un cabinet remet à son client ou à une
 *  administration.
 *
 *  La planche est d'abord une LISTE DE FORMES (traits, polygones, arcs, textes) en millimètres papier.
 *  La même liste s'écrit en SVG (aperçu, téléchargement, impression) et en PDF vectoriel (voir
 *  plan-sheet-pdf.ts) : ce que l'on voit à l'écran est exactement ce que l'on imprime, et 1 cm du
 *  papier vaut bien l'échelle annoncée. Murs pochés, cloisons, portes avec débattement, fenêtres,
 *  escaliers fléchés, cotes en centimètres, cotes hors tout, noms et surfaces des pièces, textes et
 *  cotes posés à la main, échelle graphique. Une rubrique du cartouche laissée vide n'est pas imprimée. */
export interface TitleBlock {
  header?: string; project?: string; client?: string; architect?: string; contact?: string; reference?: string; index?: string; date?: string; notes?: string;
  format?: SheetFormat; scale?: number;
  /** Tous les niveaux sur une planche, ou une planche par niveau (chacun à sa propre échelle). */
  layout?: 'together' | 'per-level';
  /** Niveaux imprimés ; absent : tous. */
  levels?: string[];
  /** Légende des symboles et tableau des surfaces, imprimés par défaut. */
  legend?: boolean; surfaces?: boolean;
  /** Logo de l'agence et plan de situation : images PNG ou JPEG (data URL), avec leur rapport largeur / hauteur. */
  logo?: string; logoRatio?: number; situation?: string; situationRatio?: number;
  /** Flèche du nord, imprimée par défaut ; `north` : angle du nord (degrés, sens horaire) par rapport au haut de la feuille. */
  northArrow?: boolean; north?: number;
  /** Cadre « cachet et signature », imprimé par défaut ; phase du projet (Esquisse, APS, Permis de construire…). */
  stamp?: boolean; phase?: string;
  /** Planche « façades et coupes », imprimée par défaut. `section: false` retire les coupes ; `sections` :
   *  les coupes A-A, B-B… (4 au plus). `sectionAxis` / `sectionAt` : l'ancienne coupe unique, relue telle quelle. */
  facades?: boolean; section?: boolean; sectionAxis?: 'horizontal' | 'vertical'; sectionAt?: number; sections?: SheetSection[];
}
/** Une coupe : son axe, sa position (0 à 1 de l'emprise ; absente : automatique) et son sens de vue. */
export interface SheetSection { axis: 'horizontal' | 'vertical'; at?: number; flip?: boolean }
export const SECTION_LETTERS = ['A', 'B', 'C', 'D'] as const;
/** Les coupes à imprimer : celles choisies, sinon l'ancienne coupe unique, sinon les deux coupes
 *  d'un dossier d'architecte — une dans chaque sens, placées automatiquement. */
export function sheetSections(block: TitleBlock): SheetSection[] {
  if (block.section === false) return [];
  if (Array.isArray(block.sections)) return block.sections.slice(0, SECTION_LETTERS.length);
  if (block.sectionAxis !== undefined || block.sectionAt !== undefined) return [{ axis: block.sectionAxis ?? 'horizontal', ...(block.sectionAt !== undefined ? { at: block.sectionAt } : {}) }];
  return [{ axis: 'horizontal' }, { axis: 'vertical' }];
}
/** « Coupe A-A », « Coupes A-A et B-B », « Coupes A-A, B-B et C-C ». */
export function sectionsTitle(letters: string[]): string {
  const names = letters.map((letter) => `${letter}-${letter}`);
  return names.length === 1 ? `Coupe ${names[0]}` : `Coupes ${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
}
export { isSheetImage };
export type SheetFormat = 'A4' | 'A3' | 'A2' | 'A1';
export const SHEET_FORMATS: Record<SheetFormat, { width: number; height: number }> = { A4: { width: 297, height: 210 }, A3: { width: 420, height: 297 }, A2: { width: 594, height: 420 }, A1: { width: 841, height: 594 } };
export const SHEET_SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000] as const;

export interface Paint { stroke?: string; width?: number; fill?: string; cap?: 'square'; /** Tireté, en millimètres papier. */ dash?: number[] }
export type Shape =
  | ({ t: 'line'; x1: number; y1: number; x2: number; y2: number } & Paint)
  | ({ t: 'poly'; points: Array<[number, number]>; closed: boolean } & Paint)
  | ({ t: 'rect'; x: number; y: number; w: number; h: number } & Paint)
  /** Arc de cercle de centre (cx, cy), de l'angle a0 à l'angle a1 par le plus court (radians, y vers le bas). */
  | ({ t: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number } & Paint)
  /** `rotate` : degrés, sens horaire sur la page, autour du point d'ancrage. */
  | { t: 'text'; x: number; y: number; text: string; size: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; color?: string; rotate?: number }
  /** Image ajustée sans déformation dans son cadre, centrée. */
  | { t: 'image'; x: number; y: number; w: number; h: number; src: string }
  | { t: 'clip'; x: number; y: number; w: number; h: number }
  | { t: 'unclip' };
export interface SheetPage { shapes: Shape[]; scale: number; fits: boolean; title: string }
export interface PlanSheet { svg: string; svgs: string[]; pages: SheetPage[]; scale: number; format: SheetFormat; width: number; height: number; fits: boolean }

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (value: number) => (Math.round(value * 100) / 100).toString();
const lines = (value: string | undefined, max: number) => (value ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, max);
const area = (value: number) => `${value.toFixed(2).replace('.', ',')} m²`;
const GAP = 16, DIMENSION = 13, TITLE = 18;

function bounds(level: TraceLevel) {
  const points = [...level.walls.flatMap((wall) => [wall.start, wall.end]), ...(level.stairs ?? []).flatMap((stair) => stair.path), ...(level.dims ?? []).flatMap((dim) => [dim.a, dim.b])];
  if (!points.length) return null;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
const inside = (point: Coordinate, polygon: Coordinate[]) => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};
/** Le nom d'une pièce : celui que l'utilisateur a posé dedans, sinon celui de la maquette. */
const roomName = (room: TraceRoom, level: TraceLevel) => (level.labels ?? []).find((label) => label.kind === 'room' && label.text.trim() && inside(label.position, room.polygon))?.text.trim() ?? room.name;

type Drawn = { level: TraceLevel; box: NonNullable<ReturnType<typeof bounds>> };

export function planSheet(trace: TraceDocument, rooms: TraceRoom[], block: TitleBlock = {}, furnitureSize?: (assetId: string) => { width: number; depth: number } | undefined): PlanSheet {
  const format = block.format && SHEET_FORMATS[block.format] ? block.format : 'A3', page = SHEET_FORMATS[format];
  const wanted = trace.levels.filter((level) => !block.levels?.length || block.levels.includes(level.id));
  const drawn = (wanted.length ? wanted : trace.levels).map((level) => ({ level, box: bounds(level) })).filter((item): item is Drawn => item.box !== null);
  const groups = block.layout === 'per-level' && drawn.length > 1 ? drawn.map((item) => [item]) : [drawn];
  // FAÇADES ET COUPES : des planches de plus, après les plans ; les traits de coupe sont reportés sur les plans.
  const levels = drawn.map((item) => item.level);
  const facades = block.facades !== false ? facadeViews(trace, levels, block.northArrow !== false ? (Number.isFinite(block.north) ? block.north! : 0) : null) : [];
  const cuts = sheetSections(block).map((spec, index) => {
    const plane = sectionPlane(levels, spec.axis, spec.at, spec.flip === true, SECTION_LETTERS[index]);
    const view = plane ? sectionView(trace, levels, plane) : null;
    return plane && view ? { plane, view } : null;
  }).filter((item): item is { plane: SectionPlane; view: ViewDrawing } => item !== null);
  // Jusqu'à six vues sur une planche ; au-delà, les façades d'un côté, les coupes de l'autre — à la même échelle.
  const sectionViews = cuts.map((item) => item.view), viewGroups = facades.length + sectionViews.length <= 6 ? [[...facades, ...sectionViews]].filter((group) => group.length) : [facades, sectionViews].filter((group) => group.length);
  const count = groups.length + viewGroups.length;
  const pages = groups.map((group, index) => buildPage(group, rooms, block, format, index, count, cuts.map((item) => item.plane), furnitureSize));
  const chosen = block.scale && SHEET_SCALES.includes(block.scale as (typeof SHEET_SCALES)[number]) ? block.scale : null;
  const viewsScale = chosen ?? Math.max(...viewGroups.map((group) => viewsLayout(group, format).auto), 0);
  viewGroups.forEach((group, index) => pages.push(buildViewsPage(group, block, format, groups.length + index, count, viewsScale)));
  const svgs = pages.map((item) => sheetSvg(item, page.width, page.height));
  return { svg: svgs[0]!, svgs, pages, scale: pages[0]!.scale, format, width: page.width, height: page.height, fits: pages.every((item) => item.fits) };
}

function buildPage(drawn: Drawn[], rooms: TraceRoom[], block: TitleBlock, format: SheetFormat, pageIndex: number, pageCount: number, planes: SectionPlane[], furnitureSize?: (assetId: string) => { width: number; depth: number } | undefined): SheetPage {
  const page = SHEET_FORMATS[format], margin = 8;
  const cartouche = format === 'A4' ? 62 : format === 'A3' ? 84 : 100;
  const zone = { x: margin + 4, y: margin + 4, width: page.width - margin * 2 - cartouche - 10, height: page.height - margin * 2 - 8 };
  // L'ÉCHELLE : la plus grande échelle normalisée à laquelle tous les niveaux tiennent côte à côte.
  const need = (scale: number) => { const mm = 1000 / scale; return { width: drawn.reduce((sum, item) => sum + (item.box.maxX - item.box.minX) * mm + DIMENSION + GAP, 0) - GAP, height: Math.max(0, ...drawn.map((item) => (item.box.maxY - item.box.minY) * mm)) + DIMENSION + TITLE }; };
  const fitsAt = (scale: number) => { const size = need(scale); return size.width <= zone.width && size.height <= zone.height; };
  const auto = SHEET_SCALES.find(fitsAt) ?? 1000;
  const scale = block.scale && SHEET_SCALES.includes(block.scale as (typeof SHEET_SCALES)[number]) ? block.scale : auto;
  const mm = 1000 / scale, size = need(scale), fits = fitsAt(scale);
  const out: Shape[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, width: number, stroke = '#000', cap?: 'square') => out.push({ t: 'line', x1, y1, x2, y2, width, stroke, ...(cap ? { cap } : {}) });
  const text = (x: number, y: number, value: string, textSize: number, options: { anchor?: 'start' | 'middle' | 'end'; bold?: boolean; color?: string; rotate?: number } = {}) => { if (value) out.push({ t: 'text', x, y, text: value, size: textSize, ...options }); };
  out.push({ t: 'rect', x: 0, y: 0, w: page.width, h: page.height, fill: '#fff' }, { t: 'rect', x: margin, y: margin, w: page.width - margin * 2, h: page.height - margin * 2, stroke: '#000', width: .35 });
  out.push({ t: 'clip', x: margin, y: margin, w: zone.width + 8, h: page.height - margin * 2 });
  let cursor = zone.x + Math.max(0, (zone.width - size.width) / 2);
  const top = zone.y + Math.max(0, (zone.height - size.height) / 2);
  const presence = { ...NO_PRESENCE };
  const surfaces: Array<{ level: string; name: string; area: number }> = [];
  for (const { level, box } of drawn) {
    const width = (box.maxX - box.minX) * mm, height = (box.maxY - box.minY) * mm, ox = cursor + DIMENSION, oy = top;
    const at = (point: Coordinate) => ({ x: ox + (point.x - box.minX) * mm, y: oy + (point.y - box.minY) * mm });
    const thin = Math.max(.12, Math.min(.25, mm * .012));
    // Pièces : nom (celui posé par l'utilisateur, sinon celui de la maquette) et surface.
    const ownRooms = rooms.filter((item) => item.levelId === level.id), namedInside = new Set<string>();
    for (const room of ownRooms) {
      const name = roomName(room, level), centre = at({ x: room.polygon.reduce((sum, point) => sum + point.x, 0) / room.polygon.length, y: room.polygon.reduce((sum, point) => sum + point.y, 0) / room.polygon.length });
      for (const label of level.labels ?? []) if (label.kind === 'room' && inside(label.position, room.polygon)) namedInside.add(label.id);
      const textSize = Math.max(1.6, Math.min(3.2, mm * .22));
      text(centre.x, centre.y, name, textSize, { anchor: 'middle', bold: true });
      text(centre.x, centre.y + textSize * 1.15, area(room.area), textSize * .8, { anchor: 'middle', color: '#444' });
      surfaces.push({ level: level.name, name, area: room.area });
    }
    for (const item of level.furniture ?? []) {
      presence.furniture = true;
      const dims = furnitureSize?.(item.assetId) ?? { width: .6, depth: .6 }, centre = at(item.position), w = (dims.width * item.scale.x * mm) / 2, d = (dims.depth * item.scale.y * mm) / 2;
      const c = Math.cos(item.rotation), s = Math.sin(item.rotation);
      out.push({ t: 'poly', closed: true, stroke: '#777', width: thin, points: ([[-w, -d], [w, -d], [w, d], [-w, d]] as Array<[number, number]>).map(([x, y]) => [centre.x + x * c - y * s, centre.y + x * s + y * c]) });
    }
    for (const stair of level.stairs ?? []) {
      presence.stair = true;
      const half = (stair.width / 2) * mm;
      stair.path.slice(1).forEach((end, leg) => {
        const a = at(stair.path[leg]!), b = at(end), length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < .01) return;
        const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length, corner = (distance: number, side: number): [number, number] => [a.x + ux * distance - uy * half * side, a.y + uy * distance + ux * half * side];
        out.push({ t: 'poly', closed: true, fill: '#fff', stroke: '#000', width: thin, points: [corner(0, 1), corner(length, 1), corner(length, -1), corner(0, -1)] });
        const steps = Math.max(1, Math.round(length / (.27 * mm)));
        for (let index = 1; index < steps; index += 1) { const [x1, y1] = corner((index * length) / steps, 1), [x2, y2] = corner((index * length) / steps, -1); line(x1, y1, x2, y2, thin * .7); }
      });
      const path = stair.path.map((point) => at(point));
      out.push({ t: 'poly', closed: false, stroke: '#000', width: thin, points: path.map((point) => [point.x, point.y]) });
      arrowHead(out, path[path.length - 2]!, path[path.length - 1]!, Math.max(1.2, Math.min(2.4, half * .5)));
    }
    // Murs pochés ; une cloison (moins de 15 cm) est une paroi, imprimée comme telle dans la légende.
    for (const wall of level.walls) {
      const a = at(wall.start), b = at(wall.end);
      if (wall.thickness < .15) presence.partition = true; else presence.wall = true;
      line(a.x, a.y, b.x, b.y, Math.max(.3, wall.thickness * mm), '#000', 'square');
    }
    // Ouvertures : le mur est rouvert, puis le symbole est dessiné.
    for (const opening of level.openings) {
      const wall = level.walls.find((item) => item.id === opening.wallId);
      if (!wall || !openingFits(opening, level)) continue;
      const length = wallLength(wall), half = opening.width / 2 / length, a = at(pointOnWall(wall, opening.t - half)), b = at(pointOnWall(wall, opening.t + half)), thick = Math.max(.3, wall.thickness * mm);
      const ux = (b.x - a.x) / (opening.width * mm), uy = (b.y - a.y) / (opening.width * mm), px = -uy, py = ux;
      line(a.x, a.y, b.x, b.y, thick + .3, '#fff');
      if (opening.type === 'window') {
        presence.window = true;
        for (const side of [-.5, .5]) line(a.x + px * thick * side, a.y + py * thick * side, b.x + px * thick * side, b.y + py * thick * side, thin);
        line(a.x, a.y, b.x, b.y, thin);
        for (const end of [a, b]) line(end.x - (px * thick) / 2, end.y - (py * thick) / 2, end.x + (px * thick) / 2, end.y + (py * thick) / 2, thin);
      } else {
        // Le vantail ouvert à 90° depuis le tableau de gauche, et son débattement en quart de cercle.
        presence.door = true;
        const leaf = opening.width * mm, tip = { x: a.x + px * leaf, y: a.y + py * leaf };
        line(a.x, a.y, tip.x, tip.y, thin * 1.4);
        out.push({ t: 'arc', cx: a.x, cy: a.y, r: leaf, a0: Math.atan2(tip.y - a.y, tip.x - a.x), a1: Math.atan2(b.y - a.y, b.x - a.x), stroke: '#000', width: thin * .8 });
      }
    }
    // Cotes des murs, en centimètres, le long de chaque mur.
    const label = Math.max(1.3, Math.min(2.2, mm * .16));
    for (const wall of level.walls) {
      const length = wallLength(wall);
      if (length * mm < label * 4) continue;
      const a = at(wall.start), b = at(wall.end), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (angle > 90) angle -= 180; else if (angle <= -90) angle += 180;
      // La cote se lit du côté EXTÉRIEUR du niveau (à l'opposé de son centre), comme sur une planche
      // d'agence : posée à l'intérieur, elle tombait sur les cloisons qui rejoignent le mur.
      const radians = (angle * Math.PI) / 180, localY = { x: -Math.sin(radians), y: Math.cos(radians) };
      const length2 = Math.hypot(b.x - a.x, b.y - a.y) || 1, normal = { x: -(b.y - a.y) / length2, y: (b.x - a.x) / length2 };
      const centre = { x: ox + width / 2, y: oy + height / 2 }, outward = (mid.x - centre.x) * normal.x + (mid.y - centre.y) * normal.y >= 0 ? 1 : -1;
      const side = { x: normal.x * outward, y: normal.y * outward }, below = side.x * localY.x + side.y * localY.y > 0;
      const gap = (wall.thickness * mm) / 2 + label * .35 + (below ? label * .75 : 0), value = String(Math.round(length * 100));
      // Une cloison qui rejoint le mur juste sous la cote la couperait : la cote glisse le long du mur.
      const along = { x: (b.x - a.x) / length2, y: (b.y - a.y) / length2 }, half = value.length * label * .3 + 1;
      let place = { x: mid.x + side.x * gap, y: mid.y + side.y * gap };
      for (const other of level.walls) {
        if (other === wall) continue;
        for (const end of [at(other.start), at(other.end)]) {
          const da = (end.x - place.x) * along.x + (end.y - place.y) * along.y, ds = (end.x - mid.x) * side.x + (end.y - mid.y) * side.y;
          if (Math.abs(da) < half + (other.thickness * mm) / 2 && ds > -1 && ds < gap + label) { const move = (half + (other.thickness * mm) / 2 + 1) * (da >= 0 ? -1 : 1) + da; place = { x: place.x + along.x * move, y: place.y + along.y * move }; }
        }
      }
      text(place.x, place.y, value, label, { anchor: 'middle', rotate: angle });
    }
    // Cotes posées à la main.
    for (const dim of level.dims ?? []) {
      presence.dim = true;
      dimensionLine(out, at(dim.a), at(dim.b), String(Math.round(Math.hypot(dim.b.x - dim.a.x, dim.b.y - dim.a.y) * 100)), thin, label * 1.1);
    }
    // Textes posés à la main : notes, et noms de pièces qui ne tombent dans aucune pièce connue.
    for (const item of level.labels ?? []) {
      if (!item.text.trim() || namedInside.has(item.id)) continue;
      const position = at(item.position), room = item.kind === 'room';
      text(position.x, position.y, item.text.trim(), (room ? 3 : 2.4) * (item.size ?? 1) * (format === 'A4' ? .85 : 1), { anchor: 'middle', bold: room, ...(item.rotation ? { rotate: (item.rotation * 180) / Math.PI } : {}) });
    }
    // Cotes hors tout.
    // Les cotes hors tout, plus loin que celles des murs : les deux lignes de cotes ne se touchent pas.
    const tick = 1.2, base = oy + height + 9, left = ox - 9;
    line(ox, base, ox + width, base, thin);
    for (const x of [ox, ox + width]) { line(x - tick, base + tick, x + tick, base - tick, thin); line(x, base - 2.5, x, base + 1, thin * .7); }
    text(ox + width / 2, base - 1, String(Math.round((box.maxX - box.minX) * 100)), 2.3, { anchor: 'middle' });
    line(left, oy, left, oy + height, thin);
    for (const y of [oy, oy + height]) { line(left - tick, y + tick, left + tick, y - tick, thin); line(left - 1, y, left + 2.5, y, thin * .7); }
    text(left - 1, oy + height / 2, String(Math.round((box.maxY - box.minY) * 100)), 2.3, { anchor: 'middle', rotate: -90 });
    text(ox + width / 2, base + 8.5, level.name.toUpperCase(), format === 'A4' ? 4.2 : 5.4, { anchor: 'middle' });
    // LES TRAITS DE COUPE, là où chaque plan de coupe traverse ce niveau : mixtes, flèches vers la vue, lettre.
    for (const plane of planes) {
      const points = level.walls.flatMap((wall) => [wall.start, wall.end]), depths = points.map((p) => p.x * plane.n.x + p.y * plane.n.y);
      if (points.length && plane.c >= Math.min(...depths) && plane.c <= Math.max(...depths)) {
        presence.sectionLine = true;
        const us = points.map((p) => p.x * plane.r.x + p.y * plane.r.y), along = (u: number) => at({ x: plane.r.x * u + plane.n.x * plane.c, y: plane.r.y * u + plane.n.y * plane.c });
        // Le trait dépasse de 10 mm du bâtiment ; à gauche et en bas, où sont les cotes, de 6 mm : sa lettre
        // tombe entre la cote du mur et la cote d'ensemble au lieu de chevaucher celle-ci.
        const beyond = (x: number, y: number) => (x < -.5 || y > .5 ? 6 : 10) / mm;
        const a = along(Math.min(...us) - beyond(-plane.r.x, -plane.r.y)), b = along(Math.max(...us) + beyond(plane.r.x, plane.r.y));
        line(a.x, a.y, b.x, b.y, .35); (out[out.length - 1] as Paint).dash = [4, 1.2, .8, 1.2];
        for (const end of [a, b]) {
          const tip = { x: end.x - plane.n.x * 3.2, y: end.y - plane.n.y * 3.2 };
          line(end.x, end.y, tip.x, tip.y, .35); arrowHead(out, end, tip, 1.6);
          text(end.x - plane.n.x * 5.6, end.y - plane.n.y * 5.6 + 1.3, plane.letter, 3.6, { anchor: 'middle', bold: true });
        }
      }
    }
    cursor += width + DIMENSION + GAP;
  }
  out.push({ t: 'unclip' });
  cartoucheOf(out, { page, margin, cartouche, format, block, scale, titles: drawn.map((item) => item.level.name), pageIndex, pageCount, presence, surfaces, mm });
  return { shapes: out, scale, fits, title: drawn.map((item) => item.level.name).join(' · ') };
}

function arrowHead(out: Shape[], from: { x: number; y: number }, to: { x: number; y: number }, size: number) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  if (length < 1e-6) return;
  const ux = (to.x - from.x) / length, uy = (to.y - from.y) / length;
  out.push({ t: 'poly', closed: true, fill: '#000', points: [[to.x, to.y], [to.x - ux * size - uy * size * .45, to.y - uy * size + ux * size * .45], [to.x - ux * size + uy * size * .45, to.y - uy * size - ux * size * .45]] });
}

type Presence = Record<'wall' | 'partition' | 'door' | 'window' | 'stair' | 'furniture' | 'dim' | 'sectionLine' | 'cut' | 'glass' | 'levelMark', boolean>;
const NO_PRESENCE: Presence = { wall: false, partition: false, door: false, window: false, stair: false, furniture: false, dim: false, sectionLine: false, cut: false, glass: false, levelMark: false };

/** La grille d'une planche de vues : colonnes, lignes, taille des cases et la plus grande échelle où tout tient. */
function viewsLayout(views: ViewDrawing[], format: SheetFormat) {
  const page = SHEET_FORMATS[format], margin = 8, cartouche = format === 'A4' ? 62 : format === 'A3' ? 84 : 100, gap = 10, marks = 19, titleHeight = 11;
  const zone = { x: margin + 4, y: margin + 4, width: page.width - margin * 2 - cartouche - 10, height: page.height - margin * 2 - 8 };
  const cols = views.length === 1 ? 1 : 2, rows = Math.ceil(views.length / cols);
  const cell = { width: (zone.width - gap * (cols - 1)) / cols, height: (zone.height - gap * (rows - 1)) / rows };
  const fitsAt = (scale: number) => views.every((view) => (view.umax - view.umin + 2) * (1000 / scale) + marks <= cell.width && (view.zmax - view.zmin) * (1000 / scale) + titleHeight <= cell.height);
  return { page, margin, cartouche, gap, marks, titleHeight, zone, cols, cell, fitsAt, auto: SHEET_SCALES.find(fitsAt) ?? 1000 };
}

/** LA PLANCHE « FAÇADES ET COUPES » : les vues en grille, à une échelle commune, chacune avec son sol,
 *  ses cotes de niveau à droite et son titre ; les matériaux des façades hachurés et nommés dans la
 *  légende ; le même cartouche que les plans. */
function buildViewsPage(views: ViewDrawing[], block: TitleBlock, format: SheetFormat, pageIndex: number, pageCount: number, scale: number): SheetPage {
  const { page, margin, cartouche, gap, marks, titleHeight, zone, cols, cell, fitsAt } = viewsLayout(views, format), mm = 1000 / scale;
  const out: Shape[] = [{ t: 'rect', x: 0, y: 0, w: page.width, h: page.height, fill: '#fff' }, { t: 'rect', x: margin, y: margin, w: page.width - margin * 2, h: page.height - margin * 2, stroke: '#000', width: .35 }, { t: 'clip', x: margin, y: margin, w: zone.width + 8, h: page.height - margin * 2 }];
  const presence: Presence = { ...NO_PRESENCE, levelMark: true };
  const sign = (z: number) => (Math.abs(z) < .005 ? '±0,00' : `${z > 0 ? '+' : '−'}${Math.abs(z).toFixed(2).replace('.', ',')}`);
  views.forEach((view, index) => {
    const col = index % cols, row = Math.floor(index / cols), cx = zone.x + col * (cell.width + gap), cy = zone.y + row * (cell.height + gap);
    const width = (view.umax - view.umin + 2) * mm, height = (view.zmax - view.zmin) * mm;
    const ox = cx + Math.max(0, (cell.width - width - marks) / 2) + mm, oy = cy + Math.max(0, (cell.height - height - titleHeight) / 2);
    const X = (u: number) => ox + (u - view.umin) * mm, Y = (z: number) => oy + (view.zmax - z) * mm;
    for (const prim of view.prims) {
      if (prim.fill === '#000') presence.cut = true;
      if (prim.fill === '#dfe9ef') presence.glass = true;
      const paint: Paint = { ...(prim.fill ? { fill: prim.fill } : {}), ...(prim.stroke ? { stroke: prim.stroke, width: prim.width ?? .25 } : {}), ...(prim.dash ? { dash: prim.dash } : {}) };
      if (prim.t === 'poly') {
        const points = prim.points.map(([u, z]): [number, number] => [X(u), Y(z)]), material = prim.hatch ? materialOf(prim.hatch) : undefined;
        // La matière : la teinte d'abord, la hachure par-dessus, le contour en dernier pour rester net.
        if (material) {
          out.push({ t: 'poly', closed: prim.closed, points, fill: prim.fill });
          for (const segment of hatchSegments(material, points, mm, { x: X(0), y: Y(0) })) out.push({ t: 'line', ...segment, stroke: material.ink, width: .1 });
          if (prim.stroke) out.push({ t: 'poly', closed: prim.closed, points, stroke: prim.stroke, width: prim.width ?? .25, ...(prim.dash ? { dash: prim.dash } : {}) });
        } else out.push({ t: 'poly', closed: prim.closed, points, ...paint });
      } else out.push({ t: 'line', x1: X(prim.u0), y1: Y(prim.z0), x2: X(prim.u1), y2: Y(prim.z1), stroke: prim.stroke ?? '#000', width: prim.width ?? .25, ...(prim.dash ? { dash: prim.dash } : {}) });
    }
    // Le sol, plus épais, déborde d'un mètre de chaque côté.
    out.push({ t: 'line', x1: X(view.umin - 1), y1: Y(0), x2: X(view.umax + 1), y2: Y(0), stroke: '#000', width: .6 });
    // Cotes de niveau : altitude de chaque plancher, du haut des murs et du faîtage.
    const right = X(view.umax + 1) + 2;
    let previous = Infinity;
    for (const z of [...view.marks].sort((a, b) => a - b)) {
      const y = Y(z);
      if (Math.abs(previous - y) < 3.2) continue;
      previous = y;
      out.push({ t: 'line', x1: right - 1.5, y1: y, x2: right + 13, y2: y, stroke: '#000', width: .15 }, { t: 'poly', closed: true, fill: '#000', points: [[right, y], [right - 1.1, y - 1.5], [right + 1.1, y - 1.5]] });
      out.push({ t: 'text', x: right + 2, y: y - .9, text: sign(z), size: format === 'A4' ? 1.9 : 2.2 });
    }
    out.push({ t: 'text', x: X((view.umin + view.umax) / 2), y: Y(Math.min(0, view.zmin)) + 8, text: view.title, size: format === 'A4' ? 3.6 : 4.4, anchor: 'middle' });
  });
  out.push({ t: 'unclip' });
  const letters = views.filter((view) => view.kind === 'section').map((view) => view.letter ?? 'A');
  const titles = [...(views.some((view) => view.kind === 'facade') ? ['Façades'] : []), ...(letters.length ? [sectionsTitle(letters)] : [])];
  // La nomenclature des matériaux : chaque matière employée, une fois, dans l'ordre façades, soubassement, toiture, menuiseries.
  const order = ['Façades', 'Soubassement', 'Toiture', 'Menuiseries'], seen = new Set<string>();
  const materials = views.flatMap((view) => view.materials).filter((item) => { const key = `${item.role}|${item.key}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  cartoucheOf(out, { page, margin, cartouche, format, block, scale, titles, pageIndex, pageCount, presence, surfaces: [], mm, materials });
  return { shapes: out, scale, fits: fitsAt(scale), title: titles.join(' et ') };
}

/** LA FLÈCHE DU NORD : un cercle, une flèche à demi pleine tournée vers le nord, et la lettre N. */
function northArrow(out: Shape[], x: number, y: number, degrees: number, base: number) {
  const r = 5, a = (degrees * Math.PI) / 180, at = (dx: number, dy: number): [number, number] => [x + dx * Math.cos(a) - dy * Math.sin(a), y + dx * Math.sin(a) + dy * Math.cos(a)];
  out.push({ t: 'arc', cx: x, cy: y, r, a0: 0, a1: Math.PI, stroke: '#000', width: .2 }, { t: 'arc', cx: x, cy: y, r, a0: Math.PI, a1: Math.PI * 2 - 1e-6, stroke: '#000', width: .2 });
  out.push({ t: 'poly', closed: true, fill: '#000', stroke: '#000', width: .15, points: [at(0, -r + .6), at(0, 1.3), at(-2.2, 3.4)] });
  out.push({ t: 'poly', closed: true, fill: '#fff', stroke: '#000', width: .15, points: [at(0, -r + .6), at(2.2, 3.4), at(0, 1.3)] });
  const [nx, ny] = at(0, -r - 2);
  out.push({ t: 'text', x: nx, y: ny + base * .38, text: 'N', size: base * 1.05, anchor: 'middle', bold: true });
}

function dimensionLine(out: Shape[], a: { x: number; y: number }, b: { x: number; y: number }, value: string, width: number, textSize: number) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < .5) return;
  const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length, tick = 1.1;
  out.push({ t: 'line', x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#000', width });
  // Les tirets obliques à 45° des cotes d'architecte, et les lignes d'attache.
  for (const end of [a, b]) {
    out.push({ t: 'line', x1: end.x - (ux - uy) * tick * .7, y1: end.y - (uy + ux) * tick * .7, x2: end.x + (ux - uy) * tick * .7, y2: end.y + (uy + ux) * tick * .7, stroke: '#000', width: width * 1.4 });
    out.push({ t: 'line', x1: end.x + uy * 1.6, y1: end.y - ux * 1.6, x2: end.x - uy * 1.6, y2: end.y + ux * 1.6, stroke: '#000', width: width * .7 });
  }
  let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180; else if (angle <= -90) angle += 180;
  const radians = (angle * Math.PI) / 180, lift = -textSize * .45;
  out.push({ t: 'text', x: (a.x + b.x) / 2 - lift * Math.sin(radians), y: (a.y + b.y) / 2 + lift * Math.cos(radians), text: value, size: textSize, anchor: 'middle', rotate: angle });
}

/** LE CARTOUCHE, à droite, en rubriques empilées : identité du projet, échelle, légende, surfaces. */
function cartoucheOf(out: Shape[], input: { page: { width: number; height: number }; margin: number; cartouche: number; format: SheetFormat; block: TitleBlock; scale: number; titles: string[]; pageIndex: number; pageCount: number;
  presence: Presence; surfaces: Array<{ level: string; name: string; area: number }>; mm: number; materials?: ViewMaterial[] }) {
  const { page, margin, cartouche, format, block, scale, titles, pageIndex, pageCount, presence, surfaces, mm, materials = [] } = input;
  const cx = page.width - margin - cartouche, cw = cartouche, right = page.width - margin, pad = 2.5, base = format === 'A4' ? 2.1 : 2.5, bottom = page.height - margin;
  let cy = margin;
  const rule = () => out.push({ t: 'line', x1: cx, y1: cy, x2: right, y2: cy, stroke: '#000', width: .25 });
  const caption = (title: string) => out.push({ t: 'text', x: cx + pad, y: cy + pad + base, text: title, size: base * .8, color: '#333' });
  out.push({ t: 'line', x1: cx, y1: margin, x2: cx, y2: bottom, stroke: '#000', width: .35 });
  const section = (title: string, body: string[], options: { size?: number; bold?: boolean; centred?: boolean } = {}) => {
    if (!body.length) return;
    const font = options.size ?? base, lineHeight = font * 1.35, height = (title ? base * 1.6 : 0) + body.length * lineHeight + pad * 2;
    if (title) caption(title);
    body.forEach((value, index) => out.push({ t: 'text', x: options.centred ? cx + cw / 2 : cx + pad, y: cy + pad + (title ? base * 1.6 : 0) + font + index * lineHeight, text: value.slice(0, 70), size: font, ...(options.centred ? { anchor: 'middle' as const } : {}), ...(options.bold ? { bold: true } : {}) }));
    cy += height; rule();
  };
  // LE LOGO DE L'AGENCE, en tête du cartouche, à ses proportions.
  if (isSheetImage(block.logo)) {
    const ratio = block.logoRatio && block.logoRatio > .05 && block.logoRatio < 20 ? block.logoRatio : 3, width = cw - pad * 2;
    const height = Math.min(format === 'A4' ? 12 : format === 'A3' ? 16 : 22, width / ratio);
    out.push({ t: 'image', x: cx + pad, y: cy + pad, w: width, h: height, src: block.logo });
    cy += height + pad * 2; rule();
  }
  section('', lines(block.header, 4), { centred: true });
  section('PROJET :', lines(block.project, 3), { size: base * 1.35, bold: true, centred: true });
  section('MAÎTRE D’OUVRAGE :', lines(block.client, 4));
  section('MAÎTRE D’ŒUVRE :', [...lines(block.architect, 2), ...lines(block.contact, 4)]);
  section('RÉFÉRENCE :', lines(block.reference, 2));
  section('PHASE :', lines(block.phase, 1), { bold: true });
  section(pageCount > 1 ? `PLANCHE ${pageIndex + 1}/${pageCount} :` : 'PLANS :', titles.slice(0, 8));
  // Indice, échelle, date : une ligne de trois cases, comme sur une planche d'agence.
  const cell = cw / 3, rowHeight = base * 4.2;
  [['INDICE', block.index?.trim() || 'A'], ['ÉCHELLE', `1/${scale}`], ['DATE', block.date?.trim() || new Date().toLocaleDateString('fr-FR')]].forEach(([title, value], index) => {
    out.push({ t: 'text', x: cx + cell * index + pad, y: cy + base * 1.3, text: title!, size: base * .7, color: '#333' }, { t: 'text', x: cx + cell * (index + .5), y: cy + base * 3.2, text: String(value).slice(0, 14), size: base * 1.1, anchor: 'middle', bold: true });
    if (index) out.push({ t: 'line', x1: cx + cell * index, y1: cy, x2: cx + cell * index, y2: cy + rowHeight, stroke: '#000', width: .25 });
  });
  cy += rowHeight; rule();
  // Échelle graphique : des pas d'un mètre (ou de cinq, de dix) qui tiennent dans le cartouche.
  // La flèche du nord partage la ligne de l'échelle graphique, à droite.
  const north = block.northArrow !== false, rowTop = cy;
  // Le plus grand pas « rond » dont les quatre segments tiennent dans la place libre (50 cm au 1/50 quand
  // un mètre déborderait sur la flèche du nord).
  const room = cw - pad * 2 - (north ? 17 : 0), steps = [.1, .2, .25, .5, 1, 2, 5, 10, 20, 50, 100];
  const step = [...steps].reverse().find((value) => value * mm * 4 <= room) ?? steps[0]!, barY = cy + (north ? 9.5 : base * 3.4);
  for (let index = 0; index < 4; index += 1) out.push({ t: 'rect', x: cx + pad + index * step * mm, y: barY, w: step * mm, h: 1.2, fill: index % 2 ? '#fff' : '#000', stroke: '#000', width: .15 });
  for (let index = 0; index <= 4; index += 2) out.push({ t: 'text', x: cx + pad + index * step * mm, y: barY - .8, text: `${String(Math.round(index * step * 100) / 100).replace('.', ',')}${index === 4 ? ' m' : ''}`, size: base * .75, anchor: index ? 'middle' : 'start' });
  if (north) northArrow(out, right - pad - 6.5, rowTop + 10, Number.isFinite(block.north) ? block.north! : 0, base);
  cy = north ? Math.max(barY + 1.2 + pad, rowTop + 18) : barY + 1.2 + pad; rule();
  // La place réservée en bas : cadre « cachet et signature », mentions, et la signature de l'outil.
  const notes = lines(block.notes, 6), notesHeight = notes.length ? base * 1.6 + notes.length * base * .72 * 1.35 + pad * 2 : 0;
  const stampHeight = block.stamp !== false ? (format === 'A4' ? 18 : 26) : 0, floor = bottom - notesHeight - base * 2 - stampHeight;
  // LÉGENDE : les symboles réellement présents sur la planche, dessinés comme sur le plan.
  if (block.legend !== false) {
    const entries: Array<[string, (x: number, y: number) => void]> = [];
    const swatch = 9, w = .18;
    if (presence.wall) entries.push(['Mur', (x, y) => out.push({ t: 'line', x1: x, y1: y, x2: x + swatch, y2: y, stroke: '#000', width: 1.6, cap: 'square' })]);
    if (presence.partition) entries.push(['Cloison', (x, y) => out.push({ t: 'line', x1: x, y1: y, x2: x + swatch, y2: y, stroke: '#000', width: .7, cap: 'square' })]);
    if (presence.door) entries.push(['Porte et sens d’ouverture', (x, y) => { out.push({ t: 'line', x1: x, y1: y + 1.2, x2: x + swatch * .1, y2: y + 1.2, stroke: '#000', width: 1.2 }, { t: 'line', x1: x + swatch * .9, y1: y + 1.2, x2: x + swatch, y2: y + 1.2, stroke: '#000', width: 1.2 }, { t: 'line', x1: x + swatch * .1, y1: y + 1.2, x2: x + swatch * .1, y2: y - 2.4, stroke: '#000', width: w * 1.4 }); out.push({ t: 'arc', cx: x + swatch * .1, cy: y + 1.2, r: 3.6, a0: -Math.PI / 2, a1: 0, stroke: '#000', width: w }); }]);
    if (presence.window) entries.push(['Fenêtre', (x, y) => { out.push({ t: 'line', x1: x, y1: y, x2: x + swatch * .2, y2: y, stroke: '#000', width: 1.2 }, { t: 'line', x1: x + swatch * .8, y1: y, x2: x + swatch, y2: y, stroke: '#000', width: 1.2 }); for (const dy of [-.5, 0, .5]) out.push({ t: 'line', x1: x + swatch * .2, y1: y + dy, x2: x + swatch * .8, y2: y + dy, stroke: '#000', width: w }); }]);
    if (presence.stair) entries.push(['Escalier, flèche vers le haut', (x, y) => { out.push({ t: 'rect', x, y: y - 1.4, w: swatch, h: 2.8, stroke: '#000', width: w, fill: '#fff' }); for (let index = 1; index < 4; index += 1) out.push({ t: 'line', x1: x + (swatch * index) / 4, y1: y - 1.4, x2: x + (swatch * index) / 4, y2: y + 1.4, stroke: '#000', width: w * .7 }); arrowHead(out, { x, y }, { x: x + swatch, y }, 1.3); out.push({ t: 'line', x1: x, y1: y, x2: x + swatch - 1, y2: y, stroke: '#000', width: w }); }]);
    if (presence.furniture) entries.push(['Mobilier', (x, y) => out.push({ t: 'rect', x: x + 1, y: y - 1.3, w: swatch - 2, h: 2.6, stroke: '#777', width: w })]);
    if (presence.sectionLine) entries.push(['Trait de coupe et sens de vue', (x, y) => { out.push({ t: 'line', x1: x, y1: y, x2: x + swatch, y2: y, stroke: '#000', width: .35, dash: [2.2, .8, .5, .8] }); out.push({ t: 'text', x: x + swatch + 1.2, y: y + base * .35, text: 'A', size: base * .8, bold: true }); }]);
    if (presence.cut) entries.push(['Mur ou plancher coupé', (x, y) => out.push({ t: 'rect', x, y: y - 1.1, w: swatch, h: 2.2, fill: '#000', stroke: '#000', width: .15 })]);
    if (presence.glass) entries.push(['Vitrage', (x, y) => out.push({ t: 'rect', x: x + 1, y: y - 1.4, w: swatch - 2, h: 2.8, fill: '#dfe9ef', stroke: '#000', width: .18 })]);
    if (presence.levelMark) entries.push(['Cote de niveau (m)', (x, y) => { out.push({ t: 'poly', closed: true, fill: '#000', points: [[x + 2, y + 1], [x + .9, y - .6], [x + 3.1, y - .6]] }, { t: 'line', x1: x, y1: y + 1, x2: x + swatch, y2: y + 1, stroke: '#000', width: .15 }); }]);
    // Les matériaux des façades : un échantillon teinté et hachuré comme sur le dessin, et son nom.
    for (const item of materials) {
      if (item.role === 'Menuiseries') {
        const joinery = JOINERY[item.key.split(':')[1] as JoineryFinish];
        if (joinery) entries.push([`Menuiseries : ${joinery.legend}`, (x, y) => out.push({ t: 'rect', x: x + 1.5, y: y - 1.6, w: swatch - 3, h: 3.2, fill: joinery.frame, stroke: '#000', width: .15 }, { t: 'rect', x: x + 2.3, y: y - .9, w: swatch - 4.6, h: 2.1, fill: '#dfe9ef', stroke: '#000', width: .1 })]);
        continue;
      }
      const material = materialOf(item.key);
      if (!material) continue;
      entries.push([`${item.role} : ${material.legend}`, (x, y) => {
        const points: Array<[number, number]> = [[x, y - 1.6], [x + swatch, y - 1.6], [x + swatch, y + 1.6], [x, y + 1.6]];
        out.push({ t: 'poly', closed: true, points, fill: material.fill });
        for (const segment of hatchSegments(material, points, mm, { x, y: y + 1.6 })) out.push({ t: 'line', ...segment, stroke: material.ink, width: .1 });
        out.push({ t: 'poly', closed: true, points, stroke: '#000', width: .15 });
      }]);
    }
    if (presence.dim) entries.push(['Cote (cm)', (x, y) => dimensionLine(out, { x, y: y + .4 }, { x: x + swatch, y: y + .4 }, '', w, base * .7)]);
    const rowHeight = base * 1.9;
    if (entries.length && cy + base * 1.6 + pad + entries.length * rowHeight <= floor) {
      caption('LÉGENDE :');
      entries.forEach(([label, draw], index) => {
        const y = cy + pad + base * 1.6 + index * rowHeight + rowHeight * .55;
        draw(cx + pad, y);
        out.push({ t: 'text', x: cx + pad + 12, y: y + base * .35, text: label, size: base * .85 });
      });
      cy += pad * 2 + base * 1.6 + entries.length * rowHeight; rule();
    }
  }
  // LE PLAN DE SITUATION : l'image fournie, à ses proportions, si la place le permet.
  if (isSheetImage(block.situation)) {
    const ratio = block.situationRatio && block.situationRatio > .05 && block.situationRatio < 20 ? block.situationRatio : 1.4, width = cw - pad * 2;
    const height = Math.min(format === 'A4' ? 30 : format === 'A3' ? 44 : 64, width / ratio, floor - cy - base * 1.6 - pad * 3);
    if (height >= 16) {
      caption('PLAN DE SITUATION :');
      out.push({ t: 'image', x: cx + pad, y: cy + pad + base * 1.6, w: width, h: height, src: block.situation });
      cy += base * 1.6 + height + pad * 2; rule();
    }
  }
  // TABLEAU DES SURFACES : les pièces de la planche, par niveau, et leur total. Ce qui ne tient pas
  // dans le cartouche est regroupé sur une ligne, jamais coupé sans le dire.
  if (block.surfaces !== false && surfaces.length) {
    const font = base * .8, rowHeight = font * 1.45, levelsShown = [...new Set(surfaces.map((item) => item.level))];
    const room = Math.floor((floor - cy - pad * 2 - base * 1.6 - rowHeight * (levelsShown.length > 1 ? levelsShown.length + 1 : 1)) / rowHeight);
    if (room >= 2) {
      caption('SURFACES DES PIÈCES :');
      let y = cy + pad + base * 1.6 + font, shown = 0;
      const row = (label: string, value: string, bold = false) => { out.push({ t: 'text', x: cx + pad, y, text: label.slice(0, 34), size: font, ...(bold ? { bold: true } : {}) }, { t: 'text', x: right - pad, y, text: value, size: font, anchor: 'end', ...(bold ? { bold: true } : {}) }); y += rowHeight; };
      for (const name of levelsShown) {
        const own = surfaces.filter((item) => item.level === name).sort((a, b) => b.area - a.area);
        if (levelsShown.length > 1) row(name, area(own.reduce((sum, item) => sum + item.area, 0)), true);
        const fit = Math.max(0, Math.min(own.length, room - shown - (own.length > room - shown ? 1 : 0)));
        own.slice(0, fit).forEach((item) => row(item.name, area(item.area)));
        shown += fit;
        if (fit < own.length) { row(`… et ${own.length - fit} autre(s) pièce(s)`, area(own.slice(fit).reduce((sum, item) => sum + item.area, 0))); shown += 1; }
      }
      row('Surface totale', area(surfaces.reduce((sum, item) => sum + item.area, 0)), true);
      cy = y - font + pad; rule();
    }
  }
  if (stampHeight) {
    cy = bottom - notesHeight - base * 2 - stampHeight; rule();
    caption('CACHET ET SIGNATURE :');
  }
  if (notes.length) {
    cy = bottom - notesHeight - base * 2; rule();
    section('MENTIONS :', notes, { size: base * .72 });
  }
  out.push({ t: 'text', x: right - pad, y: bottom - pad, text: 'Plan établi avec Real3DRender — cotes en centimètres', size: base * .65, anchor: 'end', color: '#555' });
}

/** La planche en SVG, en millimètres : aperçu, téléchargement et impression. */
export function sheetSvg(page: SheetPage, width: number, height: number): string {
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif">`];
  const dash = (shape: Paint) => (shape.dash?.length ? ` stroke-dasharray="${shape.dash.map(n).join(' ')}"` : '');
  const paint = (shape: Paint) => `${shape.fill ? ` fill="${shape.fill}"` : ' fill="none"'}${shape.stroke ? ` stroke="${shape.stroke}" stroke-width="${n(shape.width ?? .25)}"${dash(shape)}` : ''}`;
  let clips = 0;
  for (const shape of page.shapes) {
    if (shape.t === 'line') out.push(`<line x1="${n(shape.x1)}" y1="${n(shape.y1)}" x2="${n(shape.x2)}" y2="${n(shape.y2)}" stroke="${shape.stroke ?? '#000'}" stroke-width="${n(shape.width ?? .25)}"${shape.cap ? ' stroke-linecap="square"' : ''}${dash(shape)}/>`);
    else if (shape.t === 'poly') out.push(`<${shape.closed ? 'polygon' : 'polyline'} points="${shape.points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}"${paint(shape)}/>`);
    else if (shape.t === 'rect') out.push(`<rect x="${n(shape.x)}" y="${n(shape.y)}" width="${n(shape.w)}" height="${n(shape.h)}"${paint(shape)}/>`);
    else if (shape.t === 'arc') {
      let delta = shape.a1 - shape.a0;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta <= -Math.PI) delta += Math.PI * 2;
      const x0 = shape.cx + shape.r * Math.cos(shape.a0), y0 = shape.cy + shape.r * Math.sin(shape.a0), x1 = shape.cx + shape.r * Math.cos(shape.a0 + delta), y1 = shape.cy + shape.r * Math.sin(shape.a0 + delta);
      out.push(`<path d="M ${n(x0)} ${n(y0)} A ${n(shape.r)} ${n(shape.r)} 0 0 ${delta > 0 ? 1 : 0} ${n(x1)} ${n(y1)}"${paint(shape)}/>`);
    } else if (shape.t === 'text') out.push(`<text x="${n(shape.x)}" y="${n(shape.y)}" font-size="${n(shape.size)}"${shape.anchor && shape.anchor !== 'start' ? ` text-anchor="${shape.anchor}"` : ''}${shape.bold ? ' font-weight="700"' : ''}${shape.color ? ` fill="${shape.color}"` : ''}${shape.rotate ? ` transform="rotate(${n(shape.rotate)} ${n(shape.x)} ${n(shape.y)})"` : ''}>${esc(shape.text)}</text>`);
    else if (shape.t === 'image') out.push(`<image href="${esc(shape.src)}" x="${n(shape.x)}" y="${n(shape.y)}" width="${n(shape.w)}" height="${n(shape.h)}" preserveAspectRatio="xMidYMid meet"/>`);
    else if (shape.t === 'clip') { clips += 1; out.push(`<clipPath id="zone${clips}"><rect x="${n(shape.x)}" y="${n(shape.y)}" width="${n(shape.w)}" height="${n(shape.h)}"/></clipPath><g clip-path="url(#zone${clips})">`); }
    else if (shape.t === 'unclip') out.push('</g>');
  }
  out.push('</svg>');
  return out.join('');
}
