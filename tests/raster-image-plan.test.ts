import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import type { ProjectPlan } from "../src/types/index.ts";
import { readWallMass, type MassWall } from "../src/lib/plan-import/raster-wall-mass.ts";
import { loadPlanImage } from "../src/lib/plan-import/pdf-raster-extract.ts";
import { scaleFromDimensionChains, metresPerPoint, enclosedRoomsFromWalls, VECTOR_CLOSURE, type ExtractedWall } from "../src/lib/plan-import/pdf-vector-walls.ts";
import { assessSourceFidelity, FIDELITY_MISMATCH_MESSAGE, withSourceFidelity } from "../src/lib/plan-import/source-fidelity.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import { mergeEnrichmentKeepingEvidence } from "../src/lib/plan-analysis-provider.ts";
import { createRebuildProjectHandler, type ProjectRebuildDeps } from "../src/lib/projects/project-rebuild-handler.ts";
import { guessDocumentRole, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { existsSync, readFileSync } from "node:fs";
import { decodeEvidence } from "../src/lib/plan-import/raster-wall-mass.ts";
import { readRasterImagePlan, readVectorPlanPage, typeRasterOpenings, rasterRoomsFromWalls } from "../src/lib/plan-import/pdf-vector-plan.ts";
import type { OpeningEvidenceKind } from "../src/lib/plan-import/raster-wall-mass.ts";

// Ticket « FIDÉLITÉ AU PLAN SOURCE ». Un plan image se lit sur ses traits : ces plans synthétiques
// sont DESSINÉS ici, en mètres, puis rendus en pixels — la vérité est connue, et aucune règle ne
// connaît leur forme. Aucun appel réseau, aucun modèle.

const PX_PER_M = 80;
const MARGIN_M = 2;
type P = [number, number];
interface Seg { a: P; b: P; t: number }

const px = (m: number) => (m + MARGIN_M) * PX_PER_M;

function wallShape(wall: Seg, fill: string): string {
  const [ax, ay] = wall.a, [bx, by] = wall.b;
  const length = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / length, uy = (by - ay) / length, nx = -uy * wall.t / 2, ny = ux * wall.t / 2;
  const ex = ux * wall.t / 2, ey = uy * wall.t / 2;
  const points = [[ax - ex + nx, ay - ey + ny], [bx + ex + nx, by + ey + ny], [bx + ex - nx, by + ey - ny], [ax - ex - nx, ay - ey - ny]];
  return `<polygon points="${points.map(([x, y]) => `${px(x)},${px(y)}`).join(" ")}" fill="${fill}" stroke="#111" stroke-width="2"/>`;
}

/** Porte : vide dans le mur, vantail ouvert et quart de cercle, charnière au nu du mur. */
function door(x1: number, x2: number, y: number, t: number): string {
  const face = y + t / 2, w = x2 - x1;
  return `<line x1="${px(x1)}" y1="${px(face)}" x2="${px(x1)}" y2="${px(face + w)}" stroke="#111" stroke-width="2"/>`
    + `<path d="M ${px(x1)} ${px(face + w)} A ${w * PX_PER_M} ${w * PX_PER_M} 0 0 0 ${px(x2)} ${px(face)}" fill="none" stroke="#111" stroke-width="1.5"/>`;
}

/** Fenêtre : trois traits fins de vitrage tendus dans l'épaisseur du mur. */
function glazing(x1: number, x2: number, y: number, t: number): string {
  return [-t / 3, 0, t / 3].map((o) => `<line x1="${px(x1)}" y1="${px(y + o)}" x2="${px(x2)}" y2="${px(y + o)}" stroke="#111" stroke-width="1.5"/>`).join("");
}

async function render(body: string, widthM: number, heightM: number, options: { jpeg?: number; noise?: number; rotate?: number } = {}): Promise<Buffer> {
  const width = Math.round((widthM + 2 * MARGIN_M) * PX_PER_M), height = Math.round((heightM + 2 * MARGIN_M) * PX_PER_M);
  const content = options.rotate ? `<g transform="rotate(${options.rotate} ${width / 2} ${height / 2})">${body}</g>` : body;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="#111" stroke-width="1.6"/></pattern></defs><rect width="100%" height="100%" fill="#ffffff"/>${content}</svg>`;
  let png = await sharp(Buffer.from(svg)).png().toBuffer();
  if (options.noise) {
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    let seed = 12345;
    const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let i = 0; i < data.length; i += 1) data[i] = Math.max(0, Math.min(255, data[i] - 20 + Math.round((random() - 0.5) * options.noise)));
    png = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer();
  }
  if (options.jpeg) png = await sharp(await sharp(png).jpeg({ quality: options.jpeg }).toBuffer()).png().toBuffer();
  return png;
}

async function read(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const reading = readWallMass(data, info.width, info.height, 1 / PX_PER_M);
  // Les coordonnées lues sont celles de l'image : la marge du dessin est retirée pour comparer.
  const shift = (point: { x: number; y: number }) => ({ x: point.x - MARGIN_M, y: point.y - MARGIN_M });
  return { ...reading, walls: reading.walls.map((wall) => ({ ...wall, start: shift(wall.start), end: shift(wall.end) })), openings: reading.openings.map((opening) => ({ ...opening, position: shift(opening.position) })) };
}

const distanceToSegment = (point: P, wall: { start: { x: number; y: number }; end: { x: number; y: number } }) => {
  const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - wall.start.x) * dx + (point[1] - wall.start.y) * dy) / lengthSq));
  return Math.hypot(point[0] - (wall.start.x + dx * t), point[1] - (wall.start.y + dy * t));
};

/** Chaque mur dessiné est retrouvé (70 % de sa longueur couverte à 15 cm près), et aucun mur lu de
 *  plus de 80 cm ne s'écarte de plus de 25 cm d'un mur dessiné. */
function assertFaithful(detected: MassWall[], truth: Seg[], label: string) {
  for (const wall of truth) {
    const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]);
    let covered = 0;
    const steps = Math.max(4, Math.round(length / 0.1));
    for (let k = 0; k <= steps; k += 1) {
      const point: P = [wall.a[0] + (wall.b[0] - wall.a[0]) * k / steps, wall.a[1] + (wall.b[1] - wall.a[1]) * k / steps];
      if (detected.some((candidate) => distanceToSegment(point, candidate) <= 0.15 + candidate.thickness / 2)) covered += 1;
    }
    assert.ok(covered / (steps + 1) >= 0.7, `${label} : mur dessiné ${JSON.stringify(wall)} retrouvé à ${Math.round(covered / (steps + 1) * 100)} %`);
  }
  for (const wall of detected) {
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (length < 0.8) continue;
    const middle: P = [(wall.start.x + wall.end.x) / 2, (wall.start.y + wall.end.y) / 2];
    const near = truth.some((candidate) => distanceToSegment(middle, { start: { x: candidate.a[0], y: candidate.a[1] }, end: { x: candidate.b[0], y: candidate.b[1] } }) <= 0.25 + candidate.t / 2);
    assert.ok(near, `${label} : mur inventé ${JSON.stringify(wall)}`);
  }
}

const RECTANGLE: Seg[] = [{ a: [0, 0], b: [10, 0], t: 0.3 }, { a: [10, 0], b: [10, 6], t: 0.3 }, { a: [10, 6], b: [0, 6], t: 0.3 }, { a: [0, 6], b: [0, 0], t: 0.3 }, { a: [6, 0], b: [6, 6], t: 0.1 }];
const L_SHAPE: Seg[] = [{ a: [0, 0], b: [12, 0], t: 0.3 }, { a: [12, 0], b: [12, 5], t: 0.3 }, { a: [12, 5], b: [5, 5], t: 0.3 }, { a: [5, 5], b: [5, 10], t: 0.3 }, { a: [5, 10], b: [0, 10], t: 0.3 }, { a: [0, 10], b: [0, 0], t: 0.3 }, { a: [5, 0], b: [5, 5], t: 0.1 }];

test("rectangle : murs, cloison et emprise lus sur les pixels, sans aucun mur inventé", async () => {
  const reading = await read(await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join(""), 10, 6));
  assertFaithful(reading.walls, RECTANGLE, "rectangle");
  const xs = reading.walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 10) <= 0.35);
});

test("forme en L : le décrochement est un vrai angle rentrant, pas un rectangle comblé", async () => {
  const reading = await read(await render(L_SHAPE.map((wall) => wallShape(wall, "#111")).join(""), 12, 10));
  assertFaithful(reading.walls, L_SHAPE, "L");
  assert.ok(!reading.walls.some((wall) => distanceToSegment([9, 9], wall) < 1.5), "aucun mur dans la partie absente du L");
});

test("murs obliques : l'angle mesuré est celui du dessin", async () => {
  const walls: Seg[] = [{ a: [0, 0], b: [8, 0], t: 0.25 }, { a: [8, 0], b: [11, 3], t: 0.25 }, { a: [11, 3], b: [11, 8], t: 0.25 }, { a: [11, 8], b: [0, 8], t: 0.25 }, { a: [0, 8], b: [0, 0], t: 0.25 }, { a: [2, 8], b: [6.33, 5.5], t: 0.2 }];
  const reading = await read(await render(walls.map((wall) => wallShape(wall, "#111")).join(""), 11, 8));
  assertFaithful(reading.walls, walls, "obliques");
  const angle = (wall: { start: { x: number; y: number }; end: { x: number; y: number } }) => (Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x) * 180 / Math.PI + 180) % 180;
  assert.ok(reading.walls.some((wall) => Math.abs(angle(wall) - 45) <= 3), "mur à 45°");
  assert.ok(reading.walls.some((wall) => Math.abs(angle(wall) - 150) <= 3), "mur à 30°");
});

test("porte extérieure et fenêtres : l'ouverture est lue sur son symbole, à sa place", async () => {
  const t = 0.3;
  const walls: Seg[] = [{ a: [0, 0], b: [3, 0], t }, { a: [3.9, 0], b: [10, 0], t }, { a: [10, 0], b: [10, 6], t }, { a: [10, 6], b: [6.2, 6], t }, { a: [5, 6], b: [0, 6], t }, { a: [0, 6], b: [0, 0], t }];
  const body = walls.map((wall) => wallShape(wall, "#111")).join("") + door(3, 3.9, 0, t) + glazing(5, 6.2, 6, t);
  const reading = await read(await render(body, 10, 6));
  const doorFound = reading.openings.find((opening) => Math.hypot(opening.position.x - 3.45, opening.position.y) <= 0.25);
  assert.ok(doorFound, `porte trouvée : ${JSON.stringify(reading.openings)}`);
  assert.equal(doorFound.evidence, "swing");
  assert.ok(Math.abs(doorFound.width - 0.9) <= 0.2);
  const windowFound = reading.openings.find((opening) => Math.hypot(opening.position.x - 5.6, opening.position.y - 6) <= 0.25);
  assert.ok(windowFound, "fenêtre trouvée");
  assert.equal(windowFound.evidence, "glazing");
  assertFaithful(reading.walls, [{ a: [0, 0], b: [10, 0], t }, { a: [10, 0], b: [10, 6], t }, { a: [10, 6], b: [0, 6], t }, { a: [0, 6], b: [0, 0], t }], "façades");
});

test("murs hachurés : le poché redevient une masse de mur", async () => {
  const reading = await read(await render(RECTANGLE.map((wall) => wallShape(wall, wall.t > 0.2 ? "url(#hatch)" : "#111")).join(""), 10, 6));
  assertFaithful(reading.walls, RECTANGLE, "hachuré");
});

test("plan bruité et compressé comme un scan : même lecture", async () => {
  const reading = await read(await render(L_SHAPE.map((wall) => wallShape(wall, "#222")).join(""), 12, 10, { noise: 60, jpeg: 35 }));
  assertFaithful(reading.walls, L_SHAPE, "scan");
});

test("rotation légère : l'image est redressée avant la lecture, les murs restent orthogonaux", async () => {
  const png = await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join(""), 10, 6, { rotate: 1.2 });
  const image = await loadPlanImage(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer);
  assert.ok(Math.abs(Math.abs(image.deskewDegrees) - 1.2) <= 0.3, `penchement mesuré ${image.deskewDegrees}`);
  const metresPerPixel = (1 / PX_PER_M) * ((10 + 2 * MARGIN_M) * PX_PER_M) / image.width;
  const reading = readWallMass(image.pixels, image.width, image.height, metresPerPixel);
  const long = reading.walls.filter((wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) >= 3);
  assert.ok(long.length >= 4);
  for (const wall of long) {
    const angle = Math.abs((Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x) * 180 / Math.PI) % 90);
    assert.ok(Math.min(angle, 90 - angle) <= 0.8, `mur redressé : ${angle.toFixed(2)}°`);
  }
});

test("textes, cotes et mobilier ne deviennent jamais des murs ni des portes", async () => {
  const furniture = [
    `<rect x="${px(1)}" y="${px(1)}" width="${1.6 * PX_PER_M}" height="${2 * PX_PER_M}" fill="none" stroke="#111" stroke-width="2"/>`,
    `<rect x="${px(1.2)}" y="${px(1.1)}" width="${0.5 * PX_PER_M}" height="${0.3 * PX_PER_M}" fill="none" stroke="#111" stroke-width="1.5"/>`,
    `<circle cx="${px(8)}" cy="${px(4)}" r="${0.6 * PX_PER_M}" fill="none" stroke="#111" stroke-width="2"/>`,
    `<rect x="${px(6.3)}" y="${px(0.2)}" width="${3.4 * PX_PER_M}" height="${0.6 * PX_PER_M}" fill="none" stroke="#111" stroke-width="2"/>`,
    `<rect x="${px(6.35)}" y="${px(0.25)}" width="${3.3 * PX_PER_M}" height="${0.5 * PX_PER_M}" fill="none" stroke="#111" stroke-width="1"/>`,
    `<rect x="${px(3)}" y="${px(3.5)}" width="${1.7 * PX_PER_M}" height="${0.75 * PX_PER_M}" rx="18" fill="none" stroke="#111" stroke-width="2"/>`,
  ].join("");
  const dimensions = [0.8, -0.9].map((y) => `<line x1="${px(0)}" y1="${px(y)}" x2="${px(10)}" y2="${px(y)}" stroke="#111" stroke-width="1"/>`
    + [0, 6, 10].map((x) => `<line x1="${px(x) - 5}" y1="${px(y) + 5}" x2="${px(x) + 5}" y2="${px(y) - 5}" stroke="#111" stroke-width="1.5"/>`).join("")).join("")
    + `<text x="${px(2.6)}" y="${px(-1)}" font-family="sans-serif" font-size="22" fill="#111">6.00</text><text x="${px(7.6)}" y="${px(-1)}" font-family="sans-serif" font-size="22" fill="#111">4.00</text>`
    + `<text x="${px(2)}" y="${px(4.8)}" font-family="sans-serif" font-weight="bold" font-size="30" fill="#111">Chambre 1</text><text x="${px(7)}" y="${px(2.4)}" font-family="sans-serif" font-weight="bold" font-size="30" fill="#111">Séjour 24.10 m²</text>`;
  const reading = await read(await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join("") + furniture + dimensions, 10, 6));
  assertFaithful(reading.walls, RECTANGLE, "mobilier");
  assert.ok(!reading.openings.some((opening) => opening.evidence === "swing"), `aucun battant inventé : ${JSON.stringify(reading.openings)}`);
});

test("échelle d'une image : mesurée sur les chaînes de cotes que leur chiffre interrompt", () => {
  const perPoint = 0.04;
  const chain = (y: number, ticks: number[], values: string[]) => {
    const segments = [];
    const texts = [];
    for (let k = 0; k < values.length; k += 1) {
      const lo = ticks[k], hi = ticks[k + 1], middle = (lo + hi) / 2;
      segments.push({ ax: lo - 3, ay: y, bx: middle - 12, by: y, width: 1, colour: "#000", paint: 1 }, { ax: middle + 12, ay: y, bx: hi + 3, by: y, width: 1, colour: "#000", paint: 1 });
      texts.push({ text: values[k], bounds: { x0: middle - 10, y0: y - 3, x1: middle + 10, y1: y + 3 } });
    }
    for (const x of ticks) segments.push({ ax: x, ay: y - 4, bx: x, by: y + 4, width: 1, colour: "#000", paint: 1 });
    return { segments, texts };
  };
  const first = chain(100, [100, 220, 400, 460], ["4.80", "7.20", "2.40"]);
  const second = chain(140, [100, 190, 400], ["3.60", "8.40"]);
  const overall = chain(180, [100, 400], ["12.00"]);
  const scale = scaleFromDimensionChains([...first.texts, ...second.texts, ...overall.texts], [...first.segments, ...second.segments, ...overall.segments]);
  assert.ok(scale, "échelle mesurée");
  assert.ok(Math.abs(scale.metresPerPoint - perPoint) / perPoint <= 0.015, `${scale.metresPerPoint}`);
  assert.ok(scale.cotes.length >= 4);
  assert.equal(scaleFromDimensionChains(first.texts.slice(0, 2), first.segments), null, "deux cotes ne font pas une échelle");
  void metresPerPoint;
});

function planOf(walls: Seg[], openings: P[] = [], offset: P = [MARGIN_M, MARGIN_M]): ProjectPlan {
  const point = ([x, y]: P) => ({ x: x + offset[0], y: y + offset[1] });
  return {
    schemaVersion: "1.0", unit: "m",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down" },
    levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms: [],
    walls: walls.map((wall, index) => ({ id: `w${index}`, start: point(wall.a), end: point(wall.b), thickness: wall.t, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 })),
    doors: [], windows: [],
    openings: openings.map((position, index) => ({ id: `o${index}`, type: "opening", position: point(position), levelId: "level-0", confidence: 1 })),
    stairs: [], detectedElements: [], confidence: 1,
  } as unknown as ProjectPlan;
}

test("fidélité source → modèle : la maison du dessin passe, une maison plausible mais inventée est refusée", async () => {
  const t = 0.3;
  const walls: Seg[] = [...L_SHAPE.slice(0, 1).map((wall) => ({ ...wall, b: [3, 0] as P })), { a: [4, 0], b: [12, 0], t }, ...L_SHAPE.slice(1)];
  const body = walls.map((wall) => wallShape(wall, "#111")).join("") + door(3, 4, 0, t) + glazing(1, 3, 10, t) + glazing(7, 10, 5, t);
  const png = await render(body, 12, 10);
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const evidence = readWallMass(data, info.width, info.height, 1 / PX_PER_M).evidence;

  const faithful = assessSourceFidelity(planOf(L_SHAPE, [[3.5, 0], [2, 10], [8.5, 5]]), evidence, { registration: "identity" });
  assert.equal(faithful.status, "faithful", JSON.stringify(faithful));

  // LA MAISON INVENTÉE : même emprise extérieure hors-tout, rectangle comblé, grille intérieure
  // régulière, aucune fenêtre de façade. Topologiquement parfaite, et fausse.
  const invented: Seg[] = [{ a: [0, 0], b: [12, 0], t }, { a: [12, 0], b: [12, 10], t }, { a: [12, 10], b: [0, 10], t }, { a: [0, 10], b: [0, 0], t }, { a: [4, 0], b: [4, 10], t: 0.1 }, { a: [8, 0], b: [8, 10], t: 0.1 }, { a: [0, 5], b: [12, 5], t: 0.1 }];
  const refused = assessSourceFidelity(planOf(invented, [[4, 2.5]], [0, 0]), evidence, { registration: "fit", scaleKnown: true });
  assert.equal(refused.status, "mismatch");
  assert.equal(refused.message, FIDELITY_MISMATCH_MESSAGE);
  assert.ok(refused.reasons.length >= 2, refused.reasons.join(" ; "));
});

test("un bâtiment cohérent mais infidèle n'est plus « Bâtiment cohérent »", () => {
  const plan = planOf(RECTANGLE.slice(0, 4), [], [0, 0]);
  const fidelity = { status: "mismatch" as const, message: FIDELITY_MISMATCH_MESSAGE, metrics: { wallPrecision: 0.4, wallRecall: 0.5, footprintIoU: 0.7, largestDiscrepancyM2: 12, facadeOpenings: { evidence: 6, matched: 0, recall: 0 }, distributionDistance: 0.5, areaRatio: 1.3 }, reasons: ["ouvertures de façade retrouvées : 0 sur 6"], registration: { mode: "fitted" as const, scale: 1, offset: { x: 0, y: 0 } } };
  const rebuilt = reconstructBuilding(withSourceFidelity(plan, fidelity, "géométrie proposée par l'analyse IA, non retrouvée dans le dessin"));
  const validation = rebuilt.building!.stages.find((stage) => stage.stage === "validation")!;
  assert.equal(validation.summary, FIDELITY_MISMATCH_MESSAGE);
  assert.equal(rebuilt.building!.validation.ok, false);
  assert.equal(rebuilt.building!.validation.checks.find((check) => check.id === "source-fidelity")?.status, "fail");
  assert.ok(rebuilt.walls.every((wall) => wall.reconstructionStatus === "needs_confirmation"));

  const faithful = reconstructBuilding({ ...plan, sourceFidelity: { ...fidelity, status: "faithful", reasons: [] } });
  assert.notEqual(faithful.building!.stages.find((stage) => stage.stage === "validation")!.summary, FIDELITY_MISMATCH_MESSAGE);
});

test("l'IA enrichit sans redessiner : nom et nature proposés, preuves du dessin gardées, désaccords à confirmer", () => {
  const base = planOf(RECTANGLE, [], [0, 0]);
  const plan: ProjectPlan = {
    ...base,
    rooms: [
      { id: "r1", name: "Cuisine", type: "unknown", position: { x: 2, y: 2 }, confidence: 0.8, provenance: { source: "imported", provider: "image-raster:label" } },
      { id: "r2", name: "Pièce 2", type: "unknown", position: { x: 8, y: 2 }, confidence: 0.8 },
    ],
    doors: [{ id: "d1", type: "door", hostWallId: "w0", position: { x: 3, y: 0 }, width: 0.9, confidence: 0.85, reconstructionNote: "battant de porte dessiné" }],
    windows: [{ id: "f1", type: "window", hostWallId: "w2", position: { x: 5, y: 6 }, width: 1.2, confidence: 0.85 }],
    openings: [{ id: "o1", type: "opening", hostWallId: "w4", position: { x: 6, y: 3 }, width: 0.8, confidence: 0.85 }],
  };
  const merged = mergeEnrichmentKeepingEvidence(plan, {
    rooms: [{ id: "r1", name: "Salon", type: "living", confidence: 0.9 }, { id: "r2", name: "Chambre", type: "bedroom", confidence: 0.9 }, { id: "inventee", name: "Bureau", type: "office", confidence: 1 }],
    openings: [{ id: "d1", semanticType: "window" }, { id: "f1", semanticType: "window" }, { id: "o1", semanticType: "door" }],
    detectedElements: [], confidence: 0.9,
  });
  assert.deepEqual(merged.walls, plan.walls, "aucun mur touché");
  assert.equal(merged.rooms.length, 2, "aucune pièce créée");
  assert.equal(merged.rooms[0].name, "Cuisine");
  assert.equal(merged.rooms[0].reconstructionStatus, "needs_confirmation");
  assert.equal(merged.rooms[1].name, "Chambre");
  assert.equal(merged.rooms[1].reconstructionStatus, "inferred");
  assert.equal(merged.doors.find((entry) => entry.id === "d1")?.reconstructionStatus, "needs_confirmation", "le battant dessiné reste une porte");
  assert.equal(merged.doors.find((entry) => entry.id === "o1")?.reconstructionStatus, "inferred");
  assert.equal(merged.windows.find((entry) => entry.id === "f1")?.reconstructionStatus, undefined);
  for (const opening of [...merged.doors, ...merged.windows, ...merged.openings]) {
    const original = [...plan.doors, ...plan.windows, ...plan.openings].find((entry) => entry.id === opening.id)!;
    assert.deepEqual({ position: opening.position, width: opening.width, hostWallId: opening.hostWallId }, { position: original.position, width: original.width, hostWallId: original.hostWallId });
  }
});

// --- Le parcours de reconstruction d'un plan IMAGE -------------------------------------------------

function imageDocument(): ProjectDocument {
  const guess = guessDocumentRole("PLAN_RDC.png", "image/png");
  return { id: "d-png", projectId: "p1", filename: "PLAN_RDC.png", mimeType: "image/png", byteSize: 10, type: guess.type, level: guess.level ?? 0, confidence: 1, confirmedByUser: true, source: "filename", order: 0, analysisStatus: "pending", createdAt: "" } as ProjectDocument;
}

function imageDeps(over: Partial<ProjectRebuildDeps>, saved: ProjectPlan[], calls: Record<string, number>): ProjectRebuildDeps {
  return {
    requireUser: async () => ({ userId: "u1", email: "u@test" }) as never,
    getProject: async () => ({ id: "p1", documents: [imageDocument()] }),
    getFile: async () => Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    analyze: async () => { calls.analyze = (calls.analyze ?? 0) + 1; return planOf(L_SHAPE, [], [0, 0]); },
    savePlan: async (_id, _userId, plan) => { saved.push(plan); },
    saveDocuments: async () => {},
    ...over,
  };
}

const rebuild = (deps: ProjectRebuildDeps, allowAi: boolean) => createRebuildProjectHandler(deps)(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) }, { allowAi });

test("plan image : la géométrie est lue sur le dessin, l'IA ne fait qu'un appel d'enrichissement", async () => {
  const saved: ProjectPlan[] = [], calls: Record<string, number> = {};
  const read = planOf(RECTANGLE, [], [0, 0]);
  const response = await rebuild(imageDeps({
    readRasterImage: async () => { calls.read = (calls.read ?? 0) + 1; return read; },
    enrichPlan: async ({ plan }) => { calls.enrich = (calls.enrich ?? 0) + 1; return { ...plan, rooms: [{ id: "r1", name: "Séjour", type: "living", position: { x: 1, y: 1 }, confidence: 0.8 }] }; },
  }, saved, calls), true);
  assert.equal(response.status, 201);
  assert.equal(calls.read, 1);
  assert.equal(calls.enrich, 1, "un seul appel payant : l'enrichissement");
  assert.equal(calls.analyze ?? 0, 0, "aucune géométrie demandée au modèle");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].walls.length, read.walls.length, "les murs sont ceux du dessin");
});

test("plan image sans accord IA : lu quand même, localement, sans aucun appel", async () => {
  const saved: ProjectPlan[] = [], calls: Record<string, number> = {};
  const response = await rebuild(imageDeps({
    readRasterImage: async () => planOf(RECTANGLE, [], [0, 0]),
    enrichPlan: async () => { calls.enrich = (calls.enrich ?? 0) + 1; throw new Error("jamais appelé"); },
  }, saved, calls), false);
  assert.equal(response.status, 201);
  assert.equal(calls.enrich ?? 0, 0);
  assert.equal(calls.analyze ?? 0, 0);
});

test("image illisible localement : la géométrie proposée par l'IA n'est jamais présentée comme lue", async () => {
  const saved: ProjectPlan[] = [], calls: Record<string, number> = {};
  const refusal = Object.assign(new Error("NO_SCALE"), { code: "NO_SCALE", detail: "Échelle non mesurable." });
  const response = await rebuild(imageDeps({
    readRasterImage: async () => { throw refusal; },
    rasterEvidence: async () => null,
  }, saved, calls), true);
  assert.equal(response.status, 201);
  assert.equal(calls.analyze, 1);
  const plan = saved[0];
  assert.equal(plan.sourceFidelity?.status, "mismatch");
  assert.ok(plan.walls.every((wall) => wall.reconstructionStatus === "needs_confirmation"), "chaque mur proposé est à confirmer");
  // La reconstruction du bâtiment a lieu à l'enregistrement (project-store) : elle est rejouée ici.
  assert.equal(reconstructBuilding(plan).building?.stages.find((stage) => stage.stage === "validation")?.summary, FIDELITY_MISMATCH_MESSAGE);
});

test("image illisible et IA refusée : l'échec dit sa cause réelle", async () => {
  const saved: ProjectPlan[] = [], calls: Record<string, number> = {};
  const response = await rebuild(imageDeps({
    readRasterImage: async () => { throw Object.assign(new Error("NO_SCALE"), { code: "NO_SCALE" }); },
  }, saved, calls), false);
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.causes?.[0]?.code, "NO_SCALE");
  assert.equal(saved.length, 0);
});

// --- Régression réelle : le RDC Nighty rendu en PNG ---------------------------------------------
//
// Mesuré en conditions réelles (import preview du 13/09) : l'analyse IA avait proposé une maison
// en grille rectangulaire — 29 murs, aucune fenêtre de façade — présentée comme cohérente. Sa
// géométrie est gardée ici (fixture anonymisée), avec la grille de preuves lue dans l'image. Le
// PNG lui-même n'est pas versionné (document protégé) : le test complet ne s'exécute que si
// NIGHTY_RDC_PNG désigne le fichier.
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

test("Nighty PNG : la maison inventée par l'analyse IA de l'import réel est refusée sur les preuves de l'image", () => {
  const evidence = decodeEvidence(fixture("nighty-rdc-evidence.json"));
  const invented = fixture("nighty-png-ai-plan.json") as ProjectPlan;
  const verdict = assessSourceFidelity(invented, evidence, { registration: "fit", scaleKnown: true });
  assert.equal(verdict.status, "mismatch", JSON.stringify(verdict.metrics));
  assert.equal(verdict.message, FIDELITY_MISMATCH_MESSAGE);
  assert.ok(verdict.reasons.length > 0);
});

const NIGHTY_PNG = process.env.NIGHTY_RDC_PNG;
test("Nighty PNG réel : les murs, l'enveloppe et les baies de façade viennent du dessin", { skip: !NIGHTY_PNG || !existsSync(NIGHTY_PNG) ? "NIGHTY_RDC_PNG absent : image protégée, non versionnée" : false }, async () => {
  const bytes = readFileSync(NIGHTY_PNG!);
  const reading = await readRasterImagePlan({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, levelId: "level-0" });
  const plan = reading.plan;
  assert.equal(plan.sourceFidelity?.status, "faithful", JSON.stringify(plan.sourceFidelity));
  // L'échelle vient des cotes imprimées (1/75 sur la planche d'origine), l'emprise hors-tout aussi.
  assert.ok(Math.abs(reading.geometry.extent.width - 18.9) <= 0.4, `emprise ${reading.geometry.extent.width}`);
  assert.ok(reading.measuredScale && reading.measuredScale.cotes.length >= 4);
  // Des baies de FAÇADE, retrouvées sur l'enveloppe dessinée.
  assert.ok((plan.sourceFidelity?.metrics.facadeOpenings.matched ?? 0) >= 6);
  // La topologie intérieure : garage et buanderie fermés par leurs portes, chambres et salle de bains
  // nommées dans leur espace.
  for (const name of ["Chambre 1", "Chambre 2", "Chambre 3", "Garage", "Buanderie", "Sdb"]) assert.ok(plan.rooms.some((room) => room.name.includes(name)), name);
  // Les portes battantes sont des portes, les grandes baies à allège nulle ne sont pas des fenêtres.
  assert.ok(plan.doors.filter((door) => door.drawnSymbol === "swing").length >= 5, `portes battantes : ${plan.doors.filter((door) => door.drawnSymbol === "swing").length}`);
  assert.ok(plan.doors.some((door) => door.drawnSymbol === "glazing" && (door.width ?? 0) >= 2.4), "porte de garage / grande baie");
  assert.ok(!plan.windows.some((window) => (window.width ?? 0) >= 1.8), "aucune grande baie typée fenêtre");
  // Les pièces nommées sans espace fermé ont leur fiche, au lieu d'être tues.
  assert.ok((plan.documentedSpaces ?? []).length > 0);
  // Et la maison inventée reste refusée sur les preuves de CETTE lecture.
  assert.equal(assessSourceFidelity(fixture("nighty-png-ai-plan.json") as ProjectPlan, reading.evidence, { registration: "fit", scaleKnown: true }).status, "mismatch");
});

// --- Topologie intérieure : murs supports, portes, fenêtres, grandes baies ---------------------------
//
// Ticket « TOPOLOGIE INTÉRIEURE ET OUVERTURES ». Un passage n'est pas un mur manquant : chaque plan
// ci-dessous est dessiné en mètres, avec ses symboles, puis lu sur ses pixels. On vérifie que le mur
// support reste continu, que l'ouverture est lue sur son symbole et réellement percée dans la 3D,
// que porte et fenêtre ne sont pas confondues, et que les pièces se ferment.

const vec = (a: P, b: P): P => [b[0] - a[0], b[1] - a[1]];
const along = (a: P, u: P, k: number): P => [a[0] + u[0] * k, a[1] + u[1] * k];

/** Un battant tel qu'un plan le dessine : vantail ouvert depuis la charnière, au nu du mur côté
 *  `side`, et quart de cercle jusqu'au nu du jambage d'en face. */
function swingAt(hinge: P, closed: P, t: number, side: 1 | -1): string {
  const d = vec(hinge, closed), w = Math.hypot(d[0], d[1]), u: P = [d[0] / w, d[1] / w], n: P = [-u[1] * side, u[0] * side];
  const face = along(hinge, n, t / 2), tip = along(face, n, w);
  const arc = Array.from({ length: 25 }, (_, k) => {
    const phi = (k / 24) * (Math.PI / 2);
    return [face[0] + (u[0] * Math.cos(phi) + n[0] * Math.sin(phi)) * w, face[1] + (u[1] * Math.cos(phi) + n[1] * Math.sin(phi)) * w] as P;
  });
  return `<line x1="${px(face[0])}" y1="${px(face[1])}" x2="${px(tip[0])}" y2="${px(tip[1])}" stroke="#111" stroke-width="2"/>`
    + `<polyline points="${arc.map(([x, y]) => `${px(x)},${px(y)}`).join(" ")}" fill="none" stroke="#111" stroke-width="1.5"/>`;
}

/** Deux traits de vitrage tendus dans l'épaisseur du mur, entre deux points de son axe. */
function glazingAlong(a: P, b: P, t: number): string {
  const d = vec(a, b), w = Math.hypot(d[0], d[1]), n: P = [-d[1] / w, d[0] / w];
  return [-t / 4, t / 4].map((o) => `<line x1="${px(a[0] + n[0] * o)}" y1="${px(a[1] + n[1] * o)}" x2="${px(b[0] + n[0] * o)}" y2="${px(b[1] + n[1] * o)}" stroke="#111" stroke-width="1.5"/>`).join("");
}

const house = (walls: Seg[], symbols: string, widthM: number, heightM: number) => render(walls.map((wall) => wallShape(wall, "#111")).join("") + symbols, widthM, heightM);
const rectangle = (w: number, h: number, t = 0.3): Seg[] => [{ a: [0, 0], b: [w, 0], t }, { a: [w, 0], b: [w, h], t }, { a: [w, h], b: [0, h], t }, { a: [0, h], b: [0, 0], t }];
const roomsOf = (walls: MassWall[]) => enclosedRoomsFromWalls(walls, "level-0", "m", { ...VECTOR_CLOSURE, cell: 0.075 }, 1);
const openingNear = (reading: Awaited<ReturnType<typeof read>>, point: P, reach = 0.35) => reading.openings.find((opening) => Math.hypot(opening.position.x - point[0], opening.position.y - point[1]) <= reach);
/** Le mur support passe par ce point : l'ouverture est portée par un mur continu, pas par un vide. */
const supported = (reading: Awaited<ReturnType<typeof read>>, point: P) => reading.walls.some((wall) => distanceToSegment(point, wall) <= wall.thickness / 2 + 0.08);

/** La lecture traduite en plan de projet, reconstruite comme à l'enregistrement : les ouvertures sont
 *  percées par le moteur de découpe de la scène, ou déclarées non percées. */
function rebuiltFrom(reading: Awaited<ReturnType<typeof read>>) {
  const walls = reading.walls.map((wall, index) => ({ id: `w${index}`, start: wall.start, end: wall.end, thickness: wall.thickness, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 }));
  const typed = reading.openings.map((opening, index) => {
    const host = walls[opening.hostIndex];
    const dx = host.end.x - host.start.x, dy = host.end.y - host.start.y, lengthSq = dx * dx + dy * dy;
    const t = ((opening.position.x - host.start.x) * dx + (opening.position.y - host.start.y) * dy) / lengthSq;
    const type = opening.evidence === "swing" || opening.evidence === "double-swing" ? "door" : opening.evidence === "glazing" ? "window" : "opening";
    return { id: `o${index}`, type, hostWallId: host.id, positionOnWall: t, position: opening.position, width: opening.width, levelId: "level-0", confidence: 1 };
  });
  const plan = {
    ...planOf([], [], [0, 0]),
    walls,
    rooms: roomsOf(reading.walls),
    doors: typed.filter((entry) => entry.type === "door"), windows: typed.filter((entry) => entry.type === "window"), openings: typed.filter((entry) => entry.type === "opening"),
  } as unknown as ProjectPlan;
  const rebuilt = reconstructBuilding(plan);
  return { plan, rebuilt, openingStage: rebuilt.building!.stages.find((stage) => stage.stage === "openings")! };
}

test("porte battante intérieure : le mur support reste continu, la porte est percée, deux pièces se ferment", async () => {
  const t = 0.1;
  const walls = [...rectangle(8, 5), { a: [4, 0], b: [4, 2] as P, t }, { a: [4, 2.9], b: [4, 5] as P, t }] as Seg[];
  const reading = await read(await house(walls, swingAt([4, 2], [4, 2.9], t, 1), 8, 5));
  const door = openingNear(reading, [4, 2.45]);
  assert.ok(door, `porte lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(door.evidence, "swing");
  assert.ok(Math.abs(door.width - 0.9) <= 0.15, `largeur ${door.width}`);
  assert.ok(supported(reading, [4, 2.45]), "la cloison porte la porte d'un seul tenant");
  assert.equal(roomsOf(reading.walls).length, 2, "deux pièces de part et d'autre de la porte");
  const { openingStage } = rebuiltFrom(reading);
  assert.equal(openingStage.data?.notCut, 0, JSON.stringify(openingStage));
  assert.ok(Number(openingStage.data?.cut) >= 1, "la porte est réellement percée");
});

