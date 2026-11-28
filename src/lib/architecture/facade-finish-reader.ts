// LES MATIÈRES ÉCRITES SUR LES FAÇADES (ticket « POURQUOI JE NE VOIS NI HABILLAGES NI COULEURS »).
//
// Une façade d'architecte ne colorie pas : elle ÉCRIT — « Couleur Rouge Marrakech », « Habillage en
// bois », « Traitement en pierre » — et pointe chaque mention d'une flèche. La reconstruction lisait
// sur ces pages les altitudes et rien d'autre : le bâtiment sortait d'une seule teinte, quoi que
// dise le dossier.
//
// CE QUI EST LU, et ce que chaque mention permet d'affirmer :
//   - la MENTION (texte, y compris écrit sur deux ou trois lignes) ;
//   - la HAUTEUR visée : la flèche part de la tablette sous le texte, sa pointe tombe sur la façade,
//     et les cotes d'altitude imprimées (« +0.00m », « +4.65m », « +8.10m ») donnent l'échelle
//     verticale de la page. Une page sans deux cotes d'altitude ne situe rien en hauteur.
//
// CE QUI N'EST PAS DEVINÉ : une façade ne dit pas, à elle seule, quel mur du plan elle montre. Les
// règles d'application (voir applyFacadeFinishes) n'utilisent donc que ce qui ne dépend pas de
// l'orientation : la teinte générale, le niveau visé, l'épaisseur des murs.
import type { ProjectPlan, Coordinate } from "../../types/index.ts";
import type { DocumentaryReference, SurfaceFinish } from "./documented-presentation.ts";

/** `glass-guardrail` n'est pas un parement : il dit seulement que les garde-corps du dossier sont en verre. */
export type FinishKind = "colour" | "wood" | "stone" | "glass-guardrail";
export interface FacadeFinishNote {
  kind: FinishKind;
  /** La mention telle qu'elle est écrite. */
  label: string;
  /** Pour une couleur : son nom (« rouge marrakech »). */
  colourName?: string;
  /** Altitude visée par la flèche, en mètres ; absente si la page ne permet pas de la mesurer. */
  targetZ?: number;
  source: DocumentaryReference;
}

interface PageText { text: string; x: number; y: number; width?: number; height?: number }
interface PageSegment { ax: number; ay: number; bx: number; by: number }

/** Teintes de présentation des couleurs NOMMÉES. Un nom absent d'ici n'est pas appliqué : on ne
 *  choisit pas une teinte pour un mot qu'on ne connaît pas. Ce sont des pastilles de studio, pas
 *  des références de fabricant. */
export const NAMED_COLOURS: Array<[RegExp, string]> = [
  [/rouge\s+marrakech|ocre\s+rouge|terre\s+cuite|terracotta/, "#b5583e"],
  [/rouge\s+brique|brique/, "#a4523a"],
  [/rouge/, "#a8402f"],
  [/ocre|jaune\s+ocre/, "#c98f4e"],
  [/sable|beige|ton\s+pierre/, "#d8c6a3"],
  [/blanc\s+cass[ée]|cr[èe]me|ivoire/, "#ece5d6"],
  [/blanc/, "#f1eee8"],
  [/gris\s+anthracite|anthracite/, "#3f4347"],
  [/gris\s+clair/, "#c2c2bd"],
  [/gris/, "#9b9b97"],
  [/noir/, "#26272a"],
  [/taupe/, "#8b7d6f"],
];
const WOOD_SWATCH = "#8b5e3c";
const STONE_SWATCH = "#b3a58f";

