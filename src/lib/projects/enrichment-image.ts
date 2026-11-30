// LES IMAGES MONTRÉES AU MODÈLE pour qualifier un plan mesuré (voir measured-plan-enrichment.ts) :
// le dessin d'origine, et les repères posés dessus. Module à part : il dessine, donc il charge le
// moteur de dessin — la logique des questions et des réponses, elle, se teste sans lui.
import type { Coordinate, ProjectPlan } from "../../types/index.ts";
import type { EnrichmentImage, EnrichmentMarker } from "./measured-plan-enrichment.ts";

const LONG_EDGE_PX = 2600;

/** UNE PAGE PDF : le plan mesuré est dans le repère de la page (mètres = points × échelle). */
export function pdfPageImage(plan: ProjectPlan, rendered: { bytes: ArrayBuffer; width: number; height: number }): EnrichmentImage | null {
  const page = plan.coordinateSystem.sourceDimensions, perPoint = plan.coordinateSystem.imageToPlan?.scaleX;
  if (!page || !perPoint || page.width <= 0) return null;
  const pixelsPerMetre = rendered.width / page.width / perPoint;
  return { png: new Uint8Array(rendered.bytes), width: rendered.width, height: rendered.height, toPixel: (point) => ({ x: point.x * pixelsPerMetre, y: point.y * pixelsPerMetre }) };
}

/** Échelle de rendu d'une page pour que son long côté fasse la taille voulue. */
export const pdfPageScale = (plan: ProjectPlan): number => {
  const page = plan.coordinateSystem.sourceDimensions;
  return page ? Math.min(4, Math.max(1, LONG_EDGE_PX / Math.max(page.width, page.height))) : 2;
};

/** UNE PLANCHE CAO : le plan garde le tracé d'origine dans SON repère (`sourceDrawings`) — traits et
 *  textes. L'image est dessinée à partir de lui : aucun recalage à supposer. */
export async function cadDrawingImage(plan: ProjectPlan, levelId?: string): Promise<EnrichmentImage | null> {
  const drawings = (plan.sourceDrawings ?? []).filter((drawing) => !levelId || drawing.levelId === levelId);
  const points = drawings.flatMap((drawing) => drawing.paths.flat());
  if (points.length < 4) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const point of points) { if (point.x < minX) minX = point.x; if (point.x > maxX) maxX = point.x; if (point.y < minY) minY = point.y; if (point.y > maxY) maxY = point.y; }
  const span = Math.max(maxX - minX, maxY - minY) || 1, pad = 60, scale = (LONG_EDGE_PX - 2 * pad) / span;
  const width = Math.ceil((maxX - minX) * scale + 2 * pad), height = Math.ceil((maxY - minY) * scale + 2 * pad);
  // Le repère du plan CAO monte ; celui de l'image descend.
  const up = plan.coordinateSystem.positiveY !== "down";
  const toPixel = (point: Coordinate): Coordinate => ({ x: pad + (point.x - minX) * scale, y: up ? height - pad - (point.y - minY) * scale : pad + (point.y - minY) * scale });
  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(width, height), context = canvas.getContext("2d");
  context.fillStyle = "#ffffff"; context.fillRect(0, 0, width, height);
  context.strokeStyle = "#151515"; context.lineWidth = 1.6; context.lineJoin = "round";
  context.beginPath();
  for (const drawing of drawings) for (const path of drawing.paths) path.forEach((point, index) => { const pixel = toPixel(point); if (index === 0) context.moveTo(pixel.x, pixel.y); else context.lineTo(pixel.x, pixel.y); });
  context.stroke();
  context.fillStyle = "#1b3a8a";
  for (const drawing of drawings) for (const label of drawing.labels ?? []) {
    const pixel = toPixel(label.position);
    context.font = `${Math.round(Math.max(12, Math.min(30, label.height * scale)))}px sans-serif`;
    context.fillText(label.text.slice(0, 60), pixel.x, pixel.y);
  }
  return { png: Uint8Array.from(canvas.toBuffer("image/png")), width, height, toPixel };
}

/** POSE LES REPÈRES : une pastille pleine par élément, « R… » pour une pièce, « O… » pour une
 *  ouverture — assez grande pour être lue une fois l'image réduite par le fournisseur. */
export async function annotateEnrichmentImage(image: EnrichmentImage, markers: EnrichmentMarker[]): Promise<Uint8Array> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const canvas = createCanvas(image.width, image.height), context = canvas.getContext("2d");
  context.drawImage(await loadImage(Buffer.from(image.png)), 0, 0, image.width, image.height);
  const size = Math.round(Math.max(15, Math.max(image.width, image.height) / 130));
  context.font = `bold ${size}px sans-serif`; context.textBaseline = "middle"; context.textAlign = "center";
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  for (const marker of markers) {
    const pixel = image.toPixel(marker.at), room = marker.kind === "room", colour = room ? "#0b57d0" : "#d93f0b";
    const boxWidth = context.measureText(marker.alias).width + size * 0.6, boxHeight = size * 1.35;
    // LE REPÈRE NE CACHE PAS CE QU'IL DÉSIGNE. Une pastille posée sur une ouverture couvrait l'arc
    // du battant — le seul indice qui en fait une porte. L'élément reçoit un point, et son
    // étiquette est décalée à côté, à la première place libre autour de lui.
    const reach = size * 1.5;
    const spots = room ? [[0, 0]] : [[1, -1], [-1, -1], [1, 1], [-1, 1], [0, -1.6], [0, 1.6], [1.8, 0], [-1.8, 0]];
    const free = spots.map(([dx, dy]) => ({ x: pixel.x + dx! * reach, y: pixel.y + dy! * reach }))
      .find((spot) => !placed.some((other) => Math.abs(other.x - spot.x) < (other.w + boxWidth) / 2 && Math.abs(other.y - spot.y) < (other.h + boxHeight) / 2)) ?? { x: pixel.x + reach, y: pixel.y - reach };
    placed.push({ x: free.x, y: free.y, w: boxWidth, h: boxHeight });
    if (!room) {
      context.strokeStyle = colour; context.lineWidth = 2;
      context.beginPath(); context.moveTo(pixel.x, pixel.y); context.lineTo(free.x, free.y); context.stroke();
      context.fillStyle = colour; context.beginPath(); context.arc(pixel.x, pixel.y, Math.max(3, size / 5), 0, Math.PI * 2); context.fill();
    }
    context.fillStyle = colour;
    context.fillRect(free.x - boxWidth / 2, free.y - boxHeight / 2, boxWidth, boxHeight);
    context.strokeStyle = "#ffffff"; context.lineWidth = 1.5; context.strokeRect(free.x - boxWidth / 2, free.y - boxHeight / 2, boxWidth, boxHeight);
    context.fillStyle = "#ffffff"; context.fillText(marker.alias, free.x, free.y + 1);
  }
  return Uint8Array.from(canvas.toBuffer("image/png"));
}
