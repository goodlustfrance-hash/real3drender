export interface GraphicAsset {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}
export interface GraphicTexture {
  assetId: string;
  repeat: [number, number];
  offset: [number, number];
  rotation: number;
}
export interface GraphicDecal {
  id: string;
  assetId: string;
  /** Position and normal in the part's normalized coordinate system, independent of its dimensions. */
  position: [number, number, number];
  normal: [number, number, number];
  /** Width / height / projection depth, relative to the longest part dimension. */
  size: [number, number, number];
  rotation: number;
}
export const DEFAULT_TEXTURE = {
  repeat: [1, 1] as [number, number],
  offset: [0, 0] as [number, number],
  rotation: 0,
};
export function validateGraphics(value: unknown): Record<string, GraphicAsset> {
  if (value === undefined) return {};
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length > 8
  )
    throw Error("Huit motifs ou logos au maximum.");
  const result: Record<string, GraphicAsset> = Object.create(null);
  let total = 0;
  for (const [id, raw] of Object.entries(value)) {
    const asset = raw as GraphicAsset;
    if (
      !asset ||
      id !== asset.id ||
      ["__proto__", "constructor", "prototype"].includes(id) ||
      !/^[\w-]{1,100}$/.test(id) ||
      typeof asset.name !== "string" ||
      asset.name.length > 120 ||
      ![asset.width, asset.height].every(
        (n) => Number.isInteger(n) && n > 0 && n <= 8192,
      ) ||
      typeof asset.dataUrl !== "string" ||
      !/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/.test(
        asset.dataUrl,
      )
    )
      throw Error("Motif ou logo invalide.");
    total += asset.dataUrl.length;
    if (asset.dataUrl.length > 3_000_000 || total > 8_000_000)
      throw Error(
        "Les visuels de cette création dépassent 8 Mo. Réduisez leur poids.",
      );
    result[id] = {
      id,
      name: asset.name,
      dataUrl: asset.dataUrl,
      width: asset.width,
      height: asset.height,
    };
  }
  return result;
}
function tuple(
  value: unknown,
  min: number,
  max: number,
  length: number,
): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every(
      (n) =>
        typeof n === "number" && Number.isFinite(n) && n >= min && n <= max,
    )
  );
}
export function validateTexture(
  value: GraphicTexture | undefined,
  assets: Record<string, GraphicAsset>,
): GraphicTexture | undefined {
  if (value === undefined) return;
  if (
    !value ||
    !assets[value.assetId] ||
    !tuple(value.repeat, 0.1, 20, 2) ||
    !tuple(value.offset, -1, 1, 2) ||
    !Number.isFinite(value.rotation) ||
    Math.abs(value.rotation) > Math.PI * 2
  )
    throw Error("Réglages du motif invalides.");
  return {
    assetId: value.assetId,
    repeat: [...value.repeat],
    offset: [...value.offset],
    rotation: value.rotation,
  };
}
export function validateDecals(
  value: GraphicDecal[] | undefined,
  assets: Record<string, GraphicAsset>,
): GraphicDecal[] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > 16)
    throw Error("Seize logos projetés au maximum par élément.");
  const ids = new Set<string>();
  return value.map((d) => {
    if (
      !d ||
      typeof d.id !== "string" ||
      !d.id ||
      d.id.length > 100 ||
      ids.has(d.id) ||
      !assets[d.assetId] ||
      !tuple(d.position, -0.6, 0.6, 3) ||
      !tuple(d.normal, -1, 1, 3) ||
      Math.hypot(...d.normal) < 0.99 ||
      Math.hypot(...d.normal) > 1.01 ||
      !tuple(d.size, 0.0001, 4, 3) ||
      !Number.isFinite(d.rotation) ||
      Math.abs(d.rotation) > Math.PI * 2
    )
      throw Error("Projection du logo invalide.");
    ids.add(d.id);
    return {
      id: d.id,
      assetId: d.assetId,
      position: [...d.position],
      normal: [...d.normal],
      size: [...d.size],
      rotation: d.rotation,
    };
  });
}