const plain = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Une mention écrite sur plusieurs lignes (« Couleur » / « Rouge » / « Marrakech ») est une seule mention. */
export function mergedLines(texts: PageText[]): Array<PageText & { parts: PageText[] }> {
  const sorted = texts.filter((entry) => entry.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const used = new Set<PageText>();
  const merged: Array<PageText & { parts: PageText[] }> = [];
  for (const first of sorted) {
    if (used.has(first)) continue;
    const parts = [first];
    used.add(first);
    for (;;) {
      const last = parts[parts.length - 1]!;
      const height = last.height ?? 7;
      const next = sorted.find((candidate) => !used.has(candidate)
        && candidate.y > last.y && candidate.y - last.y <= height * 1.7
        && candidate.x < last.x + (last.width ?? 0) && candidate.x + (candidate.width ?? 0) > last.x
        && Math.abs((candidate.height ?? 7) - height) <= 1.5);
      if (!next || parts.length >= 3) break;
      parts.push(next);
      used.add(next);
    }
    const x0 = Math.min(...parts.map((part) => part.x)), x1 = Math.max(...parts.map((part) => part.x + (part.width ?? 0)));
    merged.push({ text: parts.map((part) => part.text.trim()).join(" "), x: x0, y: first.y, width: x1 - x0, height: parts[parts.length - 1]!.y + (parts[parts.length - 1]!.height ?? 7) - first.y, parts });
  }
  return merged;
}

const noteOf = (text: string): { kind: FinishKind; colourName?: string } | null => {
  const value = plain(text);
  if (/garde[- ]?corps\b.*\bverre/.test(value)) return { kind: "glass-guardrail" };
  // Lamelles, brise-soleil, pergola et garde-corps sont des OUVRAGES, pas le parement d'un mur.
  if (/lamelle|brise|pergola|garde/.test(value)) return null;
  if (/(habillage|bardage|parement|revetement)\s+(en\s+|de\s+)?bois/.test(value)) return { kind: "wood" };
  if (/(traitement|parement|habillage|revetement|mur)\s+(en\s+|de\s+)?pierre/.test(value)) return { kind: "stone" };
  const colour = /^(?:couleur|teinte|enduit|peinture)\s+(.{3,40})$/.exec(value);
  return colour ? { kind: "colour", colourName: colour[1]!.trim() } : null;
};

/** `+4.65m`, `±0.00`, `-0.20 m` : une cote d'altitude imprimée. */
const ALTITUDE = /^[+±-]\s?\d{1,2}[.,]\d{2}\s?m?$/;

/** Échelle verticale de la page : l'altitude en fonction de l'ordonnée, ajustée sur les cotes imprimées. */
export function altitudeScale(texts: PageText[]): ((y: number) => number) | null {
  const marks = texts.filter((entry) => ALTITUDE.test(entry.text.trim())).map((entry) => ({ y: entry.y, z: Number(entry.text.replace(/[±m\s]/g, "").replace(",", ".")) })).filter((mark) => Number.isFinite(mark.z));
  const span = marks.length ? Math.max(...marks.map((mark) => mark.z)) - Math.min(...marks.map((mark) => mark.z)) : 0;
  if (marks.length < 2 || span < 1) return null;
  // Moindres carrés z = a·y + b ; refusé si les cotes ne s'alignent pas (deux dessins sur la page).
  const n = marks.length, sy = marks.reduce((sum, mark) => sum + mark.y, 0), sz = marks.reduce((sum, mark) => sum + mark.z, 0);
  const syy = marks.reduce((sum, mark) => sum + mark.y * mark.y, 0), syz = marks.reduce((sum, mark) => sum + mark.y * mark.z, 0);
  const denominator = n * syy - sy * sy;
  if (Math.abs(denominator) < 1e-6) return null;
  const a = (n * syz - sy * sz) / denominator, b = (sz - a * sy) / n;
  if (a >= 0 || marks.some((mark) => Math.abs(a * mark.y + b - mark.z) > 0.35)) return null;
  return (y) => a * y + b;
}

/** La pointe de la flèche d'une mention : la tablette sous le texte, puis le trait qui en part. */
export function leaderTip(note: PageText, segments: PageSegment[], pt = 1): Coordinate | null {
  // `pt` : la taille d'un point de page dans l'unité de l'appelant (1 en points, l'échelle en mètres).
  const width = note.width ?? 0;
  const x0 = note.x - 8 * pt, x1 = note.x + width + 8 * pt, y0 = note.y - 4 * pt, y1 = note.y + (note.height ?? 7 * pt) + 6 * pt;
  const lengthOf = (segment: PageSegment) => Math.hypot(segment.bx - segment.ax, segment.by - segment.ay);
  // La tablette : un trait horizontal qui TOUCHE le texte par un bout, et à sa mesure — une ligne
  // de cote qui traverse la page passe aussi sous le texte, mais ne s'arrête pas à lui.
  const shelf = segments.filter((segment) => Math.abs(segment.ay - segment.by) < 0.8 * pt && lengthOf(segment) > 12 * pt && lengthOf(segment) <= Math.max(width * 3 + 30 * pt, 320 * pt)
    && segment.ay >= y0 && segment.ay <= y1 && [segment.ax, segment.bx].some((x) => x >= x0 && x <= x1))
    .sort((a, b) => lengthOf(b) - lengthOf(a))[0];
  if (!shelf) return null;
  const centre = note.x + width / 2;
  const ends = [{ x: shelf.ax, y: shelf.ay }, { x: shelf.bx, y: shelf.by }].sort((a, b) => Math.abs(b.x - centre) - Math.abs(a.x - centre));
  let tip = ends[0]!;
  // Le trait oblique part du bout de la tablette ; la pointe de flèche (quelques points) est ignorée.
  const from = tip;
  const touches = (x: number, y: number) => Math.hypot(x - from.x, y - from.y) < 1.5 * pt;
  const leader = segments.filter((segment) => segment !== shelf && lengthOf(segment) > 10 * pt && Math.abs(segment.ay - segment.by) > 2 * pt
    && (touches(segment.ax, segment.ay) || touches(segment.bx, segment.by)))
    .sort((a, b) => lengthOf(b) - lengthOf(a))[0];
  if (leader) tip = touches(leader.ax, leader.ay) ? { x: leader.bx, y: leader.by } : { x: leader.ax, y: leader.ay };
  return tip;
}

/** Les mentions de matière d'UNE page de façade. */
export function readFacadeFinishNotes(page: { texts: PageText[]; segments: PageSegment[] }, source: DocumentaryReference): FacadeFinishNote[] {
  const zOf = altitudeScale(page.texts);
  const notes: FacadeFinishNote[] = [];
  for (const line of mergedLines(page.texts)) {
    // Une mention sur une ligne reste lisible même si elle a été regroupée avec sa voisine.
    const read = noteOf(line.text) ?? (line.parts.length > 1 ? noteOf(line.parts[0]!.text) : null);
    if (!read) continue;
    const tip = leaderTip(line, page.segments);
    notes.push({ ...read, label: line.text, ...(tip && zOf ? { targetZ: Math.round(zOf(tip.y) * 100) / 100 } : {}), source: { ...source, label: line.text } });
  }
  return notes;
}

const insidePolygon = (point: Coordinate, polygon: Coordinate[]): boolean => {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

export const FINISH_RULES = {
  /** Un mur nettement plus épais que la maçonnerie courante : celui que le dossier habille de pierre. */
  stoneThicknessM: 0.45,
  /** Un parement de niveau doit être écrit sur au moins deux façades pour valoir pour tout le niveau. */
  facadesForLevel: 2,
  /** Hauteur du bandeau de rive sous le plancher de la terrasse de toiture. */
  crownBandM: 1.3,
} as const;

/** APPLIQUE LES MENTIONS AUX MURS. Trois règles, aucune ne dépend de l'orientation du plan :
 *   1. la COULEUR nommée est la teinte générale : tous les murs extérieurs ;
 *   2. un parement BOIS pointé à la hauteur d'un niveau, sur au moins deux façades, habille les
 *      murs extérieurs de ce niveau ;
 *   3. la PIERRE habille les murs extérieurs nettement plus épais que les autres — c'est ainsi
 *      qu'un plan dessine un mur à parement de pierre.
 *  La face intérieure d'un mur habillé reste en enduit (voir LevelGroup.tsx). */
export function applyFacadeFinishes(plan: ProjectPlan, notes: FacadeFinishNote[]): SurfaceFinish[] {
  if (notes.length === 0) return [];
  const levelOf = new Map(plan.levels.map((level) => [level.id, level]));
  const rooms = plan.rooms.filter((room) => (room.polygon?.length ?? 0) >= 3);
  const exterior = plan.walls.filter((wall) => {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
    if (length < 0.3) return false;
    const reach = (wall.thickness ?? 0.2) / 2 + 0.3, mid = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 };
    const side = (sign: number) => { const point = { x: mid.x - (dy / length) * reach * sign, y: mid.y + (dx / length) * reach * sign }; return rooms.some((room) => room.levelId === wall.levelId && insidePolygon(point, room.polygon!)); };
    return !(side(1) && side(-1));
  });
  const finishes = new Map<string, SurfaceFinish>();
  const put = (wallId: string, type: SurfaceFinish["type"], label: string, colour: string, sources: DocumentaryReference[]) =>
    finishes.set(wallId, { id: `facade-finish:${wallId}`, type, targetSurface: { kind: "wall", id: wallId }, sourceLabel: label, sources, confidence: 0.8, presentationColour: colour });
  const sourcesOf = (kind: FinishKind) => [...new Map(notes.filter((note) => note.kind === kind).map((note) => [`${note.source.documentId}:${note.source.page}`, note.source])).values()];

  // 1. La teinte générale : le nom de couleur le plus souvent écrit, s'il est connu.
  const names = new Map<string, number>();
  for (const note of notes) if (note.kind === "colour" && note.colourName) names.set(note.colourName, (names.get(note.colourName) ?? 0) + 1);
  const general = [...names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const swatch = general ? NAMED_COLOURS.find(([pattern]) => pattern.test(general))?.[1] : undefined;
  if (general && swatch) {
    const label = notes.find((note) => note.colourName === general)!.label;
    for (const wall of exterior) put(wall.id, "documented-colour", label, swatch, sourcesOf("colour"));
  }
  // 2. Le bois, niveau par niveau.
  const woodByLevel = new Map<string, Set<string>>();
  for (const note of notes) {
    if (note.kind !== "wood" || note.targetZ === undefined) continue;
    // LE BANDEAU HAUT EST CELUI DE L'ACROTÈRE. Un habillage pointé dans la bande qui couronne le
    // bâtiment (mesuré : flèches à 7,43, 7,55 et 8,01 m pour une terrasse à 7,90 m) désigne le
    // bandeau de rive — la retombée de dalle et l'acrotère — pas les murs de l'étage qu'il coiffe.
    // Sinon, le niveau visé est le plus haut dont le plancher est sous la pointe de la flèche.
    const crown = [...plan.levels].filter((candidate) => candidate.role === "roof_terrace" || candidate.role === "roof").sort((a, b) => b.elevationZ - a.elevationZ)[0];
    const target = crown && note.targetZ >= crown.elevationZ - FINISH_RULES.crownBandM
      ? crown
      : [...plan.levels].sort((a, b) => b.elevationZ - a.elevationZ).find((candidate) => note.targetZ! >= candidate.elevationZ - 0.05);
    if (!target) continue;
    (woodByLevel.get(target.id) ?? woodByLevel.set(target.id, new Set()).get(target.id)!).add(`${note.source.documentId}:${note.source.page}`);
  }
  const woodLabel = notes.find((note) => note.kind === "wood")?.label ?? "Habillage en bois";
  for (const [levelId, pages] of woodByLevel) {
    if (pages.size < FINISH_RULES.facadesForLevel || !levelOf.has(levelId)) continue;
    for (const wall of exterior) if (wall.levelId === levelId) put(wall.id, "wood", woodLabel, WOOD_SWATCH, sourcesOf("wood"));
  }
  // 3. La pierre : les murs extérieurs épais.
  const stone = notes.find((note) => note.kind === "stone");
  if (stone) for (const wall of exterior) if ((wall.thickness ?? 0) >= FINISH_RULES.stoneThicknessM) put(wall.id, "stone", stone.label, STONE_SWATCH, sourcesOf("stone"));
  return [...finishes.values()];
}
