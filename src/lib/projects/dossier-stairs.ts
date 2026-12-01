import type { Coordinate, ProjectPlan, Stair, StairStep } from '../../types/index.ts';

/** LES ESCALIERS D'UNE PROPOSITION IA, CONSTRUITS EN VRAIES MARCHES.
 *
 *  MESURÉ en production (« je ne vois pas les escaliers ») : le format de réponse ne laissait
 *  décrire un escalier que par UN POINT. Or le rendu ne dessine que des marches réelles — un contour
 *  par marche et une hauteur de contremarche. Un point ne donnait donc rien à l'écran.
 *
 *  Le modèle décrit maintenant ce qu'il voit sur le plan : la LIGNE DE MONTÉE (du pied de la
 *  première marche à l'arrivée, avec un point à chaque changement de direction), la LARGEUR de la
 *  volée, et le NOMBRE DE MARCHES quand il se compte sur le dessin. Les marches en sont déduites :
 *  la hauteur franchie est celle du niveau (ou l'écart entre les deux niveaux reliés), divisée en
 *  contremarches égales ; les marches se répartissent le long de la ligne de montée.
 *
 *  Ce sont des DÉDUCTIONS, déclarées comme telles (`derived`, `incomplete`, avertissement) : une
 *  marche balancée ou un palier ne sont pas reconstitués, et rien n'est construit quand la ligne de
 *  montée, la largeur ou la hauteur du niveau manquent. */
const COMFORT_RISER_M = .17, MIN_TREAD_M = .15, MAX_TREAD_M = .6;
type RawStair = { id?: unknown; levelId?: unknown; connectsToLevelId?: unknown; path?: unknown; width?: unknown; stepCount?: unknown; position?: unknown; confidence?: unknown };
const point = (value: unknown): Coordinate | null => {
  const p = value as Coordinate | null;
  return p && typeof p === 'object' && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
};

/** LES MARCHES D'UNE LIGNE DE MONTÉE : la hauteur franchie est divisée en contremarches égales, et
 *  les marches se répartissent le long du tracé, chacune perpendiculaire à son tronçon. Partagé par
 *  la proposition IA et par l'éditeur de tracé. `null` quand le tracé ou la hauteur ne s'y prêtent pas. */
export function stepsAlongPath(path: Coordinate[], width: number, totalRise: number, countedSteps?: number): { steps: StairStep[]; stepCount: number; counted: boolean; tread: number; riserHeight: number } | null {
  const legs = path.slice(1).map((end, index) => { const start = path[index]!, length = Math.hypot(end.x - start.x, end.y - start.y); return { start, end, length }; }).filter((leg) => leg.length > 1e-6);
  const run = legs.reduce((sum, leg) => sum + leg.length, 0);
  if (!(totalRise > .3) || !(run > .5) || !(width > 0)) return null;
  const derived = Math.max(2, Math.round(totalRise / COMFORT_RISER_M) - 1);
  const counted = countedSteps !== undefined && Number.isInteger(countedSteps) && countedSteps >= 2 && countedSteps <= 60 ? countedSteps : undefined;
  // Une contremarche de plus que de marches : la dernière dépose sur le plancher d'arrivée. Un
  // nombre compté qui donnerait des marches impossibles sur cette longueur n'est pas retenu.
  const usable = counted !== undefined && run / counted >= MIN_TREAD_M && run / counted <= MAX_TREAD_M;
  const stepCount = usable ? counted! : derived, tread = run / stepCount, riserHeight = totalRise / (stepCount + 1);
  const steps: StairStep[] = [];
  for (let index = 0; index < stepCount; index += 1) {
    // La marche est portée par le tronçon où tombe son milieu ; elle est perpendiculaire à lui.
    let along = (index + .5) * tread, leg = legs[0]!;
    for (const candidate of legs) { leg = candidate; if (along <= candidate.length) break; along -= candidate.length; }
    const ux = (leg.end.x - leg.start.x) / leg.length, uy = (leg.end.y - leg.start.y) / leg.length;
    const from = Math.max(0, along - tread / 2), to = Math.min(leg.length, along + tread / 2), half = width / 2;
    const corner = (distance: number, side: number) => ({ x: leg.start.x + ux * distance - uy * half * side, y: leg.start.y + uy * distance + ux * half * side });
    steps.push({ index, kind: 'straight', polygon: [corner(from, 1), corner(to, 1), corner(to, -1), corner(from, -1)], treadElevationZ: (index + 1) * riserHeight });
  }
  return { steps, stepCount, counted: usable, tread, riserHeight };
}

