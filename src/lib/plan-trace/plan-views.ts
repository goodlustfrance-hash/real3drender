import type { Coordinate } from '../../types/index.ts';
import { stepsAlongPath } from '../projects/dossier-stairs.ts';
import { openingFits, pointOnWall, wallLength, type TraceDocument, type TraceLevel, type TraceOpening, type TraceWall } from './trace-model.ts';
import { JOINERY, PLINTH_HEIGHT, resolveEnvelope, ROOF_MATERIALS, WALL_MATERIALS, type JoineryFinish, type TraceEnvelope, type WallFinish } from './facade-materials.ts';

/** FAÇADES ET COUPE D'UN TRACÉ (demande d'usage : « ajoute les façades et coupes sur la planche »).
 *
 *  Le tracé décrit tout ce qu'il faut pour les dessiner : murs et épaisseurs, hauteurs des niveaux
 *  et des murs, allèges et hauteurs des ouvertures, escaliers, toit. Les vues sont des projections
 *  orthogonales, calculées ici en mètres dans le repère de la vue (u vers la droite de
 *  l'observateur, z vers le haut) ; la planche les met à l'échelle (voir plan-sheet.ts).
 *
 *  - FAÇADE : l'observateur regarde le bâtiment depuis un côté du plan. Les murs sont peints du plus
 *    lointain au plus proche — un mur proche couvre ce qu'il cache, sans calcul de lignes cachées —
 *    et chaque mur porte ses fenêtres et ses portes. Les niveaux enterrés sont en tireté.
 *  - COUPE : le bâtiment est tranché par un plan vertical. Ce qui est devant disparaît ; les murs
 *    tranchés sont pochés en noir (ouverts là où une baie traverse le plan), les planchers coupés
 *    aussi ; ce qui est derrière est dessiné en vue.
 *
 *  Le toit suit les règles de la maquette 3D (voir roof.ts, defaultRoofForLevel) : emprise des murs
 *  du dernier niveau, débord de 40 cm, épaisseur de 20 cm, faîtage le long du côté le plus long.
 *
 *  MATÉRIAUX (voir facade-materials.ts) : sur les façades, chaque mur prend la teinte et la hachure de
 *  son revêtement, le soubassement est dessiné au pied du rez-de-chaussée, le pignon sous la rive
 *  du toit est maçonné comme les murs, la couverture est hachurée, les menuiseries ont leur teinte
 *  et les fenêtres leur appui. En coupe, ce qui est vu est vu de l'intérieur : murs sans revêtement. */
/** `hatch` : la matière à hachurer dans le polygone (`wall:brique`, `roof:tuiles`…), voir facade-materials.ts. */
export interface ViewPaint { fill?: string; stroke?: string; width?: number; dash?: number[]; hatch?: string }
export type ViewPrim =
  | ({ t: 'poly'; points: Array<[number, number]>; closed: boolean } & ViewPaint)
  | ({ t: 'line'; u0: number; z0: number; u1: number; z1: number } & ViewPaint);
/** Une matière employée dans la vue, pour la légende : `Façades` → `wall:enduit`, `Menuiseries` → `joinery:gris`… */
export interface ViewMaterial { role: 'Façades' | 'Soubassement' | 'Toiture' | 'Menuiseries'; key: string }
export interface ViewDrawing { title: string; prims: ViewPrim[]; umin: number; umax: number; zmin: number; zmax: number; marks: number[]; kind: 'facade' | 'section'; letter?: string; materials: ViewMaterial[] }
/** Un plan de coupe : `n` est la direction vers l'observateur, `c` la position du plan le long de `n` ;
 *  `share` : sa place dans l'emprise (0 à 1, le long de l'axe non inversé) ; `letter` : A, B, C… */
export interface SectionPlane { n: Coordinate; r: Coordinate; c: number; axis: 'horizontal' | 'vertical'; letter: string; share: number; flip: boolean }

const ROOF_OVERHANG = .4, ROOF_THICKNESS = .2, SLAB = .2, PREVIEW_RIDGE = 1.6;
const BASEMENT = /sous[- ]?sol|cave|parking|soubassement|garage enterr/i;
const dot = (a: Coordinate, b: Coordinate) => a.x * b.x + a.y * b.y;
const rect = (u0: number, u1: number, z0: number, z1: number, paint: ViewPaint): ViewPrim => ({ t: 'poly', closed: true, points: [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], ...paint });

