// VALIDATION GÉOMÉTRIQUE DU BÂTIMENT.
//
// Avant d'annoncer un import terminé, on vérifie ce qu'un compteur ne voit pas : des murs qui
// flottent, des groupes à des centaines de mètres les uns des autres, des ouvertures comptées mais
// jamais percées, un niveau sans plancher, une toiture qui ne repose sur rien, une valeur infinie.
// Un bâtiment qui échoue ici n'est pas présenté comme réussi.
import type { ProjectPlan } from "../../types";
import { cadPerimeter } from "../cad/cad-perimeter.ts";
import { toMeters } from "../3d/coordinates.ts";
import type { BuildingCover, BuildingRoofSummary, BuildingSlab, BuildingValidation, ValidationCheck, WallGroup } from "./building-model.ts";
import type { OpeningCompletionReport } from "./opening-completion.ts";
import type { TopologyReport } from "./wall-topology.ts";
import { isOpenTerrace } from "./surfaces.ts";

export interface ValidationInput {
  plan: ProjectPlan;
  topology: TopologyReport;
  groups: WallGroup[];
  slabs: BuildingSlab[];
  covers: BuildingCover[];
  roof: BuildingRoofSummary[];
  openings: OpeningCompletionReport;
}

/** Un groupe secondaire aussi long que le quart du bâtiment et à plus de cette distance : deux
 *  bâtiments ou deux dessins mélangés. */
const MIXED_DRAWINGS_M = 10;
/** Au-delà, peu importe sa taille : aucun bâtiment n'a de murs à cette distance les uns des autres. */
const SCATTERED_M = 60;
const MAX_SPAN_M = 250;

const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);

/** Identifiant du contrôle de fidélité au plan source : c'est lui qui change le message affiché. */
export const SOURCE_FIDELITY_CHECK = "source-fidelity";

