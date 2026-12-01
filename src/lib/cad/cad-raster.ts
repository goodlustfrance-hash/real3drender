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
import { CAD_UNIT_TO_METERS, type CanonicalCADDocument } from "./canonical-cad.ts";
import { plainCadText } from "./cad-text.ts";
import { layerFilterOf } from "./cad-layers.ts";

export interface CadRasterOptions {
  width?: number; height?: number; padding?: number;
  /** POUR UN LECTEUR QUI NE VOIT QUE L'IMAGE (l'analyse IA du dossier) : les textes du dessin (noms
   *  de pièces, niveaux, cotes écrites) sont reportés à leur place, et une ÉCHELLE GRAPHIQUE est
   *  tracée à partir des unités réelles du fichier. Sans elle, l'image d'un DWG n'a aucune taille :
   *  le lecteur devrait deviner les mètres, et il doit pouvoir les mesurer. */
  annotate?: boolean;
  /** Reçoit ce que l'image représente en vrai, quand les unités du fichier sont connues : sa
   *  largeur et sa hauteur ENTIÈRES, bord à bord, en mètres. C'est ce qui permet d'écrire l'échelle
   *  en toutes lettres à un lecteur, au lieu de la lui faire lire sur un trait gradué. */
  onExtent?: (extent: { widthM: number; heightM: number }) => void;
  /** Reçoit le passage du dessin à l'image : un point (x, y) du document tombe au pixel
   *  (offsetX + (x − minX) × scale, height − offsetY − (y − minY) × scale). C'est ce qui permet de
   *  superposer à l'image ce qui a été MESURÉ dans le document (les murs lus, pour l'éditeur de tracé). */
  onTransform?: (transform: { minX: number; minY: number; scale: number; offsetX: number; offsetY: number; width: number; height: number }) => void;
}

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
  options.onTransform?.({ minX, minY, scale, offsetX, offsetY, width, height });

  const { createCanvas } = await import("@napi-rs/canvas");
  const canvas = createCanvas(width, height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.lineJoin = "round";
  for (const pass of [false, true]) {
    context.strokeStyle = pass ? "#111111" : "#9a9a9a";
    // Sur une grande image destinée à un lecteur, un trait de 1,6 px disparaît à la réduction.
    context.lineWidth = options.annotate ? (pass ? 3 : 1.2) : (pass ? 1.6 : 0.9);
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
  // Ce que l'image représente en vrai est dit à TOUT appelant (analyse IA, fond de l'éditeur de
  // tracé), annotations ou non.
  const metresPerUnit = document.units === "unknown" ? null : CAD_UNIT_TO_METERS[document.units];
  if (metresPerUnit) options.onExtent?.({ widthM: (width / scale) * metresPerUnit, heightM: (height / scale) * metresPerUnit });
  if (options.annotate) {
    context.fillStyle = "#1b3a8a";
    context.textBaseline = "alphabetic";
    for (const text of document.texts) {
      const value = plainCadText(text.value).trim();
      const x = offsetX + (text.position.x - minX) * scale, y = height - offsetY - (text.position.y - minY) * scale;
      if (!value || value.length > 60 || x < 0 || x > width || y < 0 || y > height) continue;
      context.font = `${Math.round(Math.max(11, Math.min(30, text.height * scale)))}px sans-serif`;
      context.fillText(value, x, y);
    }
    if (metresPerUnit) {
      // La plus grande longueur ronde qui tient dans un quart de l'image.
      const pixelsPerMetre = scale / metresPerUnit;
      const bar = [100, 50, 20, 10, 5, 2, 1].find((metres) => metres * pixelsPerMetre <= width / 4) ?? 1;
      const x0 = padding, y0 = height - Math.max(14, padding / 2), x1 = x0 + bar * pixelsPerMetre;
      context.strokeStyle = "#c2185b"; context.fillStyle = "#c2185b"; context.lineWidth = 3;
      context.beginPath(); context.moveTo(x0, y0); context.lineTo(x1, y0); context.moveTo(x0, y0 - 8); context.lineTo(x0, y0 + 8); context.moveTo(x1, y0 - 8); context.lineTo(x1, y0 + 8); context.stroke();
      context.font = "22px sans-serif";
      context.fillText(`ÉCHELLE GRAPHIQUE : ce trait mesure ${bar} m`, x1 + 14, y0 + 7);
    }
  }
  const png = Uint8Array.from(canvas.toBuffer("image/png"));
  return png.buffer as ArrayBuffer;
}
