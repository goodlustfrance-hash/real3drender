import { findMaterialDefinition } from "./material-catalog.ts";
import type { SceneEditOperation, SceneSelection, RoofDefinition } from "./types.ts";

/** One undoable gesture: initialise paint when necessary, then apply the chosen colour.
 * A recolourable texture is retained. A fixed-colour finish becomes plain paint explicitly. */
export function surfaceColorOperation(selection: SceneSelection | null, color: string, currentMaterialId?: string | null, roof?: RoofDefinition | null): SceneEditOperation | null {
  if (!selection || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  const { entityId, entityType } = selection;
  if (entityType === "furniture") return { kind: "furniture-finish", entityId, patch: { color } };
  if (!["wall", "room", "surface", "roof", "exterior"].includes(entityType)) return null;
  const key = entityType === "wall" && selection.wallFace ? `${entityId}:face:${selection.wallFace}` : entityId;
  const tint: SceneEditOperation = { kind: "material-override", entityId: key, patch: { color } };
  if (findMaterialDefinition(currentMaterialId ?? "")?.tintable) return tint;
  const materialId = "paint-warm-white";
  let base: SceneEditOperation;
  if (entityType === "wall") base = { kind: "wall-material", entityId, face: selection.wallFace, materialId };
  else if (entityType === "room") base = { kind: "room-material", entityId, materialId };
  else if (entityType === "surface") base = { kind: "surface-material", entityId, materialId };
  else if (entityType === "exterior") base = { kind: "exterior-transform", entityId, patch: { materialId } };
  else if (roof) base = { kind: "roof-set", roof: { ...roof, materialId } };
  else return null;
  return { kind: "review-batch", entityId, operations: [base, { kind: "material-override", entityId: key, patch: null }, tint] };
}
