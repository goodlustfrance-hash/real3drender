import type { Coordinate, ProjectPlan } from '../../types/index.ts';
import type { SceneEdits, SurfaceMaterialOverride, WallPlinth } from '../3d/types.ts';
import { JOINERY, PLINTH_HEIGHT, resolveEnvelope, type RoofFinish, type WallFinish } from './facade-materials.ts';
import type { TraceDocument } from './trace-model.ts';

/** LES MATÉRIAUX DES FAÇADES DANS LA MAQUETTE 3D DU STUDIO (demande d'usage : « applique les
 *  matériaux aussi dans la maquette 3D du Studio »).
 *
 *  Les matériaux choisis dans le tracé (enveloppe du bâtiment, revêtement propre à un mur) sont
 *  écrits dans la couche de modifications du projet, par les mêmes clés que les choix faits à la main
 *  dans le Studio : la FACE EXTÉRIEURE de chaque mur (`<mur>:face:front|back`), la toiture
 *  (`roof.materialId`) et la teinte des menuiseries (`materialOverrides[<ouverture>].color`). Les
 *  faces intérieures gardent leur enduit.
 *
 *  Un choix fait ensuite dans le Studio est respecté : une face déjà habillée n'est réécrite que si
 *  le matériau correspondant a changé dans le tracé. Seuls les choix EXPLICITES se propagent : un
 *  projet dont personne n'a choisi les matériaux garde son apparence. Le SOUBASSEMENT devient une
 *  bande de parement au pied des murs extérieurs du niveau posé au sol (`wallPlinths`, dessinée par
 *  WallMesh) ; il n'est écrit que d'ici, et suit donc toujours le tracé. */

export const WALL_FINISH_3D: Record<WallFinish, { materialId: string; override?: SurfaceMaterialOverride }> = {
  enduit: { materialId: 'plaster-lime' },
  'enduit-gris': { materialId: 'plaster-lime', override: { color: '#c3c3be' } },
  brique: { materialId: 'stone-brick' },
  pierre: { materialId: 'stone-natural-wall' },
  // La texture de bardage a des lames horizontales, teintées ici en bois naturel ; tournée d'un quart de tour, elles deviennent verticales.
  bois: { materialId: 'wood-siding', override: { color: '#c9a684', rotationDegrees: 90 } },
  'bois-horizontal': { materialId: 'wood-siding', override: { color: '#c9a684' } },
  beton: { materialId: 'concrete-raw' },
  metal: { materialId: 'metal-brushed-steel' },
};
export const ROOF_FINISH_3D: Record<RoofFinish, string> = {
  tuiles: 'roof-clay-tiles', ardoise: 'roof-slate-003', zinc: 'metal-brushed-steel', 'bac-acier': 'metal-brushed-steel', vegetale: 'outdoor-grass-dense', gravillons: 'outdoor-gravel',
};

const METRES: Record<string, number> = { m: 1, cm: .01, mm: .001 };

/** Un rayon partant de `from` dans la direction `d` coupe-t-il le segment [a, b] ? */
function rayHits(from: Coordinate, d: Coordinate, a: Coordinate, b: Coordinate): boolean {
  const ex = b.x - a.x, ey = b.y - a.y, denominator = d.x * ey - d.y * ex;
  if (Math.abs(denominator) < 1e-12) return false;
  const wx = a.x - from.x, wy = a.y - from.y, t = (wx * ey - wy * ex) / denominator, s = (wx * d.y - wy * d.x) / denominator;
  return t > 0 && s >= 0 && s <= 1;
}
const DIRECTIONS = Array.from({ length: 8 }, (_, index) => ({ x: Math.cos((index * Math.PI) / 4 + .13), y: Math.sin((index * Math.PI) / 4 + .13) }));

/** LES FACES EXTÉRIEURES : pour chaque mur, le ou les côtés qui donnent sur le dehors (`front` : la
 *  normale gauche du segment départ → fin, la face +Z de WallMesh, comme room-view.ts). Un point
 *  pris à 25 cm de la face est DEDANS quand des murs du même niveau l'entourent dans les huit
 *  directions ; un rayon qui s'échappe dit qu'il est dehors. Un mur entouré des deux côtés est une
 *  cloison (aucune face extérieure) ; un mur isolé (muret, clôture) a ses deux faces dehors. */
export function exteriorFaces(plan: Pick<ProjectPlan, 'walls' | 'unit'>): Map<string, Array<'front' | 'back'>> {
  const metre = METRES[plan.unit] ?? 1, out = new Map<string, Array<'front' | 'back'>>();
  for (const wall of plan.walls) {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy);
    if (length * metre < .05) continue;
    const others = plan.walls.filter((other) => (other.levelId ?? '') === (wall.levelId ?? ''));
    const mid = { x: (wall.start.x + wall.end.x) / 2, y: (wall.start.y + wall.end.y) / 2 }, n = { x: -dy / length, y: dx / length };
    const reach = (wall.thickness ?? wall.estimatedThickness ?? .2 / metre) / 2 + .25 / metre;
    const enclosed = (sign: 1 | -1) => { const point = { x: mid.x + n.x * reach * sign, y: mid.y + n.y * reach * sign }; return DIRECTIONS.every((d) => others.some((other) => rayHits(point, d, other.start, other.end))); };
    const front = enclosed(1), back = enclosed(-1);
    out.set(wall.id, front && back ? [] : front ? ['back'] : back ? ['front'] : ['front', 'back']);
  }
  return out;
}

