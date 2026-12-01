import type { Coordinate } from '../../types/index.ts';
import { openingFits, pointOnWall, wallLength, type TraceDocument, type TraceLevel, type TraceRoom } from './trace-model.ts';

/** LA PLANCHE D'ARCHITECTE D'UN TRACÉ : les plans de niveaux côte à côte, À L'ÉCHELLE, cotés, avec
 *  leur cartouche — ce qu'un architecte remet à son client ou à une administration.
 *
 *  Demande d'usage (« exporter des plans comme les architectes, avec leur cartouche ») : le tracé ne
 *  sortait qu'en maquette 3D. Cette fonction en fait une planche vectorielle (SVG, en millimètres) :
 *  imprimée en taille réelle ou enregistrée en PDF, 1 cm du papier vaut bien l'échelle annoncée.
 *  Murs pochés en noir, portes avec leur débattement, fenêtres en double trait, escaliers fléchés,
 *  cotes des murs en centimètres et cotes hors tout, noms et surfaces des pièces, échelle graphique.
 *  Le cartouche reprend ce que l'utilisateur a saisi ; une rubrique laissée vide n'est pas imprimée. */
export interface TitleBlock { header?: string; project?: string; client?: string; architect?: string; contact?: string; reference?: string; index?: string; date?: string; notes?: string; format?: SheetFormat; scale?: number }
export type SheetFormat = 'A4' | 'A3' | 'A2' | 'A1';
export const SHEET_FORMATS: Record<SheetFormat, { width: number; height: number }> = { A4: { width: 297, height: 210 }, A3: { width: 420, height: 297 }, A2: { width: 594, height: 420 }, A1: { width: 841, height: 594 } };
export const SHEET_SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000] as const;
export interface PlanSheet { svg: string; scale: number; format: SheetFormat; width: number; height: number; fits: boolean }

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (value: number) => (Math.round(value * 100) / 100).toString();
const lines = (value: string | undefined, max: number) => (value ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, max);
const GAP = 16, DIMENSION = 11, TITLE = 16;

