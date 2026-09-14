import { outlineProblem } from "./roof-outline.ts";
import type { DocumentedRoof, PlanUnit, Wall } from "../../types";
import type { RoofDefinition, RoofFootprint, RoofKind, WorldCoordinate } from "./types";
import { toMeters } from "./coordinates.ts";
import { findMaterialDefinition } from "./material-catalog.ts";
import type { MaterialDefinition } from "./types";

// Toit V1 (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 1). Toute la géométrie du toit est
// DÉRIVÉE ici, à partir de la définition paramétrique (forme, faîtage, débord, épaisseur) — aucun
// maillage n'est jamais sérialisé dans SceneEdits, exactement comme un mur qui n'existe que par
// start/end/thickness/height. Le même calcul sert au rendu 3D temps réel (RoofMesh) et aux tests :
// il n'y a donc jamais deux vérités sur la pente ou la position du faîtage.

export const ROOF_KINDS: ReadonlyArray<{ value: RoofKind; label: string }> = [
  { value: "flat", label: "Toit plat" },
  { value: "gable", label: "Toit 2 pans" },
];

/** Bornes RÉELLES d'un toit, en mètres — refusées à la validation plutôt que corrigées en silence. */
export const ROOF_LIMITS = { ridgeHeight: { min: 0, max: 12 }, overhang: { min: 0, max: 3 }, thickness: { min: 0.05, max: 0.8 } };

/** Murs appartenant à un niveau. Un mur SANS `levelId` appartient à tous les niveaux — même
 *  convention que `belongsToLevel` (scene-model.ts) et `isLevelVisible` : un plan importé (DXF/SVG)
 *  ne porte aucun niveau sur ses murs, et un filtrage strict le laisserait sans aucun mur, donc
 *  sans emprise possible pour une toiture. */
const scopeToLevel = (walls: Wall[], levelId?: string): Wall[] =>
  levelId === undefined ? walls : walls.filter((wall) => !wall.levelId || wall.levelId === levelId);

/** Emprise au sol des murs d'un niveau, dans l'unité du plan (jamais convertie ici : une emprise
 *  reste exprimée comme les murs dont elle vient). `null` si le niveau n'a aucun mur — un toit n'a
 *  alors aucune emprise sur laquelle s'appuyer, et l'outil doit le dire plutôt que d'inventer une
 *  boîte arbitraire. */
export function roofFootprintFromWalls(walls: Wall[], levelId?: string): RoofFootprint | null {
  const scoped = scopeToLevel(walls, levelId);
  if (scoped.length === 0) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const wall of scoped) {
    for (const point of [wall.start, wall.end]) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
      minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null;
  if (maxX <= minX || maxY <= minY) return null;
  return { minX, minY, maxX, maxY };
}

/** Élévation du haut des murs du niveau : base naturelle d'un toit. Prend le mur le plus haut
 *  (baseElevationZ + height) plutôt qu'une moyenne — un toit posé sous le sommet d'un mur laisserait
 *  ce mur le traverser. */
export function roofBaseElevationFromWalls(walls: Wall[], levelId?: string, levelElevationZ = 0): number | null {
  const scoped = scopeToLevel(walls, levelId);
  const tops = scoped.map((wall) => wall.baseElevationZ + wall.height).filter((value) => Number.isFinite(value));
  // `levelElevationZ` : la toiture est dessinée HORS des groupes de niveau (repère monde absolu),
  // alors que `baseElevationZ` d'un mur est relatif à son niveau — sans ce report, le toit d'un
  // 1er étage se poserait au niveau du sol.
  return tops.length > 0 ? Math.max(...tops) + levelElevationZ : null;
}

