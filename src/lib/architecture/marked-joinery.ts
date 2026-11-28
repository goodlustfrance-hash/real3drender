// UNE MENUISERIE REPÉRÉE SUR LE PLAN ET DÉCRITE AU REPÉRAGE EXISTE, MÊME SI SON TROU N'A PAS ÉTÉ MESURÉ.
//
// MESURÉ sur l'étage d'une villa : le plan écrit « P-1 », « P-2 », « P-3 », « B-1 », « B-2 », « F-1 »
// à l'endroit de chaque menuiserie, et le repérage donne leur largeur, leur hauteur et leur allège.
// Mais la lecture des murs n'avait isolé aucun de ces trous (le mobilier du vide sur séjour brouille
// l'appariement des traits) : aucune fiche n'était rattachée, et l'étage sortait sans une porte ni
// une fenêtre — des façades aveugles pour un niveau que le dossier décrit entièrement.
//
// Le rapprochement habituel part du TROU mesuré et lui cherche une fiche. Quand le trou manque, il
// reste deux écrits de l'architecte qui se répondent : le repère, posé au droit de la menuiserie,
// et sa fiche. La menuiserie est alors posée dans le mur le plus proche du repère, à sa largeur
// de fiche, centrée au droit du repère.
//
// CE QUI EST SÛR : qu'elle existe, son mur, sa largeur, sa hauteur, son allège, son type.
// CE QUI NE L'EST PAS : sa position exacte le long du mur — au droit du repère, à quelques
// décimètres près. Elle le dit (avertissement), et se déplace dans le Studio.
//
// GARDE-FOUS : un seul repère de ce nom sur la planche (deux, et l'on ne sait pas lequel) ; un mur
// à moins d'un mètre vingt du repère, assez long pour la porter ; aucune menuiserie déjà là.
import type { Coordinate, Door, ProjectPlan, Wall, Window } from "../../types/index.ts";
import type { JoineryItem } from "./menuiserie-schedule.ts";
import type { PlanMark } from "./joinery-matching.ts";

export const MARKED = {
  /** Distance maximale entre le repère écrit et l'axe de son mur. */
  reachM: 1.2,
  /** Jeu laissé entre la menuiserie et le bout du mur. */
  endClearanceM: 0.05,
  confidence: 0.7,
} as const;

export const MARKED_WARNING = "Posée au droit de son repère : la position exacte le long du mur est à confirmer.";

export function placeMarkedJoinery(plan: ProjectPlan, input: { levelId: string; marks: PlanMark[]; items: JoineryItem[]; documentId: string; page: number }): { plan: ProjectPlan; placed: string[] } {
  const carried = new Set([...plan.doors, ...plan.windows].filter((opening) => opening.levelId === input.levelId).map((opening) => opening.joinery?.reference).filter(Boolean));
  const doors: Door[] = [], windows: Window[] = [], placed: string[] = [];
  const taken = (wallId: string) => [...plan.doors, ...plan.windows, ...doors, ...windows].filter((opening) => opening.hostWallId === wallId);
  for (const item of input.items) {
    if (carried.has(item.reference) || placed.includes(item.reference) || !(item.width > 0.3)) continue;
    const marks = input.marks.filter((mark) => mark.reference === item.reference);
    if (marks.length !== 1) continue;
    const mark = marks[0]!.position;
    let best: { wall: Wall; along: number; length: number; distance: number; unit: Coordinate } | null = null;
    for (const wall of plan.walls) {
      if (wall.levelId !== input.levelId) continue;
      const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
      if (length < item.width + 2 * MARKED.endClearanceM) continue;
      const unit = { x: dx / length, y: dy / length };
      const along = (mark.x - wall.start.x) * unit.x + (mark.y - wall.start.y) * unit.y;
      if (along < 0 || along > length) continue;
      const distance = Math.abs((mark.x - wall.start.x) * unit.y - (mark.y - wall.start.y) * unit.x);
      if (distance <= MARKED.reachM && (!best || distance < best.distance)) best = { wall, along, length, distance, unit };
    }
    if (!best) continue;
    const half = item.width / 2;
    const centre = Math.min(best.length - half - MARKED.endClearanceM, Math.max(half + MARKED.endClearanceM, best.along));
    const overlaps = taken(best.wall.id).some((opening) => {
      const other = ((opening.position.x - best!.wall.start.x) * best!.unit.x + (opening.position.y - best!.wall.start.y) * best!.unit.y);
      return Math.abs(other - centre) < half + (opening.width ?? 0.9) / 2;
    });
    if (overlaps) continue;
    const position = { x: Math.round((best.wall.start.x + best.unit.x * centre) * 1000) / 1000, y: Math.round((best.wall.start.y + best.unit.y * centre) * 1000) / 1000 };
    const opening = {
      id: `${input.levelId}-repere-${item.reference}`,
      hostWallId: best.wall.id,
      levelId: input.levelId,
      position,
      positionStatus: "derived-from-host-wall" as const,
      positionOnWall: centre / best.length,
      width: item.width,
      height: item.height,
      heightStatus: "known" as const,
      elevationZ: item.sill ?? 0,
      confidence: MARKED.confidence,
      provenance: { source: "imported" as const, provider: "menuiserie-schedule" },
      joinery: {
        reference: item.reference, kind: item.kind,
        ...(item.material ? { material: item.material } : {}), ...(item.operation ? { operation: item.operation } : {}), ...(item.leaves ? { leaves: item.leaves } : {}), ...(item.lintel ? { lintel: item.lintel } : {}),
        method: "reference-mark" as const, confidence: MARKED.confidence, documentId: input.documentId, page: input.page, warnings: [MARKED_WARNING],
      },
    };
    if (item.kind === "porte") doors.push({ ...opening, type: "door" } as unknown as Door);
    else windows.push({ ...opening, type: "window" } as unknown as Window);
    placed.push(item.reference);
  }
  return placed.length === 0 ? { plan, placed } : { plan: { ...plan, doors: [...plan.doors, ...doors], windows: [...plan.windows, ...windows] }, placed };
}