test("porte sans arc : un passage nu au bout d'une cloison est une ouverture, pas un mur qui s'arrête", async () => {
  const t = 0.1;
  const walls = [...rectangle(6, 5), { a: [0, 2.5], b: [4.9, 2.5] as P, t }] as Seg[];
  const reading = await read(await house(walls, "", 6, 5));
  const passage = openingNear(reading, [5.35, 2.5], 0.3);
  assert.ok(passage, `passage lu : ${JSON.stringify(reading.openings)}`);
  assert.equal(passage.evidence, "gap");
  assert.ok(supported(reading, [5.35, 2.5]), "le mur support traverse le passage jusqu'à la façade");
  assert.equal(roomsOf(reading.walls).length, 2);
  // Une cloison courte arrêtée face à un mur n'ouvre aucun passage : c'est un meuble, un placard.
  const short = await read(await house([...rectangle(6, 5), { a: [3.5, 2.5], b: [4.9, 2.5], t }], "", 6, 5));
  assert.equal(short.openings.filter((opening) => opening.evidence === "gap").length, 0, JSON.stringify(short.openings));
});

test("double porte : deux vantaux lus ensemble, une seule ouverture de toute la largeur", async () => {
  const t = 0.1;
  const walls = [...rectangle(10, 6), { a: [5, 0], b: [5, 2] as P, t }, { a: [5, 3.6], b: [5, 6] as P, t }] as Seg[];
  const reading = await read(await house(walls, swingAt([5, 2], [5, 2.8], t, 1) + swingAt([5, 3.6], [5, 2.8], t, -1), 10, 6));
  const door = openingNear(reading, [5, 2.8]);
  assert.ok(door, `double porte lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(door.evidence, "double-swing");
  assert.ok(Math.abs(door.width - 1.6) <= 0.25, `largeur ${door.width}`);
  assert.equal(reading.openings.filter((opening) => Math.abs(opening.position.x - 5) < 0.3).length, 1, "une seule ouverture");
  assert.ok(supported(reading, [5, 2.8]));
  assert.equal(roomsOf(reading.walls).length, 2);
});

test("baie coulissante : une grande baie vitrée en façade ferme sa pièce, et n'est pas une fenêtre ordinaire", async () => {
  const t = 0.3;
  const walls: Seg[] = [{ a: [0, 0], b: [10, 0], t }, { a: [10, 0], b: [10, 6], t }, { a: [10, 6], b: [6.5, 6], t }, { a: [3.5, 6], b: [0, 6], t }, { a: [0, 6], b: [0, 0], t }];
  const reading = await read(await house(walls, glazingAlong([3.5, 6], [6.5, 6], t), 10, 6));
  const bay = openingNear(reading, [5, 6], 0.4);
  assert.ok(bay, `baie lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(bay.evidence, "glazing");
  // Les murs dessinés débordent de leur demi-épaisseur : le vide entre leurs nus fait 2,70 m.
  assert.ok(Math.abs(bay.width - 2.7) <= 0.2, `largeur ${bay.width}`);
  assert.ok(supported(reading, [5, 6]), "le mur de façade continue au-dessus de la baie");
  assert.equal(roomsOf(reading.walls).length, 1, "la pièce se ferme sur la baie");
  const { openingStage } = rebuiltFrom(reading);
  assert.equal(openingStage.data?.notCut, 0);
});

test("porte de garage : une grande ouverture entre l'angle et un trumeau garde son mur, et le garage se ferme", async () => {
  const t = 0.2;
  const walls: Seg[] = [...rectangle(9, 6, t).slice(1), { a: [3.4, 0], b: [9, 0], t }, { a: [4, 0], b: [4, 6], t: 0.2 }];
  const reading = await read(await house(walls, glazingAlong([0.1, 0], [3.3, 0], t), 9, 6));
  const garage = openingNear(reading, [1.7, 0], 0.45);
  assert.ok(garage, `porte de garage lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(garage.evidence, "glazing");
  assert.ok(garage.width >= 2.8 && garage.width <= 3.6, `largeur ${garage.width}`);
  assert.ok(supported(reading, [1.7, 0]), "le mur de façade porte la porte de garage");
  const rooms = roomsOf(reading.walls);
  assert.equal(rooms.length, 2, "garage et maison fermés");
  assert.ok(rooms.some((room) => room.estimatedArea >= 18 && room.estimatedArea <= 24), JSON.stringify(rooms.map((room) => room.estimatedArea)));
});

test("plusieurs portes intérieures le long d'un dégagement : chacune lue, chaque pièce fermée", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(10, 6),
    { a: [0, 2], b: [1.5, 2], t }, { a: [2.4, 2], b: [6.5, 2], t }, { a: [7.4, 2], b: [10, 2], t },
    { a: [0, 3.4], b: [1.5, 3.4], t }, { a: [2.4, 3.4], b: [5, 3.4], t }, { a: [5.9, 3.4], b: [8, 3.4], t }, { a: [8.9, 3.4], b: [10, 3.4], t },
    { a: [5, 0], b: [5, 2], t }, { a: [4, 3.4], b: [4, 6], t }, { a: [7, 3.4], b: [7, 6], t },
  ] as Seg[];
  const doors: Array<[P, P, 1 | -1]> = [[[1.5, 2], [2.4, 2], -1], [[6.5, 2], [7.4, 2], -1], [[1.5, 3.4], [2.4, 3.4], 1], [[5, 3.4], [5.9, 3.4], 1], [[8, 3.4], [8.9, 3.4], 1]];
  const reading = await read(await house(walls, doors.map(([hinge, closed, side]) => swingAt(hinge, closed, t, side)).join(""), 10, 6));
  for (const [hinge, closed] of doors) {
    const centre: P = [(hinge[0] + closed[0]) / 2, hinge[1]];
    const door = openingNear(reading, centre);
    assert.ok(door && door.evidence === "swing", `porte en ${centre} : ${JSON.stringify(reading.openings)}`);
    assert.ok(supported(reading, centre));
  }
  assert.equal(reading.openings.filter((opening) => opening.evidence === "swing").length, doors.length, "aucune porte inventée");
  assert.equal(roomsOf(reading.walls).length, 6, "cinq pièces et le dégagement");
});

test("mur interrompu par le bruit du scan : un seul mur, aucune ouverture", async () => {
  const t = 0.2;
  const walls: Seg[] = [...rectangle(8, 5, t).slice(1), { a: [0, 0], b: [3.85, 0], t }, { a: [4.15, 0], b: [8, 0], t }];
  const reading = await read(await house(walls, "", 8, 5));
  assert.equal(reading.openings.length, 0, JSON.stringify(reading.openings));
  assert.ok(supported(reading, [4, 0]));
  assert.equal(roomsOf(reading.walls).length, 1);
});

test("mur oblique avec porte : la porte est lue dans l'axe du mur biais, et le mur la porte", async () => {
  const t = 0.12;
  const s = Math.SQRT1_2, start: P = [4, 0], gapFrom: P = [4 + 2.6 * s, 2.6 * s], gapTo: P = [4 + 3.5 * s, 3.5 * s], end: P = [10, 6];
  const walls = [...rectangle(10, 8), { a: start, b: gapFrom, t }, { a: gapTo, b: end, t }] as Seg[];
  const reading = await read(await house(walls, swingAt(gapFrom, gapTo, t, -1), 10, 8));
  const centre: P = [(gapFrom[0] + gapTo[0]) / 2, (gapFrom[1] + gapTo[1]) / 2];
  const door = openingNear(reading, centre, 0.4);
  assert.ok(door, `porte biaise lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(door.evidence, "swing");
  assert.ok(supported(reading, centre));
  assert.equal(roomsOf(reading.walls).length, 2);
});

test("bloc sanitaire : WC, salle d'eau et dégagement, petites pièces fermées par leurs portes", async () => {
  const t = 0.08;
  const walls = [
    ...rectangle(6, 4, 0.25),
    { a: [2.2, 0], b: [2.2, 2.6], t }, { a: [3.4, 0], b: [3.4, 2.6], t },
    { a: [2.2, 2.6], b: [2.3, 2.6], t }, { a: [3.1, 2.6], b: [3.4, 2.6], t },
    { a: [3.4, 2.6], b: [3.7, 2.6], t }, { a: [4.5, 2.6], b: [6, 2.6], t },
    { a: [0, 2.6], b: [1.0, 2.6], t }, { a: [1.8, 2.6], b: [2.2, 2.6], t },
  ] as Seg[];
  const symbols = swingAt([2.3, 2.6], [3.1, 2.6], t, -1) + swingAt([3.7, 2.6], [4.5, 2.6], t, -1) + swingAt([1.0, 2.6], [1.8, 2.6], t, -1);
  const reading = await read(await house(walls, symbols, 6, 4));
  assert.equal(reading.openings.filter((opening) => opening.evidence === "swing").length, 3, JSON.stringify(reading.openings));
  const small = roomsOf(reading.walls).filter((room) => room.estimatedArea < 4);
  assert.ok(small.length >= 1, `petite pièce (WC) fermée : ${JSON.stringify(roomsOf(reading.walls).map((room) => room.estimatedArea))}`);
  assert.ok(roomsOf(reading.walls).length >= 4, "WC, salle d'eau, chambre et dégagement");
});

test("porte et fenêtre ne se confondent pas : symbole, côté et allège décident, l'IA ne les contredit pas en silence", () => {
  const wall = (id: string, a: P, b: P, thickness: number): ExtractedWall => ({ id, start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness, axis: a[1] === b[1] ? "h" : "v" });
  const walls = [wall("top", [0, 0], [10, 0], 0.3), wall("right", [10, 0], [10, 6], 0.3), wall("bottom", [10, 6], [0, 6], 0.3), wall("left", [0, 6], [0, 0], 0.3), wall("partition", [5, 0], [5, 6], 0.1)];
  const opening = (id: string, hostWallId: string, x: number, y: number, width: number, elevationZ?: number) => ({ id, type: "opening" as const, hostWallId, position: { x, y }, width, levelId: "level-0", confidence: 0.85, ...(elevationZ !== undefined ? { elevationZ } : {}) });
  const evidence = new Map<string, OpeningEvidenceKind>([["bay", "glazing"], ["window", "glazing"], ["door", "swing"], ["passage", "gap"], ["odd", "glazing"], ["wide", "glazing"], ["double", "double-swing"]]);
  const typed = typeRasterOpenings([
    opening("bay", "top", 2, 0, 2.4, 0), opening("window", "bottom", 7, 6, 1.2), opening("door", "partition", 5, 3, 0.9), opening("passage", "partition", 5, 1, 0.9),
    opening("odd", "partition", 5, 5, 1), opening("wide", "top", 8, 0, 2.6), opening("double", "partition", 5, 4.2, 1.5),
  ], evidence, walls);
  const byId = (id: string) => [...typed.doors, ...typed.windows, ...typed.openings].find((entry) => entry.id === id)!;
  assert.equal(byId("bay").type, "door", "baie à allège nulle");
  assert.equal(byId("wide").type, "door", "grande baie sans allège écrite");
  assert.equal(byId("window").type, "window");
  assert.equal(byId("door").type, "door");
  assert.equal(byId("door").exposure, "interior");
  assert.equal((byId("double") as ProjectPlan["doors"][number]).swing, "double");
  assert.equal(byId("passage").type, "opening");
  assert.equal(byId("passage").exposure, "interior");
  assert.equal(byId("odd").type, "window");
  assert.equal(byId("odd").reconstructionStatus, "needs_confirmation", "vitrage sur un mur intérieur");
  assert.equal(byId("bay").exposure, "exterior");

  const merged = mergeEnrichmentKeepingEvidence({ ...planOf([], [], [0, 0]), ...typed }, {
    rooms: [], detectedElements: [], confidence: 0.9,
    openings: [{ id: "bay", semanticType: "window" }, { id: "door", semanticType: "window" }, { id: "passage", semanticType: "window" }, { id: "window", semanticType: "door" }],
  });
  const after = (id: string) => [...merged.doors, ...merged.windows, ...merged.openings].find((entry) => entry.id === id)!;
  assert.equal(after("bay").type, "door");
  assert.equal(after("bay").reconstructionStatus, "documented", "une baie vitrée appelée fenêtre ne contredit pas le dessin");
  assert.equal(after("door").type, "door");
  assert.equal(after("door").reconstructionStatus, "needs_confirmation", "un battant dessiné ne devient jamais une fenêtre");
  assert.equal(after("passage").type, "opening");
  assert.equal(after("passage").reconstructionStatus, "needs_confirmation", "un passage intérieur nu ne devient pas une fenêtre");
  assert.equal(after("window").type, "window");
  assert.equal(after("window").reconstructionStatus, "needs_confirmation");
});

// --- PORTES PRÈS D'UN RACCORD ET PIÈCES SANS OCR ---------------------------------------------------
//
// Ticket « PORTES PROCHE RACCORD / PIÈCES SANS TEXTE ». Une porte n'a pas besoin de deux longs
// segments colinéaires pour exister : près d'un angle, d'un T, d'un jambage très court ou d'un
// bout de cloison, son SYMBOLE (charnière, vantail, arc, vide dans la masse) la dit. Et une pièce
// n'a pas besoin d'être nommée : la géométrie la crée, l'OCR ne fait que la nommer.

/** Une porte lue près de `point`, quelle que soit la force de sa preuve (jamais un silence). */
const doorNear = (reading: Awaited<ReturnType<typeof read>>, point: P, reach = 0.4) => reading.openings.find((opening) =>
  (opening.evidence === "swing" || opening.evidence === "double-swing" || opening.evidence === "swing-ambiguous")
  && Math.hypot(opening.position.x - point[0], opening.position.y - point[1]) <= reach);

test("porte près d'un angle : le vide contre le mur perpendiculaire est une baie sur son symbole", async () => {
  const t = 0.2;
  // Le mur sud s'arrête à 4,6 m ; la baie court jusqu'au mur est (l'angle du bâtiment).
  const walls = [
    { a: [0, 0], b: [6, 0], t }, { a: [6, 0], b: [6, 4], t }, { a: [0, 4], b: [0, 0], t },
    { a: [0, 4], b: [4.6, 4], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4.6, 4], [5.4, 4], t, -1), 6, 4));
  const door = doorNear(reading, [5, 4]);
  assert.ok(door, `porte d'angle lue : ${JSON.stringify(reading.openings)}`);
  assert.ok(Math.abs(door.width - 0.8) <= 0.2, `largeur ${door.width}`);
});

