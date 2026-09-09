import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import type { Canvas, SKRSContext2D } from "@napi-rs/canvas";
import { readVectorPlanPage, VectorPlanError } from "../src/lib/plan-import/pdf-vector-plan.ts";
import { metresPerPoint } from "../src/lib/plan-import/pdf-vector-walls.ts";

// Ticket « MOTEUR GÉNÉRIQUE PDF → 3D » : une page RASTER architecturale ne doit plus signifier
// « impossible à reconstruire » (NOT_VECTOR). Elle est rendue en image, son encre devient des traits
// et son texte de l'OCR positionné — puis elle traverse LE MÊME pipeline canonique que le vectoriel.
// Ce test construit un VRAI PDF d'une page JPEG (aucun trait vectoriel, aucune couche texte) et le
// lit de bout en bout : c'est la seule preuve que raster et vectoriel convergent.

// Un dossier de cache temporaire, content-adressé : le test ne touche jamais data/pdf-primitives.
process.env.PDF_PRIMITIVES_CACHE_DIR = join(mkdtempSync(join(tmpdir(), "raster-geometry-")), "cache");

const K = metresPerPoint(100); // 1 pt à l'échelle 1/100 = 3,5278 cm
const PX = 3; // l'image est dessinée à 3 px par point : le rendu OCR (scale 3) est 1:1, sans flou

/** PDF d'UNE page dont tout le contenu est une image — comme les 33 pages du dossier Oasis. */
function imagePdf(raw: Buffer, widthPx: number, heightPx: number, widthPt: number, heightPt: number): ArrayBuffer {
  const data = deflateSync(raw);
  const objects = new Map<number, Buffer>();
  const put = (num: number, body: Buffer | string) => objects.set(num, Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"));
  put(1, "<< /Type /Catalog /Pages 2 0 R >>");
  put(2, "<< /Type /Pages /Count 1 /Kids [3 0 R] >>");
  put(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`);
  const stream = Buffer.from(`q ${widthPt} 0 0 ${heightPt} 0 0 cm /Im0 Do Q`, "latin1");
  put(4, Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"), stream, Buffer.from("\nendstream", "latin1")]));
  put(5, Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>\nstream\n`, "latin1"),
    data, Buffer.from("\nendstream", "latin1"),
  ]));
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  const offsets = new Map<number, number>();
  let at = parts[0].length;
  for (const num of [...objects.keys()].sort((a, b) => a - b)) {
    offsets.set(num, at);
    const chunk = Buffer.concat([Buffer.from(`${num} 0 obj\n`, "latin1"), objects.get(num)!, Buffer.from("\nendobj\n", "latin1")]);
    parts.push(chunk);
    at += chunk.length;
  }
  const top = Math.max(...objects.keys()) + 1;
  let xref = `xref\n0 ${top}\n0000000000 65535 f \n`;
  for (let num = 1; num < top; num += 1) xref += `${String(offsets.get(num) ?? 0).padStart(10, "0")} 00000 n \n`;
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${top} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
  const pdf = Buffer.concat(parts);
  return pdf.buffer.slice(pdf.byteOffset, pdf.byteOffset + pdf.byteLength) as ArrayBuffer;
}

/** Les pixels RGB bruts d'un canvas, sans ré-encodage : l'encre reste exactement celle dessinée. */
function rawPixels(canvas: Canvas): Buffer {
  const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  const raw = Buffer.alloc(canvas.width * canvas.height * 3);
  for (let i = 0; i < canvas.width * canvas.height; i += 1) raw.set([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], i * 3);
  return raw;
}

/** Un plan de maçonnerie dessiné en TRAITS (deux lignes fines par mur, jamais de poché plein) :
 *  rectangle extérieur de 10,00 m × 3,50 m à l'échelle 1/100, six refends, cartouche et cote
 *  imprimée. C'est le langage graphique que buildVectorGeometry sait lire sur une page vectorielle —
 *  il doit le retrouver à l'identique depuis l'encre du scan. */
