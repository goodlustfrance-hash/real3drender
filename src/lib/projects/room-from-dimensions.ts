import type { ProjectPlan, Coordinate } from "../../types/index.ts";

/** Dimensions intérieures, en mètres. Les murs sont décalés d'une demi-épaisseur
 * pour que leur face intérieure respecte les cotes saisies. */
export function roomFromDimensions(value: unknown): ProjectPlan {
  const input = value as Record<string, unknown> | null;
  const bounds = { width: [1, 50], length: [1, 50], height: [2, 10], thickness: [0.05, 1] } as const;
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const n = input?.[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new Error("INVALID_ROOM_DIMENSIONS");
  }
  const { width, length, height, thickness } = input as Record<keyof typeof bounds, number>;
  const half = thickness / 2;
  const axes: Coordinate[] = [{ x: -half, y: -half }, { x: width + half, y: -half }, { x: width + half, y: length + half }, { x: -half, y: length + half }];
  const provenance = { source: "user" as const, provider: "room-dimensions" };
  return {
    schemaVersion: "1.0", unit: "m", confidence: 1, provenance,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
    levels: [{ id: "room-level", name: "RDC", index: 0, elevationZ: 0, height, heightStatus: "known", unit: "m", provenance }],
    rooms: [{ id: "room-1", name: "Pièce à aménager", type: "other", position: { x: width / 2, y: length / 2 }, dimensions: { width, height: length }, polygon: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: length }, { x: 0, y: length }], estimatedArea: width * length, ceilingHeight: height, levelId: "room-level", confidence: 1, provenance }],
    walls: axes.map((start, i) => ({ id: `room-wall-${i + 1}`, start, end: axes[(i + 1) % 4], thickness, thicknessStatus: "known", height, heightStatus: "known", baseElevationZ: 0, levelId: "room-level", confidence: 1, provenance })),
    doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
  };
}
