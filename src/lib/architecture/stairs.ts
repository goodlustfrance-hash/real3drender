// L'ESCALIER, DU DESSIN AU BÂTIMENT (ticket « ESCALIERS ARCHITECTURAUX RÉELS — VILLA MIMOUN »).
//
// La lecture d'une page (voir plan-import/pdf-vector-stairs.ts) donne un ouvrage COMPLET EN PLAN et
// MUET EN HAUTEUR : emprise, emmarchement, giron, marches numérotées — mais aucune altitude, parce
// qu'un plan est une coupe horizontale et n'en porte pas. Ce module fait les deux choses qui
// manquent, et il ne peut les faire qu'ici, après l'assemblage des niveaux :
//
//  1. RÉUNIR. Le même escalier est dessiné sur PLUSIEURS plans. Sur la Villa Mimoun il apparaît sur
//     le plan du RDC (au-dessus du plan de coupe, donc en pointillés) et sur celui de l'étage (en
//     trait plein). Ce sont deux vues du MÊME ouvrage, pas deux escaliers : les garder tous les deux
//     mettrait un second escalier à l'étage, montant vers une terrasse où le plan de toiture n'en
//     dessine aucun. On garde la lecture du niveau le PLUS BAS — c'est de là qu'on monte.
//
//  2. MONTER. La hauteur franchie est la différence d'altitude entre le plancher de départ et celui
//     d'arrivée, telle que l'assemblage l'a établie à partir des coupes (+0,20 m et +4,65 m sur les
//     coupes A-A et B-B de la Villa Mimoun, soit 4,45 m). La hauteur d'UNE marche s'en déduit :
//     4,45 / 26 contremarches = 0,171 m. Elle est marquée `derived` et jamais autrement — aucun plan
//     du dossier ne l'imprime, et les deux coupes ne traversent pas la cage.
//
//     Pourquoi 26 et non 25 : les marches numérotées sont 25, mais les nez de marche DESSINÉS sont
//     26 — trois dans la volée du bas, une diagonale de balancement, vingt-deux dans la volée
//     haute. Chaque nez est une contremarche, et la vingt-sixième dépose sur le plancher de l'étage,
//     qui n'est pas une marche. Ce n'est donc pas un choix : c'est un comptage. Contrôle de
//     Blondel : 2 × 0,171 + 0,300 = 0,642 m, dans les clous (0,60–0,65).
import type { Level, Stair } from "../../types";

/** Deux lectures superposées à 60 cm près sont le même ouvrage, sans autre question. */
export const STAIR_MERGE_DISTANCE_M = 0.6;
/** Emmarchement identique à 10 cm près, giron à 3 cm près, vecteur de montée à 20 cm près : la
 *  signature d'un même bloc de dessin, recopié d'une planche à l'autre. */
export const STAIR_MERGE_WIDTH_M = 0.1;
export const STAIR_MERGE_TREAD_M = 0.03;
export const STAIR_MERGE_ASCENT_M = 0.2;

const distance = (first: Stair, second: Stair) => Math.hypot(first.position.x - second.position.x, first.position.y - second.position.y);
const close = (first: number | undefined, second: number | undefined, tolerance: number) =>
  first !== undefined && second !== undefined && Math.abs(first - second) <= tolerance;

/**
 * Le même ouvrage, lu sur deux plans ?
 *
 * LA POSITION NE SUFFIT PAS, ET ELLE N'EST MÊME PAS FIABLE ICI. Deux planches d'un dossier n'ont
 * pas la même origine ; l'assemblage recale chaque niveau sur le CENTRE de l'emprise de ses murs,
 * ce qui est juste pour empiler un bâtiment mais approximatif au mètre près dès que deux étages
 * n'ont pas la même emprise. Mesuré sur la Villa Mimoun : après recalage, les deux lectures du même
 * escalier restent à 3,3 m l'une de l'autre. Les juger sur leur position les aurait déclarées
 * différentes — et le bâtiment se serait retrouvé avec un second escalier à l'étage, montant vers
 * une terrasse dont le plan de toiture ne dessine aucun accès.
 *
 * On les juge donc sur ce qui ne dépend pas de l'origine de la planche : le nombre de marches,
 * l'emmarchement, le giron, et le VECTEUR de montée — la même géométrie, dessinée deux fois.
 */
export function sameStair(first: Stair, second: Stair): boolean {
  if (first.location && second.location && first.location !== second.location) return false;
  if (distance(first, second) <= STAIR_MERGE_DISTANCE_M && (first.width === undefined || second.width === undefined || close(first.width, second.width, STAIR_MERGE_WIDTH_M))) return true;
  if (first.stepCount === undefined || first.stepCount !== second.stepCount) return false;
  if (!close(first.width, second.width, STAIR_MERGE_WIDTH_M) || !close(first.tread, second.tread, STAIR_MERGE_TREAD_M)) return false;
  const own = first.ascent;
  const other = second.ascent;
  if (!own || !other) return false;
  return Math.hypot((own.to.x - own.from.x) - (other.to.x - other.from.x), (own.to.y - own.from.y) - (other.to.y - other.from.y)) <= STAIR_MERGE_ASCENT_M;
}

