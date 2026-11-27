// L'ÉCHELLE ESTIMÉE DES NIVEAUX D'UN MÊME BÂTIMENT, ACCORDÉE.
//
// Un dossier fait d'une image par niveau, sans cotes : chaque image reçoit une échelle ESTIMÉE,
// seule dans son coin (voir pdf-vector-plan.ts). Deux niveaux du même bâtiment sortaient alors à
// des tailles différentes — mesuré : un rez-de-chaussée de 27,7 m sous une mezzanine de 16 m — et
// leurs murs ne se superposaient plus dans la maquette.
//
// Deux faits lient pourtant les niveaux entre eux, sans rien supposer de leur emprise (un sous-sol
// ou une mezzanine sont souvent PARTIELS, leur contour ne prouve rien) :
//
//   1. L'ESCALIER QUI LES RELIE EST LE MÊME. Dessiné sur les deux plans, il y a le même giron et le
//      même emmarchement : le rapport de ses dimensions lues sur chaque niveau est exactement le
//      rapport de leurs échelles.
//   2. C'EST LE MÊME BÂTIMENT. À défaut d'escalier commun, l'erreur de l'estimation sur les murs
//      (des murs de 30 cm pris pour 20) vaut pour tous ses niveaux : celle qu'un niveau a pu
//      corriger sur ses portes est reportée aux autres.
//
// Le niveau de RÉFÉRENCE est celui dont l'utilisateur a CONFIRMÉ l'échelle ; à défaut, celui qui
// s'est calé sur le plus de portes ; à défaut, celui du sol. Un niveau confirmé n'est jamais changé.
// Ce module est pur : il rend, pour chaque niveau à changer, le facteur à appliquer à son
// estimation sur les murs. Tout reste « estimé, à confirmer ».

export interface LevelStairMeasure { kind: "fan" | "straight"; stepCount: number; tread?: number; width?: number; boxWidth?: number; boxHeight?: number }

export interface EstimatedLevelScale {
  /** Identifiant du document. */
  key: string;
  /** Numéro du niveau : −1, 0, 1… */
  level: number;
  name: string;
  basis: "walls" | "doors" | "harmonised" | "confirmed";
  /** Facteur déjà appliqué à l'estimation sur les murs quand ce niveau a été lu — pour un niveau
   *  CONFIRMÉ, ce que vaut son échelle par rapport à cette estimation. */
  factor: number;
  /** Portes nettes sur lesquelles ce niveau s'est calé (0 s'il ne l'a pas fait). */
  doorCount: number;
  /** Ses escaliers, AUX DIMENSIONS LUES (donc déjà multipliées par `factor`). */
  stairs: LevelStairMeasure[];
}

const MIN_RATIO = 0.6, MAX_RATIO = 1.67;
/** Deux mesures du même escalier doivent s'accorder à 30 % près pour valoir une preuve. */
const MAX_SPREAD = 1.3;
const MIN_SHARED_STEPS = 6;

const median = (values: number[]): number => { const sorted = [...values].sort((first, second) => first - second); return sorted.length % 2 ? sorted[sorted.length >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2; };

/** Le rapport d'échelle que dit l'escalier commun à deux niveaux : dimensions de `from` sur celles
 *  de `to`, toutes ramenées à l'estimation sur les murs. `null` s'ils n'en partagent pas. */
export function sharedStairRatio(from: EstimatedLevelScale, to: EstimatedLevelScale): number | null {
  let best: { ratio: number; steps: number } | null = null;
  for (const first of from.stairs) for (const second of to.stairs) {
    if (first.kind !== second.kind || Math.min(first.stepCount, second.stepCount) < MIN_SHARED_STEPS) continue;
    const candidates: number[] = [];
    const add = (own: number | undefined, other: number | undefined) => { if (own && other && own > 0 && other > 0) candidates.push((own / from.factor) / (other / to.factor)); };
    add(first.tread, second.tread);
    add(first.width, second.width);
    // L'emprise ne se compare que si les deux plans montrent autant de marches.
    if (Math.abs(first.stepCount - second.stepCount) <= Math.max(1, Math.round(Math.max(first.stepCount, second.stepCount) * 0.15))) { add(first.boxWidth, second.boxWidth); add(first.boxHeight, second.boxHeight); }
    if (candidates.length === 0 || Math.max(...candidates) / Math.min(...candidates) > MAX_SPREAD) continue;
    const ratio = median(candidates), steps = Math.min(first.stepCount, second.stepCount);
    if (ratio < MIN_RATIO || ratio > MAX_RATIO) continue;
    if (!best || steps > best.steps) best = { ratio, steps };
  }
  return best ? best.ratio : null;
}

/** Les facteurs à appliquer, par document. Un niveau déjà à sa valeur n'y figure pas. */
export function harmonisedScaleFactors(levels: EstimatedLevelScale[]): Map<string, { factor: number; note: string }> {
  const result = new Map<string, { factor: number; note: string }>();
  if (levels.length < 2) return result;
  const ordered = [...levels].sort((first, second) => first.level - second.level);
  const nearestGround = (candidates: EstimatedLevelScale[]) => candidates.reduce((best, level) => (Math.abs(level.level) < Math.abs(best.level) ? level : best));
  const confirmed = ordered.filter((level) => level.basis === "confirmed");
  if (confirmed.length === ordered.length) return result;
  const calibrated = ordered.filter((level) => level.basis === "doors" && level.doorCount > 0);
  const anchor = confirmed.length > 0 ? nearestGround(confirmed)
    : calibrated.length > 0
      ? calibrated.reduce((best, level) => (level.doorCount > best.doorCount || (level.doorCount === best.doorCount && Math.abs(level.level) < Math.abs(best.level)) ? level : best))
      : nearestGround(ordered);
  const trusted = anchor.basis === "confirmed" || anchor.basis === "doors";
  const target = new Map<string, number>([[anchor.key, anchor.factor]]);
  const note = new Map<string, string>();
  // De proche en proche depuis la référence : un escalier relie deux niveaux VOISINS.
  const start = ordered.indexOf(anchor);
  for (const step of [1, -1]) for (let index = start + step; index >= 0 && index < ordered.length; index += step) {
    const level = ordered[index], previous = ordered[index - step];
    const previousFactor = target.get(previous.key)!;
    // Un niveau confirmé garde son échelle, et devient la référence de ceux qui le suivent.
    if (level.basis === "confirmed") { target.set(level.key, level.factor); continue; }
    // Les dimensions de `previous` sont ramenées aux murs par SON facteur de lecture, puis portées à sa cible.
    const ratio = sharedStairRatio(previous, level);
    if (ratio !== null) { target.set(level.key, previousFactor * ratio); note.set(level.key, `escalier commun avec ${previous.name}`); continue; }
    // Sans escalier commun : un niveau calé sur SES portes garde son calage ; sinon, celui de la référence.
    if (level.basis === "doors" && level.doorCount > 0) { target.set(level.key, level.factor); continue; }
    target.set(level.key, target.get(anchor.key)!);
    if (trusted) note.set(level.key, `même bâtiment que ${anchor.name}, ${anchor.basis === "confirmed" ? "dont l'échelle est confirmée" : "calé sur ses portes"}`);
  }
  for (const level of ordered) {
    const factor = target.get(level.key);
    if (level === anchor || level.basis === "confirmed" || factor === undefined || Math.abs(factor / level.factor - 1) < 0.02) continue;
    result.set(level.key, { factor: Math.round(factor * 1000) / 1000, note: note.get(level.key) ?? `accord avec ${anchor.name}` });
  }
  return result;
}
