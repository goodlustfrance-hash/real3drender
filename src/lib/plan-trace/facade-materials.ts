/** LES MATÉRIAUX DES FAÇADES (demande d'usage : « ajoute les matériaux sur les façades »).
 *
 *  Un bâtiment tracé porte une ENVELOPPE : le revêtement de ses murs, un soubassement éventuel, la
 *  couverture du toit et la teinte des menuiseries ; un mur peut avoir son propre revêtement (un pan
 *  en bardage bois sur une maison enduite). Sur la planche, chaque matériau est dessiné comme le fait
 *  un cabinet sur un plan de façade : une teinte et une HACHURE conventionnelle (assises de brique,
 *  lames de bardage, joints debout du zinc…), et il est nommé dans la légende.
 *
 *  Les hachures sont calculées sur le papier : leur pas est la vraie dimension du matériau (lame de
 *  15 cm, panneau de banche de 2,50 m) tant qu'elle reste lisible, sinon un pas minimal en
 *  millimètres — un mur de briques à 1/200 reste un mur hachuré, pas une tache noire. */

export const WALL_FINISHES = ['enduit', 'enduit-gris', 'brique', 'pierre', 'bois', 'bois-horizontal', 'beton', 'metal'] as const;
export type WallFinish = (typeof WALL_FINISHES)[number];
export const ROOF_FINISHES = ['tuiles', 'ardoise', 'zinc', 'bac-acier', 'vegetale', 'gravillons'] as const;
export type RoofFinish = (typeof ROOF_FINISHES)[number];
export const JOINERY_FINISHES = ['blanc', 'gris', 'bois', 'noir'] as const;
export type JoineryFinish = (typeof JOINERY_FINISHES)[number];
/** L'enveloppe d'un bâtiment ; chaque rubrique absente prend la valeur courante (voir `resolveEnvelope`). */
export interface TraceEnvelope { walls?: WallFinish; plinth?: WallFinish | 'aucun'; roof?: RoofFinish; joinery?: JoineryFinish }

type Pattern =
  | { kind: 'stipple'; step: number }
  /** Assises de hauteur `course`, joints verticaux décalés tous les `joint` ; `irregular` : pierre. */
  | { kind: 'courses'; course: number; joint: number; irregular?: boolean }
  | { kind: 'lines'; vertical: boolean; step: number }
  | { kind: 'panels'; width: number; height: number };
export interface FacadeMaterial { label: string; legend: string; fill: string; ink: string; pattern: Pattern }

export const WALL_MATERIALS: Record<WallFinish, FacadeMaterial> = {
  enduit: { label: 'Enduit clair', legend: 'enduit gratté fin, ton pierre clair', fill: '#f3eee3', ink: '#9b927f', pattern: { kind: 'stipple', step: .45 } },
  'enduit-gris': { label: 'Enduit gris', legend: 'enduit gratté fin, gris clair', fill: '#dcdcd8', ink: '#85857f', pattern: { kind: 'stipple', step: .45 } },
  brique: { label: 'Brique', legend: 'parement brique terre cuite', fill: '#cf9277', ink: '#7c4632', pattern: { kind: 'courses', course: .1, joint: .3 } },
  pierre: { label: 'Pierre', legend: 'parement pierre naturelle', fill: '#e4dccb', ink: '#857a66', pattern: { kind: 'courses', course: .32, joint: .55, irregular: true } },
  bois: { label: 'Bardage bois vertical', legend: 'bardage bois à lames verticales', fill: '#c9a175', ink: '#7a5632', pattern: { kind: 'lines', vertical: true, step: .15 } },
  'bois-horizontal': { label: 'Bardage bois horizontal', legend: 'bardage bois à lames horizontales', fill: '#c9a175', ink: '#7a5632', pattern: { kind: 'lines', vertical: false, step: .15 } },
  beton: { label: 'Béton brut', legend: 'béton brut de décoffrage', fill: '#d3d1cb', ink: '#7f7d77', pattern: { kind: 'panels', width: 2.5, height: 1.25 } },
  metal: { label: 'Bardage métallique', legend: 'bardage métallique nervuré', fill: '#bcc3ca', ink: '#636b73', pattern: { kind: 'lines', vertical: true, step: .25 } },
};
export const ROOF_MATERIALS: Record<RoofFinish, FacadeMaterial & { flat: boolean }> = {
  tuiles: { label: 'Tuiles terre cuite', legend: 'tuiles terre cuite', fill: '#c7785a', ink: '#7a3b25', pattern: { kind: 'courses', course: .3, joint: .25 }, flat: false },
  ardoise: { label: 'Ardoise', legend: 'ardoise naturelle', fill: '#8b939c', ink: '#3d434a', pattern: { kind: 'courses', course: .2, joint: .3 }, flat: false },
  zinc: { label: 'Zinc à joints debout', legend: 'zinc à joints debout', fill: '#b3bac1', ink: '#596169', pattern: { kind: 'lines', vertical: true, step: .5 }, flat: false },
  'bac-acier': { label: 'Bac acier', legend: 'bac acier nervuré', fill: '#99a1a9', ink: '#4f565d', pattern: { kind: 'lines', vertical: true, step: .25 }, flat: false },
  vegetale: { label: 'Terrasse végétalisée', legend: 'toiture terrasse végétalisée', fill: '#a9bd8c', ink: '#5d7340', pattern: { kind: 'stipple', step: .3 }, flat: true },
  gravillons: { label: 'Terrasse gravillonnée', legend: 'toiture terrasse gravillonnée', fill: '#d2cfc8', ink: '#7b7871', pattern: { kind: 'stipple', step: .25 }, flat: true },
};
export const JOINERY: Record<JoineryFinish, { label: string; legend: string; frame: string; leaf: string }> = {
  blanc: { label: 'Blanches', legend: 'teinte blanche', frame: '#ffffff', leaf: '#f4f3ef' },
  gris: { label: 'Gris anthracite', legend: 'teinte gris anthracite', frame: '#3e4348', leaf: '#555b61' },
  bois: { label: 'Bois', legend: 'bois lasuré teinte naturelle', frame: '#9a6d43', leaf: '#b3875a' },
  noir: { label: 'Noires', legend: 'teinte noire', frame: '#202020', leaf: '#2e2e2e' },
};

