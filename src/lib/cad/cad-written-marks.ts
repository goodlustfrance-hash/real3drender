// CE QUE LE PLAN ÉCRIT DE SES HAUTEURS (ticket « LE RENDU DE LA VILLA EST INCORRECT »).
//
// Un plan horizontal ne montre aucune hauteur — mais un plan d'exécution les ÉCRIT : « HSP 4,20 »
// dans ses pièces, « Alg 00 / H 3,20 / L 6,00 » près de ses baies. Sans ces mots, une villa aux
// plafonds de 4,20 m et aux façades vitrées toute hauteur sortait avec des murs de 2,50 m et des
// fenêtres de 1,25 m posées à 90 cm du sol.
//
// Module PUR : il lit les libellés gardés avec le dessin source du plan et n'invente rien — une
// baie sans repère, un niveau sans « HSP », gardent leurs valeurs d'aperçu, annoncées comme telles.
import type { Coordinate, ProjectPlan } from "../../types/index.ts";
import { plainCadText } from "./cad-text.ts";

/** LA HAUTEUR SOUS PLAFOND ÉCRITE SUR LE PLAN (« HSP 2,70 », « H.S.P. 3.20 »). Un plan d'exécution
 *  l'écrit dans ses pièces ; c'est la hauteur du niveau, lue — plus une valeur d'aperçu. Quand le
 *  plan en porte plusieurs (un séjour plus haut, un garage plus bas), la plus FRÉQUENTE est celle du
 *  niveau, et à égalité la plus basse. Rend `null` quand le plan n'en écrit aucune. */
export function writtenCeilingHeight(labels: string[]): { height: number; marks: number } | null {
  const MARK = /^h\.?\s?s\.?\s?(?:f\.?\s?)?p\.?\s*[:=]?\s*(\d{1,2})\s*[.,]\s*(\d{1,2})\s*m?$/i;
  const count = new Map<number, number>();
  for (const label of labels) {
    const match = MARK.exec(label.trim());
    if (!match) continue;
    const value = Number(`${match[1]}.${match[2]}`);
    if (value >= 2 && value <= 8) count.set(value, (count.get(value) ?? 0) + 1);
  }
  const best = [...count].sort((first, second) => second[1] - first[1] || first[0] - second[0])[0];
  return best ? { height: best[0], marks: best[1] } : null;
}

/** Applique la hauteur sous plafond écrite : le niveau la porte comme CONNUE, et ses murs de pleine
 *  hauteur la prennent (un muret garde la sienne). */
export function withWrittenCeilingHeight(plan: ProjectPlan, warnings: string[]): ProjectPlan {
  const labels = (plan.sourceDrawings ?? []).flatMap((drawing) => drawing.labels ?? []).map((label) => plainCadText(label.text));
  const written = writtenCeilingHeight(labels);
  if (!written) return plan;
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  const height = written.height / metre;
  warnings.push(`Hauteur sous plafond lue sur le plan : ${written.height.toFixed(2).replace(".", ",")} m (« HSP » écrit ${written.marks} fois).`);
  return {
    ...plan,
    levels: plan.levels.map((level) => ({ ...level, height, heightStatus: "known" as const })),
    walls: plan.walls.map((wall) => (wall.heightStatus === "known" || wall.height * metre < 1.5 ? wall : { ...wall, height, heightStatus: "derived-from-level" as const })),
  };
}

export interface WrittenJoineryMark { position: Coordinate; sill: number; height: number; width: number | null }

/** LES REPÈRES DE MENUISERIE ÉCRITS SUR LE PLAN. Un plan d'exécution pose près de chaque baie trois
 *  lignes : « Alg 00 » (allège), « H 3,20 » (hauteur), « L 6,00 » (largeur). C'est la SEULE source
 *  de la hauteur d'une baie sur un plan horizontal — sans elle, une façade vitrée toute hauteur
 *  sortait en fenêtres de 1,20 m posées à 90 cm du sol. Un nombre entier est en centimètres
 *  (« Alg 110 »), un nombre décimal en mètres (« H 2,20 »). Rend un repère par allège qui a sa
 *  hauteur écrite à côté d'elle (mètres, repère des libellés). */
