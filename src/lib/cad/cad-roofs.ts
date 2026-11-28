// LES TOITURES DESSINÉES SUR LES PLANS D'ÉTAGE (ticket « DERET COMPLET : TOIT, PISCINE ET CONTEXTE »).
//
// Le correctif précédent avait raison de ne plus extruder en murs de 2,5 m les traits fins des
// calques de murs (jardinières, pergola, toitures vues d'en haut). Il avait tort de les JETER : sur
// le plan d'étage du dossier de recette, ces traits fins dessinent les toits du rez-de-chaussée —
// des rectangles à arêtiers (toit à pans) et des « TERRASSE NON ACCESSIBLE » (toit plat).
//
// Ce module est PUR. Il reçoit les traits VUS d'un niveau (en mètres, repère du plan du niveau),
// les mots écrits et les polygones fermés nommés, et rend des CANDIDATS de toiture : les faces que
// ces traits ferment, regroupées quand elles se touchent (les pans d'un même toit), classées par
// ce qui est écrit dedans puis par la présence d'arêtiers. Le niveau couvert, l'altitude et le
// filtre « au-dessus du bâtiment » sont posés ensuite, à l'assemblage (voir cad-building.ts).
import type { CadRoof, Coordinate, ProjectPlan } from "../../types/index.ts";
import type { SourceFidelity } from "../plan-import/source-fidelity.ts";
import { createGrid, dilate, erode, outsideOf, signedRingArea, stampPolygon, stampSegment, traceRings, type Grid } from "../building/grid.ts";
import type { LabelledPolygon } from "./cad-site.ts";
import { pointInPolygon, polygonArea } from "./cad-site.ts";

export const CAD_ROOF = {
  cellM: 0.1,
  /** Demi-épaisseur d'encre d'un trait vu, pour fermer les faces qu'il borde. */
  inkRadiusM: 0.06,
  minFaceM2: 1.5,
  minRoofM2: 4,
  /** Largeur moyenne (aire / demi-périmètre) sous laquelle une emprise est une BANDE — acrotère,
   *  muret, double trait de rive — et non un toit. */
  minMeanWidthM: 1,
  /** Deux faces séparées par un trait appartiennent au même toit : fermeture morphologique. */
  closeM: 0.25,
  /** Longueur d'arêtiers (traits obliques intérieurs) à partir de laquelle un toit est « à pans ». */
  diagonalMinM: 2,
  /** Pente SUPPOSÉE quand le dossier ne la cote pas : annoncée comme telle, jamais comme mesurée. */
  pitchAssumedDeg: 30,
  thicknessM: 0.25,
  /** Un toit à pans se dessine par ses PANS : au moins deux faces séparées par ses arêtiers. */
  minPanes: 2,
  /** Écart que les murs coupés du niveau du dessin ferment entre eux (seuil, joint, reprise de trait). */
  cutCloseM: 0.3,
  /** Part d'une face prise dans l'emprise que ces murs ferment au-delà de laquelle elle est une
   *  pièce du niveau qui porte le dessin, pas un toit du niveau inférieur. */
  interiorShare: 0.6,
};

/** LA FLÈCHE DE PENTE d'un toit plat : un long fût et, à un bout, une pointe faite de traits courts
 *  refermés sur lui à angle aigu. */
export const SLOPE_ARROW = { minShaftM: 1.5, maxBarbM: 2.5, maxBarbShare: 0.4, minAngleDeg: 3, maxAngleDeg: 35, joinM: 0.04 };

export interface RoofCandidateInput {
  /** Traits vus libres des calques de murs (mètres, repère du plan du niveau). */
  seenInk: Array<{ a: Coordinate; b: Coordinate }>;
  /** Les murs COUPÉS du niveau qui porte le dessin (faces et axes) : un toit du niveau inférieur
   *  bute contre eux, ils ferment donc son emprise — sans jamais être eux-mêmes un toit. */
  cutInk?: Array<{ a: Coordinate; b: Coordinate }>;
  /** Mots écrits sur le plan du niveau (mètres). */
  labels: Array<{ text: string; position: Coordinate }>;
  /** Polygones fermés nommés « TERRASSE… » du niveau (terrasse d'étage dessinée fermée). */
  labelledPolygons: LabelledPolygon[];
}