/** L'altitude de chaque niveau : empilés dans l'ordre du tracé à partir du rez-de-chaussée (0) ;
 *  les niveaux nommés « sous-sol », « cave »… placés avant lui descendent sous le sol. */
export function levelElevations(levels: TraceLevel[]): Map<string, { z: number; height: number }> {
  const ground = Math.max(0, levels.findIndex((level) => !BASEMENT.test(level.name)));
  const out = new Map<string, { z: number; height: number }>();
  let z = 0;
  for (let index = ground; index < levels.length; index += 1) { out.set(levels[index]!.id, { z, height: levels[index]!.height }); z += levels[index]!.height; }
  z = 0;
  for (let index = ground - 1; index >= 0; index -= 1) { z -= levels[index]!.height; out.set(levels[index]!.id, { z, height: levels[index]!.height }); }
  return out;
}

type Placed = { wall: TraceWall; level: TraceLevel; z: number; top: number };
function placedWalls(levels: TraceLevel[]): Placed[] {
  const heights = levelElevations(levels);
  return levels.flatMap((level) => level.walls.map((wall) => { const z = heights.get(level.id)?.z ?? 0; return { wall, level, z, top: z + (wall.height ?? level.height) }; }));
}

/** Ce que la vue habille : le revêtement de chaque mur, le soubassement et la teinte des menuiseries.
 *  Absent : murs blancs (vues intérieures de la coupe). */
type Dress = { finish: (wall: TraceWall) => WallFinish; plinth: WallFinish | 'aucun' } | null;

