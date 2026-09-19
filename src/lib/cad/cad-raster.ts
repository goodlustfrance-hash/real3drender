// Image PNG d'une vue CAD (ticket « DÉTECTION DES VUES / CALQUES »).
//
// Pourquoi : une COUPE ou une FAÇADE extraite d'un DWG doit pouvoir alimenter le workflow déjà
// validé (contraintes Z, contrôle de façade). Ce workflow lit un DOCUMENT — il attend une image,
// pas un binaire DWG. Plutôt que d'inventer une seconde lecture parallèle, on lui donne ce qu'il
// sait lire : le dessin, tracé à partir de la géométrie exacte du fichier, sur ce serveur.
//
// Aucune information n'est fabriquée : le PNG n'est qu'un rendu des traits réellement présents.
// La géométrie de bâtiment est tracée en noir, les annotations (cotes, hachures, mobilier, axes) en
// gris — elles restent visibles, parce qu'une cotation est justement ce qui donne les hauteurs
// d'une coupe.
import type { CanonicalCADDocument } from "./canonical-cad.ts";
import { layerFilterOf } from "./cad-layers.ts";

export interface CadRasterOptions { width?: number; height?: number; padding?: number }

interface Stroke { points: Array<{ x: number; y: number }>; building: boolean }

const ARC_STEPS = 16;

function strokesOf(document: CanonicalCADDocument): Stroke[] {
  const filter = layerFilterOf(document);
  const strokes: Stroke[] = [];
  for (const line of document.lines) strokes.push({ points: [line.start, line.end], building: filter.keeps(line.layer) });
  for (const polyline of document.polylines) {
    const points = polyline.closed && polyline.points.length > 2 ? [...polyline.points, polyline.points[0]] : polyline.points;
    strokes.push({ points, building: filter.keeps(polyline.layer) });
  }
  for (const arc of document.arcs) {
    const start = (arc.startAngle * Math.PI) / 180;
    const end = (arc.endAngle * Math.PI) / 180;
    const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
    strokes.push({
      building: filter.keeps(arc.layer),
      points: Array.from({ length: ARC_STEPS + 1 }, (_, step) => {
        const angle = start + (sweep * step) / ARC_STEPS;
        return { x: arc.center.x + arc.radius * Math.cos(angle), y: arc.center.y + arc.radius * Math.sin(angle) };
      }),
    });
  }
  return strokes;
}

/** Rend le document en PNG. `null` quand il n'y a aucun trait : on ne produit jamais une image
 *  blanche qui serait ensuite « lue » comme un document vide. */
export async function rasterizeCanonicalDocument(document: CanonicalCADDocument, options: CadRasterOptions = {}): Promise<ArrayBuffer | null> {
  const width = options.width ?? 1400;
  const height = options.height ?? 1000;
  const padding = options.padding ?? 24;
  const strokes = strokesOf(document).filter((stroke) => stroke.points.length >= 2);
  if (strokes.length === 0) return null;

  const xs = strokes.flatMap((stroke) => stroke.points.map((point) => point.x));
  const ys = strokes.flatMap((stroke) => stroke.points.map((point) => point.y));
  // Boucle plutôt qu'étalement : au-delà de ~100 000 points, `Math.min(...xs)` déborde la pile.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const x of xs) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
  for (const y of ys) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;

  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.lineJoin = "round";
  for (const pass of [false, true]) {
    context.strokeStyle = pass ? "#111111" : "#9a9a9a";
    context.lineWidth = pass ? 1.6 : 0.9;
    context.beginPath();
    for (const stroke of strokes) {
      if (stroke.building !== pass) continue;
      stroke.points.forEach((point, index) => {
        const x = offsetX + (point.x - minX) * scale;
        // L'axe Y du dessin monte, celui de l'image descend.
        const y = height - offsetY - (point.y - minY) * scale;
        if (index === 0) context.moveTo(x, y); else context.lineTo(x, y);
      });
    }
    context.stroke();
  }
  const png = Uint8Array.from(canvas.toBuffer("image/png"));
  return png.buffer as ArrayBuffer;
}