/** Le revêtement du soubassement, de 50 cm au pied des murs du rez-de-chaussée. */
export const PLINTH_HEIGHT = .5;

/** L'enveloppe complète d'un bâtiment : les choix de l'utilisateur, sinon un enduit clair, des tuiles
 *  (ou une terrasse gravillonnée sur un toit plat) et des menuiseries blanches. Une couverture qui ne
 *  convient pas au toit choisi (des tuiles sur un toit plat) est remplacée par la valeur courante. */
export function resolveEnvelope(envelope: TraceEnvelope | undefined, roofKind: 'none' | 'flat' | 'gable' | undefined): Required<TraceEnvelope> {
  const flat = roofKind === 'flat', roof = envelope?.roof && ROOF_MATERIALS[envelope.roof]?.flat === flat ? envelope.roof : flat ? 'gravillons' : 'tuiles';
  return { walls: envelope?.walls && WALL_MATERIALS[envelope.walls] ? envelope.walls : 'enduit', plinth: envelope?.plinth === 'aucun' || (envelope?.plinth && WALL_MATERIALS[envelope.plinth]) ? envelope.plinth : 'aucun', roof, joinery: envelope?.joinery && JOINERY[envelope.joinery] ? envelope.joinery : 'blanc' };
}

export function validEnvelope(input: unknown): input is TraceEnvelope {
  const value = input as Record<string, unknown> | null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, item]) => item === undefined
    || (key === 'walls' && (WALL_FINISHES as readonly unknown[]).includes(item))
    || (key === 'plinth' && (item === 'aucun' || (WALL_FINISHES as readonly unknown[]).includes(item)))
    || (key === 'roof' && (ROOF_FINISHES as readonly unknown[]).includes(item))
    || (key === 'joinery' && (JOINERY_FINISHES as readonly unknown[]).includes(item)));
}

/** La hachure qu'une matière demande : `wall:brique`, `roof:tuiles`… */
export function materialOf(hatch: string): FacadeMaterial | undefined {
  const [family, key] = hatch.split(':');
  return family === 'wall' ? WALL_MATERIALS[key as WallFinish] : family === 'roof' ? ROOF_MATERIALS[key as RoofFinish] : undefined;
}

export interface HatchSegment { x1: number; y1: number; x2: number; y2: number }
type Point = [number, number];