const TERRACE = /terrasse/i;
const NOT_ACCESSIBLE = /non\s+accessible|inaccessible/i;
/** « VIDE SUR SÉJOUR », « VIDE / JARDIN », « TRÉMIE » : à cet endroit le plan d'étage regarde le
 *  niveau inférieur à ciel ouvert. Ce n'est ni un toit ni une terrasse. */
const OPEN_VOID = /^\s*(vide\b|tr[ée]mie\b|void\b|open\s+to\s+below)/i;
/** « +3.45 Brut », « +4,50 » : la cote de niveau du dessus d'une dalle, écrite dans son emprise. */
const LEVEL_MARK = /^\+\s*(\d{1,2})[.,](\d{2})\s*m?\s*(brut|fini|ngf|nf|sf)?$/i;
/** La cote de niveau écrite parmi des mots — une seule valeur, sinon le toit n'est pas coté. */
const levelMarkOf = (texts: string[]): number | undefined => {
  const values = new Set<number>();
  for (const text of texts) { const match = LEVEL_MARK.exec(text.trim()); if (match) values.add(Number(`${match[1]}.${match[2]}`)); }
  return values.size === 1 ? [...values][0] : undefined;
};
/** Un jardin dessiné sur le plan d'étage est une toiture plantée, accessible. */
const ROOF_GARDEN = /jardin|v[ée]g[ée]talis/i;
const round = (value: number) => Math.round(value * 1000) / 1000;
const roundRing = (ring: Coordinate[]) => ring.map((point) => ({ x: round(point.x), y: round(point.y) }));

/** Composantes connexes (4-voisinage) d'un masque : un identifiant par cellule, 0 = hors masque. */
function components(grid: Grid, mask: Uint8Array): { labels: Int32Array; count: number; sizes: number[] } {
  const labels = new Int32Array(mask.length);
  const sizes: number[] = [0];
  let count = 0;
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || labels[start]) continue;
    count += 1;
    labels[start] = count;
    stack.push(start);
    let size = 0;
    while (stack.length) {
      const index = stack.pop() as number;
      size += 1;
      const col = index % grid.cols, row = (index - col) / grid.cols;
      const visit = (next: number) => { if (mask[next] && !labels[next]) { labels[next] = count; stack.push(next); } };
      if (col > 0) visit(index - 1);
      if (col < grid.cols - 1) visit(index + 1);
      if (row > 0) visit(index - grid.cols);
      if (row < grid.rows - 1) visit(index + grid.cols);
    }
    sizes.push(size);
  }
  return { labels, count, sizes };
}

const maskOf = (labels: Int32Array, id: number): Uint8Array => { const mask = new Uint8Array(labels.length); for (let index = 0; index < labels.length; index += 1) if (labels[index] === id) mask[index] = 1; return mask; };

/** Le plus grand anneau extérieur d'un masque, et ses trous. */
function ringOf(grid: Grid, mask: Uint8Array): { outer: Coordinate[]; holes: Coordinate[][] } | null {
  const { outers, holes } = traceRings(grid, mask, 0.05);
  const outer = outers.sort((first, second) => Math.abs(signedRingArea(second)) - Math.abs(signedRingArea(first)))[0];
  if (!outer || outer.length < 3) return null;
  return { outer: roundRing(outer), holes: holes.filter((hole) => pointInPolygon(hole[0], outer)).map(roundRing) };
}

/** Distance d'un point au bord d'un polygone. */
export function distanceToRing(point: Coordinate, ring: Coordinate[]): number {
  let best = Infinity;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index], b = ring[(index + 1) % ring.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));
    best = Math.min(best, Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)));
  }
  return best;
}

const centroidOf = (ring: Coordinate[]): Coordinate => ({ x: ring.reduce((sum, point) => sum + point.x, 0) / ring.length, y: ring.reduce((sum, point) => sum + point.y, 0) / ring.length });

/** UNE FLÈCHE DE PENTE N'EST PAS UN ARÊTIER. Sur un toit plat, l'architecte indique l'écoulement
 *  par de longues flèches, souvent en diagonale vers les descentes d'angle. Lues comme arêtiers,
 *  elles faisaient d'une toiture-terrasse un toit de tuiles à quatre pans (mesuré : 59 m de
 *  « flèches » sur l'aile d'une villa à toits plats, rendue sous un toit rouge). Une flèche se
 *  reconnaît à sa POINTE : au bout du fût, un trait court qui revient le long de lui à angle aigu.
 *  Un arêtier, lui, finit sur un angle du toit, entre deux égouts longs. Rend les indices des traits
 *  de flèche — fûts, pointes et le petit trait qui referme la pointe. */