export function writtenJoineryMarks(labels: Array<{ text: string; position: Coordinate }>): WrittenJoineryMark[] {
  const value = (raw: string) => (/[.,]/.test(raw) ? Number(raw.replace(",", ".")) : Number(raw) / 100);
  const read = (pattern: RegExp) => labels.flatMap((label) => { const match = pattern.exec(label.text.trim()); return match ? [{ position: label.position, value: value(match[1]) }] : []; }).filter((entry) => Number.isFinite(entry.value));
  const sills = read(/^(?:alg|all|all[èe]ge)\.?\s*[:=]?\s*(\d{1,3}(?:[.,]\d{1,2})?)$/i);
  const heights = read(/^h\.?\s*[:=]?\s*(\d{1,3}(?:[.,]\d{1,2})?)$/i);
  const widths = read(/^l\.?\s*[:=]?\s*(\d{1,4}(?:[.,]\d{1,2})?)$/i);
  const takeNearest = <T extends { position: Coordinate }>(pool: T[], from: Coordinate, reach: number): T | null => {
    let best: T | null = null, bestDistance = reach;
    for (const entry of pool) { const distance = Math.hypot(entry.position.x - from.x, entry.position.y - from.y); if (distance <= bestDistance) { best = entry; bestDistance = distance; } }
    if (best) pool.splice(pool.indexOf(best), 1);
    return best;
  };
  const marks: WrittenJoineryMark[] = [];
  for (const sill of sills) {
    const height = takeNearest(heights, sill.position, 1);
    if (!height || height.value < 0.3 || height.value > 8 || sill.value < 0 || sill.value > 3) continue;
    const width = takeNearest(widths, sill.position, 1.4);
    marks.push({ position: sill.position, sill: sill.value, height: height.value, width: width && width.value > 0.2 ? width.value : null });
  }
  return marks;
}

/** Portée (m) à laquelle un repère de menuiserie désigne une baie, et tolérance sur sa largeur. */
const JOINERY_MARK_REACH_M = 2.5;

/** Applique les repères écrits aux baies du niveau : chaque repère va à la baie la plus proche dont
 *  la largeur correspond ; l'allège et la hauteur deviennent des valeurs LUES. Une baie sans
 *  repère garde ses valeurs d'aperçu. */
