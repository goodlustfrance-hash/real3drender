// VUES DE CONTRÔLE AUTOMATISABLES.
//
// Les tests numériques protègent la logique ; ils ne voient pas une maison dont les murs partent
// dans tous les sens, ni un toit posé à côté. Ce module dessine, sans navigateur ni WebGL, les vues
// qui rendent ces absurdités évidentes :
//   - extraction : ce que le moteur a compris du plan (murs avec leur épaisseur, portes, fenêtres,
//     pièces, éléments non résolus) ;
//   - dessus : dalles, murs et couvertures ;
//   - perspective sans toiture, puis avec toiture : les murs extrudés, percés par leurs ouvertures,
//     posés sur leurs dalles.
// Le dessin passe par la MÊME découpe que la scène 3D (segmentWallWithOpenings) : un trou visible
// ici est un trou réel dans la scène.
import type { Coordinate, ProjectPlan } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import { openingWallFillers, segmentWallWithOpenings } from "../3d/geometry.ts";
import { defaultRoofForLevel } from "../3d/roof.ts";
import { buildSceneModel } from "../3d/scene-model.ts";
import { documentedRoofLevel, levelFootprints } from "./surfaces.ts";

type Point3 = [number, number, number];
/** `layer` : 0 dalles, 1 murs et menuiseries, 2 couvertures. Vue d'en haut, une couverture cache
 *  toujours les murs qu'elle recouvre : les couches se dessinent dans cet ordre. */
interface Face { points: Point3[]; fill: string; stroke: string; layer: number }

const WALL = "#d9d3c7", WALL_TOP = "#f2eee6", SLAB = "#8d8a84", COVER = "#7b5e4a", DOOR = "#c0392b", WINDOW = "#2e86c1";

const escape = (value: string) => value.replace(/[<>&"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[char] as string);

function svg(width: number, height: number, body: string, title: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(1)} ${height.toFixed(1)}" width="${Math.round(width)}" height="${Math.round(height)}"><rect width="100%" height="100%" fill="#fbfaf7"/><text x="12" y="22" font-family="sans-serif" font-size="14" fill="#333">${escape(title)}</text>${body}</svg>`;
}

/** Boîte orientée le long d'un segment de plan, en mètres monde (x, y plan, z altitude). */
function boxFaces(a: Coordinate, b: Coordinate, thickness: number, z0: number, z1: number, fill: string, top: string, layer = 1): Face[] {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0 || z1 <= z0) return [];
  const nx = (-dy / length) * (thickness / 2), ny = (dx / length) * (thickness / 2);
  const c = [[a.x + nx, a.y + ny], [b.x + nx, b.y + ny], [b.x - nx, b.y - ny], [a.x - nx, a.y - ny]];
  const bottom = c.map(([x, y]) => [x, y, z0] as Point3), upper = c.map(([x, y]) => [x, y, z1] as Point3);
  const faces: Face[] = [{ points: upper, fill: top, stroke: "#6d665c", layer }];
  for (let index = 0; index < 4; index += 1) {
    const next = (index + 1) % 4;
    faces.push({ points: [bottom[index], bottom[next], upper[next], upper[index]], fill, stroke: "#6d665c", layer });
  }
  return faces;
}

function prismFaces(ring: Coordinate[], z0: number, z1: number, fill: string, top: string, layer: number): Face[] {
  const faces: Face[] = [];
  for (let index = 0; index < ring.length; index += 1) {
    const p = ring[index], q = ring[(index + 1) % ring.length];
    faces.push({ points: [[p.x, p.y, z0], [q.x, q.y, z0], [q.x, q.y, z1], [p.x, p.y, z1]], fill, stroke: "#4d4a45", layer });
  }
  faces.push({ points: ring.map((point) => [point.x, point.y, z1] as Point3), fill: top, stroke: "#4d4a45", layer });
  return faces;
}

const project = ([x, y, z]: Point3): [number, number] => [(x - y) * 0.866, (x + y) * 0.5 - z];

function drawFaces(faces: Face[], title: string): string {
  // Peintre : couche par couche, puis du plus loin au plus proche le long de la direction de vue.
  const depth = (face: Face) => face.points.reduce((total, [x, y, z]) => total + x + y + z * 0.9, 0) / face.points.length;
  const ordered = faces.filter((face) => face.points.length >= 3).sort((first, second) => first.layer - second.layer || depth(first) - depth(second));
  const projected = ordered.map((face) => ({ face, points: face.points.map(project) }));
  const xs = projected.flatMap((entry) => entry.points.map((point) => point[0])), ys = projected.flatMap((entry) => entry.points.map((point) => point[1]));
  if (xs.length === 0) return svg(400, 80, "", `${title} — rien à dessiner`);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min(1400 / Math.max(maxX - minX, 1), 900 / Math.max(maxY - minY, 1));
  const body = projected.map(({ face, points }) => `<polygon points="${points.map(([x, y]) => `${((x - minX) * scale + 20).toFixed(1)},${((y - minY) * scale + 40).toFixed(1)}`).join(" ")}" fill="${face.fill}" stroke="${face.stroke}" stroke-width="0.6" stroke-linejoin="round"/>`).join("");
  return svg((maxX - minX) * scale + 40, (maxY - minY) * scale + 60, body, title);
}