export function slopeArrowInk(ink: Array<{ a: Coordinate; b: Coordinate }>): Set<number> {
  const arrows = new Set<number>();
  const length = (segment: { a: Coordinate; b: Coordinate }) => Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
  const near = (p: Coordinate, q: Coordinate) => Math.hypot(p.x - q.x, p.y - q.y) <= SLOPE_ARROW.joinM;
  const lengths = ink.map(length);
  // Les traits courts seuls peuvent être des pointes : la recherche reste linéaire sur les fûts.
  const short = ink.map((_, index) => index).filter((index) => lengths[index] >= 0.05 && lengths[index] <= SLOPE_ARROW.maxBarbM);
  ink.forEach((shaft, shaftIndex) => {
    const shaftLength = lengths[shaftIndex];
    if (shaftLength < SLOPE_ARROW.minShaftM) return;
    for (const [tip, tail] of [[shaft.a, shaft.b], [shaft.b, shaft.a]] as const) {
      const ux = (tail.x - tip.x) / shaftLength, uy = (tail.y - tip.y) / shaftLength;
      for (const barbIndex of short) {
        if (barbIndex === shaftIndex || lengths[barbIndex] > shaftLength * SLOPE_ARROW.maxBarbShare) continue;
        const barb = ink[barbIndex];
        const far = near(barb.a, tip) ? barb.b : near(barb.b, tip) ? barb.a : null;
        if (!far) continue;
        const cos = ((far.x - tip.x) * ux + (far.y - tip.y) * uy) / lengths[barbIndex];
        const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
        if (angle < SLOPE_ARROW.minAngleDeg || angle > SLOPE_ARROW.maxAngleDeg) continue;
        arrows.add(shaftIndex); arrows.add(barbIndex);
        // Le trait qui referme la pointe : du bout de la barbe jusqu'au fût.
        for (const closeIndex of short) {
          if (closeIndex === barbIndex || closeIndex === shaftIndex || lengths[closeIndex] > lengths[barbIndex]) continue;
          const closing = ink[closeIndex];
          const other = near(closing.a, far) ? closing.b : near(closing.b, far) ? closing.a : null;
          if (!other) continue;
          const along = (other.x - tip.x) * ux + (other.y - tip.y) * uy;
          const off = Math.abs(-(other.x - tip.x) * uy + (other.y - tip.y) * ux);
          if (along >= -SLOPE_ARROW.joinM && along <= shaftLength + SLOPE_ARROW.joinM && off <= SLOPE_ARROW.joinM * 2) arrows.add(closeIndex);
        }
      }
    }
  });
  return arrows;
}

