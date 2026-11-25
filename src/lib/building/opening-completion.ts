// OUVERTURES RÉELLES.
//
// Un compteur « 15 ouvertures détectées » ne vaut rien si les 15 trous n'existent pas dans les murs.
// Mesuré sur le corpus avant ce module : Nighty Nine 10 ouvertures percées sur 15, Villa Mimoun 30
// sur 39, Villa Oasis 5 sur 22 — toutes les autres écartées par le moteur 3D pour « hauteur
// manquante », sans que rien ne le dise.
//
// Un plan est une coupe horizontale : il porte la position et la largeur d'une baie, rarement sa
// hauteur. Ce module complète ce qui manque par une RÈGLE GÉNÉRALE, et le marque « déduit » :
//   - hauteur de porte, de baie, de fenêtre et allège par défaut, bornées par la hauteur du mur ;
//   - une baie générique est qualifiée par son allège quand le dossier la donne, sinon par sa
//     position (mur intérieur : passage ; mur extérieur : fenêtre, ou baie si elle est large) ;
//   - une ouverture qui déborde de son mur est recentrée si elle y tient, déclarée non résolue sinon ;
//   - deux ouvertures superposées sont un doublon, deux ouvertures qui se chevauchent un conflit.
// Puis il VÉRIFIE, avec le moteur de découpe de la scène elle-même, que chaque ouverture retenue
// perce réellement son mur. Une ouverture qui ne perce pas n'est jamais comptée.
import type { Door, Opening, PlanUnit, ProjectPlan, Wall, Window } from "../../types";
import { toMeters } from "../3d/coordinates.ts";
import { segmentWallWithOpenings } from "../3d/geometry.ts";
import { buildSceneModel } from "../3d/scene-model.ts";
import type { ElementStatus, UnresolvedElement } from "./building-model.ts";
import { openingEvidenceBlock } from './opening-evidence.ts';

export const DEFAULT_DOOR_HEIGHT_M = 2.15;
export const DEFAULT_BAY_HEIGHT_M = 2.2;
export const DEFAULT_WINDOW_HEIGHT_M = 1.25;
export const DEFAULT_WINDOW_SILL_M = 0.9;
/** Largeur à partir de laquelle une baie extérieure sans allège est une baie toute hauteur. */
export const BAY_MIN_WIDTH_M = 1.8;
/** Espace laissé au-dessus d'une ouverture, sous le haut du mur (linteau). */
const LINTEL_MIN_M = 0.1;
const EDGE_MARGIN_M = 0.02;
/** Recouvrement (en part de la plus petite) au-delà duquel deux ouvertures sont la même. */
const DUPLICATE_OVERLAP = 0.8;

export interface OpeningCompletionReport {
  declared: number;
  retained: number;
  cut: number;
  heightsInferred: number;
  typesInferred: number;
  loweredUnderWall: number;
  recentred: number;
  attached: number;
  duplicatesRemoved: number;
  unresolved: UnresolvedElement[];
  /** Ouvertures retenues que le moteur de découpe a refusées : doit rester vide. */
  notCut: Array<{ id: string; reason: string }>;
}

type Kind = "door" | "window" | "bay";

const withStatus = <T extends Opening>(opening: T, status: ElementStatus, notes: string[]): T => ({
  ...opening,
  reconstructionStatus: status,
  ...(notes.length > 0 ? { reconstructionNote: notes.join(" ; ") } : {}),
});

