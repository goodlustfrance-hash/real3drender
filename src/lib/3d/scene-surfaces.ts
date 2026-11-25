// LES SURFACES SÉLECTIONNABLES DE LA SCÈNE (ticket « MATÉRIAUX : MÊME COMPORTEMENT DESKTOP ET MOBILE »).
//
// Le défaut réel : terrain, terrasses, plages, bassins, dalles, couvertures et toits lus sur le plan
// n'avaient aucun gestionnaire de clic. Dans une scène R3F, un maillage sans gestionnaire est
// TRANSPARENT au pointeur : cliquer le jardin sélectionnait le mur derrière, cliquer le toit
// sélectionnait la pièce dessous, et « mettre du gazon au jardin » était impossible — la surface
// n'était pas une entité. Ce module dresse la liste des surfaces réellement présentes, avec un
// identifiant STABLE (celui du maillage), une nature, un libellé et la catégorie de matériaux qui
// leur convient. Une seule liste, lue par la souris comme par le doigt.
import type { ProjectPlan } from "../../types/index.ts";
import type { MaterialCategory } from "./types.ts";
import { keptRoofs } from "../cad/cad-roofs.ts";
import { resolvedFacadeElements, validFacadeElement, validReferences } from "../architecture/documented-presentation.ts";

export type SurfaceKind = "ground" | "lawn" | "terrace" | "pool_deck" | "path" | "pool" | "slab" | "ceiling" | "cover" | "roof" | "roof-terrace" | "facade" | "other";

export interface SceneSurfaceRef {
  id: string;
  kind: SurfaceKind;
  label: string;
  levelId?: string;
  areaM2?: number;
  elevationZ?: number;
  /** D'où vient la surface, en clair (« lue sur le plan d'étage », « dalle déduite des murs »). */
  note?: string;
  /** Matériau par défaut, quand la surface en a un naturel (le gazon d'un jardin). */
  defaultMaterialId?: string;
  defaultColor?: string;
}

export const SURFACE_KIND_LABEL: Record<SurfaceKind, string> = {
  ground: "Terrain", lawn: "Jardin", terrace: "Terrasse", pool_deck: "Plage de piscine", path: "Cheminement", pool: "Piscine",
  slab: "Dalle", ceiling: "Plafond", cover: "Couverture", roof: "Toiture", "roof-terrace": "Terrasse de toit", facade: "Habillage de façade", other: "Surface extérieure",
};

/** La catégorie de matériaux naturelle d'une surface : un jardin s'ouvre sur « Extérieur », pas sur la peinture. */
export function preferredMaterialCategory(kind: SurfaceKind | undefined): MaterialCategory | undefined {
  switch (kind) {
    case "facade": return "Peinture";
    case "ground": case "lawn": case "terrace": case "pool_deck": case "path": case "other": case "roof-terrace": return "Extérieur";
    case "roof": case "cover": return "Pierre";
    case "slab": case "ceiling": return "Béton";
    default: return undefined;
  }
}

const SITE_KIND: Record<string, SurfaceKind> = { terrace: "terrace", pool_deck: "pool_deck", path: "path", lawn: "lawn", steps: "path", parking: "path", other: "other" };
const area = (polygon: Array<{ x: number; y: number }>, metre: number) => { let sum = 0; for (let index = 0; index < polygon.length; index += 1) { const a = polygon[index], b = polygon[(index + 1) % polygon.length]; sum += a.x * b.y - b.x * a.y; } return Math.round(Math.abs(sum) / 2 * metre * metre * 10) / 10; };

