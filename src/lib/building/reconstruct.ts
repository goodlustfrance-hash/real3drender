// LA RECONSTRUCTION DU BÂTIMENT — une seule, pour toutes les sources.
//
//   lecture du document (PDF vectoriel, scan, image, DWG, IFC) → ProjectPlan
//     → normalisation → raccordement des murs → groupes → pièces → dalles
//     → toiture (murs montés sous la sablière cotée) → ouvertures complétées et vérifiées
//     → couvertures → validation
//   → ProjectPlan + BuildingReconstruction → scène 3D
//
// Chaque étape rend un rapport inspectable (StageReport). Aucune règle ne dépend d'un fichier,
// d'un calque ou d'un projet : les seuils viennent des épaisseurs de murs, des hauteurs de niveaux
// et de bornes architecturales générales.
//
// Fonction PURE et IDEMPOTENTE : reconstruire un plan déjà reconstruit rend le même plan. C'est ce
// qui garantit qu'enregistrer puis recharger conserve exactement la reconstruction.
import type { Door, Opening, ProjectPlan, Room, Wall, Window } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import { enclosedRoomsFromWalls, VECTOR_CLOSURE } from "../plan-import/pdf-vector-walls.ts";
import { roomsFromWalls } from "../plan-import/rooms-from-walls.ts";
import { BUILDING_RECONSTRUCTION_VERSION, emptyStatusCount, type BuildingReconstruction, type StageReport, type StatusCount, type UnresolvedElement } from "./building-model.ts";
import { completeOpenings } from "./opening-completion.ts";
import { buildCovers, buildSlabs, documentedRoofLevel, exteriorWallIds, isOpenTerrace, levelFootprints } from "./surfaces.ts";
import { SOURCE_FIDELITY_CHECK, validateBuilding } from "./validation.ts";
import { FIDELITY_MISMATCH_MESSAGE } from "../plan-import/source-fidelity.ts";
import { wallGroups } from "./wall-groups.ts";
import { reconnectWalls } from "./wall-topology.ts";
import { cadRoomCandidates } from "../cad/cad-perimeter.ts";
import { geometryFindings, withReliability } from "../projects/plan-plausibility.ts";

/** Écart maximal entre le haut des murs et la sablière cotée pour que les murs montent la
 *  rejoindre : au-delà, la cote décrit un autre corps de bâtiment. */
const EAVES_REACH_M = 1;

const finitePoint = (point: { x: number; y: number } | undefined) => Boolean(point) && Number.isFinite(point!.x) && Number.isFinite(point!.y);

/** Ajoute une note sans jamais répéter ni écraser celles déjà présentes. */
function mergeNotes(existing: string | undefined, note: string): string {
  const notes = (existing ?? "").split(" ; ").filter(Boolean);
  return notes.includes(note) ? notes.join(" ; ") : [...notes, note].join(" ; ");
}

/** Le plan porte-t-il une reconstruction à jour ? */
export function hasCurrentReconstruction(plan: ProjectPlan): boolean {
  return plan.building?.version === BUILDING_RECONSTRUCTION_VERSION;
}

