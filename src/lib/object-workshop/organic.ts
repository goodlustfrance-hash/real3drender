import {
  CatmullRomCurve3,
  ExtrudeGeometry,
  LatheGeometry,
  Shape,
  SplineCurve,
  Vector2,
  Vector3,
  type BufferGeometry,
} from "three";
import { contourProblem, type Point2 } from "./design.ts";

export function organicProblem(
  points: Point2[] | undefined,
  lathe: boolean,
): string | null {
  if (
    !Array.isArray(points) ||
    points.length < (lathe ? 2 : 3) ||
    points.length > 32 ||
    points.some(
      (p) =>
        !p ||
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < 0 ||
        p.x > 1 ||
        p.y < 0 ||
        p.y > 1,
    )
  )
    return "Placez entre 3 et 32 points dans le dessin (2 minimum pour un profil tourné).";
  if (lathe) {
    if (points.some((p, i) => i > 0 && p.y <= points[i - 1].y + 0.005))
      return "Tracez le profil tourné de haut en bas, sans revenir en arrière.";
    if (Math.max(...points.map((p) => p.x)) < 0.02)
      return "Donnez une largeur au profil tourné.";
    const profile = new SplineCurve(
      points.map((p) => new Vector2(p.x, p.y)),
    ).getPoints(64);
    if (profile.some((p, i) => p.x < 0 || (i > 0 && p.y <= profile[i - 1].y)))
      return "Espacez les points du profil pour éviter que la courbe se replie sur elle-même.";
    return null;
  }
  const curve = new CatmullRomCurve3(
    points.map((p) => new Vector3(p.x, p.y, 0)),
    true,
    "centripetal",
  );
  const sampled = curve
    .getPoints(48)
    .slice(0, -1)
    .map((p) => ({ x: p.x, y: p.y }));
  const minX = Math.min(...sampled.map((p) => p.x)),
    maxX = Math.max(...sampled.map((p) => p.x)),
    minY = Math.min(...sampled.map((p) => p.y)),
    maxY = Math.max(...sampled.map((p) => p.y));
  const sampledProblem = contourProblem(
    sampled.map((p) => ({
      x: (p.x - minX) / Math.max(0.001, maxX - minX),
      y: (p.y - minY) / Math.max(0.001, maxY - minY),
    })),
  );
  return (
    contourProblem(points) ??
    sampledProblem ??
    (sampled.some((p) => p.x < -0.1 || p.x > 1.1 || p.y < -0.1 || p.y > 1.1)
      ? "Rapprochez les points pour maîtriser la courbe."
      : null)
  );
}
export function organicGeometry(
  points: Point2[],
  lathe: boolean,
): BufferGeometry {
  const problem = organicProblem(points, lathe);
  if (problem) throw Error(problem);
  if (lathe) {
    const curve = new SplineCurve(points.map((p) => new Vector2(p.x, 1 - p.y)));
    const profile = curve
      .getPoints(64)
      .reverse()
      .map((p) => new Vector2(Math.max(0, p.x), p.y));
    // Close both ends against the axis for a watertight solid.
    profile.unshift(new Vector2(0, profile[0].y));
    profile.push(new Vector2(0, profile.at(-1)!.y));
    return new LatheGeometry(profile, 64);
  }
  const curve = new CatmullRomCurve3(
    points.map((p) => new Vector3(p.x, 1 - p.y, 0)),
    true,
    "centripetal",
  );
  const sampled = curve.getPoints(96);
  const shape = new Shape(sampled.map((p) => new Vector2(p.x, p.y)));
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: 1,
    bevelEnabled: false,
    steps: 1,
  });
}