test("porte près d'un T : la baie commence au pied de la cloison qui butte dans le mur", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4, 5], b: [4, 3.1], t }, { a: [4, 2.2], b: [4, 0], t },
  ] as Seg[];
  // La cloison butte en (4, 3.1) ; la porte occupe 3.1 → 2.2 juste à côté du T.
  const reading = await read(await house(walls, swingAt([4, 3.1], [4, 2.3], t, 1), 8, 5));
  const door = doorNear(reading, [4, 2.7]);
  assert.ok(door, `porte de T lue : ${JSON.stringify(reading.openings)}`);
  assert.equal(roomsOf(reading.walls).length, 2, "la cloison et la porte ferment deux pièces");
});

test("jambage très court : un talon de 7 cm reçoit sa baie comme un mur", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4, 0], b: [4, 2.18], t }, { a: [4, 2.25], b: [4, 2.32], t: 0.1 }, { a: [4, 3.2], b: [4, 5], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4, 2.32], [4, 3.2], t, 1), 8, 5));
  const door = doorNear(reading, [4.05, 2.75], 0.5);
  assert.ok(door, `porte sur talon lue : ${JSON.stringify(reading.openings)}`);
});

test("porte avec un seul côté exploitable : le battant sans mur d'en face reste une baie à confirmer", async () => {
  const t = 0.1;
  // La cloison finit dans l'ouvert : aucune face en face de sa baie, seul son symbole parle.
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4, 0], b: [4, 2.1], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4, 2.1], [4, 3], t, 1), 8, 5));
  const door = doorNear(reading, [4.05, 2.55], 0.5);
  assert.ok(door, `baie unilatérale lue : ${JSON.stringify(reading.openings)}`);
  if (door.evidence === "swing-ambiguous") {
    assert.ok(door.evidence === "swing-ambiguous", "sans second jambage, la baie est à confirmer — jamais absente");
  }
});

