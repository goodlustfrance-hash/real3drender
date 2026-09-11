import type { PhotoProductDimensions, PhotoGlbReference } from "./types.ts";

export const NO_GLB_FIDELITY_WARNING = "Produit sans modèle 3D :\nla forme exacte ne peut pas être garantie.\nLe résultat utilisera les photos et dimensions comme références.";

export function productDimensionsInMeters(dimensions?: PhotoProductDimensions): PhotoGlbReference["dimensions"] {
  if (!dimensions || ![dimensions.width, dimensions.depth, dimensions.height].every(v => typeof v === "number" && Number.isFinite(v) && v > 0)) {
    throw new Error("Le modèle 3D nécessite trois dimensions produit valides avant son intégration.");
  }
  const factor = dimensions.unit === "cm" ? 0.01 : 1;
  return { width: dimensions.width! * factor, depth: dimensions.depth! * factor, height: dimensions.height! * factor };
}

/** Les métadonnées catalogue sont relues côté serveur. Un rendu d'un autre modèle ou d'un autre
 * gabarit est refusé. Ce contrôle porte sur les métadonnées, pas sur une attestation des pixels. */
export function validateGlbReference(raw: unknown, modelUrl: string, dimensions?: PhotoProductDimensions): PhotoGlbReference {
  const expected = productDimensionsInMeters(dimensions);
  const r = raw as PhotoGlbReference | undefined;
  const png = (v: unknown) => typeof v === "string" && v.length < 8 * 1024 * 1024 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(v);
  if (!r || r.modelUrl !== modelUrl || !png(r.rgb) || !png(r.silhouette) || !r.dimensions ||
      Object.entries(expected).some(([k, v]) => !Number.isFinite(r.dimensions[k as keyof typeof expected]) || Math.abs(r.dimensions[k as keyof typeof expected] - v) > 1e-6) ||
      !r.camera || ![r.camera.azimuth, r.camera.elevation, r.camera.fov, r.renderMs].every(Number.isFinite) ||
      r.camera.fov <= 0 || r.camera.fov >= 120 || r.renderMs < 0) {
    throw new Error("Référence GLB absente ou incohérente avec le produit sélectionné. Préparez à nouveau le produit.");
  }
  return r;
}
