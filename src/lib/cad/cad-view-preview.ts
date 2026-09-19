// APERÇU d'une vue CAD (ticket « DWG PROFESSIONNEL : DÉTECTION DES VUES / CALQUES »).
//
// Une carte de sélection sans image ne sert à rien : l'utilisateur doit VOIR le dessin qu'il coche.
// L'aperçu est un SVG tracé à partir de la géométrie réellement lue — aucune rastérisation, aucun
// appel externe, aucun modèle d'image : ce sont les traits du fichier, à l'échelle.
//
// Deux niveaux de gris volontaires : la géométrie de bâtiment (celle qui deviendra des murs) est
// tracée en foncé, ce qui est écarté (cotes, hachures, mobilier, axes) en clair. La carte montre
// donc, littéralement, ce qui sera importé et ce qui ne le sera pas.
//
// Par défaut, les cartes de sélection omettent les textes. La revue authentifiée peut demander
// les annotations source, échappées en XML et transportées uniquement dans une image SVG.
import type { CanonicalCADDocument } from "./canonical-cad.ts";
import { plainCadText } from "./cad-views.ts";
import { layerFilterOf } from "./cad-layers.ts";

export interface ViewPreviewOptions { width?: number; height?: number; padding?: number; annotations?: boolean }

interface Polyline { points: Array<{ x: number; y: number }>; building: boolean }

const ARC_STEPS = 10;

function polylinesOf(document: CanonicalCADDocument): Polyline[] {
  const filter = layerFilterOf(document);
  const shapes: Polyline[] = [];
  for (const line of document.lines) shapes.push({ points: [line.start, line.end], building: filter.keeps(line.layer) });
  for (const polyline of document.polylines) {
    const points = polyline.closed && polyline.points.length > 2 ? [...polyline.points, polyline.points[0]] : polyline.points;
    shapes.push({ points, building: filter.keeps(polyline.layer) });
  }
  for (const arc of document.arcs) {
    const start = (arc.startAngle * Math.PI) / 180;
    const end = (arc.endAngle * Math.PI) / 180;
    const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
    const points = Array.from({ length: ARC_STEPS + 1 }, (_, step) => {
      const angle = start + (sweep * step) / ARC_STEPS;
      return { x: arc.center.x + arc.radius * Math.cos(angle), y: arc.center.y + arc.radius * Math.sin(angle) };
    });
    shapes.push({ points, building: filter.keeps(arc.layer) });
  }
  return shapes;
}

/** Aperçu SVG d'un document (ou d'une vue extraite). Renvoie `null` quand il n'y a rien à
 *  montrer — une carte sans aperçu est plus honnête qu'un cadre vide présenté comme un dessin. */
export function viewPreviewSvg(document: CanonicalCADDocument, options: ViewPreviewOptions = {}): string | null {
  const width = options.width ?? 320;
  const height = options.height ?? 220;
  const padding = options.padding ?? 8;
  const shapes = polylinesOf(document).filter((shape) => shape.points.length >= 2);
  if (shapes.length === 0) return null;

  const labels = options.annotations ? document.texts.filter(t => Number.isFinite(t.position.x) && Number.isFinite(t.position.y) && t.value.trim()) : [];
  // Pas de `Math.min(...xs)` : une planche réelle porte 200 000 points, et l'étalement en arguments
  // débordait la pile — l'aperçu échouait, et avec lui toute la lecture des vues du fichier.
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const extend = (point: { x: number; y: number }) => { if (point.x < minX) minX = point.x; if (point.x > maxX) maxX = point.x; if (point.y < minY) minY = point.y; if (point.y > maxY) maxY = point.y; };
  for (const shape of shapes) for (const point of shape.points) extend(point);
  for (const label of labels) extend(label.position);
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  // Une seule échelle pour X et Y : un aperçu étiré donnerait une fausse idée des proportions du
  // dessin, ce qui est exactement ce qu'on demande à l'utilisateur de juger.
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  // L'axe Y du dessin monte, celui du SVG descend : sans ce retournement, tout aperçu serait
  // affiché tête en bas.
  const project = (point: { x: number; y: number }) => `${(offsetX + (point.x - minX) * scale).toFixed(1)},${(height - offsetY - (point.y - minY) * scale).toFixed(1)}`;

  const draw = (building: boolean) => shapes
    .filter((shape) => shape.building === building)
    .map((shape) => `<polyline points="${shape.points.map(project).join(" ")}"/>`)
    .join("");

  const secondary = draw(false);
  const primary = draw(true);
  const escape = (s:string) => s.replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;", "'":"&apos;"})[c]!);
  const annotations = labels.map(t=>{const [x,y]=project(t.position).split(",");const size=Number.isFinite(t.height)?Math.max(3,Math.min(24,t.height*scale)):8;return `<text x="${x}" y="${y}" font-size="${size.toFixed(1)}">${escape(plainCadText(t.value))}</text>`;}).join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `<rect width="${width}" height="${height}" fill="#f6f5f2"/>`,
    secondary ? `<g fill="none" stroke="#c9c6bd" stroke-width="0.7" stroke-linejoin="round">${secondary}</g>` : "",
    primary ? `<g fill="none" stroke="#2f2d29" stroke-width="1.1" stroke-linejoin="round">${primary}</g>` : "",
    annotations ? `<g fill="#171717" font-family="sans-serif">${annotations}</g>` : "",
    `</svg>`,
  ].join("");
}

/** L'aperçu prêt à poser dans un `<img src=…>`. Base64 : le SVG voyage alors comme une image, il
 *  n'est jamais injecté dans le balisage de la page. */
export function viewPreviewDataUri(document: CanonicalCADDocument, options?: ViewPreviewOptions): string | null {
  const svg = viewPreviewSvg(document, options);
  return svg === null ? null : `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
