import type { ArchitectureImportAdapter, ArchitectureImportInput, ArchitectureImportResult } from "./architecture-import-adapter.ts";
import { ArchitectureImportError } from "./architecture-import-adapter.ts";
import { segmentsToWalls, buildImportedPlan, type LineSegment2D } from "./geometry-to-plan.ts";

// Adapter SVG RÉEL (étape "LAST FUNCTIONAL GAP", point 4) : extrait la géométrie vectorielle
// (path/line/polyline/polygon/rect) plutôt que de rastériser l'image — un SVG contient déjà des
// coordonnées exactes, les jeter pour repasser par une analyse visuelle IA serait une régression de
// précision. Parseur volontairement léger (regex sur les attributs, pas un moteur XML complet) :
// Node n'a pas de DOMParser natif, et le sous-ensemble SVG utile à un plan d'architecture (formes
// simples, pas de texte/gradients/filtres) ne justifie pas une dépendance XML lourde.
const NUMBER = /-?\d*\.?\d+(?:e-?\d+)?/.source;

function parseAttr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*"([^"]*)"`));
  return match ? match[1] : null;
}

function parseNumberAttr(tag: string, name: string): number | null {
  const raw = parseAttr(tag, name);
  if (raw === null) return null;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : null;
}

function parsePoints(raw: string): Array<{ x: number; y: number }> {
  const numbers = raw.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
  const points: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
  return points;
}

function pointsToSegments(points: Array<{ x: number; y: number }>, closed: boolean): LineSegment2D[] {
  const segments: LineSegment2D[] = [];
  for (let i = 0; i + 1 < points.length; i++) segments.push({ start: points[i], end: points[i + 1] });
  if (closed && points.length > 2) segments.push({ start: points[points.length - 1], end: points[0] });
  return segments;
}