async function scannedPlanPdf(): Promise<ArrayBuffer> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const widthPt = 700, heightPt = 500;
  const canvas = createCanvas(widthPt * PX, heightPt * PX);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";

  // Deux faces fines par mur, séparées de 0,20 m (5,67 pt à 1/100), dessinées en rectangles ENTIER
  // de pixels : l'encre est nette, sans antialiasage qui épaissirait les traits mesurés.
  const face = 2 * PX;
  const wall = (x0: number, y0: number, x1: number, y1: number) => {
    const horizontal = Math.abs(y1 - y0) < Math.abs(x1 - x0);
    const half = Math.round((((0.2 / K) / 2) * PX));
    const mid = Math.round(((horizontal ? (y0 + y1) / 2 : (x0 + x1) / 2) * PX));
    for (const side of [-1, 1]) {
      const at = mid + side * half;
      if (horizontal) ctx.fillRect(Math.round(x0 * PX), at - face / 2, Math.round((x1 - x0) * PX), face);
      else ctx.fillRect(at - face / 2, Math.round(y0 * PX), face, Math.round((y1 - y0) * PX));
    }
  };
  // Rectangle extérieur 10,00 × 3,50 m, centrelines aux coordonnées ci-dessous.
  const x0 = 100, x1 = 100 + 10 / K, y0 = 200, y1 = 200 + 3.5 / K;
  wall(x0, y0, x1, y0); wall(x0, y1, x1, y1); wall(x0, y0, x0, y1); wall(x1, y0, x1, y1);
  // Refends et mur partiel à longueurs RÉELLES (jamais une trame régulière, que le contrôle de
  // plausibilité rejette à juste titre), tous RELIÉS aux murs qu'ils rencontrent : un about libre
  // est du mobilier pour le filtre structural, pas une cloison. Assez de faces pour une famille de
  // plume statistique.
  const mid = 200 + 1.2 / K;
  wall(x0 + 2.5 / K, y0, x0 + 2.5 / K, y1);
  wall(x0 + 4.1 / K, y0, x0 + 4.1 / K, mid);
  wall(x0 + 5.3 / K, mid, x0 + 5.3 / K, y1);
  wall(x0 + 6.9 / K, mid, x0 + 6.9 / K, y1);
  wall(x0 + 8.4 / K, mid, x0 + 8.4 / K, y1);
  wall(x0 + 2.5 / K, mid, x0 + 6.9 / K, mid);
  // Cartouche et cote hors-tout, imprimés dans l'image en POLICE À TRAITS (comme le txt.shx d'un
  // plan CAD — le serveur n'a aucune police raster) : l'échelle et sa vérification viennent de l'OCR.
  strokedText(ctx, "Echelle 1/100", 60 * PX, 20 * PX, 14 * PX);
  strokedText(ctx, "10.00", 60 * PX, 50 * PX, 14 * PX);
  // UNE PISCINE : hachuris oblique à 45° à gauche du bâtiment, en dehors de ses murs. C'est ainsi
  // que l'eau se dessine sur un plan — et c'est ce que la lecture raster doit retrouver comme SITE.
  const poolX0 = Math.round(500 * PX), poolY0 = Math.round(80 * PX), poolW = Math.round(56 * PX), poolH = Math.round(170 * PX);
  ctx.save();
  ctx.beginPath();
  ctx.rect(poolX0, poolY0, poolW, poolH);
  ctx.clip();
  ctx.strokeStyle = "#101010";
  ctx.lineWidth = 1;
  for (let d = -poolH; d < poolW + poolH; d += 8) {
    ctx.beginPath();
    ctx.moveTo(poolX0 + d, poolY0);
    ctx.lineTo(poolX0 + d + poolH, poolY0 + poolH);
    ctx.stroke();
  }
  ctx.restore();

  return imagePdf(rawPixels(canvas), canvas.width, canvas.height, widthPt, heightPt);
}

/** Police à traits minimale (les seuls caractères du cartouche), dessinée en traits noirs épais —
 *  exactement la famille graphique qu'un plan d'exécution imprime et que l'OCR sait lire. */
const GLYPHS: Record<string, number[][]> = {
  E: [[0, 0, 0.6, 0], [0, 0, 0, 1], [0, 0.5, 0.45, 0.5], [0, 1, 0.6, 1]],
  c: [[0.6, 0.2, 0.3, 0.05], [0.3, 0.05, 0.05, 0.4], [0.05, 0.4, 0.05, 0.6], [0.05, 0.6, 0.3, 0.95], [0.3, 0.95, 0.6, 0.8]],
  h: [[0.05, 0, 0.05, 1], [0.05, 0.45, 0.5, 0.45], [0.5, 0.45, 0.5, 1]],
  e: [[0.05, 0.45, 0.55, 0.45], [0.55, 0.45, 0.5, 0.85], [0.5, 0.85, 0.3, 0.95], [0.3, 0.95, 0.1, 0.85], [0.1, 0.85, 0.05, 0.6], [0.05, 0.6, 0.05, 0.4], [0.05, 0.4, 0.15, 0.15], [0.15, 0.15, 0.35, 0.05], [0.35, 0.05, 0.55, 0.15]],
  l: [[0.1, 0, 0.1, 1]],
  "1": [[0, 0.2, 0.35, 0], [0.35, 0, 0.35, 1], [0.1, 1, 0.6, 1]],
  "/": [[0.65, 0, 0.05, 1]],
  "0": [[0.1, 0.1, 0.45, 0.05], [0.45, 0.05, 0.55, 0.4], [0.55, 0.4, 0.55, 0.6], [0.55, 0.6, 0.45, 0.95], [0.45, 0.95, 0.1, 0.9], [0.1, 0.9, 0.05, 0.6], [0.05, 0.6, 0.05, 0.4], [0.05, 0.4, 0.1, 0.1]],
  ".": [[0.15, 0.95, 0.25, 0.95]],
};