export function withWrittenJoinery(plan: ProjectPlan, warnings: string[] = []): ProjectPlan {
  const labels = (plan.sourceDrawings ?? []).flatMap((drawing) => drawing.labels ?? []).map((label) => ({ text: plainCadText(label.text), position: label.position }));
  const marks = writtenJoineryMarks(labels);
  if (marks.length === 0) return plan;
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  const wallById = new Map(plan.walls.map((wall) => [wall.id, wall] as const));
  const bays = [...plan.windows, ...plan.openings, ...plan.doors].filter((opening) => opening.hostWallId && wallById.has(opening.hostWallId) && (opening.width ?? 0) > 0);
  const candidates: Array<{ mark: WrittenJoineryMark; openingId: string; cost: number }> = [];
  for (const mark of marks) for (const opening of bays) {
    const host = wallById.get(opening.hostWallId as string)!;
    const length = Math.hypot(host.end.x - host.start.x, host.end.y - host.start.y);
    if (length === 0) continue;
    const ux = (host.end.x - host.start.x) / length, uy = (host.end.y - host.start.y) / length, half = (opening.width as number) / 2;
    const along = Math.max(-half, Math.min(half, (mark.position.x / metre - opening.position.x) * ux + (mark.position.y / metre - opening.position.y) * uy));
    const distance = Math.hypot(mark.position.x / metre - (opening.position.x + ux * along), mark.position.y / metre - (opening.position.y + uy * along)) * metre;
    if (distance > JOINERY_MARK_REACH_M) continue;
    const widthGap = mark.width === null ? 0 : Math.abs((opening.width as number) * metre - mark.width);
    if (mark.width !== null && widthGap > Math.max(0.3, mark.width * 0.15)) continue;
    candidates.push({ mark, openingId: opening.id, cost: distance + widthGap * 3 });
  }
  const assigned = new Map<string, WrittenJoineryMark>();
  const used = new Set<WrittenJoineryMark>();
  for (const candidate of candidates.sort((first, second) => first.cost - second.cost)) {
    if (used.has(candidate.mark) || assigned.has(candidate.openingId)) continue;
    used.add(candidate.mark); assigned.set(candidate.openingId, candidate.mark);
  }
  if (assigned.size === 0) return plan;
  const apply = <T extends ProjectPlan["openings"][number]>(opening: T): T => {
    const mark = assigned.get(opening.id);
    if (!mark) return opening;
    return { ...opening, elevationZ: mark.sill / metre, height: mark.height / metre, heightStatus: "known" as const, reconstructionNote: `${(opening.reconstructionNote ?? "").replace(/ ; hauteur et allège absentes du plan horizontal$/, "")} ; allège ${mark.sill.toFixed(2)} m et hauteur ${mark.height.toFixed(2)} m écrites sur le plan`.replace(/^ ; /, "") };
  };
  // Une baie au type encore inconnu qui porte un repère de menuiserie EST une menuiserie.
  const promoted = plan.openings.filter((opening) => assigned.has(opening.id)).map((opening) => ({ ...apply(opening), type: "window" as const }));
  warnings.push(`${assigned.size} baie(s) cotée(s) par les repères écrits sur le plan (allège, hauteur) sur ${marks.length} repère(s) lu(s).`);
  return { ...plan, windows: [...plan.windows.map(apply), ...promoted], doors: plan.doors.map(apply), openings: plan.openings.filter((opening) => !assigned.has(opening.id)) };
}

/** Retombée laissée au-dessus d'un vitrage toute hauteur (traverse haute, linteau), en mètres. */
const GLAZING_HEAD_M = 0.2;

/** UN MUR VITRÉ EST VITRÉ SUR TOUTE SA HAUTEUR. Une menuiserie dessinée là où aucune maçonnerie ne
 *  passe EST la paroi : lui donner l'allège et la hauteur d'une fenêtre ordinaire remontait un mur
 *  plein de 90 cm sous une bande vitrée. Sans cote écrite, son vitrage va du sol à la traverse
 *  haute — valeur d'aperçu, annoncée comme telle. */
export function withFullHeightGlazing(plan: ProjectPlan): ProjectPlan {
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  const glazed = new Map(plan.walls.filter((wall) => /^mur vitré/.test(wall.reconstructionNote ?? "")).map((wall) => [wall.id, wall] as const));
  if (glazed.size === 0) return plan;
  return {
    ...plan,
    windows: plan.windows.map((opening) => {
      const host = opening.hostWallId ? glazed.get(opening.hostWallId) : undefined;
      if (!host || opening.heightStatus === "known" || opening.height !== undefined) return opening;
      const height = host.height - GLAZING_HEAD_M / metre;
      if (!(height * metre >= 1)) return opening;
      return { ...opening, elevationZ: 0, height, heightStatus: "preview-default" as const, reconstructionNote: `${(opening.reconstructionNote ?? "").replace(/ ; hauteur et allège absentes du plan horizontal$/, "")} ; vitrage toute hauteur d'un mur vitré (aperçu)`.replace(/^ ; /, "") };
    }),
  };
}

/** Tout ce que le plan écrit de ses hauteurs, dans l'ordre : le niveau, ses baies cotées, puis le
 *  vitrage des murs vitrés à la hauteur ainsi connue. */
export function withWrittenMarks(plan: ProjectPlan, warnings: string[] = []): ProjectPlan {
  return withFullHeightGlazing(withWrittenJoinery(withWrittenCeilingHeight(plan, warnings), warnings));
}