/** Toutes les faces du bâtiment, en mètres monde. */
function buildingFaces(plan: ProjectPlan, withRoof: boolean): Face[] {
  const metre = toMeters(1, plan.unit);
  const m = (point: Coordinate): Coordinate => ({ x: point.x * metre, y: point.y * metre });
  const faces: Face[] = [];
  const levelBase = new Map(plan.levels.map((level) => [level.id, toMeters(level.elevationZ, level.unit)] as const));
  for (const slab of plan.building?.slabs ?? []) {
    const base = levelBase.get(slab.levelId) ?? 0;
    faces.push(...prismFaces(slab.outer.map(m), base - slab.thickness, base, SLAB, slab.status === "needs_confirmation" ? "#d8c9a8" : "#b9b5ad", 0));
  }
  for (const view of buildSceneModel(plan)) {
    const base = toMeters(view.level.elevationZ, view.level.unit);
    for (const { wall, openings } of view.walls) {
      const thickness = (wall.thickness ?? wall.estimatedThickness ?? 0.15 / metre) * metre;
      const bottom = base + wall.baseElevationZ * metre, height = wall.height * metre;
      const cut = segmentWallWithOpenings(wall, openings, plan.unit);
      for (const segment of cut.segments) faces.push(...boxFaces(m(segment.start), m(segment.end), thickness, bottom, bottom + height, WALL, WALL_TOP));
      const dx = (wall.end.x - wall.start.x) * metre, dy = (wall.end.y - wall.start.y) * metre, length = Math.hypot(dx, dy);
      for (const opening of cut.validOpenings) {
        const centre = m(opening.position);
        const half = opening.width / 2;
        const a = { x: centre.x - (dx / length) * half, y: centre.y - (dy / length) * half }, b = { x: centre.x + (dx / length) * half, y: centre.y + (dy / length) * half };
        for (const filler of openingWallFillers(opening, height)) faces.push(...boxFaces(a, b, thickness, bottom + filler.elevationZ, bottom + filler.elevationZ + filler.height, WALL, WALL_TOP));
        const frame = opening.type === "window" ? WINDOW : DOOR;
        faces.push(...boxFaces(a, b, thickness * 0.2, bottom + opening.elevationZ, bottom + opening.elevationZ + opening.height, frame, frame));
      }
    }
  }
  if (!withRoof) return faces;
  for (const cover of plan.building?.covers ?? []) faces.push(...prismFaces(cover.outer.map(m), cover.baseElevationZ, cover.baseElevationZ + cover.thickness, COVER, "#9c7b62", 2));
  const footprints = plan.documentedRoof ? levelFootprints(plan) : null;
  const roofLevel = documentedRoofLevel(plan, footprints);
  if (roofLevel && plan.documentedRoof) {
    const roof = defaultRoofForLevel(plan.walls, roofLevel.id, "gable", toMeters(roofLevel.elevationZ, roofLevel.unit), plan.documentedRoof);
    if (roof) {
      const minX = roof.footprint.minX * metre - roof.overhang, maxX = roof.footprint.maxX * metre + roof.overhang;
      const minY = roof.footprint.minY * metre - roof.overhang, maxY = roof.footprint.maxY * metre + roof.overhang;
      const z0 = roof.baseElevationZ, z1 = roof.baseElevationZ + roof.ridgeHeight;
      const face = (points: Point3[], fill: string): Face => ({ points, fill, stroke: "#4d3a2c", layer: 2 });
      if (roof.ridgeAxis === "x") {
        const midY = (minY + maxY) / 2;
        faces.push(face([[minX, minY, z0], [minX, midY, z1], [minX, maxY, z0]], WALL), face([[maxX, minY, z0], [maxX, maxY, z0], [maxX, midY, z1]], WALL));
        faces.push(face([[minX, minY, z0], [maxX, minY, z0], [maxX, midY, z1], [minX, midY, z1]], COVER), face([[minX, maxY, z0], [minX, midY, z1], [maxX, midY, z1], [maxX, maxY, z0]], "#9c7b62"));
      } else {
        const midX = (minX + maxX) / 2;
        faces.push(face([[minX, minY, z0], [maxX, minY, z0], [midX, minY, z1]], WALL), face([[minX, maxY, z0], [midX, maxY, z1], [maxX, maxY, z0]], WALL));
        faces.push(face([[minX, minY, z0], [midX, minY, z1], [midX, maxY, z1], [minX, maxY, z0]], COVER), face([[maxX, minY, z0], [maxX, maxY, z0], [midX, maxY, z1], [midX, minY, z1]], "#9c7b62"));
      }
    }
  }
  return faces;
}