export interface StairResolution {
  stairs: Stair[];
  /** Ce qui a été réuni, pour le dire plutôt que de le faire en silence. */
  merged: Array<{ kept: string; dropped: string; levelId: string }>;
}

/**
 * Réunit les lectures d'un même escalier, le rattache à son niveau d'arrivée et lui donne sa
 * hauteur. `levels` doit être l'empilement RÉEL du bâtiment assemblé, trié du bas vers le haut.
 */
export function resolveStairs(stairs: Stair[], levels: Level[]): StairResolution {
  if (stairs.length === 0) return { stairs, merged: [] };
  const ordered = [...levels].sort((first, second) => first.index - second.index);
  const rankOf = (levelId: string | undefined) => ordered.findIndex((level) => level.id === levelId);

  const kept: Stair[] = [];
  const merged: StairResolution["merged"] = [];
  for (const stair of [...stairs].sort((first, second) => rankOf(first.levelId) - rankOf(second.levelId))) {
    const twin = kept.find((candidate) => sameStair(candidate, stair));
    if (twin) { merged.push({ kept: twin.id, dropped: stair.id, levelId: stair.levelId ?? "" }); continue; }
    kept.push(stair);
  }

  return { merged, stairs: kept.map((stair) => withRise(stair, ordered, rankOf(stair.levelId))) };
}

function withRise(stair: Stair, levels: Level[], rank: number): Stair {
  const departure = levels[rank];
  const arrival = rank >= 0 ? levels[rank + 1] : undefined;
  const warnings = [...(stair.warnings ?? [])];
  // Un escalier qui ne mène nulle part de DOCUMENTÉ n'est pas construit en hauteur : mieux vaut un
  // ouvrage annoncé incomplet qu'un escalier posé sur une altitude inventée.
  if (!departure || !arrival) {
    warnings.push("Niveau d'arrivée inconnu : la hauteur franchie n'est pas documentée par le dossier.");
    return { ...stair, incomplete: true, warnings };
  }
  const totalRise = Math.round((arrival.elevationZ - departure.elevationZ) * 1000) / 1000;
  const risers = stair.riserCount ?? (stair.stepCount !== undefined ? stair.stepCount + 1 : undefined);
  if (risers === undefined || risers <= 0 || totalRise <= 0) {
    warnings.push("Hauteur franchie ou nombre de contremarches indéterminé : marches non construites.");
    return { ...stair, connectsToLevelId: arrival.id, totalRise: totalRise > 0 ? totalRise : undefined, incomplete: true, warnings };
  }
  const riserHeight = Math.round((totalRise / risers) * 1000) / 1000;
  warnings.push(`Hauteur de marche déduite : ${totalRise.toFixed(2)} m ÷ ${risers} contremarches = ${(riserHeight * 100).toFixed(1)} cm. Aucun document du dossier ne la cote.`);
  const measured = departure.heightStatus === "known";
  return {
    ...stair,
    connectsToLevelId: arrival.id,
    totalRise,
    totalRiseStatus: measured ? "measured" : "derived",
    riserCount: risers,
    riserHeight,
    riserHeightStatus: "derived",
    steps: (stair.steps ?? []).map((step) => ({ ...step, treadElevationZ: Math.round(step.index * riserHeight * 1000) / 1000 })),
    landings: (stair.landings ?? []).map((landing) => ({ ...landing, elevationZ: landingElevation(landing.polygon, stair, riserHeight) })),
    incomplete: stair.incomplete === true,
    warnings,
  };
}

/** Un palier est à l'altitude de la marche qui y dépose : celle dont le nez le touche. */
function landingElevation(polygon: Array<{ x: number; y: number }>, stair: Stair, riserHeight: number): number {
  const centre = { x: polygon.reduce((total, point) => total + point.x, 0) / polygon.length, y: polygon.reduce((total, point) => total + point.y, 0) / polygon.length };
  const steps = stair.steps ?? [];
  let best = 0;
  let bestDistance = Infinity;
  for (const step of steps) {
    const stepCentre = { x: step.polygon.reduce((total, point) => total + point.x, 0) / step.polygon.length, y: step.polygon.reduce((total, point) => total + point.y, 0) / step.polygon.length };
    const gap = Math.hypot(stepCentre.x - centre.x, stepCentre.y - centre.y);
    if (gap < bestDistance) { bestDistance = gap; best = step.index; }
  }
  return Math.round(best * riserHeight * 1000) / 1000;
}