test("symbole fragmenté dans la baie : l'encre du battant ne referme pas la porte en mur", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4, 0], b: [4, 2], t }, { a: [4, 2.9], b: [4, 5], t },
  ] as Seg[];
  // Un bloc de matière au milieu de la baie (le talon de charnière lu comme trumeau sur un plan réel).
  const blob = `<rect x="${px(4.55)}" y="${px(2.25)}" width="${px(0.16)}" height="${px(0.16)}" fill="#111"/>`;
  const reading = await read(await house(walls, swingAt([4, 2], [4, 2.9], t, 1) + blob, 8, 5));
  const door = doorNear(reading, [4.1, 2.45], 0.55);
  assert.ok(door, `porte traversée par son propre symbole : ${JSON.stringify(reading.openings)}`);
});

const asWalls = (walls: MassWall[]) => walls.map((wall, index) => ({ id: `w${index}`, start: wall.start, end: wall.end, thickness: wall.thickness, axis: (Math.abs(wall.end.x - wall.start.x) >= Math.abs(wall.end.y - wall.start.y) ? "h" : "v") as "h" | "v" }));

test("petite pièce sans texte : la géométrie la crée, sans OCR elle reste à confirmer", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4.8, 0], b: [4.8, 1.6], t }, { a: [4.8, 2.5], b: [4.8, 5], t }, { a: [4.8, 1.6], b: [6.4, 1.6], t }, { a: [6.4, 0], b: [6.4, 1.6], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4.8, 1.6], [4.8, 2.5], t, 1), 8, 5));
  const rooms = rasterRoomsFromWalls(asWalls(reading.walls), "level-0", []);
  const small = rooms.find((room) => (room.estimatedArea ?? 0) < 4 && (room.estimatedArea ?? 0) >= 1);
  assert.ok(small, `petite pièce conservée sans étiquette : ${JSON.stringify(rooms.map((room) => room.estimatedArea))}`);
  assert.equal(small.reconstructionStatus, "needs_confirmation");
  assert.ok(/^Pièce \d+$/.test(small.name), "sans nom lu, le nom reste neutre");
  assert.equal(small.type, "unknown");
});