/** Toutes les surfaces de la scène, dans l'ordre où elles sont dessinées. */
export function sceneSurfaces(plan: ProjectPlan): SceneSurfaceRef[] {
  const metre = plan.unit === "mm" ? 0.001 : plan.unit === "cm" ? 0.01 : 1;
  const surfaces: SceneSurfaceRef[] = [];
  const levelName = (levelId?: string) => plan.levels.find((level) => level.id === levelId)?.name;
  if (plan.site) {
    if (plan.site.parcel) surfaces.push({ id: "site-ground-parcel", kind: "ground", label: "Terrain", areaM2: Math.round(plan.site.parcel.areaM2), elevationZ: plan.site.parcel.elevationZ, note: "Parcelle relevée sur le plan de masse." });
    for (const surface of plan.site.surfaces) surfaces.push({ id: surface.id, kind: SITE_KIND[surface.kind] ?? "other", label: surface.label ?? SURFACE_KIND_LABEL[SITE_KIND[surface.kind] ?? "other"], areaM2: area(surface.polygon, metre), elevationZ: surface.elevationZ, note: "Surface nommée sur le plan.", ...(surface.kind === "lawn" ? { defaultMaterialId: "outdoor-grass-natural" } : {}) });
    for (const pool of plan.site.pools) surfaces.push({ id: pool.id, kind: "pool", label: pool.label ?? "Piscine", areaM2: area(pool.polygon, metre), elevationZ: pool.waterElevationZ, note: `${pool.length} × ${pool.width} m · profondeur ${pool.depth !== null ? `${pool.depth.toFixed(2)} m (cotée)` : "non documentée"}` });
  }
  for (const roof of keptRoofs(plan.cadRoofs)) surfaces.push({ id: roof.id, kind: roof.kind === "terrace" ? "roof-terrace" : "roof", label: roof.label ? roof.label.charAt(0) + roof.label.slice(1).toLowerCase() : roof.kind === "pitched" ? "Toit à pans" : roof.kind === "terrace" ? "Terrasse de toit" : "Toit plat", levelId: roof.levelId, areaM2: roof.areaM2, elevationZ: roof.elevationZ, note: `${roof.reason}${roof.pitchStatus === "assumed" ? ` Pente supposée ${roof.pitchDegrees}°.` : ""} Couvre ${levelName(roof.levelId) ?? "le niveau inférieur"}.` });
  for (const roof of keptRoofs(plan.cadRoofs)) if (roof.closures?.length) surfaces.push({ id: `${roof.id}:wall-closures`, kind: "other", label: "Façade du pignon", levelId: roof.levelId, note: "Fermeture documentée sous la toiture." });
  for (const slab of plan.building?.slabs ?? []) surfaces.push({ id: slab.id, kind: "slab", label: `Dalle · ${levelName(slab.levelId) ?? slab.levelId}`, levelId: slab.levelId, areaM2: slab.area, note: slab.reason });
  for (const cover of plan.building?.covers ?? []) surfaces.push({ id: cover.id, kind: "cover", label: `Couverture · ${levelName(cover.levelId) ?? cover.levelId}`, levelId: cover.levelId, areaM2: cover.area, elevationZ: cover.baseElevationZ, note: cover.reason });
  for (const surface of plan.documentedSurfaces ?? []) surfaces.push({ id: surface.id, kind: surface.kind === "roof-terrace" ? "roof-terrace" : surface.kind === "vegetated-zone" ? "lawn" : "roof", label: surface.label, levelId: surface.levelId, elevationZ: surface.elevationZ, note: "Surface documentée par le dossier." });
  for (const element of resolvedFacadeElements(plan).filter(validFacadeElement)) {
    const finish = plan.surfaceFinishes?.find(f => f.targetSurface.kind === "facade-element" && f.targetSurface.id === element.id && f.confidence >= .8 && validReferences(f.sources));
    const label = { cladding: "Habillage de façade", screen: "Panneau de façade", parapet: "Acrotère de façade", guardrail: "Garde-corps" }[element.kind];
    surfaces.push({ id: element.id, kind: "facade", label, levelId: element.levelId, elevationZ: element.bottomZ,
      areaM2: Math.round(Math.hypot(element.end.x-element.start.x, element.end.y-element.start.y) * metre * (element.topZ-element.bottomZ) * 10) / 10,
      defaultColor: element.kind === "guardrail" ? "#bbdce4" : finish?.presentationColour ?? "#ded9cf", note: "Habillage documenté ; sa couleur se règle indépendamment du mur." });
  }
  return surfaces;
}
