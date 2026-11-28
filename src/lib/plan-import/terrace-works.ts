// CE QU'UN PLAN D'ÉTAGE DESSINE ET QUI N'EST PAS UN MUR (ticket « LAMELLES, PERGOLA, GARDE-CORPS,
// JACUZZI »).
//
// MESURÉ sur l'étage d'une villa : la planche écrit « Terrasse » sur les deux tiers de sa surface,
// « Vide sur RDC » au-dessus du séjour, « Jacuzzi » dans un octogone et « Pergola en bois » au bout
// d'une flèche. La lecture en faisait des pièces sans nom, fermées de murs pleins sur toute la
// hauteur : les terrasses devenaient des salles aveugles, les canapés du séjour — vus à travers le
// vide — des murs porteurs, et ni le bassin ni la pergola n'existaient.
//
// QUATRE LECTURES, chacune tirée de ce que la planche ÉCRIT :
//   1. une pièce porte le nom écrit dedans (s'il n'y en a qu'un) ;
//   2. sur un niveau haut, un mur qui ne borde QUE des terrasses ou le dehors est un garde-corps :
//      il devient un ouvrage bas, plus un mur ; ce qui est dessiné DANS un vide est le niveau du
//      dessous vu à travers, pas une construction de celui-ci ;
//   3. « Jacuzzi », « Spa », « Bain à remous » : le bassin est l'emprise du dessin qui entoure le mot ;
//   4. « Pergola » : la flèche désigne une famille de traits parallèles réguliers — ses poutres.
//
// Rien n'est posé sans son mot : pas de garde-corps sans terrasse nommée, pas de bassin sans
// « Jacuzzi », pas de pergola sans « Pergola ».
import type { Coordinate } from "../../types/index.ts";
import { leaderTip, mergedLines } from "../architecture/facade-finish-reader.ts";

export interface WorkSegment { start: Coordinate; end: Coordinate }
export interface PlanWorks {
  /** Garde-corps : l'axe du muret de rive d'une terrasse. */
  guardrails: WorkSegment[];
  /** Poutres de pergola, avec leur largeur en plan. */
  beams: Array<WorkSegment & { width: number }>;
  /** Bassins d'agrément posés sur le niveau. */
  tubs: Array<{ label: string; minX: number; maxX: number; minY: number; maxY: number }>;
}

interface WorkWall { id: string; start: Coordinate; end: Coordinate; thickness?: number }
interface WorkRoom { id: string; name: string; polygon?: Coordinate[]; reconstructionStatus?: unknown }
interface WorkText { text: string; x: number; y: number; width?: number; height?: number }
interface WorkStroke { ax: number; ay: number; bx: number; by: number }

export const WORKS = {
  sideReachM: 0.3,
  voidInsetM: 0.4,
  /** Part d'un espace de toiture posée sur une terrasse (ou sur rien) à partir de laquelle il est un vide. */
  openShare: 0.6,
  /** Rayon du dessin d'un bassin autour de son nom, et tailles plausibles de son emprise. */
  tubRadiusM: 1.9, tubMinM: 1.2, tubMaxM: 3.6,
  /** Fenêtre de recherche des poutres autour de la pointe de la flèche. */
  /** Petit côté d'une lame, nombre minimal de lames, distance de la flèche à la rangée, portée maximale. */
  slatMinM: 0.3, slatMaxM: 1.2, slatsMin: 4, pergolaReachM: 1.2, beamMaxM: 6,
} as const;

const plain = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
// Un bassin d'agrément est posé sur une terrasse : l'espace qui porte son nom en est une.
export const isTerraceName = (name: string) => /^(terrasse|balcon|loggia|toit[- ]terrasse|solarium|jacuzzi|spa|jardin)\b/.test(plain(name));
export const isVoidName = (name: string) => /^(vide|tremie|double[- ]hauteur)\b/.test(plain(name));
const TUB = /^(jacuzzi|spa|bain a remous)\b/;
const ANNOTATION = /^(evacuation|des eaux|eaux pluviales|descente|pente|niveau|coupe|axe|pergola|lamelles?|garde)\b/;