export function reconstructBuilding(input: ProjectPlan, options: { excludedSurfaceIds?: ReadonlySet<string> } = {}): ProjectPlan {
  const stages: StageReport[] = [];
  const unresolved: UnresolvedElement[] = input.detectedElements.filter(element => (element.metadata?.cadStatus === "needs_confirmation" || element.metadata?.geometryStatus === "needs_confirmation")).map(element => ({ id: element.id, kind: element.metadata?.reviewKind === "roof" ? "roof" : "wall", position: element.position, levelId: typeof element.metadata?.levelId === "string" ? element.metadata.levelId : input.levels.find(level => element.id.startsWith(`${level.id}:`))?.id ?? (input.levels.length === 1 ? input.levels[0].id : undefined), status: "needs_confirmation", reason: `${element.metadata?.reason} ; source ${element.metadata?.sourceId}` }));
  const metre = toMeters(1, input.unit);

  // 1. NORMALISATION : aucune géométrie non finie ou nulle ne passe.
  const usableWalls = input.walls.filter((wall) => finitePoint(wall.start) && finitePoint(wall.end) && Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) > 0 && Number.isFinite(wall.height) && wall.height > 0);
  const walls0 = usableWalls.map((wall) => (Number.isFinite(wall.baseElevationZ) ? wall : { ...wall, baseElevationZ: 0 }));
  const levelIds = new Set(input.levels.map((level) => level.id));
  const orphanWalls = walls0.filter((wall) => wall.levelId && !levelIds.has(wall.levelId)).length;
  stages.push({ stage: "normalization", label: "Normalisation", summary: `${walls0.length} mur(s) exploitable(s) sur ${input.walls.length}, unité ${input.unit}, ${input.levels.length} niveau(x).`, data: { walls: walls0.length, dropped: input.walls.length - walls0.length, orphanWalls, unit: input.unit } });

  // 2. TOPOLOGIE.
  const allOpenings: Opening[] = [...input.doors, ...input.windows, ...input.openings];
  const topology = reconnectWalls(walls0, allOpenings, input.unit);
  const before = new Map(walls0.map((wall) => [wall.id, wall] as const));
  const walls: Wall[] = topology.walls.map((wall) => {
    const original = before.get(wall.id);
    const moved = original && (original.start.x !== wall.start.x || original.start.y !== wall.start.y || original.end.x !== wall.end.x || original.end.y !== wall.end.y);
    const measured = wall.thicknessStatus === "known" && wall.provenance?.source !== "computed";
    return { ...wall, reconstructionStatus: wall.reconstructionStatus ?? (measured ? "documented" : "inferred"), ...(moved ? { reconstructionNote: mergeNotes(wall.reconstructionNote, "extrémité raccordée au mur voisin") } : {}) };
  });
  unresolved.push(...walls.filter(w => w.reconstructionStatus === 'needs_confirmation' || w.reconstructionStatus === 'unresolved').map(w => ({ id: w.id, kind: 'wall' as const, levelId: w.levelId, status: w.reconstructionStatus as 'needs_confirmation' | 'unresolved', position: { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 }, reason: w.reconstructionNote ?? 'Dimensions du mur à confirmer' })));
  const openingById = new Map(topology.openings.map((opening) => [opening.id, opening] as const));
  let plan: ProjectPlan = {
    ...input,
    walls,
    doors: input.doors.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Door] : []),
    windows: input.windows.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Window] : []),
    openings: input.openings.flatMap((opening) => openingById.has(opening.id) ? [openingById.get(opening.id) as Opening] : []),
  };
  stages.push({ stage: "topology", label: "Raccordement des murs", summary: `${topology.report.connected} extrémité(s) raccordée(s) sur ${topology.report.endpoints}, ${topology.report.snapped} raccord(s), ${topology.report.duplicatesRemoved} doublon(s) retiré(s).`, data: { ...topology.report } });

  // 3. GROUPES.
  const { groups, unresolved: groupIssues } = wallGroups(plan);
  unresolved.push(...groupIssues);
  stages.push({ stage: "groups", label: "Groupes de murs", summary: `${groups.filter((group) => group.main).length} bâtiment(s) principal(aux), ${groups.filter((group) => !group.main).length} groupe(s) secondaire(s).`, data: { groups: groups.length, separated: groupIssues.length, farthest: Math.max(0, ...groups.map((group) => group.distanceToMain)) } });

  // 4. EMPRISES ET PIÈCES.
  const footprints = levelFootprints(plan);
  const cadLevels = new Set(plan.levels.filter(level => plan.walls.some(w => (!w.levelId || w.levelId === level.id) && w.provenance?.provider === "cad-walls")).map(level => level.id));
  const rooms: Room[] = plan.rooms.filter(room => !(room.provenance?.source === "computed" && (room.levelId ? cadLevels.has(room.levelId) : cadLevels.size === 1))).map((room) => ({ ...room, reconstructionStatus: room.reconstructionStatus ?? (room.provenance?.source === "computed" ? "inferred" : "documented") }));
  let roomsAdded = 0;
  for (const level of plan.levels) {
    if (level.role === "roof" || isOpenTerrace(level) || rooms.some((room) => !room.levelId || room.levelId === level.id)) continue;
    const levelWalls = plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id);
    if (levelWalls.length < 3) continue;
    const exact = roomsFromWalls(levelWalls, level.id);
    const cad = cadLevels.has(level.id) ? cadRoomCandidates(levelWalls, level.id, { unit: plan.unit, openings: allOpenings }) : undefined;
    if (cad) unresolved.push(...cad.unresolved);
    const found = (cad ? cad.rooms : exact.length > 0 ? exact : enclosedRoomsFromWalls(levelWalls, level.id, plan.unit, VECTOR_CLOSURE) as unknown as Room[])
      .map((room, index) => ({ ...room, id: cad ? room.id : `${level.id}:room-${index + 1}`, levelId: level.id, reconstructionStatus: room.reconstructionStatus ?? "inferred" as const, reconstructionNote: room.reconstructionNote ?? "pièce déduite des murs qui la ferment" }));
    rooms.push(...found);
    roomsAdded += found.length;
  }
  plan = { ...plan, rooms };
  stages.push({ stage: "rooms", label: "Pièces", summary: `${rooms.length} pièce(s)${roomsAdded > 0 ? `, dont ${roomsAdded} déduite(s) des murs` : ""}.`, data: { rooms: rooms.length, added: roomsAdded } });

  // 4 bis. TERRASSES : sur un niveau à ciel ouvert, les murs du pourtour sont des garde-corps. Sans
  //        hauteur lue, ils ne montent jamais à la hauteur d'un étage.
  const PARAPET_HEIGHT_M = 1.1;
  const perimeter = exteriorWallIds(plan, footprints);
  let parapets = 0;
  plan = {
    ...plan,
    walls: plan.walls.map((wall) => {
      const level = plan.levels.find((candidate) => candidate.id === wall.levelId);
      if (!level || !isOpenTerrace(level) || wall.heightStatus === "known" || !perimeter.has(wall.id) || wall.height * metre <= PARAPET_HEIGHT_M) return wall;
      parapets += 1;
      return { ...wall, height: PARAPET_HEIGHT_M / metre, reconstructionStatus: "inferred" as const, reconstructionNote: mergeNotes(wall.reconstructionNote, "garde-corps de terrasse, hauteur estimée") };
    }),
  };
  if (parapets > 0) stages[stages.length - 1].summary += ` ${parapets} mur(s) de terrasse ramené(s) à la hauteur d'un garde-corps.`;

  // 5. DALLES.
  const slabs = buildSlabs(plan, footprints).filter(slab => !options.excludedSurfaceIds?.has(slab.id));
  for (const slab of slabs) if (slab.status === "needs_confirmation") unresolved.push({ id: slab.id, kind: "slab", levelId: slab.levelId, status: "needs_confirmation", polygon: slab.outer, position: { x: slab.outer.reduce((n,p)=>n+p.x,0)/slab.outer.length, y: slab.outer.reduce((n,p)=>n+p.y,0)/slab.outer.length }, reason: slab.reason });
  stages.push({ stage: "slabs", label: "Dalles", summary: `${slabs.length} dalle(s) pour ${new Set(slabs.map((slab) => slab.levelId)).size} niveau(x), ${slabs.reduce((total, slab) => total + slab.area, 0).toFixed(1)} m².`, data: { slabs: slabs.length, area: Math.round(slabs.reduce((total, slab) => total + slab.area, 0) * 10) / 10 } });

  // 6. TOITURE COTÉE : les murs montent jusqu'à la sablière qu'elle porte, sinon le toit flotte.
  let raised = 0;
  const roofLevel = documentedRoofLevel(plan, footprints);
  if (roofLevel && plan.documentedRoof) {
    const eaves = plan.documentedRoof.eavesZ - toMeters(roofLevel.elevationZ, roofLevel.unit);
    plan = {
      ...plan,
      walls: plan.walls.map((wall) => {
        if (wall.levelId && wall.levelId !== roofLevel.id) return wall;
        const top = (wall.baseElevationZ + wall.height) * metre;
        if (top >= eaves - 1e-6 || eaves - top > EAVES_REACH_M) return wall;
        raised += 1;
        return { ...wall, height: (eaves / metre) - wall.baseElevationZ, reconstructionNote: [wall.reconstructionNote, `monté jusqu'à la sablière cotée (${plan.documentedRoof!.eavesZ.toFixed(2)} m)`].filter(Boolean).join(" ; ") };
      }),
    };
  }

  // 7. OUVERTURES.
  const completion = completeOpenings(plan, exteriorWallIds(plan, footprints));
  plan = completion.plan;
  unresolved.push(...completion.report.unresolved);
  stages.push({ stage: "openings", label: "Ouvertures", summary: `${completion.report.cut} ouverture(s) percée(s) sur ${completion.report.retained} retenue(s) (${completion.report.declared} déclarée(s)) ; ${completion.report.heightsInferred} hauteur(s) et ${completion.report.typesInferred} nature(s) déduite(s), ${completion.report.unresolved.length} non intégrée(s).`, data: { ...Object.fromEntries(Object.entries(completion.report).filter(([, value]) => typeof value === "number")), notCut: completion.report.notCut.length, unresolved: completion.report.unresolved.length } });

  // 8. COUVERTURES.
  const { covers, roof } = buildCovers(plan, footprints);
  stages.push({ stage: "roof", label: "Toiture", summary: roof.map((entry) => entry.reason).join(" "), data: { covers: covers.length, documented: roof.some((entry) => entry.kind === "documented"), terraces: roof.filter((entry) => entry.kind === "open-terrace").length, wallsRaised: raised } });

  // 9. VALIDATION.
  const validation = validateBuilding({ plan, topology: topology.report, groups, slabs, covers, roof, openings: completion.report });
  const unfaithful = validation.checks.some((check) => check.id === SOURCE_FIDELITY_CHECK && check.status === "fail");
  stages.push({ stage: "validation", label: "Validation", summary: unfaithful ? FIDELITY_MISMATCH_MESSAGE : validation.ok ? (validation.sourceCorrespondence === "unverified" ? "Géométrie construite ; correspondance au plan non vérifiée." : validation.incomplete ? "Géométrie construite ; éléments restant à confirmer." : "Géométrie construite et contrôlée ; couverture des preuves à vérifier.") : `Reconstruction incomplète : ${validation.checks.filter((check) => check.status === "fail").map((check) => check.label.toLowerCase()).join(", ")}.`, data: { ok: validation.ok, fails: validation.checks.filter((check) => check.status === "fail").length, warnings: validation.checks.filter((check) => check.status === "warn").length } });

  const count = (statuses: Array<string | undefined>): StatusCount => {
    const result = emptyStatusCount();
    for (const status of statuses) if (status && status in result) result[status as keyof StatusCount] += 1;
    return result;
  };
  const building: BuildingReconstruction = {
    version: BUILDING_RECONSTRUCTION_VERSION,
    stages,
    groups,
    slabs,
    covers,
    roof,
    openings: { declared: completion.report.declared, retained: completion.report.retained, cut: completion.report.cut, unresolved: completion.report.unresolved.length },
    statuses: {
      walls: count(plan.walls.map((wall) => wall.reconstructionStatus)),
      openings: count([...plan.doors, ...plan.windows, ...plan.openings].map((opening) => opening.reconstructionStatus)),
      rooms: count(plan.rooms.map((room) => room.reconstructionStatus)),
      slabs: count(slabs.map((slab) => slab.status)),
      roof: count(roof.filter((entry) => entry.kind !== "none").map((entry) => entry.status)),
    },
    unresolved,
    validation,
  };
  const result = { ...plan, building };
  if (!cadLevels.size) return result;
  // Assembly diagnoses the raw supports before their junctions are connected.
  // Refresh these two CAD findings against the geometry actually sent to 3D.
  const codes = new Set(["NO_PERIMETER_WALL", "NO_OPENING"]);
  const retainedFindings = (plan.reliability?.findings ?? []).filter(f => !(codes.has(f.code) && (f.levelId ? cadLevels.has(f.levelId) : cadLevels.size === 1)));
  const currentFindings = plan.levels.filter(level => cadLevels.has(level.id)).flatMap(level => {
    const onLevel = <T extends { levelId?: string }>(items: T[]) => items.filter(item => !item.levelId || item.levelId === level.id);
    return geometryFindings({ walls: onLevel(plan.walls), rooms: onLevel(plan.rooms), doors: onLevel(plan.doors), windows: onLevel(plan.windows), openings: onLevel(plan.openings) }, { levelId: level.id, habitable: !isOpenTerrace(level) }).filter(f => codes.has(f.code));
  });
  return withReliability(result, [...retainedFindings, ...currentFindings]);
}