/** Les toits candidats d'un niveau : ce que ses traits vus ferment, et ses terrasses nommées. */
export function cadRoofCandidates(input: RoofCandidateInput): CadRoof[] {
  const roofs: CadRoof[] = [];
  const finite = (segment: { a: Coordinate; b: Coordinate }) => Number.isFinite(segment.a.x) && Number.isFinite(segment.a.y) && Number.isFinite(segment.b.x) && Number.isFinite(segment.b.y);
  const drawn = input.seenInk.filter(finite);
  // Les flèches de pente sont une annotation : elles ne ferment aucune face et ne sont pas des arêtiers.
  const arrowIds = slopeArrowInk(drawn);
  const ink = drawn.filter((_, index) => !arrowIds.has(index));
  const cut = (input.cutInk ?? []).filter(finite);
  if (ink.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const segment of ink) for (const point of [segment.a, segment.b]) { minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x); minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y); }
    const grid = createGrid({ minX, minY, maxX, maxY }, CAD_ROOF.cellM, 1);
    const seenMask = new Uint8Array(grid.cols * grid.rows);
    for (const segment of ink) stampSegment(grid, seenMask, segment.a, segment.b, CAD_ROOF.inkRadiusM);
    // LES MURS COUPÉS FERMENT LES TOITS QUI BUTENT CONTRE EUX. Sans eux, le toit du rez-de-chaussée
    // restait ouvert du côté de l'étage et n'était jamais retrouvé (mesuré : seuls les toits
    // détachés du volume de l'étage sortaient, le corps principal restait à ciel ouvert).
    const cutMask = new Uint8Array(seenMask.length);
    for (const segment of cut) stampSegment(grid, cutMask, segment.a, segment.b, CAD_ROOF.inkRadiusM);
    const inkMask = new Uint8Array(seenMask.length);
    for (let index = 0; index < inkMask.length; index += 1) inkMask[index] = seenMask[index] || cutMask[index] ? 1 : 0;
    const outside = outsideOf(grid, inkMask);
    const enclosed = new Uint8Array(inkMask.length);
    for (let index = 0; index < enclosed.length; index += 1) enclosed[index] = inkMask[index] || outside[index] ? 0 : 1;
    const cellArea = grid.cell * grid.cell;
    const faces = components(grid, enclosed);
    // L'INTÉRIEUR DU NIVEAU QUI PORTE LE DESSIN : ce que ses propres murs coupés ferment. Une face
    // qui s'y trouve est une de ses pièces. La compter aux traits qui la bordent ne suffit pas : un
    // salon d'étage traversé de traits vus (garde-corps, trémie, banquette) passait pour une
    // terrasse, et recevait une dalle de toit posée sur son plancher.
    const interior = new Uint8Array(inkMask.length);
    if (cut.length > 0) {
      const walled = dilate(grid, cutMask, CAD_ROOF.cutCloseM);
      const beyond = outsideOf(grid, walled);
      for (let index = 0; index < interior.length; index += 1) interior[index] = beyond[index] ? 0 : 1;
    }
    const insideShare = new Float64Array(faces.count + 1);
    for (let index = 0; index < interior.length; index += 1) if (interior[index] && faces.labels[index]) insideShare[faces.labels[index]] += 1;
    // LES TERRASSES NOMMÉES dans un polygone fermé sont posées à part (plus bas) : le toit lu dans
    // les traits s'arrête à leur bord, pour que deux dalles ne se superposent jamais.
    const named = new Uint8Array(inkMask.length);
    const namedTerraces = input.labelledPolygons.filter((entry) => TERRACE.test(entry.label));
    for (const entry of namedTerraces) stampPolygon(grid, named, [entry.polygon]);
    const inNamedTerrace = (point: Coordinate) => namedTerraces.some((entry) => pointInPolygon(point, entry.polygon));
    const faceAt = (point: Coordinate): number => {
      const col = Math.floor((point.x - grid.minX) / grid.cell), row = Math.floor((point.y - grid.minY) / grid.cell);
      return col < 0 || row < 0 || col >= grid.cols || row >= grid.rows ? 0 : faces.labels[row * grid.cols + col];
    };
    // LES VIDES ÉCRITS : la face qui porte « VIDE … » est à ciel ouvert sur le niveau inférieur.
    const voidLabel = new Map<number, string>();
    for (const label of input.labels) { if (!OPEN_VOID.test(label.text)) continue; const face = faceAt(label.position); if (face && !voidLabel.has(face)) voidLabel.set(face, label.text.trim().replace(/\s+/g, " ")); }
    const faceIds = new Set<number>();
    for (let id = 1; id <= faces.count; id += 1) {
      if (faces.sizes[id] * cellArea < CAD_ROOF.minFaceM2) continue;
      if (voidLabel.has(id)) {
        const ring = ringOf(grid, maskOf(faces.labels, id));
        if (ring) roofs.push({
          id: `cad-roof-${roofs.length}`, kind: "flat", outline: ring.outer, elevationZ: 0, thickness: CAD_ROOF.thicknessM, pitchDegrees: null, pitchStatus: "flat",
          label: voidLabel.get(id) ?? null, areaM2: round(polygonArea(ring.outer)), status: "refused", open: true, confidence: 0.85,
          reason: `« ${voidLabel.get(id)} » écrit dans cette emprise : vide sur le niveau inférieur, à ciel ouvert — ni toit ni terrasse.`,
        });
        continue;
      }
      // Une pièce du niveau qui porte le dessin, fermée par ses propres murs : pas un toit.
      if (insideShare[id] / faces.sizes[id] > CAD_ROOF.interiorShare) continue;
      faceIds.add(id);
    }
    // Les faces gardées, fermées entre elles : chaque composante est un toit, ses faces ses pans.
    const kept = new Uint8Array(inkMask.length);
    for (let index = 0; index < kept.length; index += 1) if (faceIds.has(faces.labels[index]) && !named[index]) kept[index] = 1;
    const groups = components(grid, dilate(grid, kept, CAD_ROOF.closeM));
    const facesByGroup = new Map<number, Set<number>>();
    for (let index = 0; index < kept.length; index += 1) if (kept[index]) { const group = groups.labels[index]; const set = facesByGroup.get(group) ?? new Set<number>(); set.add(faces.labels[index]); facesByGroup.set(group, set); }
    for (const [group, members] of facesByGroup) {
      const groupMask = erode(grid, maskOf(groups.labels, group), CAD_ROOF.closeM);
      const ring = ringOf(grid, groupMask);
      if (!ring) continue;
      const areaM2 = round(polygonArea(ring.outer) - ring.holes.reduce((sum, hole) => sum + polygonArea(hole), 0));
      if (areaM2 < CAD_ROOF.minRoofM2) continue;
      let perimeter = 0;
      for (let index = 0; index < ring.outer.length; index += 1) { const a = ring.outer[index], b = ring.outer[(index + 1) % ring.outer.length]; perimeter += Math.hypot(b.x - a.x, b.y - a.y); }
      const meanWidth = areaM2 / (perimeter / 2);
      const narrow = meanWidth < CAD_ROOF.minMeanWidthM;
      const panes = [...members].map((face) => ringOf(grid, maskOf(faces.labels, face))?.outer).filter((pane): pane is Coordinate[] => !!pane && pane.length >= 3);
      // Les traits OBLIQUES intérieurs : les arêtiers d'un toit à pans. Un trait est intérieur quand
      // son milieu est nettement à l'intérieur du contour du toit.
      let diagonal = 0;
      for (const segment of ink) {
        const middle = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
        if (!pointInPolygon(middle, ring.outer) || distanceToRing(middle, ring.outer) < 0.3) continue;
        const angle = Math.abs(((Math.atan2(segment.b.y - segment.a.y, segment.b.x - segment.a.x) * 180) / Math.PI) % 90);
        const oblique = Math.min(angle, 90 - angle);
        if (oblique >= 20 && oblique <= 70) diagonal += Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
      }
      // Les mots écrits dans les faces de CE toit — ceux d'une terrasse nommée lui appartiennent.
      const inside = (pattern: RegExp) => input.labels.filter((label) => pattern.test(label.text) && !inNamedTerrace(label.position) && (members.has(faceAt(label.position)) || (!faceAt(label.position) && pointInPolygon(label.position, ring.outer)))).map((label) => label.text.trim().replace(/\s+/g, " "));
      const terraces = inside(TERRACE);
      // « NON ACCESSIBLE » est le plus précis des deux mots : il l'emporte quand le toit porte les deux.
      const terraceLabel = terraces.find((text) => NOT_ACCESSIBLE.test(text)) ?? terraces[0] ?? null;
      const gardenLabel = terraceLabel ? null : inside(ROOF_GARDEN)[0] ?? null;
      const label = terraceLabel ?? gardenLabel;
      const levelMark = levelMarkOf(input.labels.filter((entry) => !inNamedTerrace(entry.position) && members.has(faceAt(entry.position))).map((entry) => entry.text));
      // UN TOIT À PANS SE DESSINE PAR SES PANS : ses arêtiers le découpent en faces. Des obliques qui
      // ne séparent rien — repères, flèches sans pointe, calepinage — ne font pas un toit de tuiles.
      const pitched = !label && diagonal >= CAD_ROOF.diagonalMinM && panes.length >= CAD_ROOF.minPanes;
      const kind: CadRoof["kind"] = label ? (terraceLabel && NOT_ACCESSIBLE.test(terraceLabel) ? "flat" : "terrace") : pitched ? "pitched" : "flat";
      roofs.push({
        id: `cad-roof-${roofs.length}`, kind, outline: ring.outer, holes: ring.holes.length ? ring.holes : undefined,
        panes: kind === "pitched" ? panes : undefined, elevationZ: 0, thickness: CAD_ROOF.thicknessM,
        pitchDegrees: kind === "pitched" ? CAD_ROOF.pitchAssumedDeg : null, pitchStatus: kind === "pitched" ? "assumed" : "flat",
        label, areaM2, ...(levelMark === undefined || kind === "pitched" ? {} : { levelMark }), status: narrow ? "refused" : "kept", confidence: label ? 0.85 : kind === "pitched" ? 0.75 : 0.6,
        reason: narrow ? `Bande de ${meanWidth.toFixed(1)} m de large en moyenne entre deux traits vus : acrotère, muret ou rive, pas un toit.` : label
          ? `« ${label} » écrit dans une emprise fermée par des traits vus du plan d'étage : ${gardenLabel ? "toiture plantée" : kind === "terrace" ? "terrasse" : "toit plat"}.`
          : kind === "pitched"
            ? `Emprise fermée par des traits vus, découpée en ${panes.length} pans par ${Math.round(diagonal)} m d'arêtiers : toit à pans (pente supposée ${CAD_ROOF.pitchAssumedDeg}°, non cotée).`
            : arrowIds.size > 0 && drawn.some((segment, index) => arrowIds.has(index) && pointInPolygon({ x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 }, ring.outer))
              ? "Emprise fermée par des traits vus du plan d'étage, avec ses flèches de pente : toit plat."
              : "Emprise fermée par des traits vus du plan d'étage, sans arêtier ni mot : toit plat.",
      });
    }
  }
  // Les TERRASSES NOMMÉES dans un polygone fermé (dessinées à part, sur un calque d'aménagement).
  // Le toit lu dans les traits a été arrêté à leur bord : elles ne le doublent jamais.
  for (const entry of input.labelledPolygons) {
    if (!TERRACE.test(entry.label)) continue;
    const levelMark = levelMarkOf(input.labels.filter((label) => pointInPolygon(label.position, entry.polygon)).map((label) => label.text));
    roofs.push({
      id: `cad-roof-${roofs.length}`, kind: NOT_ACCESSIBLE.test(entry.label) ? "flat" : "terrace", outline: entry.polygon, elevationZ: 0, thickness: CAD_ROOF.thicknessM,
      pitchDegrees: null, pitchStatus: "flat", label: entry.label, areaM2: entry.areaM2, ...(levelMark === undefined ? {} : { levelMark }), status: "kept", confidence: 0.85,
      reason: `« ${entry.label} » écrit dans un polygone fermé du plan d'étage : ${NOT_ACCESSIBLE.test(entry.label) ? "toit plat" : "terrasse"}.`,
    });
  }
  return roofs;
}