/** Le toit vu dans une direction : bande (pente vue de face) ou pignon (triangle). */
function roofPrims(trace: TraceDocument, levels: TraceLevel[], r: Coordinate, envelope: Required<TraceEnvelope> | null, cut?: { n: Coordinate; c: number }): { prims: ViewPrim[]; top: number } {
  const roof = trace.roof;
  if (!roof || roof.kind === 'none') return { prims: [], top: -Infinity };
  const heights = levelElevations(levels), upper = [...levels].filter((level) => level.walls.length).sort((a, b) => (heights.get(b.id)!.z + b.height) - (heights.get(a.id)!.z + a.height))[0];
  if (!upper) return { prims: [], top: -Infinity };
  const points = upper.walls.flatMap((wall) => [wall.start, wall.end]), xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const base = heights.get(upper.id)!.z + Math.max(...upper.walls.map((wall) => wall.height ?? upper.height));
  const us = [box.minX, box.maxX].flatMap((x) => [box.minY, box.maxY].map((y) => dot({ x, y }, r)));
  const u0 = Math.min(...us) - ROOF_OVERHANG, u1 = Math.max(...us) + ROOF_OVERHANG, plain = { fill: '#e9e6df', stroke: '#000', width: .25 };
  const ridge0 = roof.ridgeHeight ?? PREVIEW_RIDGE, crest0 = base + (roof.kind === 'flat' ? 0 : ridge0) + ROOF_THICKNESS;
  // EN COUPE, le toit est TRANCHÉ là où passe le plan : une dalle pochée à la hauteur du toit en ce
  // point (pente vue de face), ou le profil du pignon (coupe perpendiculaire au faîtage). Le pan qui
  // monte derrière le plan reste dessiné en vue.
  if (cut) {
    const ds = [box.minX, box.maxX].flatMap((x) => [box.minY, box.maxY].map((y) => dot({ x, y }, cut.n)));
    const d0 = Math.min(...ds) - ROOF_OVERHANG, d1 = Math.max(...ds) + ROOF_OVERHANG;
    if (cut.c < d0 || cut.c > d1) return { prims: [], top: -Infinity };
    const black = { fill: '#000', stroke: '#000', width: .2 };
    if (roof.kind === 'flat') return { prims: [rect(u0, u1, base, base + ROOF_THICKNESS, black)], top: base + ROOF_THICKNESS };
    const alongX = box.maxX - box.minX >= box.maxY - box.minY, slopeSeen = alongX ? Math.abs(r.x) > .5 : Math.abs(r.y) > .5;
    if (slopeSeen) {
      const middle = (d0 + d1) / 2, half = (d1 - d0) / 2, height = base + ridge0 * Math.max(0, 1 - Math.abs(cut.c - middle) / half);
      // Derrière le plan, on voit le dessous des pans : jusqu'au faîtage s'il est derrière, sinon le
      // pan qui redescend vers la gouttière. La dalle tranchée vient par-dessus.
      const behind = middle < cut.c, seenTop = behind ? crest0 : height;
      const prims: ViewPrim[] = [rect(u0, u1, base, seenTop, plain)];
      if (behind) prims.push({ t: 'line', u0, z0: crest0, u1, z1: crest0, stroke: '#000', width: .35 });
      prims.push(rect(u0, u1, height, height + ROOF_THICKNESS, black));
      return { prims, top: Math.max(seenTop, height + ROOF_THICKNESS) };
    }
    const mid = (u0 + u1) / 2;
    return { prims: [{ t: 'poly', closed: true, points: [[u0, base], [mid, base + ridge0], [u1, base], [u1, base + ROOF_THICKNESS], [mid, crest0], [u0, base + ROOF_THICKNESS]], ...black }], top: crest0 };
  }
  // Un toit plat : la rive de la dalle, en débord.
  if (roof.kind === 'flat') return { prims: [rect(u0, u1, base, base + ROOF_THICKNESS, { fill: '#dcdad5', stroke: '#000', width: .25 })], top: base + ROOF_THICKNESS };
  const ridge = ridge0, ridgeAlongX = box.maxX - box.minX >= box.maxY - box.minY;
  const cover = envelope ? ROOF_MATERIALS[envelope.roof] : null, covered = cover ? { fill: cover.fill, stroke: '#000', width: .25, hatch: `roof:${envelope!.roof}` } : plain;
  // Le faîtage est parallèle à la vue quand il court le long de `r` : on voit la pente, une bande.
  const seesSlope = ridgeAlongX ? Math.abs(r.x) > .5 : Math.abs(r.y) > .5;
  const crest = base + ridge + ROOF_THICKNESS;
  if (seesSlope) return { prims: [rect(u0, u1, base, crest, covered), { t: 'line', u0, z0: crest, u1, z1: crest, stroke: '#000', width: .35 }], top: crest };
  // Vu en bout : le PIGNON, maçonné comme les murs, sous la rive des deux pans.
  const mid = (u0 + u1) / 2, thick = Math.max(...upper.walls.map((wall) => wall.thickness)) / 2, w0 = Math.min(...us) - thick, w1 = Math.max(...us) + thick;
  const under = (u: number) => base + ridge * Math.max(0, 1 - Math.abs(u - mid) / (mid - u0));
  const gable: ViewPrim[] = [];
  if (envelope) {
    const wall = WALL_MATERIALS[envelope.walls];
    // Descendu de 2 cm : il recouvre le trait du haut des murs, le pignon prolonge la façade.
    gable.push({ t: 'poly', closed: true, points: [[w0, base - .02], [w0, under(w0)], [mid, base + ridge], [w1, under(w1)], [w1, base - .02]], fill: wall.fill, hatch: `wall:${envelope.walls}` });
    gable.push({ t: 'line', u0: w0, z0: base, u1: w0, z1: under(w0), stroke: '#000', width: .25 }, { t: 'line', u0: w1, z0: base, u1: w1, z1: under(w1), stroke: '#000', width: .25 });
  }
  gable.push({ t: 'poly', closed: true, points: [[u0, base], [mid, base + ridge], [u1, base], [u1, base + ROOF_THICKNESS], [mid, crest], [u0, base + ROOF_THICKNESS]], ...(cover ? { fill: cover.fill, stroke: '#000', width: .25 } : plain) });
  return { prims: gable, top: crest };
}

/** Une ouverture vue de face : dormant à la teinte des menuiseries, vitrage ou vantail, meneau ; les
 *  fenêtres des façades ont leur appui. */
function openingPrims(opening: TraceOpening, u: number, width: number, z0: number, joinery: JoineryFinish, sill: boolean): ViewPrim[] {
  const z1 = z0 + opening.height, a = u - width / 2, b = u + width / 2, inset = Math.min(.06, width * .1), colours = JOINERY[joinery];
  const glass = opening.type === 'window' || opening.height > 2.12 && width > 1.6, bottom = z0 + (opening.type === 'door' ? 0 : inset);
  const prims: ViewPrim[] = [rect(a, b, z0, z1, { fill: colours.frame, stroke: '#000', width: .25 }), rect(a + inset, b - inset, bottom, z1 - inset, { fill: glass ? '#dfe9ef' : colours.leaf, stroke: '#000', width: .13 })];
  if (width > (glass ? 1.1 : 1.3)) prims.push({ t: 'line', u0: u, z0: bottom, u1: u, z1: z1 - inset, stroke: '#000', width: .13 });
  if (sill && opening.type === 'window' && opening.sill > .05) prims.push(rect(a - .05, b + .05, z0 - .05, z0, { fill: '#e6e3dc', stroke: '#000', width: .15 }));
  return prims;
}