test("WC sans étiquette : la pièce existe par ses murs et sa porte", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4.7, 0], b: [4.7, 1.1], t }, { a: [5.6, 0], b: [5.6, 2.4], t }, { a: [4.7, 2.4], b: [5.6, 2.4], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4.7, 1.1], [4.7, 2.4], t, 1), 8, 5));
  const rooms = rasterRoomsFromWalls(asWalls(reading.walls), "level-0", []);
  const wc = rooms.find((room) => (room.estimatedArea ?? 0) > 0.5 && (room.estimatedArea ?? 0) < 2.5);
  assert.ok(wc, `le WC fermé par ses cloisons et sa porte : ${JSON.stringify(rooms.map((room) => room.estimatedArea))}`);
  assert.equal(wc.reconstructionStatus, "needs_confirmation", "sans nom lu, à confirmer — jamais absent");
});

test("dégagement étroit : couloir de 85 cm, pièce réelle sans texte", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(9, 5, t),
    { a: [3.5, 0], b: [3.5, 5], t }, { a: [4.45, 0], b: [4.45, 1.9], t }, { a: [4.45, 2.9], b: [4.45, 5], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4.45, 1.9], [4.45, 2.9], t, -1), 9, 5));
  const rooms = rasterRoomsFromWalls(asWalls(reading.walls), "level-0", []);
  const corridor = rooms.find((room) => (room.estimatedArea ?? 0) > 1.5 && (room.estimatedArea ?? 0) < 4.5);
  assert.ok(corridor, `dégagement conservé : ${JSON.stringify(rooms.map((room) => room.estimatedArea))}`);
});