function nearestHost(opening: Opening, walls: Wall[], perMetre: number): { wall: Wall; t: number; ambiguous: boolean } | null {
  const candidates: Array<{ wall: Wall; t: number; distance: number }> = [];
  for (const wall of walls) {
    if (opening.levelId && wall.levelId && opening.levelId !== wall.levelId) continue;
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const t = ((opening.position.x - wall.start.x) * dx + (opening.position.y - wall.start.y) * dy) / lengthSquared;
    if (t < 0 || t > 1) continue;
    const distance = Math.hypot(opening.position.x - (wall.start.x + dx * t), opening.position.y - (wall.start.y + dy * t));
    const reach = ((wall.thickness ?? wall.estimatedThickness ?? 0.15 * perMetre) / 2) + 0.15 * perMetre;
    if (distance <= reach) candidates.push({ wall, t, distance });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const best = candidates[0];
  return best ? { wall: best.wall, t: best.t, ambiguous: candidates.some(c => c.wall.id !== best.wall.id && c.distance - best.distance <= .02 * perMetre) } : null;
}

export function completeOpenings(plan: ProjectPlan, exteriorWallIds: ReadonlySet<string>): { plan: ProjectPlan; report: OpeningCompletionReport } {
  const unit: PlanUnit = plan.unit;
  const metre = toMeters(1, unit);
  const perMetre = 1 / metre;
  const wallById = new Map(plan.walls.map((wall) => [wall.id, wall] as const));
  const report: OpeningCompletionReport = { declared: 0, retained: 0, cut: 0, heightsInferred: 0, typesInferred: 0, loweredUnderWall: 0, recentred: 0, attached: 0, duplicatesRemoved: 0, unresolved: [], notCut: [] };
  const retained = new Set<string>();
  const unresolve = (opening: Opening, status: "needs_confirmation" | "unresolved", reason: string): Opening => {
    report.unresolved.push({ id: opening.id, kind: "opening", ...(opening.levelId ? { levelId: opening.levelId } : {}), status, reason });
    return withStatus(opening, status, [reason]);
  };

  const complete = (source: Opening): Opening => {
    report.declared += 1;
    const notes: string[] = [];
    let inferred = false;
    let opening: Opening = source;
    const cad = source.provenance?.provider === "cad-walls";
    if (source.reconstructionStatus === "unresolved") return unresolve(source, "unresolved", source.reconstructionNote ?? "preuve au rattachement non résolu");
    if (opening.canonical?.physicalStatus === "ambiguous") return unresolve(opening, "needs_confirmation", "plusieurs murs peuvent porter cette ouverture");
    const evidenceBlock = openingEvidenceBlock(source);
    if (evidenceBlock) return unresolve(source, 'needs_confirmation', evidenceBlock);
    // Les ouvertures documentaires et canoniques gardent les dimensions et hôtes lus. La
    // vérification de découpe ci-dessous signale les mesures absentes ou incompatibles,
    // sans inventer une hauteur, réduire une baie composée ou déplacer ses jambages.
    if (opening.documentaryOpening || opening.canonical) {
      retained.add(opening.id);
      if (source.reconstructionStatus === "needs_confirmation") return unresolve(opening, "needs_confirmation", source.reconstructionNote ?? "preuve restant à confirmer");
      return withStatus(opening, "documented", []);
    }

    let wall = opening.hostWallId ? wallById.get(opening.hostWallId) : undefined;
    if (!wall) {
      const host = nearestHost(opening, plan.walls, perMetre);
      if (!host) return unresolve(opening, "unresolved", "aucun mur ne passe par cette ouverture");
      if (host.ambiguous) return unresolve({ ...opening, reconstructionConcerns: ['host'] }, 'needs_confirmation', 'plusieurs murs peuvent porter cette ouverture');
      wall = host.wall;
      opening = { ...opening, hostWallId: wall.id, positionOnWall: host.t, ...(wall.levelId ? { levelId: wall.levelId } : {}) };
      notes.push("rattachée au mur qui la traverse");
      report.attached += 1;
      inferred = true;
    }
    const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const wallHeight = wall.height;
    if (!(wallLength > 0) || !(wallHeight > 0)) return unresolve(opening, "unresolved", "mur hôte sans longueur ou sans hauteur");

    const width = opening.width ?? opening.estimatedWidth;
    if (width === undefined || !Number.isFinite(width) || width <= 0) return unresolve(opening, "unresolved", "largeur inconnue");
    if (opening.width === undefined) { opening = { ...opening, width }; notes.push("largeur estimée"); inferred = true; }

    if (opening.positionOnWall === undefined || !Number.isFinite(opening.positionOnWall)) {
      const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
      const t = ((opening.position.x - wall.start.x) * dx + (opening.position.y - wall.start.y) * dy) / (wallLength * wallLength);
      opening = { ...opening, positionOnWall: Math.max(0, Math.min(1, t)) };
      notes.push("position projetée sur le mur");
      inferred = true;
    }

    // NATURE : lue quand le dossier la donne, déduite sinon.
    const widthM = width * metre;
    const sill = opening.elevationZ;
    const exterior = exteriorWallIds.has(wall.id);
    let kind: Kind;
    if (opening.type === "door") kind = widthM >= BAY_MIN_WIDTH_M && exterior ? "bay" : "door";
    else if (opening.type === "window") kind = "window";
    else if (sill !== undefined && sill * metre > 0.3) kind = "window";
    else if (sill !== undefined && sill === 0) kind = exterior && widthM >= BAY_MIN_WIDTH_M ? "bay" : "door";
    else kind = !exterior ? "door" : widthM >= BAY_MIN_WIDTH_M ? "bay" : "window";
    if (opening.type === "opening" && !cad) {
      opening = { ...opening, type: kind === "window" ? "window" : "door" } as Opening;
      notes.push(kind === "window" ? (sill !== undefined ? "fenêtre (allège lue)" : "fenêtre déduite d'une baie en façade") : kind === "bay" ? "baie toute hauteur déduite de sa largeur" : exterior ? "porte (seuil au sol)" : "passage déduit d'une baie de mur intérieur");
      report.typesInferred += 1;
      inferred = true;
    }

    // HAUTEUR ET ALLÈGE.
    const wallHeightM = wallHeight * metre;
    let elevationM = opening.elevationZ !== undefined && Number.isFinite(opening.elevationZ) && opening.elevationZ >= 0 ? opening.elevationZ * metre : undefined;
    let heightM = opening.height !== undefined && Number.isFinite(opening.height) && opening.height > 0 ? opening.height * metre : undefined;
    if (heightM === undefined) {
      if (kind === "window") {
        elevationM ??= wallHeightM >= 2.4 ? DEFAULT_WINDOW_SILL_M : Math.max(0.5, wallHeightM * 0.35);
        heightM = Math.min(DEFAULT_WINDOW_HEIGHT_M, wallHeightM - elevationM - 0.3);
        if (heightM < 0.4) { elevationM = Math.max(0.3, wallHeightM - 0.8); heightM = Math.max(0.4, wallHeightM - elevationM - 0.25); }
      } else {
        elevationM ??= 0;
        heightM = Math.min(kind === "bay" ? DEFAULT_BAY_HEIGHT_M : DEFAULT_DOOR_HEIGHT_M, wallHeightM - elevationM - LINTEL_MIN_M);
      }
      notes.push(`hauteur ${heightM.toFixed(2)} m${elevationM > 0 ? `, allège ${elevationM.toFixed(2)} m` : ""} par défaut`);
      report.heightsInferred += 1;
      inferred = true;
    }
    elevationM ??= 0;
    if (elevationM + heightM > wallHeightM - 1e-6) {
      const lowered = wallHeightM - elevationM - EDGE_MARGIN_M;
      if (lowered >= 0.4) { heightM = lowered; }
      else if (heightM <= wallHeightM - EDGE_MARGIN_M) { elevationM = Math.max(0, wallHeightM - heightM - EDGE_MARGIN_M); }
      else return unresolve(opening, "unresolved", `plus haute (${heightM.toFixed(2)} m) que son mur (${wallHeightM.toFixed(2)} m)`);
      notes.push("ramenée sous le haut du mur");
      report.loweredUnderWall += 1;
      inferred = true;
    }
    if (!(heightM > 0)) return unresolve(opening, "unresolved", "hauteur impossible dans ce mur");
    opening = {
      ...opening,
      height: heightM * perMetre,
      elevationZ: elevationM * perMetre,
      ...(opening.height === undefined || opening.height * metre !== heightM ? { heightStatus: "preview-default" as const } : {}),
    };

    // POSITION : l'ouverture doit tenir dans son mur.
    const t = opening.positionOnWall as number;
    let fitted = width;
    const room = wallLength - (cad ? 0 : EDGE_MARGIN_M * perMetre * 2);
    if (width > room + 1e-9) {
      if (cad) return unresolve(opening, "unresolved", "largeur CAD mesurée dépassant le support ; aucune réduction automatique");
      // Un raccord d'angle raccourcit un trumeau de quelques centimètres : la baie qui l'occupait
      // en entier est ramenée à sa longueur. Une baie NETTEMENT plus large que son mur n'est pas
      // ce mur : elle reste non résolue.
      const overshoot = (width - room) * metre;
      if (room * metre < 0.3 || overshoot > Math.max(0.15, widthM * 0.1)) return unresolve(opening, "unresolved", `plus large (${widthM.toFixed(2)} m) que son mur (${(wallLength * metre).toFixed(2)} m)`);
      fitted = room;
      opening = { ...opening, width: fitted, positionOnWall: 0.5 };
      notes.push("largeur ramenée à la longueur de son mur");
      inferred = true;
    }
    const ratio = fitted / wallLength;
    const edgeAnchored = t === 0 || t === 1;
    const fitTolerance = cad ? 1e-6 * perMetre / wallLength : 0;
    if (!edgeAnchored && (t - ratio / 2 < -fitTolerance || t + ratio / 2 > 1 + fitTolerance)) {
      if (cad) return unresolve(opening, "unresolved", "intervalle CAD mesuré dépassant le support ; aucun recentrage automatique");
      const margin = (EDGE_MARGIN_M * perMetre) / wallLength;
      const lo = ratio / 2 + margin, hi = 1 - ratio / 2 - margin;
      if (lo > hi) return unresolve(opening, "unresolved", `plus large (${widthM.toFixed(2)} m) que son mur (${(wallLength * metre).toFixed(2)} m)`);
      opening = { ...opening, positionOnWall: Math.min(hi, Math.max(lo, t)) };
      notes.push("recentrée dans son mur");
      report.recentred += 1;
      inferred = true;
    }

    retained.add(opening.id);
    if (source.reconstructionStatus === "needs_confirmation" || (cad && (source.heightStatus === "preview-default" || source.height === undefined))) {
      const reason = [...new Set([...(source.reconstructionNote ?? "").split(" ; "), ...notes, ...(opening.heightStatus === "preview-default" ? ["dimensions verticales d’aperçu : confirmation nécessaire"] : [])].filter(Boolean))].join(" ; ");
      report.unresolved.push({ id: opening.id, kind: "opening", levelId: opening.levelId, status: "needs_confirmation", reason });
      return withStatus(opening, "needs_confirmation", [reason]);
    }
    // Reconstruire deux fois donne le même résultat : ce qui a été déduit une fois le reste, avec
    // sa raison, même quand plus rien n'est à compléter.
    if (!inferred && (source.reconstructionStatus === "inferred" || source.heightStatus === "preview-default" || source.userConfirmation)) return withStatus(opening, "inferred", source.reconstructionNote ? [source.reconstructionNote] : []);
    return withStatus(opening, inferred ? "inferred" : "documented", notes);
  };

  let doors = plan.doors.map(complete);
  let windows = plan.windows.map(complete);
  const generic = plan.openings.map(complete);
  // Une baie générique qualifiée rejoint la liste de sa nature : la scène la dessine alors comme
  // une porte ou une fenêtre, et l'inspecteur la nomme ainsi.
  doors = [...doors, ...generic.filter((opening) => opening.type === "door")] as Door[];
  windows = [...windows, ...generic.filter((opening) => opening.type === "window")] as Window[];
  let openings = generic.filter((opening) => opening.type === "opening");

  // DOUBLONS ET CONFLITS, mur par mur.
  const all = [...doors, ...windows, ...openings].filter((opening) => retained.has(opening.id) && !opening.documentaryOpening && !opening.canonical && opening.hostWallId);
  const dropped = new Set<string>();
  const conflicts = new Map<string, string>();
  const byWall = new Map<string, Opening[]>();
  for (const opening of all) {
    const list = byWall.get(opening.hostWallId as string);
    if (list) list.push(opening); else byWall.set(opening.hostWallId as string, [opening]);
  }
  for (const [wallId, list] of byWall) {
    const wall = wallById.get(wallId);
    if (!wall || list.length < 2) continue;
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    const intervals = list.map((opening) => ({ opening, lo: (opening.positionOnWall as number) * length - (opening.width as number) / 2, hi: (opening.positionOnWall as number) * length + (opening.width as number) / 2 }))
      .sort((a, b) => a.lo - b.lo);
    for (let index = 1; index < intervals.length; index += 1) {
      const previous = intervals.slice(0, index).filter((entry) => !dropped.has(entry.opening.id) && !conflicts.has(entry.opening.id)).pop();
      const current = intervals[index];
      if (!previous || current.lo >= previous.hi) continue;
      const overlap = Math.min(previous.hi, current.hi) - current.lo;
      if (current.opening.provenance?.provider === "cad-walls" && previous.opening.provenance?.provider === "cad-walls" && overlap * metre <= 1e-7) continue;
      const smaller = Math.min(previous.hi - previous.lo, current.hi - current.lo);
      if (overlap / smaller >= DUPLICATE_OVERLAP) {
        const loser = (current.opening.confidence ?? 0) > (previous.opening.confidence ?? 0) ? previous.opening : current.opening;
        dropped.add(loser.id);
        report.duplicatesRemoved += 1;
      } else {
        conflicts.set(current.opening.id, "chevauche une autre ouverture du même mur");
      }
    }
  }
  const settle = <T extends Opening>(list: T[]): T[] => list.filter((opening) => !dropped.has(opening.id)).map((opening) => {
    const conflict = conflicts.get(opening.id);
    if (!conflict) return opening;
    retained.delete(opening.id);
    return unresolve(opening, "needs_confirmation", conflict) as T;
  });
  doors = settle(doors);
  windows = settle(windows);
  openings = settle(openings);
  for (const id of dropped) retained.delete(id);

  let next: ProjectPlan = { ...plan, doors: doors as Door[], windows: windows as Window[], openings };

  // VÉRIFICATION PAR LE MOTEUR DE DÉCOUPE DE LA SCÈNE. Ce que la scène refuse de percer n'est pas
  // une ouverture du bâtiment : elle passe « à confirmer », avec la raison exacte du refus — une
  // baie documentée sur deux niveaux qui en recouvre une autre, une preuve documentaire qui ne
  // rencontre aucun mur. Elle n'est plus jamais comptée comme percée.
  const cutIds = (candidate: ProjectPlan) => {
    const cut = new Set<string>();
    const rejection = new Map<string, string>();
    for (const level of buildSceneModel(candidate)) {
      for (const { wall, openings: hosted } of level.walls) {
        const result = segmentWallWithOpenings(wall, hosted, candidate.unit);
        for (const accepted of result.validOpenings) cut.add(accepted.id);
        for (const refused of result.rejectedOpenings) if (!rejection.has(refused.id)) rejection.set(refused.id, refused.reason);
      }
    }
    return { cut, rejection };
  };
  const first = cutIds(next);
  const demoted = [...retained].filter((id) => !first.cut.has(id));
  if (demoted.length > 0) {
    const reasonOf = (opening: Opening) => {
      const refused = first.rejection.get(opening.id);
      if (refused === "ouverture chevauchante") return "recouvre une autre ouverture du même mur, dont une baie documentée d'un autre niveau";
      if (refused) return `refusée par la découpe du mur : ${refused}`;
      return opening.documentaryOpening ? "la baie documentée ne rencontre aucun mur de son niveau" : "ne rencontre aucun mur";
    };
    const demote = <T extends Opening>(list: T[]): T[] => list.map((opening) => {
      if (!demoted.includes(opening.id)) return opening;
      retained.delete(opening.id);
      return unresolve(opening, "needs_confirmation", reasonOf(opening)) as T;
    });
    next = { ...next, doors: demote(next.doors), windows: demote(next.windows), openings: demote(next.openings) };
  }
  // Invariant : après requalification, chaque ouverture retenue est percée.
  const { cut, rejection } = demoted.length > 0 ? cutIds(next) : first;
  report.notCut = [...retained].filter((id) => !cut.has(id)).map((id) => ({ id, reason: rejection.get(id) ?? "absente de la géométrie" }));
  report.retained = retained.size;
  report.cut = [...retained].filter((id) => cut.has(id)).length;
  // Un refus déjà enregistré est rencontré avant le contrôle final au passage suivant.
  // Son ordre d'affichage reste stable après sauvegarde et nouvelle reconstruction.
  report.unresolved.sort((a, b) => a.id.localeCompare(b.id));
  return { plan: next, report };
}