/** Les murs vus depuis un côté, du plus lointain au plus proche, avec leurs ouvertures. */
function elevationPrims(walls: Placed[], n: Coordinate, r: Coordinate, keep: (wall: TraceWall) => boolean, dress: Dress, joinery: JoineryFinish): { prims: ViewPrim[]; materials: ViewMaterial[] } {
  const prims: ViewPrim[] = [], materials: ViewMaterial[] = [];
  const near = (wall: TraceWall) => Math.max(dot(wall.start, n), dot(wall.end, n));
  // À profondeur égale, un mur qui fait face à l'observateur passe devant une cloison qui vient le
  // rejoindre : sinon la cloison, peinte après, laissait un trait vertical sur la façade.
  const facing = (wall: TraceWall) => { const length = wallLength(wall) || 1; return Math.abs((wall.end.x - wall.start.x) * r.x + (wall.end.y - wall.start.y) * r.y) / length; };
  for (const { wall, level, z, top } of walls.filter((item) => keep(item.wall)).sort((a, b) => near(a.wall) - near(b.wall) || facing(a.wall) - facing(b.wall))) {
    const length = wallLength(wall), dir = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
    // Vu de chant, un mur montre son épaisseur ; vu de face, il couvre aussi l'angle qu'il forme avec
    // ses voisins (le parement fait le tour) : sinon le chant d'un mur perpendiculaire dépassait en
    // fine bande au bord de la façade.
    const half = (wall.thickness / 2) * (Math.abs(dot({ x: -dir.y, y: dir.x }, r)) + Math.abs(dot(dir, r)));
    const us = [dot(wall.start, r), dot(wall.end, r)], u0 = Math.min(...us) - half, u1 = Math.max(...us) + half;
    const buried = top <= 0;
    if (buried) { prims.push(rect(u0, u1, z, top, { fill: '#fff', stroke: '#555', width: .25, dash: [1.2, .8] })); continue; }
    const finish = dress?.finish(wall);
    prims.push(rect(u0, u1, z, top, finish ? { fill: WALL_MATERIALS[finish].fill, stroke: '#000', width: .25, hatch: `wall:${finish}` } : { fill: '#fff', stroke: '#000', width: .25 }));
    if (finish) materials.push({ role: 'Façades', key: `wall:${finish}` });
    // Le soubassement, au pied des murs du rez-de-chaussée.
    if (dress && dress.plinth !== 'aucun' && Math.abs(z) < .01) {
      prims.push(rect(u0, u1, z, Math.min(top, z + PLINTH_HEIGHT), { fill: WALL_MATERIALS[dress.plinth].fill, stroke: '#000', width: .18, hatch: `wall:${dress.plinth}` }));
      materials.push({ role: 'Soubassement', key: `wall:${dress.plinth}` });
    }
    const foreshortening = Math.abs(dot(dir, r));
    for (const opening of level.openings) {
      if (opening.wallId !== wall.id || !openingFits(opening, level) || opening.width * foreshortening < .05) continue;
      prims.push(...openingPrims(opening, dot(pointOnWall(wall, opening.t), r), opening.width * foreshortening, z + opening.sill, joinery, Boolean(dress)));
      materials.push({ role: 'Menuiseries', key: `joinery:${joinery}` });
    }
  }
  return { prims, materials };
}

const BEARINGS = ['NORD', 'NORD-EST', 'EST', 'SUD-EST', 'SUD', 'SUD-OUEST', 'OUEST', 'NORD-OUEST'];
/** Le nom d'une façade : son orientation réelle quand la flèche du nord est posée, sinon sa place sur le plan. */
function facadeName(n: Coordinate, north: number | null): string {
  if (north === null) return n.y > .5 ? 'FAÇADE AVANT' : n.y < -.5 ? 'FAÇADE ARRIÈRE' : n.x < -.5 ? 'FAÇADE GAUCHE' : 'FAÇADE DROITE';
  const sheetAngle = (Math.atan2(n.x, -n.y) * 180) / Math.PI, bearing = ((sheetAngle - north) % 360 + 360) % 360;
  return `FAÇADE ${BEARINGS[Math.round(bearing / 45) % 8]}`;
}