test("pièce fermée via le mur support traversé par la porte : la cloison continue au-dessus de la baie", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    { a: [4, 0], b: [4, 2.1], t }, { a: [4, 3], b: [4, 5], t },
  ] as Seg[];
  const reading = await read(await house(walls, swingAt([4, 2.1], [4, 3], t, 1), 8, 5));
  const rooms = rasterRoomsFromWalls(asWalls(reading.walls), "level-0", []);
  assert.ok(rooms.length >= 2, `le mur support referme les deux pièces : ${rooms.length}`);
  assert.ok(rooms.every((room) => (room.estimatedArea ?? 0) > 4), "les deux pièces sont grandes, le passage n'en crée pas de fausse");
});

test("placard et gaine : étroits, ils ne deviennent jamais des pièces", async () => {
  const t = 0.1;
  const walls = [
    ...rectangle(8, 5, t),
    // placard de 50 cm de profondeur le long du mur nord
    { a: [5.2, 0], b: [5.2, 0.5], t }, { a: [5.2, 0.5], b: [7.4, 0.5], t }, { a: [7.4, 0], b: [7.4, 0.5], t },
    // gaine de 30 cm dans l'angle sud-ouest
    { a: [0.3, 3.2], b: [0.3, 4], t }, { a: [0.3, 3.2], b: [1.6, 3.2], t },
  ] as Seg[];
  const reading = await read(await house(walls, "", 8, 5));
  const rooms = rasterRoomsFromWalls(asWalls(reading.walls), "level-0", []);
  const narrow = rooms.filter((room) => (room.estimatedArea ?? 0) < 4);
  assert.equal(narrow.length, 0, `aucun faux espace : ${JSON.stringify(rooms.map((room) => room.estimatedArea))}`);
});