/** Les matériaux du tracé posés dans la couche de modifications du Studio. `previous` : le tracé
 *  enregistré avant celui-ci, pour savoir ce qui a changé. Renvoie `edits` lui-même quand rien ne change. */
export function applyFacadeMaterials(edits: SceneEdits, plan: Pick<ProjectPlan, 'walls' | 'unit'> & Partial<Pick<ProjectPlan, 'levels'>>, trace: TraceDocument, previous: TraceDocument | null): SceneEdits {
  const chosen = trace.envelope ?? {}, before = previous?.envelope ?? {};
  const finishesBefore = new Map((previous?.levels ?? []).flatMap((level) => level.walls.filter((wall) => wall.finish).map((wall) => [wall.id, wall.finish] as const)));
  const wallMaterials = { ...edits.wallMaterials }, overrides = { ...(edits.materialOverrides ?? {}) };
  let changed = false;
  // Les murs : la face extérieure de chaque mur qui a un revêtement choisi (le sien ou celui de l'enveloppe).
  const faces = exteriorFaces(plan), known = new Set(plan.walls.map((wall) => wall.id));
  for (const level of trace.levels) for (const wall of level.walls) {
    const finish = wall.finish ?? chosen.walls;
    if (!finish || !known.has(wall.id)) continue;
    const target = WALL_FINISH_3D[finish], renewed = wall.finish !== finishesBefore.get(wall.id) || (!wall.finish && chosen.walls !== before.walls);
    for (const face of faces.get(wall.id) ?? []) {
      const key = `${wall.id}:face:${face}`;
      if (!renewed && key in wallMaterials) continue;
      if (wallMaterials[key] !== target.materialId) { wallMaterials[key] = target.materialId; changed = true; }
      // Le réglage de la face (teinte, sens des lames) suit le matériau : celui d'un matériau précédent ne doit pas teinter le nouveau.
      const current = JSON.stringify(overrides[key] ?? null), wanted = target.override ? { ...target.override } : null;
      if (current !== JSON.stringify(wanted)) { if (wanted) overrides[key] = wanted; else delete overrides[key]; changed = true; }
    }
  }
  // La toiture : sa couverture, quand elle a été choisie et que la toiture existe ; ses pignons
  // prennent le parement des façades.
  let roof = edits.roof;
  if (chosen.roof && roof && !roof.sections?.length) {
    const materialId = ROOF_FINISH_3D[resolveEnvelope(chosen, roof.kind === 'flat' ? 'flat' : 'gable').roof];
    if ((chosen.roof !== before.roof || !roof.materialId) && roof.materialId !== materialId) { roof = { ...roof, materialId }; changed = true; }
  }
  if (chosen.walls && roof && roof.kind === 'gable' && (chosen.walls !== before.walls || !roof.gableMaterialId)) {
    const target = WALL_FINISH_3D[chosen.walls];
    if (roof.gableMaterialId !== target.materialId || JSON.stringify(roof.gableOverride ?? null) !== JSON.stringify(target.override ?? null)) {
      roof = { ...roof, gableMaterialId: target.materialId, gableOverride: target.override ? { ...target.override } : undefined }; changed = true;
      if (!target.override) delete roof.gableOverride;
    }
  }
  // Les menuiseries : la teinte du dormant de chaque porte et fenêtre du tracé.
  if (chosen.joinery) {
    const colour = JOINERY[chosen.joinery].frame, renewed = chosen.joinery !== before.joinery;
    for (const level of trace.levels) for (const opening of level.openings) {
      const current = overrides[opening.id];
      if ((!renewed && current?.color) || current?.color === colour) continue;
      overrides[opening.id] = { ...current, color: colour }; changed = true;
    }
  }
  // Le soubassement : au pied des murs extérieurs du niveau posé au sol (altitude 0), « aucun » le retire.
  let wallPlinths = edits.wallPlinths;
  if (chosen.plinth) {
    const metre = METRES[plan.unit] ?? 1, ground = new Set((plan.levels ?? []).filter((level) => Math.abs(level.elevationZ * metre) < .01).map((level) => level.id));
    const next: Record<string, WallPlinth> = {};
    if (chosen.plinth !== 'aucun') {
      const target = WALL_FINISH_3D[chosen.plinth];
      for (const wall of plan.walls) {
        if (wall.levelId && ground.size && !ground.has(wall.levelId)) continue;
        const sides = faces.get(wall.id) ?? [];
        if (!sides.length) continue;
        next[wall.id] = { face: sides.length === 2 ? 'both' : sides[0]!, materialId: target.materialId, height: PLINTH_HEIGHT, ...(target.override ? { override: { ...target.override } } : {}) };
      }
    }
    if (JSON.stringify(next) !== JSON.stringify(edits.wallPlinths ?? {})) { wallPlinths = next; changed = true; }
  }
  return changed ? { ...edits, wallMaterials, materialOverrides: overrides, roof, ...(wallPlinths !== undefined ? { wallPlinths } : {}) } : edits;
}