export function validateBuilding(input: ValidationInput): BuildingValidation {
  const { plan, topology, groups, slabs, covers, roof, openings } = input;
  const metre = toMeters(1, plan.unit);
  const checks: ValidationCheck[] = [];
  const add = (id: string, label: string, status: ValidationCheck["status"], measured: string) => checks.push({ id, label, status, measured });

  // 1. Aucune valeur non finie.
  const coordinates = [
    ...plan.walls.flatMap((wall) => [wall.start.x, wall.start.y, wall.end.x, wall.end.y, wall.height, wall.baseElevationZ]),
    ...[...plan.doors, ...plan.windows, ...plan.openings].flatMap((opening) => [opening.position.x, opening.position.y, opening.width ?? 0, opening.height ?? 0, opening.elevationZ ?? 0]),
    ...slabs.flatMap((slab) => slab.outer.flatMap((point) => [point.x, point.y])),
    ...covers.flatMap((cover) => [cover.baseElevationZ, ...cover.outer.flatMap((point) => [point.x, point.y])]),
    ...plan.levels.flatMap((level) => [level.elevationZ, level.height]),
  ];
  const invalid = coordinates.filter((value) => !finite(value)).length;
  add("finite", "Aucune valeur NaN ou infinie", invalid === 0 ? "pass" : "fail", invalid === 0 ? `${coordinates.length} valeurs contrôlées` : `${invalid} valeur(s) non finie(s)`);

  // 2. Dimensions plausibles.
  const heights = plan.walls.map((wall) => wall.height * metre);
  const thicknesses = plan.walls.map((wall) => (wall.thickness ?? wall.estimatedThickness ?? 0.15 / metre) * metre);
  const implausible = plan.walls.filter((_, index) => heights[index] < 0.3 || heights[index] > 15 || thicknesses[index] < 0.02 || thicknesses[index] > 1.5).length;
  const share = plan.walls.length > 0 ? implausible / plan.walls.length : 0;
  add("dimensions", "Hauteurs et épaisseurs de murs plausibles", implausible === 0 ? "pass" : share <= 0.05 ? "warn" : "fail", implausible === 0 ? `${plan.walls.length} mur(s) entre 0,3 et 15 m de haut, 2 cm et 1,5 m d'épaisseur` : `${implausible} mur(s) hors bornes`);

  // 3. Emprise plausible.
  const main = groups.filter((group) => group.main);
  const spans = main.map((group) => Math.max(group.bounds.maxX - group.bounds.minX, group.bounds.maxY - group.bounds.minY) * metre);
  const largest = spans.length > 0 ? Math.max(...spans) : 0;
  add("bounds", "Emprise du bâtiment plausible", main.length === 0 ? "fail" : largest > MAX_SPAN_M || largest < 2 ? "fail" : "pass", main.length === 0 ? "aucun mur" : `plus grande dimension ${largest.toFixed(1)} m`);

  // 4. Groupes séparés.
  const scattered = groups.filter((group) => !group.main && group.distanceToMain > SCATTERED_M);
  const mixed = groups.filter((group) => {
    if (group.main || group.distanceToMain <= MIXED_DRAWINGS_M) return false;
    const reference = groups.find((candidate) => candidate.main && candidate.levelId === group.levelId);
    return reference ? group.length >= reference.length * 0.25 : false;
  });
  const secondary = groups.filter((group) => !group.main && group.distanceToMain > 3);
  add("groups", "Aucun groupe de murs éloigné du bâtiment", scattered.length > 0 || mixed.length > 0 ? "fail" : secondary.length > 0 ? "warn" : "pass",
    scattered.length > 0 ? `${scattered.length} groupe(s) à plus de ${SCATTERED_M} m (jusqu'à ${Math.max(...scattered.map((group) => group.distanceToMain)).toFixed(0)} m)`
      : mixed.length > 0 ? `${mixed.length} ensemble(s) importants à plus de ${MIXED_DRAWINGS_M} m : plusieurs dessins ou bâtiments`
        : secondary.length > 0 ? `${secondary.length} petit(s) groupe(s) isolé(s)` : `${groups.filter((group) => group.main).length} groupe(s) principal(aux)`);

  // 5. Murs raccordés.
  const ratio = topology.endpoints > 0 ? topology.connected / topology.endpoints : 1;
  add("connectivity", "Murs raccordés entre eux", ratio >= 0.75 ? "pass" : ratio >= 0.5 ? "warn" : "fail", `${Math.round(ratio * 100)} % des extrémités raccordées (${topology.snapped} raccord(s) effectué(s), ${topology.duplicatesRemoved} doublon(s) retiré(s))`);

  // 6. Aucun mur ni niveau ne flotte.
  const floating = plan.walls.filter((wall) => Math.abs(wall.baseElevationZ * metre) > 0.3).length;
  const ordered = [...plan.levels].sort((a, b) => a.elevationZ - b.elevationZ);
  const levelGaps = ordered.slice(1).filter((level, index) => {
    const below = ordered[index];
    return toMeters(level.elevationZ, level.unit) - (toMeters(below.elevationZ, below.unit) + toMeters(below.height, below.unit)) > 1.2;
  });
  add("grounded", "Murs posés sur leur plancher, niveaux empilés", floating === 0 && levelGaps.length === 0 ? "pass" : "fail",
    floating === 0 && levelGaps.length === 0 ? `${ordered.length} niveau(x), rez-de-chaussée à ${ordered[0] ? toMeters(ordered[0].elevationZ, ordered[0].unit).toFixed(2) : "0.00"} m` : `${floating} mur(s) décollé(s), ${levelGaps.length} niveau(x) suspendu(s)`);

  // 7. Dalle sous chaque niveau.
  const levelsWithWalls = plan.levels.filter((level) => plan.walls.some((wall) => !wall.levelId || wall.levelId === level.id));
  const withoutSlab = levelsWithWalls.filter((level) => !slabs.some((slab) => slab.levelId === level.id));
  const unconfirmedSlabs = slabs.filter((slab) => slab.status === "needs_confirmation").length;
  add("slabs", "Dalle présente sous chaque niveau", withoutSlab.length > 0 ? "fail" : unconfirmedSlabs > 0 ? "warn" : "pass",
    withoutSlab.length > 0 ? `niveau(x) sans dalle : ${withoutSlab.map((level) => level.name).join(", ")}` : `${slabs.length} dalle(s), ${slabs.reduce((total, slab) => total + slab.area, 0).toFixed(1)} m²${unconfirmedSlabs > 0 ? `, ${unconfirmedSlabs} à confirmer` : ""}`);

  // 8. Ouvertures réellement percées.
  add("openings-cut", "Chaque ouverture retenue est percée dans son mur", openings.notCut.length === 0 ? "pass" : "fail",
    openings.notCut.length === 0 ? `${openings.cut} / ${openings.retained} ouverture(s) retenue(s) percée(s)` : `${openings.notCut.length} ouverture(s) retenue(s) non percée(s) : ${openings.notCut.slice(0, 3).map((entry) => entry.reason).join(" ; ")}`);
  add("openings-resolved", "Ouvertures entièrement confirmées", openings.unresolved.length === 0 ? "pass" : "warn",
    openings.unresolved.length === 0 ? `${openings.declared} ouverture(s) déclarée(s)` : `${openings.unresolved.length} ouverture(s) sur ${openings.declared} restent à confirmer ; leur découpe est contrôlée séparément`);

  // 9. Toiture raccordée.
  const needsRoof = levelsWithWalls.some((level) => !isOpenTerrace(level));
  const roofed = roof.filter((entry) => entry.kind !== "none");
  const disconnected = roofed.filter((entry) => !entry.connected);
  add("roof", "Toiture ou couverture raccordée", needsRoof && roofed.length === 0 ? "fail" : disconnected.length > 0 ? "fail" : "pass",
    needsRoof && roofed.length === 0 ? "aucune couverture" : disconnected.length > 0 ? `${disconnected.length} couverture(s) sans appui` : roofed.map((entry) => entry.kind === "documented" ? "toiture cotée" : entry.kind === "open-terrace" ? "terrasse" : "couverture déduite").join(", "));

  // 10. Aucune géométrie dupliquée restante.
  const keys = new Set<string>();
  let duplicates = 0;
  for (const wall of plan.walls) {
    const a = `${Math.round(wall.start.x * metre * 20)}:${Math.round(wall.start.y * metre * 20)}`, b = `${Math.round(wall.end.x * metre * 20)}:${Math.round(wall.end.y * metre * 20)}`;
    const key = `${wall.levelId ?? ""}|${a < b ? `${a}|${b}` : `${b}|${a}`}`;
    if (keys.has(key)) duplicates += 1; else keys.add(key);
  }
  add("duplicates", "Aucun mur en double", duplicates === 0 ? "pass" : "fail", duplicates === 0 ? `${plan.walls.length} mur(s) distincts` : `${duplicates} mur(s) superposé(s)`);

  // 11. Pièces.
  const withoutRooms = levelsWithWalls.filter((level) => level.role !== "roof" && !isOpenTerrace(level) && !plan.rooms.some((room) => !room.levelId || room.levelId === level.id));
  add("rooms", "Pièces reconstruites", withoutRooms.length === 0 ? "pass" : "warn", withoutRooms.length === 0 ? `${plan.rooms.length} pièce(s)` : `aucune pièce fermée sur : ${withoutRooms.map((level) => level.name).join(", ")}`);

  const geometryConstructible = !checks.some(check => check.status === "fail");
  const rolePending = plan.walls.filter(w => w.architecturalRole === "unconfirmed");
  if (rolePending.length) add("cad-linework-role", "Rôle architectural des traits", "fail", `${rolePending.length} trait(s) à comparer au plan avant de les confirmer comme murs`);

  // A valid mesh is not proof that a CAD drawing has been fully interpreted.
  for (const level of plan.levels) {
    const walls = plan.walls.filter(w => (!w.levelId || w.levelId === level.id) && ["cad-walls", "cad-solid", "cad-linework"].includes(w.provenance?.provider ?? ""));
    if (!walls.length) continue;
    const perimeter = cadPerimeter(walls.map(w => ({ ...w, start: { x: w.start.x * metre, y: w.start.y * metre }, end: { x: w.end.x * metre, y: w.end.y * metre }, thickness: (w.thickness ?? w.estimatedThickness ?? 0.15 / metre) * metre })));
    add(`cad-perimeter:${level.id}`, `${level.name} : enveloppe CAD`, perimeter.status === "resolved" ? "pass" : "fail", perimeter.reason);
  }
  const scalePending=plan.sourceCalibration?0:(plan.sourceDrawings??[]).filter(d=>d.unitStatus==='inferred').length;
  if(scalePending)add('cad-unit-scale','Unité du dessin confirmée','warn',`${scalePending} dessin(s) avec unité estimée : comparez une cote et confirmez l’unité dans Vérifier`);
  const cadPending = plan.detectedElements.filter(element => element.metadata?.cadStatus === "needs_confirmation" || element.metadata?.geometryStatus === "needs_confirmation").length;
  if (cadPending) add("cad-source-evidence", "Traits source restant à interpréter", "fail", `${cadPending} preuve(s) conservée(s) à confirmer, sans promotion automatique en murs`);

  // 12. Fidélité au plan source. Un bâtiment topologiquement parfait peut ne pas être celui du
  //     dessin : quand la source est une image, la reconstruction a été reprojetée sur ses preuves.
  const fidelity = plan.sourceFidelity;
  if (fidelity) {
    add(SOURCE_FIDELITY_CHECK, "Correspondance au plan source", fidelity.status === "faithful" ? "pass" : "fail",
      fidelity.status === "faithful"
        ? `${fidelity.summary ?? ""}${fidelity.parts?.filter((part) => part.name !== "structure" && part.status !== "none").map((part) => ` · ${part.summary}`).join("") ?? ""}`.trim() || `murs ${Math.round(fidelity.metrics.wallPrecision * 100)} % posés sur le dessin, ${Math.round(fidelity.metrics.wallRecall * 100)} % du dessin couvert, enveloppe ${Math.round(fidelity.metrics.footprintIoU * 100)} %`
        : fidelity.reasons.join(" ; "));
  }

  const elements = [...plan.walls, ...plan.doors, ...plan.windows, ...plan.openings, ...plan.rooms];
  const incomplete = elements.filter(e => e.reconstructionStatus === "needs_confirmation" || e.reconstructionStatus === "unresolved").length
    + cadPending + scalePending + plan.levels.filter(l => l.role !== "roof" && l.heightStatus === "preview-default").length;
  const supported = !scalePending && !rolePending.length && !cadPending && !checks.some(c => c.id.startsWith("cad-perimeter") && c.status === "fail")
    && (fidelity?.status === "faithful" || plan.walls.some(w => ["cad-walls", "ifc"].includes(w.provenance?.provider ?? "")));
  const userConfirmed = !rolePending.length && plan.walls.length > 0 && plan.walls.every(w => w.architecturalRole === "wall" && w.userConfirmation?.source === "user");
  const sourceCorrespondence = fidelity && fidelity.status !== "faithful" ? "mismatch" : supported ? "supported" : userConfirmed ? "user_confirmed" : "unverified";
  return { ok: !checks.some((check) => check.status === "fail"), checks, geometryConstructible, sourceCorrespondence, incomplete };
}