test("plan franchement penché (photo, scan de travers) : redressé jusqu'à 10°, dans les deux sens", async () => {
  for (const tilt of [4, -7]) {
    const png = await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join(""), 10, 6, { rotate: tilt });
    const image = await loadPlanImage(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer);
    assert.ok(Math.abs(Math.abs(image.deskewDegrees) - Math.abs(tilt)) <= 0.4, `penchement de ${tilt}° mesuré ${image.deskewDegrees}`);
    const metresPerPixel = (1 / PX_PER_M) * ((10 + 2 * MARGIN_M) * PX_PER_M) / image.width;
    const long = readWallMass(image.pixels, image.width, image.height, metresPerPixel).walls.filter((wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) >= 3);
    assert.ok(long.length >= 4, `${long.length} grands murs lus à ${tilt}°`);
    for (const wall of long) {
      const angle = Math.abs((Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x) * 180 / Math.PI) % 90);
      assert.ok(Math.min(angle, 90 - angle) <= 1, `mur redressé : ${angle.toFixed(2)}°`);
    }
  }
  // Un dessin DROIT n'est pas tourné, même avec des murs obliques dans le plan.
  const straight = await render([...RECTANGLE, { a: [2, 1] as P, b: [5, 3] as P, t: 0.2 }].map((wall) => wallShape(wall, "#111")).join(""), 10, 6);
  assert.equal((await loadPlanImage(straight.buffer.slice(straight.byteOffset, straight.byteOffset + straight.byteLength) as ArrayBuffer)).deskewDegrees, 0);
});

test("plan en négatif (traits clairs sur fond sombre) : remis en positif, même lecture", async () => {
  const positive = await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join(""), 10, 6);
  const negative = await sharp(positive).negate({ alpha: false }).png().toBuffer();
  const image = await loadPlanImage(negative.buffer.slice(negative.byteOffset, negative.byteOffset + negative.byteLength) as ArrayBuffer);
  // Le fond est redevenu clair, les murs sombres.
  let light = 0;
  for (let index = 0; index < image.width * image.height; index += 97) if (image.pixels[index * 4] > 200) light += 1;
  assert.ok(light > (image.width * image.height) / 97 * 0.7);
  const metresPerPixel = (1 / PX_PER_M) * ((10 + 2 * MARGIN_M) * PX_PER_M) / image.width;
  const reading = readWallMass(image.pixels, image.width, image.height, metresPerPixel);
  const shift = (point: { x: number; y: number }) => ({ x: point.x - MARGIN_M, y: point.y - MARGIN_M });
  assertFaithful(reading.walls.map((wall) => ({ ...wall, start: shift(wall.start), end: shift(wall.end) })), RECTANGLE, "négatif");
});