const inside = (point: Coordinate, polygon: Coordinate[]): boolean => {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) within = !within;
  }
  return within;
};

/** 1. UNE PIÈCE PORTE LE NOM ÉCRIT DEDANS. Deux noms différents dans le même espace : la lecture
 *  n'a pas su les séparer, et aucun des deux ne nomme l'ensemble. */
export function nameRoomsFromLabels<R extends WorkRoom>(rooms: R[], labels: Array<{ text: string; point: Coordinate }>): R[] {
  return rooms.map((room) => {
    if (!room.polygon || room.polygon.length < 3) return room;
    // Une annotation technique écrite dans un espace n'est pas son nom (« Evacuation des eaux pluviales »).
    const names = [...new Set(labels.filter((label) => inside(label.point, room.polygon!)).map((label) => label.text.replace(/\s+/g, " ").trim()).filter((text) => text && !ANNOTATION.test(plain(text))))];
    // UN VIDE L'EMPORTE : « Vide sur RDC » écrit dans le même espace qu'« Escalier léger » dit que
    // cet espace n'a pas de plancher — l'escalier y monte, il ne le referme pas.
    const voids = names.filter(isVoidName);
    const name = voids.length === 1 ? voids[0]! : names.length === 1 ? names[0]! : null;
    // « Chambre 1 » et « Dressing » ne se confondent pas ; « Terrasse » écrit deux fois reste « Terrasse ».
    if (!name) return room;
    return { ...room, name, ...(isVoidName(name) ? { reconstructionStatus: "documented" } : {}) };
  });
}

/** 2. GARDE-CORPS ET VIDES d'un niveau haut. */
export function terraceEdges<W extends WorkWall>(walls: W[], rooms: WorkRoom[]): { walls: W[]; guardrails: WorkSegment[]; seenThroughVoid: number } {
  const shaped = rooms.filter((room) => (room.polygon?.length ?? 0) >= 3);
  const terraces = shaped.filter((room) => isTerraceName(room.name)), voids = shaped.filter((room) => isVoidName(room.name));
  if (terraces.length === 0 && voids.length === 0) return { walls, guardrails: [], seenThroughVoid: 0 };
  const roomAt = (point: Coordinate) => shaped.find((room) => inside(point, room.polygon!));
  const kept: W[] = [], guardrails: WorkSegment[] = [];
  let seenThroughVoid = 0;
  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
    if (length < 0.05) { kept.push(wall); continue; }
    const mid = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    // Entièrement dans un vide : le mobilier ou les murs du niveau du dessous, vus à travers.
    // L'emprise du vide, un peu rentrée : son contour à lui (trémie, garde-corps) reste construit.
    if (voids.some((room) => {
      const xs = room.polygon!.map((point) => point.x), ys = room.polygon!.map((point) => point.y);
      const box = { x0: Math.min(...xs) + WORKS.voidInsetM, x1: Math.max(...xs) - WORKS.voidInsetM, y0: Math.min(...ys) + WORKS.voidInsetM, y1: Math.max(...ys) - WORKS.voidInsetM };
      return [wall.start, wall.end, mid].every((point) => point.x > box.x0 && point.x < box.x1 && point.y > box.y0 && point.y < box.y1);
    })) { seenThroughVoid += 1; continue; }
    const reach = (wall.thickness ?? 0.2) / 2 + WORKS.sideReachM;
    const sides = [1, -1].map((sign) => roomAt({ x: mid.x - (dy / length) * reach * sign, y: mid.y + (dx / length) * reach * sign }));
    const open = (room: WorkRoom | undefined) => !room || isTerraceName(room.name);
    if (sides.every(open) && sides.some((room) => room && isTerraceName(room.name))) { guardrails.push({ start: wall.start, end: wall.end }); continue; }
    kept.push(wall);
  }
  return { walls: kept, guardrails, seenThroughVoid };
}

