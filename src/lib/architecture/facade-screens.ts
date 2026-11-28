// LAMELLES ET BRISE-SOLEIL : DE LA FAÇADE AU PLAN (ticket « AJOUTE LES LAMELLES BOIS ET LE BRISE-SOLEIL »).
//
// Un claustra de lamelles n'existe que sur la façade : un rectangle strié de traits verticaux, nommé
// d'une flèche. Le plan ne le montre pas. Pour le poser dans la maquette il faut répondre à la
// question qu'une façade ne pose jamais : quel côté du plan montre-t-elle, et où ?
//
// LE RECALAGE EST MESURÉ, PAS SUPPOSÉ. Deux mesures, prises sur la façade et sur le plan :
//   - la LARGEUR du bâtiment : les arêtes qui montent du sol encadrent la façade ; leur écart doit
//     être celui de l'emprise du rez-de-chaussée ;
//   - le SENS DE LECTURE : sur la façade, les arêtes qui montent jusqu'en haut dessinent le volume
//     de l'étage ; sur le plan, ce volume est fait des vides et des pièces qui portent une porte ou
//     une fenêtre. Dans le bon sens il tient sous la silhouette ; vu de l'autre côté, il en dépasse.
// Un bâtiment sans étage, à l'étage centré, ou dont la largeur ne se retrouve pas, ne se recale pas — et
// rien n'est posé : un claustra placé au hasard sur une façade est pire que pas de claustra.
//
// Le sens trouvé dit de quel côté on regarde, donc sur quel mur extérieur se pose le claustra.
import type { Coordinate, ProjectPlan, Wall } from "../../types/index.ts";
import type { DocumentaryReference, FacadeElement, SurfaceFinish } from "./documented-presentation.ts";
import { altitudeScale, leaderTip, mergedLines } from "./facade-finish-reader.ts";
import { isTerraceName, isVoidName } from "../plan-import/terrace-works.ts";

interface PageText { text: string; x: number; y: number; width?: number; height?: number }
interface PageStroke { ax: number; ay: number; bx: number; by: number; colour?: string }

export interface FacadeScreen { label: string; u0: number; u1: number; z0: number; z1: number }
export interface FacadeScreenReading {
  screens: FacadeScreen[];
  /** Positions, en mètres le long de la façade, des arêtes qui montent du sol. */
  edges: number[];
  /** Les mêmes, pour les arêtes qui montent jusqu'au volume le plus haut. */
  highEdges: number[];
  source: DocumentaryReference;
}

export const SCREENS = {
  /** Une strie de claustra : au moins tant de traits verticaux égaux, à pas serré. */
  hatchMin: 10, hatchPitchM: 0.4, hatchMinHeightM: 1,
  isolatedM: 4,
  /** Écart toléré entre la largeur lue sur la façade et l'emprise du plan ; dissymétrie minimale
   *  du volume haut pour décider du sens de lecture. */
  widthToleranceM: 1.5,
  /** Débord de toiture toléré ; dépassement admis dans le bon sens, et écart minimal avec l'autre sens. */
  overhangM: 1.5, fitM: 0.6, asymmetryM: 1, roomReachM: 0.6, hostOverlapM: 0.5,
  slatWidthM: 0.06, slatPitchM: 0.16, slatDepthM: 0.08, standoffM: 0.06, maxSlats: 160,
} as const;

const plain = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const SCREEN_NOTE = /^(lamelles?|claustra|brise[- ]?soleil|bardage ajoure)\b/;

