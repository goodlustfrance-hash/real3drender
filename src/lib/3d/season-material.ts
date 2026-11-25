import { Color, type Material, type MeshStandardMaterial } from "three";

const variants = new WeakMap<Material, Map<string, Material>>();

/** Shift the existing grass colour relative to its catalogue reference. Keep the texture,
 * roughness and user finish; never recolour a shared catalogue material in place.
 * A plain material multiplier also works in captures and the physical renderer. */
export function seasonalGrassMaterial(base: Material, referenceColor: string, tint: string): Material {
  const key = `${referenceColor}:${tint}`;
  let cached = variants.get(base);
  if (!cached) { cached = new Map(); variants.set(base, cached); }
  const existing = cached.get(key);
  if (existing) return existing;
  const material = base as MeshStandardMaterial;
  if (!material.color) return base;
  const clone = material.clone();
  const reference = new Color(referenceColor), target = new Color(tint);
  clone.color.multiply(new Color().setRGB(
    target.r / Math.max(.02, reference.r),
    target.g / Math.max(.02, reference.g),
    target.b / Math.max(.02, reference.b),
  ));
  clone.name = `${base.name}:season:${tint}`;
  cached.set(key, clone);
  return clone;
}