export function describeRoofProblem(roof: RoofDefinition): string | null {
  if (roof.slopePercent !== undefined && (!Number.isFinite(roof.slopePercent) || Math.abs(roof.slopePercent)>30 || !roof.outline || roof.kind!=="flat")) return "Pente simple invalide : contour explicite et pente entre −30 et 30 % requis";
  if (roof.slopeAxis !== undefined && roof.slopeAxis!=="x" && roof.slopeAxis!=="y") return "Axe de pente invalide";
  if (roof.sections !== undefined) {
    if (!Array.isArray(roof.sections) || roof.sections.length>32) return "Liste de parties de couverture invalide";
    for (const section of roof.sections) {
      if (!section || section.sections !== undefined || section.levelId!==roof.levelId) return "Chaque partie doit appartenir au même plan de toiture, sans sous-parties";
      const problem=describeRoofProblem(section); if(problem)return problem;
    }
  }

  const contourProblem = outlineProblem(roof); if (contourProblem) return contourProblem;
  if (roof.kind !== "flat" && roof.kind !== "gable") return "forme de toit inconnue";
  if (typeof roof.levelId !== "string" || roof.levelId.length === 0) return "niveau du toit invalide";
  const { footprint } = roof;
  if (!footprint || typeof footprint !== "object") return "emprise du toit manquante";
  const bounds = [footprint.minX, footprint.minY, footprint.maxX, footprint.maxY];
  if (!bounds.every((value) => Number.isFinite(value))) return "emprise du toit non finie";
  if (footprint.maxX <= footprint.minX || footprint.maxY <= footprint.minY) return "emprise du toit vide";
  if (!Number.isFinite(roof.baseElevationZ)) return "élévation du toit non finie";
  if (!Number.isFinite(roof.ridgeHeight) || roof.ridgeHeight < ROOF_LIMITS.ridgeHeight.min || roof.ridgeHeight > ROOF_LIMITS.ridgeHeight.max) return `hauteur de faîtage attendue entre ${ROOF_LIMITS.ridgeHeight.min} et ${ROOF_LIMITS.ridgeHeight.max} m`;
  if (roof.kind === "gable" && roof.ridgeHeight <= 0) return "un toit 2 pans demande une hauteur de faîtage strictement positive";
  if (!Number.isFinite(roof.overhang) || roof.overhang < ROOF_LIMITS.overhang.min || roof.overhang > ROOF_LIMITS.overhang.max) return `débord attendu entre ${ROOF_LIMITS.overhang.min} et ${ROOF_LIMITS.overhang.max} m`;
  if (!Number.isFinite(roof.thickness) || roof.thickness < ROOF_LIMITS.thickness.min || roof.thickness > ROOF_LIMITS.thickness.max) return `épaisseur attendue entre ${ROOF_LIMITS.thickness.min} et ${ROOF_LIMITS.thickness.max} m`;
  if (roof.ridgeAxis !== "x" && roof.ridgeAxis !== "y") return "axe de faîtage inconnu";
  if (roof.materialId !== null && (typeof roof.materialId !== "string" || roof.materialId.length === 0)) return "identifiant de matériau invalide";
  return null;
}

/** Un pan de toit, prêt à être posé tel quel dans la scène : dimensions de boîte + rotation en
 *  radians. Repère MONDE (X = plan X, Y = hauteur, Z = plan Y), voir planToWorldCoordinate. */
export interface RoofPanel { id: string; center: WorldCoordinate; size: { x: number; y: number; z: number }; rotation: { x: number; y: number; z: number }; }
export interface RoofGeometry { panels: RoofPanel[]; pitchDegrees: number; ridgeElevationZ: number; eaveElevationZ: number; }

/** Géométrie réelle du toit dans le repère monde. Le débord (`overhang`) élargit l'emprise sur les
 *  4 côtés AVANT tout calcul de pente : la pente d'un toit à débord est donc légèrement plus douce
 *  que celle du même toit sans débord, ce qui est le comportement physique attendu (le faîtage ne
 *  monte pas, la portée s'allonge). */