/** Les quatre façades, habillées de leurs matériaux : vues depuis le bas, la droite, le haut et la gauche du plan. */
export function facadeViews(trace: TraceDocument, levels: TraceLevel[], north: number | null): ViewDrawing[] {
  const walls = placedWalls(levels);
  if (!walls.length) return [];
  const envelope = resolveEnvelope(trace.envelope, trace.roof?.kind), dress: Dress = { finish: (wall) => wall.finish ?? envelope.walls, plinth: envelope.plinth };
  const heights = levelElevations(levels), marks = [...new Set([...levels.map((level) => heights.get(level.id)!.z), Math.max(...walls.map((item) => item.top))])].sort((a, b) => a - b);
  return [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }].map((n) => {
    const r = { x: n.y, y: -n.x }, built = elevationPrims(walls, n, r, () => true, dress, envelope.joinery), roof = roofPrims(trace, levels, r, envelope);
    const materials = [...built.materials, ...(roof.prims.length ? [{ role: 'Toiture' as const, key: `roof:${envelope.roof}` }] : [])];
    return finish({ title: facadeName(n, north), prims: [...built.prims, ...roof.prims], marks: roof.top > -Infinity ? [...marks, roof.top] : marks, kind: 'facade', materials });
  });
}

/** Un plan de coupe : horizontal (parallèle au bas du plan, vue vers le haut du plan) ou vertical (vue
 *  vers la gauche), `flip` inverse le sens de vue. Placé à `at` (0 à 1) de l'emprise du bâtiment ; sans
 *  `at`, il passe là où un architecte le mettrait : par l'escalier s'il y en a un, sinon au milieu, et
 *  jamais dans l'épaisseur d'un mur qui lui est parallèle. */
export function sectionPlane(levels: TraceLevel[], axis: 'horizontal' | 'vertical', at?: number, flip = false, letter = 'A'): SectionPlane | null {
  const points = levels.flatMap((level) => level.walls.flatMap((wall) => [wall.start, wall.end]));
  if (!points.length) return null;
  const axisN = axis === 'horizontal' ? { x: 0, y: 1 } : { x: 1, y: 0 }, values = points.map((p) => dot(p, axisN));
  const min = Math.min(...values), max = Math.max(...values);
  let c: number;
  if (typeof at === 'number' && Number.isFinite(at)) c = min + (max - min) * Math.min(.98, Math.max(.02, at));
  else {
    const stair = levels.flatMap((level) => level.stairs ?? []).find((item) => item.path.length >= 2);
    c = stair ? stair.path.reduce((sum, p) => sum + dot(p, axisN), 0) / stair.path.length : (min + max) / 2;
    if (c <= min || c >= max) c = (min + max) / 2;
    const parallel = levels.flatMap((level) => level.walls).filter((wall) => { const length = wallLength(wall); return length > 0 && Math.abs(dot({ x: wall.end.x - wall.start.x, y: wall.end.y - wall.start.y }, axisN)) / length < .1; });
    const clash = (value: number) => parallel.some((wall) => Math.abs(dot(wall.start, axisN) - value) < wall.thickness / 2 + .15);
    if (clash(c)) {
      const stops = [...new Set([min, max, ...parallel.map((wall) => dot(wall.start, axisN))])].sort((a, b) => a - b);
      let best = c, distance = Infinity;
      for (let index = 0; index + 1 < stops.length; index += 1) {
        const middle = (stops[index]! + stops[index + 1]!) / 2;
        if (stops[index + 1]! - stops[index]! > .6 && !clash(middle) && Math.abs(middle - c) < distance) { distance = Math.abs(middle - c); best = middle; }
      }
      c = best;
    }
  }
  const n = flip ? { x: -axisN.x, y: -axisN.y } : axisN;
  return { n, r: { x: n.y, y: -n.x }, c: flip ? -c : c, axis, letter, share: max > min ? (c - min) / (max - min) : .5, flip };
}