/** 2 bis. UN PLAN DE TOITURE MONTRE D'EN HAUT CE QUI EST PLUS BAS. « Vide sur terrasse » y désigne
 *  une terrasse d'un niveau inférieur : son contour, redessiné sur la planche de toiture, n'est pas
 *  un acrotère. Mesuré : sans cette lecture, un bandeau d'acrotère flottait à huit mètres au-dessus
 *  de terrasses à ciel ouvert. Un trait qui ne borde que des vides — ou un vide et le dehors — est
 *  écarté ; l'acrotère de la vraie toiture, lui, borde la toiture. */
export function withoutVoidOutlines<W extends WorkWall>(walls: W[], rooms: WorkRoom[]): W[] {
  const shaped = rooms.filter((room) => (room.polygon?.length ?? 0) >= 3);
  if (!shaped.some((room) => isVoidName(room.name))) return walls;
  const roomAt = (point: Coordinate) => shaped.find((room) => inside(point, room.polygon!));
  return walls.filter((wall) => {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
    if (length < 0.05) return true;
    const mid = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    const reach = (wall.thickness ?? 0.2) / 2 + WORKS.sideReachM;
    const sides = [1, -1].map((sign) => roomAt({ x: mid.x - (dy / length) * reach * sign, y: mid.y + (dx / length) * reach * sign }));
    const below = (room: WorkRoom | undefined) => !room || isVoidName(room.name);
    return !(sides.every(below) && sides.some((room) => room && isVoidName(room.name)));
  });
}

/** 2 ter. LA TOITURE NE COUVRE PAS UNE TERRASSE DU NIVEAU DU DESSOUS. Un plan de toiture redessine
 *  ce qu'il surplombe — le bassin, les jardinières, les rives — sans toujours écrire « Vide sur
 *  terrasse » partout. Mesuré : un bandeau d'acrotère et une dalle masquaient le jacuzzi de la
 *  terrasse de l'étage. Un espace du niveau de toiture posé au-dessus d'une terrasse NOMMÉE du
 *  niveau inférieur est donc un vide, et son contour n'est pas un acrotère. À faire une fois les
 *  niveaux empilés : les deux plans doivent être dans le même repère. */
export function openRoofOverTerraces<P extends { levels: Array<{ id: string; elevationZ: number; role?: string }>; rooms: Array<WorkRoom & { levelId?: string; position?: Coordinate }>; walls: Array<WorkWall & { levelId?: string }> }>(plan: P): P {
  const ordered = [...plan.levels].sort((a, b) => a.elevationZ - b.elevationZ);
  let rooms = plan.rooms, walls = plan.walls;
  for (const [index, level] of ordered.entries()) {
    if (index === 0 || (level.role !== "roof" && level.role !== "roof_terrace")) continue;
    const below = ordered[index - 1]!;
    const lower = rooms.filter((room) => room.levelId === below.id && (room.polygon?.length ?? 0) >= 3);
    const terraces = lower.filter((room) => isTerraceName(room.name)), closed = lower.filter((room) => !isTerraceName(room.name));
    if (terraces.length === 0) continue;
    rooms = rooms.map((room) => {
      if (room.levelId !== level.id || isVoidName(room.name) || (room.polygon?.length ?? 0) < 3) return room;
      // Sur quoi cet espace de toiture est-il posé ? Il est sondé sur une grille : une vraie toiture
      // couvre des pièces closes ; un vide surplombe une terrasse, ou rien.
      const xs = room.polygon!.map((point) => point.x), ys = room.polygon!.map((point) => point.y);
      let over = 0, open = 0;
      for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
        const point = { x: Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 8, y: Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 8 };
        if (!inside(point, room.polygon!)) continue;
        over += 1;
        if (terraces.some((terrace) => inside(point, terrace.polygon!)) || !closed.some((other) => inside(point, other.polygon!))) open += 1;
      }
      return over > 0 && open / over >= WORKS.openShare ? { ...room, name: "Vide sur terrasse", reconstructionStatus: "documented" } : room;
    });
    const own = walls.filter((wall) => wall.levelId === level.id);
    const kept = new Set(withoutVoidOutlines(own, rooms.filter((room) => room.levelId === level.id)).map((wall) => wall.id));
    walls = walls.filter((wall) => wall.levelId !== level.id || kept.has(wall.id));
  }
  return rooms === plan.rooms && walls === plan.walls ? plan : { ...plan, rooms, walls };
}