/** Enveloppe convexe (chaîne monotone), pour dire si un toit est AU-DESSUS d'un niveau. */
export function convexHullOf(points: Coordinate[]): Coordinate[] {
  const sorted = [...points].filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)).sort((first, second) => first.x - second.x || first.y - second.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Coordinate, a: Coordinate, b: Coordinate) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Coordinate[] = [];
  for (const point of sorted) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop(); lower.push(point); }
  const upper: Coordinate[] = [];
  for (const point of [...sorted].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop(); upper.push(point); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Part de l'emprise de `ring` qui tombe dans `other`, sondée sur une grille de points intérieurs. */
export function overlapShare(ring: Coordinate[], other: Coordinate[]): number {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of ring) { minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x); minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y); }
  if (!Number.isFinite(minX)) return 0;
  const step = Math.max(0.2, Math.max(maxX - minX, maxY - minY) / 24);
  let inside = 0, shared = 0;
  for (let x = minX + step / 2; x < maxX; x += step) for (let y = minY + step / 2; y < maxY; y += step) {
    if (!pointInPolygon({ x, y }, ring)) continue;
    inside += 1;
    if (pointInPolygon({ x, y }, other)) shared += 1;
  }
  return inside === 0 ? 0 : shared / inside;
}

export interface RoofPlacementLevel { id: string; elevationZ: number; walls: Array<{ start: Coordinate; end: Coordinate }>; rooms: Coordinate[][];
  /** Altitude du haut des murs du niveau (mètres). Un toit se pose DESSUS — pas vingt centimètres
   *  plus haut, au plancher du niveau suivant, où il flottait au-dessus des murs qu'il couvre. */
  wallTopZ?: number }