export function sectionView(trace: TraceDocument, levels: TraceLevel[], plane: SectionPlane): ViewDrawing | null {
  const walls = placedWalls(levels);
  if (!walls.length) return null;
  const { n, r, c } = plane, depth = (p: Coordinate) => dot(p, n), heights = levelElevations(levels), joinery = resolveEnvelope(trace.envelope, trace.roof?.kind).joinery;
  const crosses = (wall: TraceWall) => (depth(wall.start) - c) * (depth(wall.end) - c) < 0;
  // Derrière le plan de coupe : vu ; devant : retiré ; traversant : tranché.
  const prims = elevationPrims(walls, n, r, (wall) => !crosses(wall) && Math.max(depth(wall.start), depth(wall.end)) <= c + 1e-6, null, joinery).prims;
  // Les escaliers derrière le plan : le profil de leurs marches, vu.
  for (const level of levels) for (const stair of level.stairs ?? []) {
    if (!stair.path.some((point) => depth(point) <= c)) continue;
    const z = heights.get(level.id)?.z ?? 0, built = stepsAlongPath(stair.path, stair.width, level.height);
    for (const step of built?.steps ?? []) {
      const us = step.polygon.map((point) => dot(point, r));
      prims.push(rect(Math.min(...us), Math.max(...us), z + step.treadElevationZ - built!.riserHeight, z + step.treadElevationZ, { fill: '#fff', stroke: '#000', width: .18 }));
    }
  }
  // Planchers tranchés, d'un mur coupé à l'autre.
  const cuts: Array<{ level: TraceLevel; u0: number; u1: number }> = [];
  for (const { wall, level, z, top } of walls) {
    if (!crosses(wall)) continue;
    const d0 = depth(wall.start), d1 = depth(wall.end), share = (c - d0) / (d1 - d0), point = pointOnWall(wall, share), u = dot(point, r);
    const length = wallLength(wall), dir = { x: (wall.end.x - wall.start.x) / length, y: (wall.end.y - wall.start.y) / length };
    const half = wall.thickness / 2 / Math.max(.2, Math.abs(dot(dir, n)));
    cuts.push({ level, u0: u - half, u1: u + half });
    // Une baie qui traverse le plan de coupe ouvre le mur tranché : allège et linteau seuls restent pochés.
    const crossing = level.openings.find((opening) => opening.wallId === wall.id && openingFits(opening, level) && Math.abs(opening.t - share) * length <= opening.width / 2);
    const spans: Array<[number, number]> = crossing ? [[z, z + crossing.sill], [z + crossing.sill + crossing.height, top]] : [[z, top]];
    for (const [a, b] of spans) if (b - a > .01) prims.push(rect(u - half, u + half, a, b, { fill: '#000', stroke: '#000', width: .2 }));
    if (crossing) prims.push({ t: 'line', u0: u, z0: z + crossing.sill, u1: u, z1: z + crossing.sill + crossing.height, stroke: '#000', width: .18 });
  }
  if (!cuts.length) return null;
  for (const level of levels) {
    const own = cuts.filter((cut) => cut.level === level);
    if (!own.length) continue;
    const z = heights.get(level.id)?.z ?? 0;
    prims.push(rect(Math.min(...own.map((cut) => cut.u0)), Math.max(...own.map((cut) => cut.u1)), z - SLAB, z, { fill: '#000', stroke: '#000', width: .2 }));
  }
  const roof = roofPrims(trace, levels, r, null, { n, c });
  prims.push(...roof.prims);
  const marks = [...new Set([...levels.map((level) => heights.get(level.id)!.z), Math.max(...walls.map((item) => item.top))])].sort((a, b) => a - b);
  return finish({ title: `COUPE ${plane.letter}-${plane.letter}`, prims, marks: roof.top > -Infinity ? [...marks, roof.top] : marks, kind: 'section', letter: plane.letter, materials: [] });
}

function finish(view: Omit<ViewDrawing, 'umin' | 'umax' | 'zmin' | 'zmax'>): ViewDrawing {
  const us: number[] = [], zs: number[] = [0];
  for (const prim of view.prims) {
    if (prim.t === 'poly') for (const [u, z] of prim.points) { us.push(u); zs.push(z); }
    else { us.push(prim.u0, prim.u1); zs.push(prim.z0, prim.z1); }
  }
  return { ...view, umin: Math.min(...us), umax: Math.max(...us), zmin: Math.min(...zs), zmax: Math.max(...zs) };
}