export function buildDossierStairs(raw: unknown, plan: ProjectPlan): Stair[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { stairs?: unknown }).stairs) ? (raw as { stairs: RawStair[] }).stairs : [];
  if (plan.unit !== 'm') return plan.stairs;
  const described = new Map(list.filter((item) => item && typeof item.id === 'string').map((item) => [item.id as string, item]));
  return plan.stairs.map((kept) => {
    // Les champs de description (tracé) ne font pas partie du modèle : ils ne sont pas conservés.
    const { path: _path, ...stair } = kept as Stair & { path?: unknown }; void _path;
    const source = described.get(stair.id);
    const path = Array.isArray(source?.path) ? source.path.map(point).filter((p): p is Coordinate => p !== null) : [];
    const width = Number(source?.width);
    const level = plan.levels.find((item) => item.id === stair.levelId) ?? (plan.levels.length === 1 ? plan.levels[0] : undefined);
    if (path.length < 2 || !(width > .4 && width < 6) || !level) return stair;
    const arrival = plan.levels.find((item) => item.id === source?.connectsToLevelId && item.elevationZ > level.elevationZ);
    const totalRise = arrival ? arrival.elevationZ - level.elevationZ : level.height;
    const built = stepsAlongPath(path, width, totalRise, typeof source?.stepCount === 'number' ? source.stepCount : undefined);
    if (!built) return stair;
    const { steps, stepCount, tread, riserHeight } = built, counted = built.counted ? stepCount : undefined;
    const round = (value: number) => Math.round(value * 1000) / 1000;
    return { ...stair, name: stair.name ?? 'Escalier', ...(arrival ? { connectsToLevelId: arrival.id } : {}),
      width, widthStatus: 'derived', steps, stepCount, riserCount: stepCount + 1,
      totalRise: round(totalRise), totalRiseStatus: 'derived', riserHeight: round(riserHeight), riserHeightStatus: 'derived', tread: round(tread), treadStatus: 'derived',
      ascent: { from: path[0]!, to: path[path.length - 1]! }, incomplete: true,
      warnings: [`Escalier reconstitué depuis la proposition IA : ${stepCount} marches${counted === stepCount ? ' comptées sur le plan' : ' déduites de la hauteur du niveau'}, hauteur franchie ${totalRise.toFixed(2)} m déduite. Tracé, paliers et marches balancées à confirmer avec les plans et les coupes.`] };
  });
}

/** Ce que le modèle rend pour un escalier (schéma strict : un champ inconnu vaut null). */
export const dossierStairSchema = (pointSchema: unknown, nullable: (schema: Record<string, unknown>) => unknown) => ({
  type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['id', 'position', 'levelId', 'connectsToLevelId', 'path', 'width', 'stepCount', 'confidence'],
    properties: { id: { type: 'string', minLength: 1 }, position: pointSchema, levelId: nullable({ type: 'string' }), connectsToLevelId: nullable({ type: 'string' }),
      path: nullable({ type: 'array', items: pointSchema }), width: nullable({ type: 'number', exclusiveMinimum: 0 }), stepCount: nullable({ type: 'integer', minimum: 2 }),
      confidence: { type: 'number', minimum: 0, maximum: 1 } } } });