/** POSE LES TOITS SUR LE BÂTIMENT : chaque candidat dessiné sur un niveau couvre le niveau juste
 *  en dessous, à l'altitude de ce niveau. Un candidat hors de l'emprise du niveau couvert (pergola,
 *  allée) ou sous le plancher du niveau qui le dessine est REFUSÉ, avec sa raison. */
export function placeCadRoofs(roofs: CadRoof[], levels: RoofPlacementLevel[]): CadRoof[] {
  const ordered = [...levels].sort((first, second) => first.elevationZ - second.elevationZ);
  const placed: CadRoof[] = [];
  for (const roof of roofs) {
    // Un vide écrit garde le niveau qu'il laisse à ciel ouvert : la couverture déduite s'y arrête.
    if (roof.status === "refused") {
      const voidOn = roof.open ? ordered.find((level) => level.id === roof.drawnOnLevelId) : undefined;
      const under = voidOn ? [...ordered].reverse().find((level) => level.elevationZ < voidOn.elevationZ) : undefined;
      placed.push(under ? { ...roof, levelId: under.id, elevationZ: round(voidOn!.elevationZ) } : roof);
      continue;
    }
    const drawnOn = ordered.find((level) => level.id === roof.drawnOnLevelId);
    if (!drawnOn) { placed.push({ ...roof, status: "refused", reason: `${roof.reason} Niveau du dessin inconnu.` }); continue; }
    const below = [...ordered].reverse().find((level) => level.elevationZ < drawnOn.elevationZ);
    if (!below) { placed.push({ ...roof, status: "refused", reason: `${roof.reason} Dessiné sur le niveau le plus bas : rien à couvrir en dessous (aménagement extérieur).` }); continue; }
    const hull = convexHullOf(below.walls.flatMap((wall) => [wall.start, wall.end]));
    const samples = [...roof.outline, centroidOf(roof.outline)];
    const over = hull.length >= 3 ? samples.filter((point) => pointInPolygon(point, hull) || distanceToRing(point, hull) <= 1.5).length / samples.length : 0;
    if (over < 0.6) { placed.push({ ...roof, status: "refused", reason: `${roof.reason} Hors de l'emprise du niveau « ${below.id} » (${Math.round(over * 100)} % au-dessus) : aménagement extérieur, pas une toiture.` }); continue; }
    const under = drawnOn.rooms.length ? samples.filter((point) => drawnOn.rooms.some((room) => pointInPolygon(point, room))).length / samples.length : 0;
    if (under >= 0.7) { placed.push({ ...roof, status: "refused", reason: `${roof.reason} Sous le plancher du niveau qui le dessine : ce n'est pas un toit visible.` }); continue; }
    // Un doublon RECOUVRE le toit déjà retenu. Deux toits emboîtés — une terrasse en L et le toit
    // planté qui l'entoure — ont chacun leur centre dans le contour de l'autre sans se recouvrir.
    if (placed.some((other) => other.status === "kept" && overlapShare(roof.outline, other.outline) >= 0.6 && overlapShare(other.outline, roof.outline) >= 0.6)) { placed.push({ ...roof, status: "refused", reason: `${roof.reason} Doublon d'un toit déjà retenu.` }); continue; }
    // L'ALTITUDE : posé sur le haut des murs couverts — ou, quand le plan COTE ce toit (« +3.45
    // Brut » écrit dans son emprise), le dessus de sa dalle à cette cote : les murs qui le dépassent
    // deviennent alors ses acrotères, comme sur le dessin.
    const seat = Math.min(drawnOn.elevationZ, below.wallTopZ ?? drawnOn.elevationZ);
    const marked = roof.levelMark !== undefined && roof.levelMark - roof.thickness >= below.elevationZ + 1.8 && roof.levelMark <= drawnOn.elevationZ + 2.5 ? roof.levelMark - roof.thickness : null;
    placed.push({ ...roof, levelId: below.id, elevationZ: round(marked ?? seat), status: "kept" });
  }
  return placed;
}