/** Les « Vide sur … » d'une planche, y compris écrits sur deux lignes (« Vide sur » / « Terrasse »). */
export function voidLabels(texts: WorkText[]): Array<{ text: string; point: Coordinate }> {
  return mergedLines(texts).filter((line) => isVoidName(line.text)).map((line) => ({ text: line.text.replace(/\s+/g, " ").trim(), point: { x: line.x + (line.width ?? 0) / 2, y: line.y + (line.height ?? 0) / 2 } }));
}

/** 3. LE BASSIN D'AGRÉMENT : l'emprise du dessin qui entoure son nom. */
export function readTubs(texts: WorkText[], strokes: WorkStroke[]): PlanWorks["tubs"] {
  const tubs: PlanWorks["tubs"] = [];
  for (const text of texts) {
    if (!TUB.test(plain(text.text))) continue;
    const centre = { x: text.x + (text.width ?? 0) / 2, y: text.y + (text.height ?? 0) / 2 };
    const near = strokes.filter((stroke) => Math.hypot(stroke.ax - centre.x, stroke.ay - centre.y) <= WORKS.tubRadiusM && Math.hypot(stroke.bx - centre.x, stroke.by - centre.y) <= WORKS.tubRadiusM);
    if (near.length < 4) continue;
    const xs = near.flatMap((stroke) => [stroke.ax, stroke.bx]), ys = near.flatMap((stroke) => [stroke.ay, stroke.by]);
    const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    const width = box.maxX - box.minX, depth = box.maxY - box.minY;
    if (width < WORKS.tubMinM || depth < WORKS.tubMinM || width > WORKS.tubMaxM || depth > WORKS.tubMaxM) continue;
    tubs.push({ label: text.text.trim(), ...box });
  }
  return tubs;
}

/** 4. LA PERGOLA : les lames que désigne la flèche.
 *
 *  Une lame de pergola se dessine comme un rectangle étroit, et une pergola comme une RANGÉE de ces
 *  rectangles : leurs petits côtés s'alignent, de même longueur, à pas régulier (mesuré : six bouts
 *  de 0,60 m tous les 0,69 m). C'est cette rangée qui est cherchée près de la pointe de la flèche.
 *  Les lames partent de la rangée du côté où tombe la flèche, et s'arrêtent où s'arrêtent les deux
 *  traits qui encadrent la rangée — la rive sur laquelle elles reposent. */