function topView(plan: ProjectPlan, mode: "extraction" | "top", title: string, levelId?: string): string {
  const metre = toMeters(1, plan.unit);
  const onLevel = <T extends { levelId?: string }>(item: T) => !levelId || !item.levelId || item.levelId === levelId;
  const walls = plan.walls.filter(onLevel);
  const points = [...walls.flatMap((wall) => [wall.start, wall.end]), ...(plan.building?.slabs ?? []).filter(onLevel).flatMap((slab) => slab.outer)];
  if (points.length === 0) return svg(400, 80, "", `${title} — rien à dessiner`);
  const minX = Math.min(...points.map((point) => point.x)) * metre, maxX = Math.max(...points.map((point) => point.x)) * metre;
  const minY = Math.min(...points.map((point) => point.y)) * metre, maxY = Math.max(...points.map((point) => point.y)) * metre;
  const scale = Math.min(1400 / Math.max(maxX - minX, 1), 900 / Math.max(maxY - minY, 1));
  const X = (value: number) => ((value * metre - minX) * scale + 20).toFixed(1), Y = (value: number) => ((value * metre - minY) * scale + 40).toFixed(1);
  const ring = (points: Coordinate[]) => points.map((point) => `${X(point.x)},${Y(point.y)}`).join(" ");
  const parts: string[] = [];
  if (mode === "top") for (const slab of (plan.building?.slabs ?? []).filter(onLevel)) parts.push(`<polygon points="${ring(slab.outer)}" fill="${slab.status === "needs_confirmation" ? "#f3d9a4" : "#dcd8cf"}" stroke="#8d8a84"/>`);
  if (mode === "extraction") for (const room of plan.rooms.filter(onLevel)) if (room.polygon) parts.push(`<polygon points="${ring(room.polygon)}" fill="${room.reconstructionStatus === "inferred" ? "#e8f1e4" : "#e4ecf4"}" stroke="#b7c4b0" stroke-width="0.5"/>`);
  for (const wall of walls) {
    const thickness = Math.max(1, (wall.thickness ?? wall.estimatedThickness ?? 0.15 / metre) * metre * scale);
    parts.push(`<line x1="${X(wall.start.x)}" y1="${Y(wall.start.y)}" x2="${X(wall.end.x)}" y2="${Y(wall.end.y)}" stroke="${wall.reconstructionStatus === "inferred" ? "#7a6a4f" : "#2d2a26"}" stroke-width="${thickness.toFixed(1)}" stroke-linecap="butt"/>`);
  }
  const wallById = new Map(plan.walls.map((wall) => [wall.id, wall] as const));
  for (const opening of [...plan.doors, ...plan.windows, ...plan.openings].filter(onLevel)) {
    const wall = opening.hostWallId ? wallById.get(opening.hostWallId) : undefined;
    const unresolved = opening.reconstructionStatus === "unresolved" || opening.reconstructionStatus === "needs_confirmation";
    if (!wall || opening.positionOnWall === undefined || opening.width === undefined) {
      parts.push(`<circle cx="${X(opening.position.x)}" cy="${Y(opening.position.y)}" r="4" fill="none" stroke="#e67e22" stroke-width="2"/>`);
      continue;
    }
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const ux = (wall.end.x - wall.start.x) / length, uy = (wall.end.y - wall.start.y) / length;
    const cx = wall.start.x + ux * length * opening.positionOnWall, cy = wall.start.y + uy * length * opening.positionOnWall;
    const half = opening.width / 2;
    const colour = unresolved ? "#e67e22" : opening.type === "window" ? WINDOW : opening.type === "door" ? DOOR : "#8e44ad";
    const width = Math.max(2, (wall.thickness ?? 0.15 / metre) * metre * scale * 1.2);
    parts.push(`<line x1="${X(cx - ux * half)}" y1="${Y(cy - uy * half)}" x2="${X(cx + ux * half)}" y2="${Y(cy + uy * half)}" stroke="${colour}" stroke-width="${width.toFixed(1)}"/>`);
  }
  if (mode === "top") for (const cover of (plan.building?.covers ?? []).filter(onLevel)) parts.push(`<polygon points="${ring(cover.outer)}" fill="none" stroke="${COVER}" stroke-width="2" stroke-dasharray="8 5"/>`);
  return svg((maxX - minX) * scale + 40, (maxY - minY) * scale + 60, parts.join(""), title);
}

export interface BuildingSnapshots { extraction: string; top: string; perspective: string; perspectiveWithRoof: string }

/** Les quatre vues de contrôle d'un plan reconstruit. */
export function buildingSnapshots(plan: ProjectPlan, name: string): BuildingSnapshots {
  const levels = plan.levels.length > 1 ? plan.levels : [undefined];
  const extraction = levels.map((level) => topView(plan, "extraction", `${name} — extraction 2D interprétée${level ? ` — ${level.name}` : ""}`, level?.id));
  const top = levels.map((level) => topView(plan, "top", `${name} — vue de dessus (dalles, murs, couvertures)${level ? ` — ${level.name}` : ""}`, level?.id));
  const stack = (parts: string[]) => parts.length === 1 ? parts[0] : `<div>${parts.join("")}</div>`;
  return {
    extraction: stack(extraction),
    top: stack(top),
    perspective: drawFaces(buildingFaces(plan, false), `${name} — perspective sans toiture`),
    perspectiveWithRoof: drawFaces(buildingFaces(plan, true), `${name} — perspective avec toiture`),
  };
}