/** Pose (ou repose) les toits d'un plan assemblé sur ses niveaux tels qu'ils sont maintenant. */
export function replaceCadRoofs(plan: ProjectPlan): ProjectPlan {
  if (!plan.cadRoofs || plan.cadRoofs.length === 0) return plan;
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  return { ...plan, cadRoofs: placeCadRoofs(plan.cadRoofs, plan.levels.map((level) => ({
    id: level.id, elevationZ: level.elevationZ * (level.unit === "mm" ? 0.001 : level.unit === "cm" ? 0.01 : 1),
    wallTopZ: (level.elevationZ + level.height) * (level.unit === "mm" ? 0.001 : level.unit === "cm" ? 0.01 : 1),
    walls: plan.walls.filter((wall) => wall.levelId === level.id).map((wall) => ({ start: { x: wall.start.x * metre, y: wall.start.y * metre }, end: { x: wall.end.x * metre, y: wall.end.y * metre } })),
    rooms: plan.rooms.filter((room) => room.levelId === level.id).flatMap((room) => (room.polygon && room.polygon.length >= 3 ? [room.polygon.map((point) => ({ x: point.x * metre, y: point.y * metre }))] : [])),
  }))) };
}

/** Ce qui est affiché et jugé : les toits retenus, par niveau couvert. */
export const keptRoofs = (roofs: CadRoof[] | undefined): CadRoof[] => (roofs ?? []).filter((roof) => roof.status === "kept");

