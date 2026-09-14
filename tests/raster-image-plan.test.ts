import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import type { ProjectPlan } from "../src/types/index.ts";
import { readWallMass, type MassWall } from "../src/lib/plan-import/raster-wall-mass.ts";
import { loadPlanImage } from "../src/lib/plan-import/pdf-raster-extract.ts";
import { scaleFromDimensionChains, metresPerPoint } from "../src/lib/plan-import/pdf-vector-walls.ts";
import { assessSourceFidelity, FIDELITY_MISMATCH_MESSAGE, withSourceFidelity } from "../src/lib/plan-import/source-fidelity.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import { mergeEnrichmentKeepingEvidence } from "../src/lib/plan-analysis-provider.ts";
import { createRebuildProjectHandler, type ProjectRebuildDeps } from "../src/lib/projects/project-rebuild-handler.ts";
import { guessDocumentRole, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { existsSync, readFileSync } from "node:fs";
import { decodeEvidence } from "../src/lib/plan-import/raster-wall-mass.ts";
import { readRasterImagePlan } from "../src/lib/plan-import/pdf-vector-plan.ts";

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
  // Les chambres portent le nom écrit dans leur espace.
  for (const name of ["Chambre 1", "Chambre 2", "Chambre 3"]) assert.ok(plan.rooms.some((room) => room.name.includes(name)), name);
  // Et la maison inventée reste refusée sur les preuves de CETTE lecture.
  assert.equal(assessSourceFidelity(fixture("nighty-png-ai-plan.json") as ProjectPlan, reading.evidence, { registration: "fit", scaleKnown: true }).status, "mismatch");
});
