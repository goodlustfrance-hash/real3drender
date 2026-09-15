import type { ProjectPlan, Coordinate } from "../../types/index.ts";

/** Dimensions intérieures, en mètres. Les murs sont décalés d'une demi-épaisseur
 * pour que leur face intérieure respecte les cotes saisies. */
export function roomFromDimensions(value: unknown): ProjectPlan {
  const raw = value as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || (raw.unit !== undefined && !["m", "cm", "mm"].includes(String(raw.unit))) || (raw.shape !== undefined && !["rectangle", "l"].includes(String(raw.shape)))) throw new Error("INVALID_ROOM_DIMENSIONS");
  const factor = raw.unit === "cm" ? .01 : raw.unit === "mm" ? .001 : 1;
  const input = Object.fromEntries(Object.entries(raw).map(([key, v]) => [key, typeof v === "number" ? v * factor : v]));
  const bounds = { width: [1, 50], length: [1, 50], height: [2, 10], thickness: [0.05, 1] } as const;
  for (const [key, [min, max]] of Object.entries(bounds)) {
    const n = input?.[key];
    if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new Error("INVALID_ROOM_DIMENSIONS");
  }
  const { width, length, height, thickness } = input as Record<keyof typeof bounds, number>;
  const half = thickness / 2;
  const notchWidth = input.shape === "l" ? Number(input.notchWidth) : 0;
  const notchDepth = input.shape === "l" ? Number(input.notchDepth) : 0;
  if (input.shape === "l" && (!Number.isFinite(notchWidth) || !Number.isFinite(notchDepth) || notchWidth < .5 || notchDepth < .5 || width - notchWidth < 1 || length - notchDepth < 1)) throw new Error("INVALID_ROOM_DIMENSIONS");
  const polygon: Coordinate[] = [{ x: 0, y: 0 }, { x: width, y: 0 }, ...(input.shape === "l" ? [{ x: width, y: length - notchDepth }, { x: width - notchWidth, y: length - notchDepth }, { x: width - notchWidth, y: length }] : [{ x: width, y: length }]), { x: 0, y: length }];
  // Intersection des axes décalés vers l'extérieur, y compris au coin rentrant du L.
  const axes = polygon.map((p, i) => {
    const prev = polygon[(i + polygon.length - 1) % polygon.length], next = polygon[(i + 1) % polygon.length];
    return { x: p.x + half * (Math.sign(p.y - prev.y) + Math.sign(next.y - p.y)), y: p.y - half * (Math.sign(p.x - prev.x) + Math.sign(next.x - p.x)) };
  });
  const provenance = { source: "user" as const, provider: "room-dimensions" };
  return {
    schemaVersion: "1.0", unit: "m", confidence: 1, provenance,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
    levels: [{ id: "room-level", name: "RDC", index: 0, elevationZ: 0, height, heightStatus: "known", unit: "m", provenance }],
    rooms: [{ id: "room-1", name: "Pièce à aménager", type: "other", position: { x: (width - notchWidth) / 2, y: length / 2 }, dimensions: { width, height: length }, polygon, estimatedArea: width * length - notchWidth * notchDepth, ceilingHeight: height, levelId: "room-level", confidence: 1, provenance }],
    walls: axes.map((start, i) => ({ id: `room-wall-${i + 1}`, start, end: axes[(i + 1) % axes.length], thickness, thicknessStatus: "known", height, heightStatus: "known", baseElevationZ: 0, levelId: "room-level", confidence: 1, provenance })),
    doors: [], windows: [], openings: [], stairs: [], detectedElements: [],
  };
}