function bounds(level: TraceLevel) {
  const points = [...level.walls.flatMap((wall) => [wall.start, wall.end]), ...(level.stairs ?? []).flatMap((stair) => stair.path)];
  if (!points.length) return null;
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

export function planSheet(trace: TraceDocument, rooms: TraceRoom[], block: TitleBlock = {}, furnitureSize?: (assetId: string) => { width: number; depth: number } | undefined): PlanSheet {
  const format = block.format && SHEET_FORMATS[block.format] ? block.format : 'A3', page = SHEET_FORMATS[format], margin = 8;
  const cartouche = format === 'A4' ? 62 : format === 'A3' ? 84 : 100;
  const zone = { x: margin + 4, y: margin + 4, width: page.width - margin * 2 - cartouche - 10, height: page.height - margin * 2 - 8 };
  const drawn = trace.levels.map((level) => ({ level, box: bounds(level) })).filter((item): item is { level: TraceLevel; box: NonNullable<ReturnType<typeof bounds>> } => item.box !== null);
  // L'ÉCHELLE : la plus grande échelle normalisée à laquelle tous les niveaux tiennent côte à côte.
  const need = (scale: number) => { const mm = 1000 / scale; return { width: drawn.reduce((sum, item) => sum + (item.box.maxX - item.box.minX) * mm + DIMENSION + GAP, 0) - GAP, height: Math.max(0, ...drawn.map((item) => (item.box.maxY - item.box.minY) * mm)) + DIMENSION + TITLE }; };
  const fitsAt = (scale: number) => { const size = need(scale); return size.width <= zone.width && size.height <= zone.height; };
  const auto = SHEET_SCALES.find(fitsAt) ?? 1000;
  const scale = block.scale && SHEET_SCALES.includes(block.scale as (typeof SHEET_SCALES)[number]) ? block.scale : auto;
  const mm = 1000 / scale, size = need(scale), fits = fitsAt(scale);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}mm" height="${page.height}mm" viewBox="0 0 ${page.width} ${page.height}" font-family="Arial, Helvetica, sans-serif">`);
  out.push(`<rect width="${page.width}" height="${page.height}" fill="#fff"/><rect x="${margin}" y="${margin}" width="${page.width - margin * 2}" height="${page.height - margin * 2}" fill="none" stroke="#000" stroke-width=".35"/>`);
  out.push(`<clipPath id="zone"><rect x="${margin}" y="${margin}" width="${zone.width + 8}" height="${page.height - margin * 2}"/></clipPath><g clip-path="url(#zone)">`);
  let cursor = zone.x + Math.max(0, (zone.width - size.width) / 2);
  const top = zone.y + Math.max(0, (zone.height - size.height) / 2);
  for (const { level, box } of drawn) {
    const width = (box.maxX - box.minX) * mm, height = (box.maxY - box.minY) * mm, ox = cursor + DIMENSION, oy = top;
    const at = (point: Coordinate) => ({ x: ox + (point.x - box.minX) * mm, y: oy + (point.y - box.minY) * mm });
    const thin = Math.max(.12, Math.min(.25, mm * .012));
    // Pièces : nom et surface, sous les murs.
    for (const room of rooms.filter((item) => item.levelId === level.id)) {
      const centre = at({ x: room.polygon.reduce((sum, point) => sum + point.x, 0) / room.polygon.length, y: room.polygon.reduce((sum, point) => sum + point.y, 0) / room.polygon.length });
      const text = Math.max(1.6, Math.min(3.2, mm * .22));
      out.push(`<text x="${n(centre.x)}" y="${n(centre.y)}" font-size="${n(text)}" text-anchor="middle">${esc(room.name)}</text><text x="${n(centre.x)}" y="${n(centre.y + text * 1.15)}" font-size="${n(text * .8)}" text-anchor="middle" fill="#444">${esc(room.area.toFixed(2).replace('.', ','))} m²</text>`);
    }
    for (const item of level.furniture ?? []) {
      const dims = furnitureSize?.(item.assetId) ?? { width: .6, depth: .6 }, centre = at(item.position), w = dims.width * item.scale.x * mm, d = dims.depth * item.scale.y * mm;
      out.push(`<rect x="${n(-w / 2)}" y="${n(-d / 2)}" width="${n(w)}" height="${n(d)}" fill="none" stroke="#777" stroke-width="${n(thin)}" transform="translate(${n(centre.x)} ${n(centre.y)}) rotate(${n((item.rotation * 180) / Math.PI)})"/>`);
    }
    for (const stair of level.stairs ?? []) {
      const half = (stair.width / 2) * mm;
      stair.path.slice(1).forEach((end, leg) => {
        const a = at(stair.path[leg]!), b = at(end), length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < .01) return;
        const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length, corner = (distance: number, side: number) => `${n(a.x + ux * distance - uy * half * side)},${n(a.y + uy * distance + ux * half * side)}`;
        out.push(`<polygon points="${corner(0, 1)} ${corner(length, 1)} ${corner(length, -1)} ${corner(0, -1)}" fill="#fff" stroke="#000" stroke-width="${n(thin)}"/>`);
        const steps = Math.max(1, Math.round(length / (.27 * mm)));
        for (let index = 1; index < steps; index += 1) { const [x1, y1] = corner((index * length) / steps, 1).split(','), [x2, y2] = corner((index * length) / steps, -1).split(','); out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${n(thin * .7)}"/>`); }
      });
      out.push(`<polyline points="${stair.path.map((point) => { const p = at(point); return `${n(p.x)},${n(p.y)}`; }).join(' ')}" fill="none" stroke="#000" stroke-width="${n(thin)}" marker-end="url(#arrow)"/>`);
    }
    // Murs pochés.
    for (const wall of level.walls) { const a = at(wall.start), b = at(wall.end); out.push(`<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#000" stroke-width="${n(Math.max(.3, wall.thickness * mm))}" stroke-linecap="square"/>`); }
    // Ouvertures : le mur est rouvert, puis le symbole est dessiné.
    for (const opening of level.openings) {
      const wall = level.walls.find((item) => item.id === opening.wallId);
      if (!wall || !openingFits(opening, level)) continue;
      const length = wallLength(wall), half = opening.width / 2 / length, a = at(pointOnWall(wall, opening.t - half)), b = at(pointOnWall(wall, opening.t + half)), thick = Math.max(.3, wall.thickness * mm);
      const ux = (b.x - a.x) / (opening.width * mm), uy = (b.y - a.y) / (opening.width * mm), px = -uy, py = ux;
      out.push(`<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#fff" stroke-width="${n(thick + .3)}"/>`);
      if (opening.type === 'window') {
        for (const side of [-.5, .5]) out.push(`<line x1="${n(a.x + px * thick * side)}" y1="${n(a.y + py * thick * side)}" x2="${n(b.x + px * thick * side)}" y2="${n(b.y + py * thick * side)}" stroke="#000" stroke-width="${n(thin)}"/>`);
        out.push(`<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#000" stroke-width="${n(thin)}"/>`);
        for (const end of [a, b]) out.push(`<line x1="${n(end.x - px * thick / 2)}" y1="${n(end.y - py * thick / 2)}" x2="${n(end.x + px * thick / 2)}" y2="${n(end.y + py * thick / 2)}" stroke="#000" stroke-width="${n(thin)}"/>`);
      } else {
        // Le vantail ouvert à 90° depuis le tableau de gauche, et son débattement en quart de cercle.
        const leaf = opening.width * mm, tip = { x: a.x + px * leaf, y: a.y + py * leaf };
        out.push(`<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(tip.x)}" y2="${n(tip.y)}" stroke="#000" stroke-width="${n(thin * 1.4)}"/><path d="M ${n(tip.x)} ${n(tip.y)} A ${n(leaf)} ${n(leaf)} 0 0 0 ${n(b.x)} ${n(b.y)}" fill="none" stroke="#000" stroke-width="${n(thin * .8)}"/>`);
      }
    }
    // Cotes des murs, en centimètres, le long de chaque mur.
    const label = Math.max(1.3, Math.min(2.2, mm * .16));
    for (const wall of level.walls) {
      const length = wallLength(wall);
      if (length * mm < label * 4) continue;
      const a = at(wall.start), b = at(wall.end), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (angle > 90 || angle <= -90) angle += 180;
      out.push(`<text x="${n(mid.x)}" y="${n(mid.y)}" dy="${n(-(wall.thickness * mm) / 2 - label * .35)}" font-size="${n(label)}" text-anchor="middle" transform="rotate(${n(angle)} ${n(mid.x)} ${n(mid.y)})">${Math.round(length * 100)}</text>`);
    }
    // Cotes hors tout.
    const tick = 1.2, base = oy + height + 6, left = ox - 6;
    out.push(`<line x1="${n(ox)}" y1="${n(base)}" x2="${n(ox + width)}" y2="${n(base)}" stroke="#000" stroke-width="${n(thin)}"/>`);
    for (const x of [ox, ox + width]) out.push(`<line x1="${n(x - tick)}" y1="${n(base + tick)}" x2="${n(x + tick)}" y2="${n(base - tick)}" stroke="#000" stroke-width="${n(thin)}"/><line x1="${n(x)}" y1="${n(base - 2.5)}" x2="${n(x)}" y2="${n(base + 1)}" stroke="#000" stroke-width="${n(thin * .7)}"/>`);
    out.push(`<text x="${n(ox + width / 2)}" y="${n(base - 1)}" font-size="2.3" text-anchor="middle">${Math.round((box.maxX - box.minX) * 100)}</text>`);
    out.push(`<line x1="${n(left)}" y1="${n(oy)}" x2="${n(left)}" y2="${n(oy + height)}" stroke="#000" stroke-width="${n(thin)}"/>`);
    for (const y of [oy, oy + height]) out.push(`<line x1="${n(left - tick)}" y1="${n(y + tick)}" x2="${n(left + tick)}" y2="${n(y - tick)}" stroke="#000" stroke-width="${n(thin)}"/><line x1="${n(left - 1)}" y1="${n(y)}" x2="${n(left + 2.5)}" y2="${n(y)}" stroke="#000" stroke-width="${n(thin * .7)}"/>`);
    out.push(`<text x="${n(left - 1)}" y="${n(oy + height / 2)}" font-size="2.3" text-anchor="middle" transform="rotate(-90 ${n(left - 1)} ${n(oy + height / 2)})">${Math.round((box.maxY - box.minY) * 100)}</text>`);
    out.push(`<text x="${n(ox + width / 2)}" y="${n(base + 8.5)}" font-size="${format === 'A4' ? 4.2 : 5.4}" text-anchor="middle">${esc(level.name.toUpperCase())}</text>`);
    cursor += width + DIMENSION + GAP;
  }
  out.push('</g>');
  out.push('<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z"/></marker></defs>');
  // LE CARTOUCHE, à droite, en rubriques empilées.
  const cx = page.width - margin - cartouche, cw = cartouche, pad = 2.5, base = format === 'A4' ? 2.1 : 2.5;
  let cy = margin;
  out.push(`<line x1="${cx}" y1="${margin}" x2="${cx}" y2="${page.height - margin}" stroke="#000" stroke-width=".35"/>`);
  const section = (title: string, body: string[], options: { size?: number; bold?: boolean; centred?: boolean } = {}) => {
    if (!body.length) return;
    const font = options.size ?? base, lineHeight = font * 1.35, height = (title ? base * 1.6 : 0) + body.length * lineHeight + pad * 2;
    if (title) out.push(`<text x="${n(cx + pad)}" y="${n(cy + pad + base)}" font-size="${n(base * .8)}" fill="#333">${esc(title)}</text>`);
    body.forEach((line, index) => out.push(`<text x="${n(options.centred ? cx + cw / 2 : cx + pad)}" y="${n(cy + pad + (title ? base * 1.6 : 0) + font + index * lineHeight)}" font-size="${n(font)}"${options.centred ? ' text-anchor="middle"' : ''}${options.bold ? ' font-weight="700"' : ''}>${esc(line.slice(0, 70))}</text>`));
    cy += height;
    out.push(`<line x1="${cx}" y1="${n(cy)}" x2="${page.width - margin}" y2="${n(cy)}" stroke="#000" stroke-width=".25"/>`);
  };
  section('', lines(block.header, 4), { centred: true });
  section('PROJET :', lines(block.project, 3), { size: base * 1.35, bold: true, centred: true });
  section('MAÎTRE D’OUVRAGE :', lines(block.client, 4));
  section('MAÎTRE D’ŒUVRE :', [...lines(block.architect, 2), ...lines(block.contact, 4)], { bold: false });
  section('RÉFÉRENCE :', lines(block.reference, 2));
  section('PLANS :', drawn.map((item) => item.level.name).slice(0, 8));
  // Indice, échelle, date : une ligne de trois cases, comme sur une planche d'agence.
  const cell = cw / 3, rowHeight = base * 4.2;
  [['INDICE', block.index?.trim() || 'A'], ['ÉCHELLE', `1/${scale}`], ['DATE', block.date?.trim() || new Date().toLocaleDateString('fr-FR')]].forEach(([title, value], index) => {
    out.push(`<text x="${n(cx + cell * index + pad)}" y="${n(cy + base * 1.3)}" font-size="${n(base * .7)}" fill="#333">${title}</text><text x="${n(cx + cell * (index + .5))}" y="${n(cy + base * 3.2)}" font-size="${n(base * 1.1)}" text-anchor="middle" font-weight="700">${esc(String(value).slice(0, 14))}</text>`);
    if (index) out.push(`<line x1="${n(cx + cell * index)}" y1="${n(cy)}" x2="${n(cx + cell * index)}" y2="${n(cy + rowHeight)}" stroke="#000" stroke-width=".25"/>`);
  });
  cy += rowHeight;
  out.push(`<line x1="${cx}" y1="${n(cy)}" x2="${page.width - margin}" y2="${n(cy)}" stroke="#000" stroke-width=".25"/>`);
  // Échelle graphique : des pas d'un mètre (ou de cinq, de dix) qui tiennent dans le cartouche.
  const step = [1, 2, 5, 10, 20, 50].find((value) => value * mm * 4 <= cw - pad * 2 && value * mm >= 4) ?? 1, barY = cy + base * 3.4;
  for (let index = 0; index < 4; index += 1) out.push(`<rect x="${n(cx + pad + index * step * mm)}" y="${n(barY)}" width="${n(step * mm)}" height="1.2" fill="${index % 2 ? '#fff' : '#000'}" stroke="#000" stroke-width=".15"/>`);
  for (let index = 0; index <= 4; index += 2) out.push(`<text x="${n(cx + pad + index * step * mm)}" y="${n(barY - .8)}" font-size="${n(base * .75)}" text-anchor="${index ? 'middle' : 'start'}">${index * step}${index === 4 ? ' m' : ''}</text>`);
  cy = barY + 1.2 + pad;
  out.push(`<line x1="${cx}" y1="${n(cy)}" x2="${page.width - margin}" y2="${n(cy)}" stroke="#000" stroke-width=".25"/>`);
  section('', lines(block.notes, 6), { size: base * .72 });
  out.push(`<text x="${n(page.width - margin - pad)}" y="${n(page.height - margin - pad)}" font-size="${n(base * .65)}" text-anchor="end" fill="#555">Plan établi avec Real3DRender — cotes en centimètres</text>`);
  out.push('</svg>');
  return { svg: out.join(''), scale, format, width: page.width, height: page.height, fits };
}