export function roofGeometry(roof: RoofDefinition, unit: PlanUnit): RoofGeometry {
  const overhang = roof.overhang;
  const minX = toMeters(roof.footprint.minX, unit) - overhang;
  const maxX = toMeters(roof.footprint.maxX, unit) + overhang;
  const minZ = toMeters(roof.footprint.minY, unit) - overhang;
  const maxZ = toMeters(roof.footprint.maxY, unit) + overhang;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const base = roof.baseElevationZ;

  if (roof.kind === "flat") {
    return {
      panels: [{ id: "roof-slab", center: { x: centerX, y: base + roof.thickness / 2, z: centerZ }, size: { x: width, y: roof.thickness, z: depth }, rotation: { x: 0, y: 0, z: 0 } }],
      pitchDegrees: 0, ridgeElevationZ: base + roof.thickness, eaveElevationZ: base + roof.thickness,
    };
  }

  // Toit 2 pans : le faîtage court le long de `ridgeAxis`, la pente descend donc dans l'autre axe.
  const alongRidge = roof.ridgeAxis === "x" ? width : depth;
  const run = (roof.ridgeAxis === "x" ? depth : width) / 2;
  const rise = roof.ridgeHeight;
  const pitch = Math.atan2(rise, run);
  const slopeLength = Math.hypot(run, rise);
  // Centre d'un pan : à mi-portée horizontalement, à mi-hauteur verticalement — le pan est ensuite
  // incliné autour de son propre centre, ce qui le fait passer exactement par le faîtage et l'égout.
  const panelCenterY = base + rise / 2 + (roof.thickness / 2) * Math.cos(pitch);
  const halfRun = run / 2;

  const panels: RoofPanel[] = roof.ridgeAxis === "x"
    // Faîtage parallèle à X : les deux pans descendent vers -Z et +Z. Une rotation POSITIVE autour de
    // X abaisse l'extrémité +Z (y' = -z·sin θ), c'est donc le pan +Z qui prend +pitch.
    ? [
      { id: "roof-panel-negative", center: { x: centerX, y: panelCenterY, z: centerZ - halfRun }, size: { x: alongRidge, y: roof.thickness, z: slopeLength }, rotation: { x: -pitch, y: 0, z: 0 } },
      { id: "roof-panel-positive", center: { x: centerX, y: panelCenterY, z: centerZ + halfRun }, size: { x: alongRidge, y: roof.thickness, z: slopeLength }, rotation: { x: pitch, y: 0, z: 0 } },
    ]
    // Faîtage parallèle à Z : la pente descend vers -X et +X. Une rotation POSITIVE autour de Z élève
    // l'extrémité +X (y' = +x·sin φ), c'est donc le pan +X qui prend -pitch.
    : [
      { id: "roof-panel-negative", center: { x: centerX - halfRun, y: panelCenterY, z: centerZ }, size: { x: slopeLength, y: roof.thickness, z: alongRidge }, rotation: { x: 0, y: 0, z: pitch } },
      { id: "roof-panel-positive", center: { x: centerX + halfRun, y: panelCenterY, z: centerZ }, size: { x: slopeLength, y: roof.thickness, z: alongRidge }, rotation: { x: 0, y: 0, z: -pitch } },
    ];

  return { panels, pitchDegrees: (pitch * 180) / Math.PI, ridgeElevationZ: base + rise, eaveElevationZ: base };
}

/** Faîtage d'APERÇU, employé seulement quand le dossier ne cote pas sa couverture. */
export const PREVIEW_RIDGE_HEIGHT_M = 1.6;
/** Écart admis entre la sablière cotée et le haut des murs relevés : la hauteur sous plafond est
 *  lue sous la retombée, la sablière au-dessus, et quelques dizaines de centimètres les séparent
 *  légitimement. Au-delà, la cote décrit un autre corps que ce niveau. */
export const ROOF_COTE_TOLERANCE_M = 1;

/** Toit par défaut proposé à la création : appuyé sur les murs réels du niveau et sur les cotes que
 *  le dossier écrit, jamais sur des dimensions inventées. `null` quand le niveau n'a pas de murs
 *  exploitables. */
export function defaultRoofForLevel(walls: Wall[], levelId: string, kind: RoofKind = "gable", levelElevationZ = 0, documented?: DocumentedRoof | null): RoofDefinition | null {
  const footprint = roofFootprintFromWalls(walls, levelId);
  if (!footprint) return null;
  // LA COTE DU DOSSIER PASSE AVANT L'APERÇU. Quand les façades cotent leur sablière et leur
  // faîtage, la couverture n'a pas à être devinée : sa naissance est la sablière, sa hauteur la
  // différence des deux — donc sa pente aussi. Le faîtage d'aperçu (1,60 m) ne sert que là où la
  // planche ne dit rien. Une cote qui ne domine pas le haut des murs n'en est pas une pour ce
  // niveau-ci : elle décrit un autre corps de bâtiment, et l'aperçu reprend la main.
  const fromWalls = roofBaseElevationFromWalls(walls, levelId, levelElevationZ) ?? 2.5 + levelElevationZ;
  const cotes = documented && documented.eavesZ >= fromWalls - ROOF_COTE_TOLERANCE_M ? documented : null;
  const baseElevationZ = cotes ? cotes.eavesZ : fromWalls;
  // Faîtage le long du CÔTÉ LE PLUS LONG : c'est la disposition usuelle d'une toiture à deux pans,
  // et celle qui minimise la pente pour une même hauteur de faîtage.
  const ridgeAxis = footprint.maxX - footprint.minX >= footprint.maxY - footprint.minY ? "x" : "y";
  const ridgeHeight = kind === "flat" ? 0 : cotes ? Math.round((cotes.ridgeZ - cotes.eavesZ) * 100) / 100 : PREVIEW_RIDGE_HEIGHT_M;
  return { kind, levelId, footprint, baseElevationZ, ridgeHeight, ridgeAxis, overhang: 0.4, thickness: 0.2, materialId: null };
}