/** Les intervalles d'une droite horizontale (ou verticale) qui sont à l'intérieur du polygone. */
function inside(polygon: Point[], value: number, vertical: boolean): Array<[number, number]> {
  const hits: number[] = [];
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [ax, ay] = vertical ? [polygon[i]![1], polygon[i]![0]] : polygon[i]!, [bx, by] = vertical ? [polygon[j]![1], polygon[j]![0]] : polygon[j]!;
    if ((ay > value) !== (by > value)) hits.push(ax + ((value - ay) * (bx - ax)) / (by - ay));
  }
  hits.sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  for (let index = 0; index + 1 < hits.length; index += 2) out.push([hits[index]!, hits[index + 1]!]);
  return out;
}
const noise = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** LA HACHURE d'une matière dans un polygone du papier (millimètres, y vers le bas). `mm` : millimètres
 *  de papier par mètre ; `origin` : le point du papier qui correspond au pied de la vue (u = 0, z = 0),
 *  pour que les assises se suivent d'un mur à l'autre. */
export function hatchSegments(material: FacadeMaterial, polygon: Point[], mm: number, origin: { x: number; y: number }): HatchSegment[] {
  if (polygon.length < 3) return [];
  const xs = polygon.map((p) => p[0]), ys = polygon.map((p) => p[1]);
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const out: HatchSegment[] = [], pattern = material.pattern, LIMIT = 6000;
  // Les lignes d'un pas `step` (mm), alignées sur l'origine, qui traversent la boîte.
  const steps = (from: number, to: number, start: number, step: number) => { const list: number[] = []; for (let k = Math.ceil((from - start) / step); start + k * step < to && list.length < 2000; k += 1) list.push(k); return list; };
  const horizontal = (y: number, from = -Infinity, to = Infinity) => { for (const [a, b] of inside(polygon, y, false)) { const x1 = Math.max(a, from), x2 = Math.min(b, to); if (x2 - x1 > .05) out.push({ x1, y1: y, x2, y2: y }); } };
  const vertical = (x: number, from = -Infinity, to = Infinity) => { for (const [a, b] of inside(polygon, x, true)) { const y1 = Math.max(a, from), y2 = Math.min(b, to); if (y2 - y1 > .05) out.push({ x1: x, y1, x2: x, y2 }); } };
  if (pattern.kind === 'stipple') {
    const step = Math.max(pattern.step * mm, 2.6);
    for (const i of steps(box.minX, box.maxX, origin.x, step)) for (const j of steps(box.minY, box.maxY, origin.y, step)) {
      const x = origin.x + (i + noise(i, j) * .8) * step, y = origin.y + (j + noise(j, i) * .8) * step;
      if (inside(polygon, y, false).some(([a, b]) => x > a + .2 && x < b - .2)) out.push({ x1: x, y1: y, x2: x + .25, y2: y + .1 });
      if (out.length > LIMIT) break;
    }
  } else if (pattern.kind === 'lines') {
    const step = Math.max(pattern.step * mm, 1.2);
    if (pattern.vertical) for (const k of steps(box.minX, box.maxX, origin.x, step)) vertical(origin.x + k * step);
    else for (const k of steps(box.minY, box.maxY, origin.y, step)) horizontal(origin.y + k * step);
  } else if (pattern.kind === 'panels') {
    const width = Math.max(pattern.width * mm, 6), height = Math.max(pattern.height * mm, 3);
    for (const k of steps(box.minY, box.maxY, origin.y, height)) horizontal(origin.y + k * height);
    for (const k of steps(box.minX, box.maxX, origin.x, width)) vertical(origin.x + k * width);
    // Les trous de banches, au tiers de chaque panneau.
    for (const i of steps(box.minX, box.maxX, origin.x, width)) for (const j of steps(box.minY, box.maxY, origin.y, height)) for (const [fx, fy] of [[1 / 3, .5], [2 / 3, .5]] as const) {
      const x = origin.x + (i + fx) * width, y = origin.y + (j + fy) * height;
      if (inside(polygon, y, false).some(([a, b]) => x > a + .3 && x < b - .3)) out.push({ x1: x - .12, y1: y, x2: x + .12, y2: y });
    }
  } else {
    const course = Math.max(pattern.course * mm, 1.3), joint = Math.max(pattern.joint * mm, course * 2.2);
    for (const k of steps(box.minY - course, box.maxY + course, origin.y, course)) {
      const y = origin.y + k * course, next = y - course;
      horizontal(y);
      // Joints verticaux de l'assise au-dessus : décalés d'une demi-brique une assise sur deux, irréguliers en pierre.
      const shift = pattern.irregular ? noise(k, 7) * joint : (Math.abs(k) % 2) * joint / 2;
      for (const i of steps(box.minX - joint, box.maxX + joint, origin.x + shift, joint)) {
        const x = origin.x + shift + i * joint + (pattern.irregular ? (noise(i, k) - .5) * joint * .5 : 0);
        vertical(x, next, y);
      }
      if (out.length > LIMIT) break;
    }
  }
  return out;
}