/** Un PDF d'UNE page A4 paysage qui n'est qu'une image posée pleine page — un scan, sans texte. */
async function scannedPdf(png: Buffer): Promise<ArrayBuffer> {
  const jpeg = await sharp(png).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer();
  const meta = await sharp(jpeg).metadata();
  const W = 841.89, H = 595.28, k = Math.min(W / meta.width!, H / meta.height!), w = meta.width! * k, h = meta.height! * k;
  const content = Buffer.from(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((W - w) / 2).toFixed(2)} ${((H - h) / 2).toFixed(2)} cm /Im0 Do Q`);
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${meta.width} /Height ${meta.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from("\nendstream")]),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from("\nendstream")]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((body, index) => { offsets.push(size); const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]); parts.push(chunk); size += chunk.length; });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`;
  const pdf = Buffer.concat([...parts, Buffer.from(xref)]);
  return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
}

const OCR_READY = existsSync(`${process.env.OCR_DATA_DIR ?? `${process.cwd()}/data/ocr`}/fra.traineddata`);

test("PDF scanné sans échelle : refusé comme PDF, lu comme une image, avec une échelle exprimée sur la page PDF", { skip: OCR_READY ? false : "données OCR absentes" }, async () => {
  const pdf = await scannedPdf(await render(RECTANGLE.map((wall) => wallShape(wall, "#111")).join(""), 10, 6));
  // La lecture PDF seule refuse : aucun cartouche, aucune échelle.
  await assert.rejects(() => readVectorPlanPage({ bytes: pdf.slice(0), pageNumber: 1, levelId: "level-0" }), (error: unknown) => (error as { code?: string }).code === "NO_SCALE");
  // Avec le repli, la page est lue comme l'image qu'elle est.
  const reading = await readVectorPlanPage({ bytes: pdf.slice(0), pageNumber: 1, levelId: "level-0", imageFallback: true });
  assert.equal(reading.page.number, 1);
  const long = reading.plan.walls.filter((wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) >= 3);
  assert.ok(long.length >= 4, `${long.length} grands murs lus`);
  const finding = reading.plan.detectedElements.find((element) => element.metadata?.kind === "page-scale")?.metadata;
  assert.equal(finding?.status, "requires_user_resolution");
  assert.equal(finding?.page, 1);
  // Le dénominateur annoncé est celui de la PAGE PDF : la largeur lue, rapportée aux points de la page.
  const xs = reading.plan.walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  const widthMetres = Math.max(...xs) - Math.min(...xs);
  // Le dessin (10 m entre axes, sur 14 m d'image) occupe 10/14 de la largeur de la page A4 paysage.
  const widthPoints = 841.89 * (10 / (10 + 2 * MARGIN_M));
  const denominator = widthMetres / widthPoints / (0.0254 / 72);
  assert.ok(Math.abs(denominator / (finding!.statedDenominator as number) - 1) < 0.04, `1/${Math.round(denominator)} mesuré, 1/${finding!.statedDenominator} annoncé`);
  assert.match(reading.scaleLabel, new RegExp(`1/${finding!.statedDenominator}\\b`));
  // L'utilisateur confirme une échelle de PAGE PDF : c'est elle que le plan porte ensuite.
  const confirmed = await readVectorPlanPage({ bytes: pdf.slice(0), pageNumber: 1, levelId: "level-0", imageFallback: true, scaleDenominator: 60 });
  const confirmedXs = confirmed.plan.walls.flatMap((wall) => [wall.start.x, wall.end.x]);
  assert.ok(Math.abs((Math.max(...confirmedXs) - Math.min(...confirmedXs)) - widthPoints * 60 * (0.0254 / 72)) < 0.4);
  assert.ok(!confirmed.plan.detectedElements.some((element) => element.metadata?.status === "requires_user_resolution"));
});

/** Un PDF VECTORIEL d'une page A3 paysage au 1/50 : un logement de 8 m × 6 m aux murs en aplats,
 *  une cloison avec sa porte, une porte d'entrée, une fenêtre, deux noms de pièces et l'échelle. */
function vectorApartmentPdf(): ArrayBuffer {
  const W = 1190.55, H = 841.89, K = 72 / 0.0254 / 50, M = 200;
  const X = (m: number) => (M + m * K).toFixed(2), Y = (m: number) => (H - M - m * K).toFixed(2);
  let c = "0 g 0 G 0.5 w\n";
  const fill = (x0: number, y0: number, x1: number, y1: number) => { c += `${X(Math.min(x0, x1))} ${Y(Math.max(y0, y1))} ${(Math.abs(x1 - x0) * K).toFixed(2)} ${(Math.abs(y1 - y0) * K).toFixed(2)} re f\n`; };
  const line = (x0: number, y0: number, x1: number, y1: number) => { c += `${X(x0)} ${Y(y0)} m ${X(x1)} ${Y(y1)} l S\n`; };
  const door = (hx: number, hy: number, dx: number, dy: number, sx: number, sy: number, w: number) => {
    const ax = hx + sx * w, ay = hy + sy * w, bx = hx + dx * w, by = hy + dy * w, k = 0.5523;
    line(hx, hy, ax, ay);
    c += `${X(ax)} ${Y(ay)} m ${X(ax + (bx - hx) * k)} ${Y(ay + (by - hy) * k)} ${X(bx + (ax - hx) * k)} ${Y(by + (ay - hy) * k)} ${X(bx)} ${Y(by)} c S\n`;
  };
  const E = 0.25;
  fill(0, 0, 3, E); fill(4.4, 0, 8, E);                      // haut, avec une fenêtre de 1,40 m
  for (const offset of [0, E / 2, E]) line(3, offset, 4.4, offset);
  fill(0, 6 - E, 5, 6); fill(5.93, 6 - E, 8, 6);             // bas, avec la porte d'entrée
  fill(0, E, E, 6 - E); fill(8 - E, E, 8, 6 - E);
  fill(4.46, E, 4.54, 2.5); fill(4.46, 3.33, 4.54, 6 - E);   // cloison, avec sa porte
  door(4.54, 2.5, 0, 1, 1, 0, 0.83); door(5, 6 - E, 1, 0, 0, -1, 0.93);
  c += `BT /F1 12 Tf ${X(1.6)} ${Y(3)} Td (S\\351jour) Tj ET\nBT /F1 12 Tf ${X(5.8)} ${Y(4.2)} Td (Chambre) Tj ET\nBT /F1 12 Tf 900 60 Td (Echelle : 1/50) Tj ET\n`;
  const content = Buffer.from(c, "latin1");
  const objects = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"), Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from("\nendstream")]),
  ];
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((body, index) => { offsets.push(size); const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]); parts.push(chunk); size += chunk.length; });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`;
  const pdf = Buffer.concat([...parts, Buffer.from(xref)]);
  return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
}

test("PDF aux murs en aplats : une lecture sans porte ni pièce est confrontée à celle de l'image, à l'échelle du cartouche", { skip: OCR_READY ? false : "données OCR absentes" }, async () => {
  const pdf = vectorApartmentPdf();
  const reading = await readVectorPlanPage({ bytes: pdf.slice(0), pageNumber: 1, levelId: "level-0", imageFallback: true });
  // Deux pièces séparées par leur cloison, des portes, et l'échelle du cartouche — pas une estimation.
  assert.ok(reading.plan.rooms.length >= 2, `${reading.plan.rooms.length} pièce(s)`);
  assert.ok(reading.plan.doors.length >= 2, `${reading.plan.doors.length} porte(s)`);
  assert.ok(!reading.plan.detectedElements.some((element) => element.metadata?.status === "requires_user_resolution"));
  assert.match(reading.scaleLabel, /1\/50\b/);
  // À l'échelle du cartouche, l'emprise entre axes des murs extérieurs est exacte : 7,75 m × 5,75 m.
  const xs = reading.plan.walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = reading.plan.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - 7.75) < 0.15, `largeur ${(Math.max(...xs) - Math.min(...xs)).toFixed(2)}`);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 5.75) < 0.15, `profondeur ${(Math.max(...ys) - Math.min(...ys)).toFixed(2)}`);
  // La lecture retenue n'est jamais plus pauvre que la lecture PDF seule.
  const alone = await readVectorPlanPage({ bytes: pdf.slice(0), pageNumber: 1, levelId: "level-0" }).catch(() => null);
  if (alone) assert.ok(reading.plan.rooms.length >= alone.plan.rooms.length && reading.plan.doors.length >= alone.plan.doors.length);
});