/** Pente réelle d'un toit, en degrés — DÉRIVÉE de la même géométrie que celle affichée
 *  (roofGeometry), jamais recalculée à côté. 0° pour un toit plat. */
export function roofPitchDegrees(roof: RoofDefinition, unit: PlanUnit): number {
  if (roof.kind === "flat") return 0;
  return roofGeometry(roof, unit).pitchDegrees;
}

/** Hauteur de faîtage donnant EXACTEMENT la pente demandée, pour la même emprise et le même débord.
 *  C'est l'inverse de roofPitchDegrees : l'utilisateur règle une pente en degrés (la façon dont un
 *  toit se décrit réellement), et la définition stockée reste une hauteur de faîtage. */
export function ridgeHeightForPitch(roof: RoofDefinition, unit: PlanUnit, pitchDegrees: number): number {
  const width = toMeters(roof.footprint.maxX, unit) - toMeters(roof.footprint.minX, unit) + roof.overhang * 2;
  const depth = toMeters(roof.footprint.maxY, unit) - toMeters(roof.footprint.minY, unit) + roof.overhang * 2;
  const run = (roof.ridgeAxis === "x" ? depth : width) / 2;
  const clamped = Math.min(Math.max(pitchDegrees, 0), 80);
  return Math.round(run * Math.tan((clamped * Math.PI) / 180) * 100) / 100;
}

/** Matériaux de couverture proposés dans le panneau Structure. Chaque identifiant est RÉSOLU contre
 *  le catalogue matériaux (material-catalog.ts) : une entrée qui n'y existerait plus est filtrée ici
 *  plutôt qu'affichée puis silencieusement ignorée au rendu. */
const ROOF_MATERIAL_IDS = ["tile-ceramic-grey", "stone-cladding-dark", "stone-natural-wall", "metal-brushed-steel", "concrete-raw", "wood-oak-natural"];

export function roofMaterials(): MaterialDefinition[] {
  return ROOF_MATERIAL_IDS.map((id) => findMaterialDefinition(id)).filter((material): material is MaterialDefinition => material !== undefined);
}

/** LA TOITURE DU DOSSIER, EFFECTIVE PLUTÔT QU'OFFERTE (ticket « LIVRAISON PRODUIT », §9).
 *
 *  Le dossier Nighty Nine cote sa sablière (2,73 m) et son faîtage (4,37 m) sur les façades :
 *  `defaultRoofForLevel` sait déjà en tirer une toiture exacte, pente comprise. Elle n'était
 *  pourtant proposée que comme MODÈLE, dans le panneau Structure, à appliquer à la main — la vue 3D
 *  livrée restait « un labyrinthe de murs sans toit », alors que la couverture était documentée.
 *
 *  Une donnée lue sur la planche n'a pas à être demandée : elle s'affiche. Ce n'est pas un aperçu
 *  inventé — la fonction ne renvoie RIEN quand le dossier ne cote pas sa couverture, et la toiture
 *  d'aperçu (PREVIEW_RIDGE_HEIGHT_M) reste réservée au geste explicite de l'utilisateur.
 *
 *  Trois raisons de ne rien renvoyer, toutes vérifiées : pas de cotes au dossier ; une toiture déjà
 *  posée par l'utilisateur (la sienne prime) ; une toiture qu'il a RETIRÉE (roofDismissed), sans
 *  quoi elle reviendrait à chaque ouverture du projet. Fonction PURE. */
export function documentedRoofFor(
  walls: Wall[],
  levelId: string,
  levelElevationZ: number,
  documented: DocumentedRoof | null | undefined,
  edits: { roof: RoofDefinition | null; roofDismissed?: boolean },
): RoofDefinition | null {
  if (edits.roof || edits.roofDismissed) return null;
  if (!documented || !Number.isFinite(documented.eavesZ) || !Number.isFinite(documented.ridgeZ)) return null;
  if (documented.ridgeZ <= documented.eavesZ) return null;
  const roof = defaultRoofForLevel(walls, levelId, "gable", levelElevationZ, documented);
  // `defaultRoofForLevel` retombe sur l'aperçu quand la sablière ne domine pas le haut des murs :
  // dans ce cas la cote décrit un autre corps de bâtiment, et on ne montre rien plutôt qu'un toit
  // qui n'est pas celui du dossier.
  if (!roof || Math.abs(roof.baseElevationZ - documented.eavesZ) > 1e-6) return null;
  return roof;
}