// Sous-ensemble volontairement limité : M/m (moveto), L/l (lineto), H/h (horizontal), V/v
// (vertical), Z/z (fermeture) — absolu ET relatif. Courbes (C/S/Q/T/A) explicitement NON
// supportées : les approximer par des segments donnerait une fausse impression de précision
// vectorielle sur une géométrie qui, en réalité, n'a pas été convertie.
function parsePathData(d: string): { points: Array<{ x: number; y: number }>; closed: boolean; unsupported: boolean } {
  const tokens = d.match(/[MLHVZmlhvz]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const points: Array<{ x: number; y: number }> = [];
  let cursor = { x: 0, y: 0 };
  let closed = false;
  let unsupported = false;
  let i = 0;
  let command = "";
  while (i < tokens.length) {
    if (/[MLHVZmlhvz]/.test(tokens[i])) { command = tokens[i]; i++; }
    const relative = command === command.toLowerCase();
    switch (command.toUpperCase()) {
      case "M":
      case "L": {
        const x = Number.parseFloat(tokens[i]); const y = Number.parseFloat(tokens[i + 1]); i += 2;
        if (!Number.isFinite(x) || !Number.isFinite(y)) { unsupported = true; break; }
        cursor = relative ? { x: cursor.x + x, y: cursor.y + y } : { x, y };
        points.push({ ...cursor });
        break;
      }
      case "H": { const x = Number.parseFloat(tokens[i]); i += 1; if (!Number.isFinite(x)) { unsupported = true; break; } cursor = { x: relative ? cursor.x + x : x, y: cursor.y }; points.push({ ...cursor }); break; }
      case "V": { const y = Number.parseFloat(tokens[i]); i += 1; if (!Number.isFinite(y)) { unsupported = true; break; } cursor = { x: cursor.x, y: relative ? cursor.y + y : y }; points.push({ ...cursor }); break; }
      case "Z": closed = true; break;
      default: unsupported = true; i++;
    }
  }
  return { points, closed, unsupported };
}

// Résolution d'échelle (étape "LAST FUNCTIONAL GAP") : un SVG n'a d'unité réelle que si width/
// height du <svg> racine portent une unité physique (mm/cm/m/in) — sinon aucune promesse de
// précision métrique n'est faite (avertissement explicite dans le résultat, confidence réduite).
function resolveUnitScale(svg: string): { scale: number; assumed: boolean } {
  const rootMatch = svg.match(/<svg\b[^>]*>/);
  const root = rootMatch ? rootMatch[0] : "";
  const viewBox = parseAttr(root, "viewBox");
  const widthRaw = parseAttr(root, "width");
  const viewBoxWidth = viewBox ? Number.parseFloat(viewBox.trim().split(/\s+/)[2]) : null;
  if (widthRaw && viewBoxWidth && viewBoxWidth > 0) {
    const unitMatch = widthRaw.match(new RegExp(`^(${NUMBER})(mm|cm|m|in)$`));
    if (unitMatch) {
      const value = Number.parseFloat(unitMatch[1]);
      const unit = unitMatch[2];
      const meters = unit === "mm" ? value / 1000 : unit === "cm" ? value / 100 : unit === "in" ? value * 0.0254 : value;
      return { scale: meters / viewBoxWidth, assumed: false };
    }
  }
  // Aucune unité physique déclarée : hypothèse documentée 1 unité SVG = 1 cm (convention courante
  // d'export de plan à l'échelle) — jamais silencieuse, voir `warnings` dans convert().
  return { scale: 0.01, assumed: true };
}

export const svgImportAdapter: ArchitectureImportAdapter = {
  formatId: "svg",
  supports(input) { return input.mimeType === "image/svg+xml" || input.filename.toLowerCase().endsWith(".svg"); },
  async convert(input: ArchitectureImportInput): Promise<ArchitectureImportResult> {
    const svg = new TextDecoder().decode(input.bytes);
    if (!/<svg[\s>]/.test(svg)) throw new ArchitectureImportError("PARSE_FAILED", "Fichier SVG invalide.");
    const { scale, assumed } = resolveUnitScale(svg);
    const segments: LineSegment2D[] = [];
    const warnings: string[] = [];
    if (assumed) warnings.push("Aucune unité physique (mm/cm/m/in) déclarée sur le SVG : échelle supposée 1 unité = 1 cm.");

    for (const tag of svg.match(/<line\b[^>]*\/?>/g) ?? []) {
      const x1 = parseNumberAttr(tag, "x1"), y1 = parseNumberAttr(tag, "y1"), x2 = parseNumberAttr(tag, "x2"), y2 = parseNumberAttr(tag, "y2");
      if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) segments.push({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 } });
    }
    for (const tag of svg.match(/<rect\b[^>]*\/?>/g) ?? []) {
      const x = parseNumberAttr(tag, "x") ?? 0, y = parseNumberAttr(tag, "y") ?? 0, w = parseNumberAttr(tag, "width"), h = parseNumberAttr(tag, "height");
      if (w !== null && h !== null) segments.push(...pointsToSegments([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], true));
    }
    for (const tag of svg.match(/<polygon\b[^>]*\/?>/g) ?? []) {
      const raw = parseAttr(tag, "points");
      if (raw) segments.push(...pointsToSegments(parsePoints(raw), true));
    }
    for (const tag of svg.match(/<polyline\b[^>]*\/?>/g) ?? []) {
      const raw = parseAttr(tag, "points");
      if (raw) segments.push(...pointsToSegments(parsePoints(raw), false));
    }
    let unsupportedPaths = 0;
    for (const tag of svg.match(/<path\b[^>]*\/?>/g) ?? []) {
      const d = parseAttr(tag, "d");
      if (!d) continue;
      const { points, closed, unsupported } = parsePathData(d);
      if (unsupported) unsupportedPaths++;
      segments.push(...pointsToSegments(points, closed));
    }
    if (unsupportedPaths > 0) warnings.push(`${unsupportedPaths} tracé(s) <path> utilisant des courbes (C/S/Q/T/A) ignoré(s) partiellement : seuls les segments droits (M/L/H/V/Z) sont convertis.`);

    if (segments.length === 0) throw new ArchitectureImportError("EMPTY_GEOMETRY", "Aucune géométrie exploitable (ligne, rectangle, polygone, tracé) trouvée dans ce SVG.");
    const walls = segmentsToWalls(segments, scale);
    if (walls.length === 0) throw new ArchitectureImportError("EMPTY_GEOMETRY", "Toutes les géométries trouvées étaient trop petites pour former un mur exploitable.");
    return { plan: buildImportedPlan(walls, { filename: input.filename, mimeType: "image/svg+xml" }), warnings };
  },
};
