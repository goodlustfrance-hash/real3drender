export interface SelectionMask {
  image: string;
  width: number;
  height: number;
  entityId: string;
}

export function isSelectionMask(value: unknown): value is SelectionMask {
  if (!value || typeof value !== "object") return false;
  const m = value as SelectionMask;
  return (
    typeof m.entityId === "string" &&
    m.entityId.length > 0 &&
    m.entityId.length <= 200 &&
    [m.width, m.height].every(
      (n) => Number.isInteger(n) && n > 0 && n <= 4096,
    ) &&
    typeof m.image === "string" &&
    m.image.length <= 8 * 1024 * 1024 &&
    /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(m.image)
  );
}