export function readPergolaBeams(texts: WorkText[], strokes: WorkStroke[], pt = 1): PlanWorks["beams"] {
  const segments = strokes.map((stroke) => ({ ax: stroke.ax, ay: stroke.ay, bx: stroke.bx, by: stroke.by }));
  for (const line of mergedLines(texts)) {
    if (!/^pergola\b/.test(plain(line.text))) continue;
    const tip = leaderTip(line, segments, pt);
    if (!tip) continue;
    for (const horizontal of [true, false]) {
      // Repère local : `along` court le long de la rangée, `across` lui est perpendiculaire.
      const ends = strokes.map((stroke) => horizontal
        ? { across: stroke.ay, other: stroke.by, lo: Math.min(stroke.ax, stroke.bx), hi: Math.max(stroke.ax, stroke.bx) }
        : { across: stroke.ax, other: stroke.bx, lo: Math.min(stroke.ay, stroke.by), hi: Math.max(stroke.ay, stroke.by) })
        .filter((end) => Math.abs(end.across - end.other) < 0.02 && end.hi - end.lo >= WORKS.slatMinM && end.hi - end.lo <= WORKS.slatMaxM);
      const rows = new Map<string, typeof ends>();
      for (const end of ends) { const key = `${end.across.toFixed(1)}:${(end.hi - end.lo).toFixed(1)}`; (rows.get(key) ?? rows.set(key, []).get(key)!).push(end); }
      const tipAlong = horizontal ? tip.x : tip.y, tipAcross = horizontal ? tip.y : tip.x;
      const row = [...rows.values()].filter((candidate) => {
        const lo = Math.min(...candidate.map((end) => end.lo)), hi = Math.max(...candidate.map((end) => end.hi));
        const starts = [...new Set(candidate.map((end) => end.lo.toFixed(2)))].map(Number).sort((a, b) => a - b);
        // Un pas régulier, et des lames plus larges que leurs intervalles : des tirets de cote ou des
        // marches n'y ressemblent pas.
        const pitches = starts.slice(1).map((value, index) => value - starts[index]!);
        const width = candidate[0]!.hi - candidate[0]!.lo;
        const regular = pitches.length >= WORKS.slatsMin - 1 && Math.max(...pitches) - Math.min(...pitches) <= 0.05 && Math.min(...pitches) >= width && Math.max(...pitches) <= width * 2;
        return regular && Math.abs(candidate[0]!.across - tipAcross) <= WORKS.pergolaReachM && tipAlong >= lo - 0.5 && tipAlong <= hi + 0.5;
      }).sort((a, b) => Math.abs(a[0]!.across - tipAcross) - Math.abs(b[0]!.across - tipAcross))[0];
      if (!row) continue;
      const slats = [...new Map(row.map((end) => [end.lo.toFixed(2), end])).values()].sort((a, b) => a.lo - b.lo);
      const across = slats[0]!.across, rowLo = slats[0]!.lo, rowHi = slats[slats.length - 1]!.hi;
      const side = tipAcross >= across ? 1 : -1;
      // Les deux traits qui encadrent la rangée, du côté de la flèche : leur bout est la rive.
      const frame = strokes.map((stroke) => horizontal
        ? { at: stroke.ax, other: stroke.bx, lo: Math.min(stroke.ay, stroke.by), hi: Math.max(stroke.ay, stroke.by) }
        : { at: stroke.ay, other: stroke.by, lo: Math.min(stroke.ax, stroke.bx), hi: Math.max(stroke.ax, stroke.bx) })
        .filter((edge) => Math.abs(edge.at - edge.other) < 0.02 && edge.hi - edge.lo >= 1 && edge.lo <= across + 0.05 && edge.hi >= across - 0.05
          && (Math.abs(edge.at - rowLo) <= 0.2 || Math.abs(edge.at - rowHi) <= 0.2));
      const reach = frame.length > 0
        ? (side > 0 ? Math.min(...frame.map((edge) => edge.hi)) : Math.max(...frame.map((edge) => edge.lo)))
        : across + side * Math.max(1, Math.abs(tipAcross - across) * 2);
      if (Math.abs(reach - across) < 0.5 || Math.abs(reach - across) > WORKS.beamMaxM) continue;
      return slats.map((slat) => {
        const centre = (slat.lo + slat.hi) / 2, width = slat.hi - slat.lo;
        return horizontal ? { start: { x: centre, y: across }, end: { x: centre, y: reach }, width } : { start: { x: across, y: centre }, end: { x: reach, y: centre }, width };
      });
    }
  }
  return [];
}