/** Ce qu'une page de façade dit de ses claustras, et ses arêtes verticales pour le recalage. */
export function readFacadeScreens(page: { texts: PageText[]; segments: PageStroke[] }, source: DocumentaryReference): FacadeScreenReading {
  const zOf = altitudeScale(page.texts);
  if (!zOf) return { screens: [], edges: [], highEdges: [], source };
  const metresPerPoint = Math.abs(zOf(0) - zOf(1));
  const vertical = page.segments.filter((stroke) => Math.abs(stroke.ax - stroke.bx) < 0.5 && Math.abs(stroke.by - stroke.ay) * metresPerPoint >= SCREENS.hatchMinHeightM
    && (!stroke.colour || /^#(0{6}|[0-3][0-9a-f]){1,3}$/i.test(stroke.colour) || stroke.colour === "#000000"))
    .map((stroke) => ({ x: stroke.ax, top: Math.min(stroke.ay, stroke.by), bottom: Math.max(stroke.ay, stroke.by) }));
  // Les stries : des traits verticaux de même hauteur, à pas serré et régulier.
  const groups = new Map<string, typeof vertical>();
  for (const stroke of vertical) { const key = `${Math.round(stroke.top / 3)}:${Math.round(stroke.bottom / 3)}`; (groups.get(key) ?? groups.set(key, []).get(key)!).push(stroke); }
  const hatches = [...groups.values()].map((group) => {
    const xs = [...new Set(group.map((stroke) => Math.round(stroke.x * 10) / 10))].sort((a, b) => a - b);
    const pitches = xs.slice(1).map((x, index) => (x - xs[index]!) * metresPerPoint);
    return { xs, pitches, top: group[0]!.top, bottom: group[0]!.bottom };
  }).filter((hatch) => hatch.xs.length >= SCREENS.hatchMin && Math.max(...hatch.pitches) <= SCREENS.hatchPitchM);
  const hatchStrokes = new Set(hatches.flatMap((hatch) => hatch.xs));
  const screens: FacadeScreen[] = [];
  for (const line of mergedLines(page.texts)) {
    if (!SCREEN_NOTE.test(plain(line.text))) continue;
    const tip = leaderTip(line, page.segments);
    if (!tip) continue;
    const reach = 1 / metresPerPoint;
    const hatch = hatches.filter((candidate) => tip.x >= candidate.xs[0]! - reach && tip.x <= candidate.xs[candidate.xs.length - 1]! + reach && tip.y >= candidate.top - reach && tip.y <= candidate.bottom + reach)
      .sort((a, b) => b.xs.length - a.xs.length)[0];
    if (!hatch) continue;
    const screen = { label: line.text, u0: hatch.xs[0]! * metresPerPoint, u1: hatch.xs[hatch.xs.length - 1]! * metresPerPoint, z0: Math.round(zOf(hatch.bottom) * 100) / 100, z1: Math.round(zOf(hatch.top) * 100) / 100 };
    if (!screens.some((other) => Math.abs(other.u0 - screen.u0) < 0.2 && Math.abs(other.z0 - screen.z0) < 0.2)) screens.push(screen);
  }
  // Les arêtes du bâtiment : les grands traits verticaux qui ne sont pas des stries. Celles qui
  // partent du sol encadrent la façade ; celles dont le haut atteint le dernier mètre et demi du
  // dessin situent le volume le plus haut.
  // Le cadre de la planche et le cartouche montent bien plus haut que le bâtiment, ou descendent
  // sous son sol : seuls comptent les traits tenus entre le sol et la plus haute cote écrite.
  const marks = page.texts.map((entry) => /^[+±-]\s?\d{1,2}[.,]\d{2}\s?m?$/.test(entry.text.trim()) ? Number(entry.text.replace(/[±m\s]/g, "").replace(",", ".")) : NaN).filter(Number.isFinite);
  const ceiling = Math.max(...marks) + 0.6;
  const solid = vertical.filter((stroke) => !hatchStrokes.has(Math.round(stroke.x * 10) / 10)).map((stroke) => ({ u: Math.round(stroke.x * metresPerPoint * 20) / 20, top: zOf(stroke.top), bottom: zOf(stroke.bottom) }))
    .filter((stroke) => stroke.top <= ceiling && stroke.bottom >= -0.6);
  const summit = Math.max(0, ...solid.map((stroke) => stroke.top));
  const edges = [...new Set(solid.filter((stroke) => stroke.bottom < 1 && stroke.top > 2.5).map((stroke) => stroke.u))].sort((a, b) => a - b);
  let highEdges = [...new Set(solid.filter((stroke) => stroke.top > summit - 1.5).map((stroke) => stroke.u))].sort((a, b) => a - b);
  // Une ligne de cote isolée, à l'écart d'un volume déjà bien dessiné, n'en fait pas partie.
  while (highEdges.length > 3 && highEdges[1]! - highEdges[0]! > SCREENS.isolatedM) highEdges = highEdges.slice(1);
  while (highEdges.length > 3 && highEdges[highEdges.length - 1]! - highEdges[highEdges.length - 2]! > SCREENS.isolatedM) highEdges = highEdges.slice(0, -1);
  return { screens, edges, highEdges, source };
}

export interface FacadeRegistration { origin: number; mirrored: boolean }

/** Recale une façade sur le plan. `ground` : l'emprise du rez-de-chaussée le long de la façade ;
 *  `upper` : celle du volume clos de l'étage le plus haut. Rend la position, sur le plan, d'une
 *  abscisse `u` de la façade — ou rien, si la mesure ne tranche pas. */
export function registerFacade(reading: Pick<FacadeScreenReading, "edges" | "highEdges">, ground: [number, number], upper: [number, number] | null): FacadeRegistration | null {
  if (!upper || reading.highEdges.length < 2 || reading.edges.length < 2) return null;
  const width = ground[1] - ground[0];
  const h0 = reading.highEdges[0]!, h1 = reading.highEdges[reading.highEdges.length - 1]!;
  // Les arêtes du sol qui encadrent la façade : leur écart doit être l'emprise du plan.
  const pair = reading.edges.flatMap((g0) => reading.edges.filter((g1) => g0 <= h0 + 0.05 && g1 >= h1 - 0.05 && Math.abs(g1 - g0 - width) <= SCREENS.widthToleranceM).map((g1) => [g0, g1] as const))
    .sort((a, b) => Math.abs(a[1] - a[0] - width) - Math.abs(b[1] - b[0] - width))[0];
  if (!pair) return null;
  const [g0] = pair;
  // LE VOLUME CLOS DE L'ÉTAGE EST SOUS LA SILHOUETTE HAUTE DE LA FAÇADE. Dans le bon sens de
  // lecture il y tient, au débord de toiture près ; dans l'autre, il en dépasse.
  const overflow = (mirrored: boolean) => {
    const origin = mirrored ? ground[1] + g0 : ground[0] - g0;
    const a = mirrored ? origin - h1 : origin + h0, b = mirrored ? origin - h0 : origin + h1;
    return { origin, mirrored, excess: Math.max(0, a - SCREENS.overhangM - upper[0]) + Math.max(0, upper[1] - b - SCREENS.overhangM) };
  };
  const direct = overflow(false), mirror = overflow(true);
  const [winner, loser] = direct.excess <= mirror.excess ? [direct, mirror] : [mirror, direct];
  if (winner.excess > SCREENS.fitM || loser.excess - winner.excess < SCREENS.asymmetryM) return null;
  // plan = origin + u (vue directe) ou origin − u (vue en miroir).
  return { origin: winner.origin, mirrored: winner.mirrored };
}

/** POSE les claustras d'une façade sur le mur extérieur qu'elle montre. `axis` : la façade court le
 *  long de X (façades avant et arrière) ou de Y (façades latérales). */
export function placeFacadeScreens(plan: ProjectPlan, reading: FacadeScreenReading): { elements: FacadeElement[]; finishes: SurfaceFinish[] } {
  // Une façade court le long de X ou de Y : c'est sa largeur qui le dit (le recalage refuse l'axe
  // dont l'emprise ne se retrouve pas). Les deux axes à la fois : un bâtiment carré, rien n'est posé.
  const tries = (["x", "y"] as const).map((axis) => placeAlong(plan, reading, axis)).filter((result) => result.elements.length > 0);
  return tries.length === 1 ? tries[0]! : { elements: [], finishes: [] };
}

function placeAlong(plan: ProjectPlan, reading: FacadeScreenReading, axis: "x" | "y"): { elements: FacadeElement[]; finishes: SurfaceFinish[] } {
  const none = { elements: [], finishes: [] };
  if (reading.screens.length === 0) return none;
  const along = (point: Coordinate) => (axis === "x" ? point.x : point.y), across = (point: Coordinate) => (axis === "x" ? point.y : point.x);
  // L'emprise du rez-de-chaussée, et les menuiseries de l'étage le plus haut.
  const floors = plan.levels.filter((level) => level.role !== "roof" && level.role !== "roof_terrace").sort((a, b) => a.elevationZ - b.elevationZ);
  if (floors.length < 2) return none;
  const groundWalls = plan.walls.filter((wall) => wall.levelId === floors[0]!.id).flatMap((wall) => [along(wall.start), along(wall.end)]);
  if (groundWalls.length === 0) return none;
  // Le volume clos de l'étage : ses vides (une double hauteur est dans le bâtiment) et les pièces
  // qui portent une porte ou une fenêtre. Une terrasse, même non nommée, n'en porte pas.
  const top = floors[floors.length - 1]!.id;
  const openings = [...plan.doors, ...plan.windows].filter((opening) => opening.levelId === top).map((opening) => opening.position);
  const nearPolygon = (point: Coordinate, polygon: Coordinate[]) => polygon.some((corner, index) => {
    const next = polygon[(index + 1) % polygon.length]!, dx = next.x - corner.x, dy = next.y - corner.y, length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - corner.x) * dx + (point.y - corner.y) * dy) / length));
    return Math.hypot(point.x - (corner.x + t * dx), point.y - (corner.y + t * dy)) <= SCREENS.roomReachM;
  });
  const closed = plan.rooms.filter((room) => room.levelId === top && (room.polygon?.length ?? 0) >= 3 && !isTerraceName(room.name)
    && (isVoidName(room.name) || openings.some((point) => nearPolygon(point, room.polygon!)))).flatMap((room) => room.polygon!.map(along));
  const registration = registerFacade(reading, [Math.min(...groundWalls), Math.max(...groundWalls)], closed.length ? [Math.min(...closed), Math.max(...closed)] : null);
  if (!registration) return none;
  // De quel côté regarde-t-on ? Vue directe le long de X : on est du côté des grands Y (repère du
  // plan, Y vers le bas) ; le long de Y : du côté des petits X. En miroir : le côté opposé.
  const viewerHigh = axis === "x" ? !registration.mirrored : registration.mirrored;
  const toPlan = (u: number) => (registration.mirrored ? registration.origin - u : registration.origin + u);
  const elements: FacadeElement[] = [], finishes: SurfaceFinish[] = [];
  reading.screens.forEach((screen, index) => {
    const a = Math.min(toPlan(screen.u0), toPlan(screen.u1)), b = Math.max(toPlan(screen.u0), toPlan(screen.u1));
    // Le mur qui porte le claustra : parallèle à la façade, sous le claustra, à un niveau qu'il
    // traverse — et le plus proche de l'observateur.
    const levels = plan.levels.filter((level) => level.elevationZ < screen.z1 - 0.3 && level.elevationZ + level.height > screen.z0 + 0.3).map((level) => level.id);
    const host = plan.walls.filter((wall: Wall) => {
      if (!levels.includes(wall.levelId ?? "") || Math.abs(across(wall.start) - across(wall.end)) > 0.2) return false;
      const lo = Math.min(along(wall.start), along(wall.end)), hi = Math.max(along(wall.start), along(wall.end));
      // Une façade lue sur plan est faite de tronçons : il suffit que le mur passe sous le claustra.
      return Math.min(hi, b) - Math.max(lo, a) >= SCREENS.hostOverlapM;
    }).sort((first, second) => (viewerHigh ? across(second.start) - across(first.start) : across(first.start) - across(second.start)))[0];
    if (!host) return;
    const face = across(host.start) + (viewerHigh ? 1 : -1) * ((host.thickness ?? 0.2) / 2 + SCREENS.standoffM + SCREENS.slatDepthM / 2);
    const count = Math.min(SCREENS.maxSlats, Math.max(2, Math.round((b - a) / SCREENS.slatPitchM) + 1));
    for (let slat = 0; slat < count; slat++) {
      const centre = a + ((b - a) * slat) / (count - 1);
      const point = (value: number): Coordinate => (axis === "x" ? { x: Math.round(value * 1000) / 1000, y: Math.round(face * 1000) / 1000 } : { x: Math.round(face * 1000) / 1000, y: Math.round(value * 1000) / 1000 });
      const id = `screens:${reading.source.documentId}:${index}:${slat}`;
      elements.push({ id, kind: "screen", start: point(centre - SCREENS.slatWidthM / 2), end: point(centre + SCREENS.slatWidthM / 2), bottomZ: screen.z0, topZ: screen.z1, thickness: SCREENS.slatDepthM, thicknessStatus: "presentation", sources: [{ ...reading.source, label: screen.label }] });
      finishes.push({ id: `finish:${id}`, type: "wood", targetSurface: { kind: "facade-element", id }, sourceLabel: screen.label, sources: [{ ...reading.source, label: screen.label }], confidence: 0.8, presentationColour: "#8b5e3c" });
    }
  });
  return { elements, finishes };
}