/** LES VERDICTS SÉPARÉS d'une planche CAD (ticket « DERET COMPLET ») : la structure (déjà jugée niveau
 *  par niveau), la toiture lue sur les plans d'étage, la piscine et le site. Un dessin qui montre des
 *  toits ou une piscine que le modèle n'a pas est un modèle qui NE CORRESPOND PAS au dossier — dit tel
 *  quel, jamais tu. Ne s'applique qu'aux plans issus d'une planche CAD (ceux qui portent `cadRoofs`). */
export function withCoverageFidelity(plan: ProjectPlan): ProjectPlan {
  const fidelity = plan.sourceFidelity;
  if (!fidelity || plan.cadRoofs === undefined) return plan;
  const kept = keptRoofs(plan.cadRoofs);
  const refused = plan.cadRoofs.filter((roof) => roof.status === "refused").length;
  const pitched = kept.filter((roof) => roof.kind === "pitched").length;
  const roofPart = plan.cadRoofs.length === 0
    ? { name: "roof" as const, status: "none" as const, summary: "toiture : aucun toit dessiné sur les plans d'étage" }
    : kept.length > 0
      ? { name: "roof" as const, status: "faithful" as const, summary: `toiture : ${kept.length} toit(s) lu(s) sur les plans d'étage (${pitched} à pans, ${kept.length - pitched} plat(s)/terrasse(s), ${Math.round(kept.reduce((sum, roof) => sum + roof.areaM2, 0))} m²)${refused ? `, ${refused} tracé(s) écarté(s) hors du bâtiment` : ""}` }
      : { name: "roof" as const, status: "mismatch" as const, summary: `toiture : ${plan.cadRoofs.length} emprise(s) de toit dessinée(s) sur les plans d'étage, aucune posée sur le bâtiment` };
  const site = plan.site;
  const pools = site?.pools ?? [];
  const missingPools = (site?.refused ?? []).filter((entry) => /piscine|bassin/i.test(entry.label) && !/plage/i.test(entry.label)).length;
  const sitePart = !site
    ? { name: "site" as const, status: "none" as const, summary: "site : rien de nommé autour du bâtiment" }
    : pools.length === 0 && missingPools > 0
      ? { name: "site" as const, status: "mismatch" as const, summary: `site : « piscine » ou « bassin » écrit ${missingPools} fois sur le plan, aucun bassin délimité retrouvé` }
      : { name: "site" as const, status: "faithful" as const, summary: `site : ${pools.length} bassin(s)${pools.some((pool) => /piscine/i.test(pool.label ?? "")) ? ` dont la piscine (${pools.filter((pool) => /piscine/i.test(pool.label ?? "")).map((pool) => `${pool.length} × ${pool.width} m`).join(", ")})` : ""}, ${site.surfaces.filter((surface) => surface.kind === "terrace").length} terrasse(s), ${site.surfaces.filter((surface) => surface.kind === "lawn").length} jardin(s)${site.parcel ? ", parcelle délimitée" : ", parcelle non délimitée"}` };
  const parts: NonNullable<SourceFidelity["parts"]> = [{ name: "structure", status: fidelity.status, summary: fidelity.summary ?? fidelity.message }, roofPart, sitePart];
  const failing = parts.filter((part) => part.status === "mismatch" && part.name !== "structure");
  const status = failing.length > 0 ? "mismatch" : fidelity.status;
  const reasons = [...fidelity.reasons, ...failing.map((part) => part.summary)];
  return { ...plan, sourceFidelity: { ...fidelity, status, reasons, parts, message: status === "faithful" ? fidelity.message : `Le modèle ne correspond pas au dossier : ${reasons.join(" ; ")}` } };
}