function strokedText(ctx: SKRSContext2D, text: string, x: number, y: number, height: number) {
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = Math.max(4, height / 9);
  let cursor = x;
  for (const character of text) {
    if (character === " ") { cursor += height * 0.45; continue; }
    const strokes = GLYPHS[character];
    if (!strokes) continue;
    for (const [gx0, gy0, gx1, gy1] of strokes) {
      ctx.beginPath();
      ctx.moveTo(cursor + gx0 * height * 0.7, y + gy0 * height);
      ctx.lineTo(cursor + gx1 * height * 0.7, y + gy1 * height);
      ctx.stroke();
    }
    cursor += height * 0.75;
  }
}

test("un plan scanné (JPEG, aucune couche vectorielle) devient les mêmes murs qu'un plan vectoriel", async () => {
  const pdf = await scannedPlanPdf();

  const reading = await readVectorPlanPage({ bytes: pdf, pageNumber: 1, levelId: "level-0" });
  assert.equal(reading.sourceKind, "raster", "la page reste annoncée pour ce qu'elle est : un scan");
  assert.equal(reading.scaleLabel, "1/100", "l'échelle est lue dans le cartouche par OCR");
  assert.equal(reading.scale.ok, true, reading.scale.reason ?? "échelle vérifiée sur la cote imprimée et les épaisseurs");
  assert.equal(reading.plan.provenance?.provider, "pdf-raster");

  // MÊME LECTURE QUE LE VECTORIEL : l'emprise hors-tout est 10,00 m — aux épaisseurs de trait près,
  // la cote est imprimée entre nus et l'emprise est mesurée entre axes.
  assert.ok(reading.plan.walls.length >= 8, `${reading.plan.walls.length} murs lus depuis l'encre`);
  const extent = reading.geometry.extent;
  assert.ok(Math.abs(extent.width - 10) < 0.35, `emprise X ${extent.width} m (attendu ~10)`);
  assert.ok(Math.abs(extent.height - 3.5) < 0.35, `emprise Y ${extent.height} m (attendu ~3,5)`);
  const thicknesses = reading.plan.walls.map((wall) => wall.thickness ?? 0);
  const median = [...thicknesses].sort((a, b) => a - b)[thicknesses.length >> 1];
  assert.ok(Math.abs(median - 0.2) < 0.05, `épaisseur médiane ${median} m (attendu ~0,20)`);

  // LA PISCINE devient un SITE : bassin hachuré hors des murs, dimensions d'emprise mesurées.
  assert.ok(reading.plan.site, "une zone d'eau hachurée doit produire un site");
  assert.equal(reading.plan.site!.pools.length, 1, "un bassin, pas une collection de taches");
  const [pool] = reading.plan.site!.pools;
  assert.ok(Math.abs(pool.length - 170 / 72 * 2.54) < 0.3 || Math.abs(pool.length - 6) < 0.3, `longueur du bassin ${pool.length} m (attendu ~6)`);
  assert.ok(Math.abs(pool.width - 56 / 72 * 2.54) < 0.25 || Math.abs(pool.width - 1.97) < 0.25, `largeur du bassin ${pool.width} m (attendu ~1,97)`);
  assert.equal(pool.depthStatus, "undocumented", "aucune profondeur inventée");
});

test("une page image sans dessin de plan reste refusée avec NOT_VECTOR — jamais devinée", async () => {
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(600 * 2, 400 * 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  strokedText(ctx, "Echelle 1/100", 120, 60, 90);
  const pdf = imagePdf(rawPixels(canvas), canvas.width, canvas.height, 1200, 800);

  await assert.rejects(
    () => readVectorPlanPage({ bytes: pdf, pageNumber: 1, levelId: "level-0" }),
    (error: unknown) => error instanceof VectorPlanError && error.code === "NOT_VECTOR",
  );
});
