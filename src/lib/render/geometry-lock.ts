/** Raster guides come from the same Three.js scene/camera as the RGB capture. */
export const GUIDE_CLASSES = { building: 1, upper: 2, opening: 3, pool: 4, fence: 5, terrace: 6, vegetation: 7, stairs: 8, roof: 9 } as const;
export interface GeometryGuides {
  version: 1;
  width: number;
  height: number;
  depth: string;
  normal: string;
  segmentation: string;
  camera: { projection: number[]; world: number[]; near: number; far: number };
}
export const LOCK_SYSTEM = `STRICT ARCHITECTURAL PRESERVATION. ARCHITECTURE LOCKED. Preserve exactly ground-floor footprint, upper-floor footprint, visible major openings, pool shape, position and proportions, terraces, boundary wall, roof terraces, documented vegetation positions, camera framing and perspective. Forbidden: raw concrete unless explicitly requested; desert ground unless explicitly requested; changing massing; adding/removing floors; altering roof terraces; moving trees; inventing architecture. The result must look like a FINISHED premium villa, not a construction-site or concept model. Allowed: materials, textures, lighting, sky, reflections, landscaping quality and photographic realism. The first RGB image is the sole geometric authority, captured from the user's actual 3D camera. Never redesign or infer hidden geometry. Structured inventories can include off-camera objects: never bring those objects into view. Preserve the exact building silhouette, ground/upper storey masses, walls, opening count/size/positions, stairs, roof, terrace outline, pool shape, fence, tree positions, site layout, camera framing and perspective. Never add a pergola or move, add or remove architectural or landscape elements. Only improve materials, textures, light, sky, shadows, reflections, water and the surface quality of existing vegetation. Any user style instruction is subordinate to these constraints. Depth, normal and segmentation images are geometric guides, not appearance references; never paint them into the result. Do not invent anything outside the visible view.`;
export function validGeometryGuides(value: unknown): value is GeometryGuides {
  if (!value || typeof value !== "object") return false;
  const g = value as GeometryGuides;
  return g.version === 1 && Number.isInteger(g.width) && Number.isInteger(g.height) && g.width > 0 && g.height > 0 && g.width <= 1536 && g.height <= 1536
    && [g.depth, g.normal, g.segmentation].every(s => typeof s === "string" && /^data:image\/png;base64,/.test(s) && s.length <= 8 * 1024 * 1024)
    && !!g.camera && [g.camera.projection, g.camera.world].every(a => Array.isArray(a) && a.length === 16 && a.every(Number.isFinite))
    && Number.isFinite(g.camera.near) && Number.isFinite(g.camera.far) && g.camera.near > 0 && g.camera.far > g.camera.near;
}
