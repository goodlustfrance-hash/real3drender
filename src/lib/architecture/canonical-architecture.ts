import { bindDimensionedOpeningHosts } from '../plan-import/dimensioned-joinery.ts';
import type { Coordinate, Opening, ProjectPlan, Wall } from "../../types/index.ts";
import type { ArchitecturalSources, CanonicalMapping, CanonicalOpening, CanonicalWall } from "../../types/canonical-architecture.ts";
import { createVoidEvidence } from "./opening-void-evidence.ts";

const DISTANCE = 0.04;
const TRACE_OFFSET = 0.022;
const distance = (a: Coordinate, b: Coordinate) => Math.hypot(a.x - b.x, a.y - b.y);
const direction = (w: Wall): "x" | "y" | null => Math.abs(w.start.y - w.end.y) < 0.001 ? "x" : Math.abs(w.start.x - w.end.x) < 0.001 ? "y" : null;
const order = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id));
const allOpenings = (p: ProjectPlan) => [...p.doors, ...p.windows, ...p.openings];

/** These signatures describe physical entities, independently of extraction ids. */
export function wallPhysicalSignature(w: Wall) {
  return { level: w.levelId, axis: direction(w), start: w.start, end: w.end, thickness: w.thickness };
}
export function openingPhysicalSignature(o: Opening, wall: Wall) {
  const axis = direction(wall);
  return { level: o.levelId, centre: o.position, orientation: axis, width: o.width,
    longitudinal: axis ? o.position[axis] : null, reference: o.joinery?.reference };
}
interface Trace { key: string; fixed: number; lo: number; hi: number }

/** Only reads evidence; does not alter a PDF segment, band, or registration input. */
function wallTraceFaces(wall: Wall, sources: ArchitecturalSources): Trace[][] {
  const level = sources.levels.find(l => l.levelId === wall.levelId);
  const pdf = level?.plan.pdfEvidence;
  const axis = direction(wall);
  if (!level || !pdf || !axis || wall.thickness === undefined) return [[], []];
  const across = axis === "x" ? "y" : "x";
  const centre = (wall.start[across] + wall.end[across]) / 2 - level.offset[across];
  const lo = Math.min(wall.start[axis], wall.end[axis]) - level.offset[axis];
  const hi = Math.max(wall.start[axis], wall.end[axis]) - level.offset[axis];
  return [-1, 1].map(side => pdf.segments.flatMap(t => {
    if (!/^#0{3,8}$/i.test(t.colour) || Math.round(t.width * 100) / 100 !== pdf.geometry.strokeWidth) return [];
    const s = pdf.metresPerPoint;
    const a = { x: t.ax * s, y: t.ay * s }, b = { x: t.bx * s, y: t.by * s };
    const fixed = (a[across] + b[across]) / 2;
    if (Math.abs(a[across] - b[across]) > 0.001 || Math.abs(fixed - (centre + side * wall.thickness! / 2)) > 0.004) return [];
    const left = Math.min(a[axis], b[axis]), right = Math.max(a[axis], b[axis]);
    if (Math.min(hi, right) - Math.max(lo, left) <= 0.01) return [];
    // Coordinate keys survive PDF operator reordering. Original segments remain in the archive.
    const key = JSON.stringify([wall.levelId, pdf.page, t.ax, t.ay, t.bx, t.by, t.width, t.colour, t.paint]);
    return [{ key, fixed, lo: left, hi: right }];
  }).sort((a, b) => a.key.localeCompare(b.key)));
}
function sameWallLine(a: Wall, b: Wall): boolean {
  const axis = direction(a);
  if (!axis || axis !== direction(b) || a.levelId !== b.levelId || a.thickness === undefined || b.thickness === undefined) return false;
  const across = axis === "x" ? "y" : "x";
  return Math.abs(a.start[across] - b.start[across]) <= 0.02 && Math.abs(a.thickness - b.thickness) <= DISTANCE;
}
function wallCandidate(a: Wall, b: Wall): boolean {
  if (!sameWallLine(a, b) || distance(a.start, b.start) > DISTANCE || distance(a.end, b.end) > DISTANCE) return false;
  const axis = direction(a)!;
  return (Math.min(a.end[axis], b.end[axis]) - Math.max(a.start[axis], b.start[axis])) /
    Math.max(a.end[axis] - a.start[axis], b.end[axis] - b.start[axis]) >= 0.95;
}
function compatibleOpening(a: Opening, b: Opening): boolean {
  if (a.levelId !== b.levelId || a.width === undefined || b.width === undefined || distance(a.position, b.position) > DISTANCE || Math.abs(a.width - b.width) > DISTANCE) return false;
  if (a.joinery && b.joinery && a.joinery.reference !== b.joinery.reference) return false;
  if (a.type !== "opening" && b.type !== "opening" && a.type !== b.type) return false;
  return (["height", "elevationZ"] as const).every(key => a[key] === undefined || b[key] === undefined || Math.abs(a[key]! - b[key]!) <= 0.001);
}
function clusters<T extends { id: string }>(items: T[], compatible: (a: T, b: T) => boolean): T[][] {
  const groups: T[][] = [];
  for (const item of order(items)) {
    // Complete linkage: no chain can absorb a different neighbouring entity.
    const group = groups.find(g => g.every(other => compatible(item, other)));
    if (group) group.push(item); else groups.push([item]);
  }
  return groups;
}

/** Publish architectural geometry only AFTER the complete registered/site model exists. */
export function canonicalizeArchitecture(plan: ProjectPlan, levels: ArchitecturalSources["levels"]): ProjectPlan {
  if (plan.architecturalSources || plan.unit !== "m" || !levels.some(l => l.plan.pdfEvidence)) return plan;
  const sources: ArchitecturalSources = { version: 1, registered: { walls: plan.walls, doors: plan.doors, windows: plan.windows, openings: plan.openings }, levels };
  const raw = allOpenings(plan);
  const wallById = new Map(plan.walls.map(w => [w.id, w]));
  const faces = new Map(plan.walls.map(w => [w.id, wallTraceFaces(w, sources)]));
  const hosted = (w: Wall) => raw.filter(o => o.hostWallId === w.id).sort((a, b) => a.position[direction(w)!] - b.position[direction(w)!] || a.id.localeCompare(b.id));
  const evidence = (a: Wall, b: Wall, shared = false): string[][] | null => {
    if (!sameWallLine(a, b)) return null;
    const af = faces.get(a.id)!, bf = faces.get(b.id)!;
    const pairs = af.map((face, i) => {
      for (const t of face) for (const u of bf[i]) {
        const gap = Math.abs(t.fixed - u.fixed);
        if ((!shared && gap <= 0.002) || gap > TRACE_OFFSET) continue;
        if (Math.min(t.hi - t.lo, u.hi - u.lo) < 0.25) continue;
        if ((Math.min(t.hi, u.hi) - Math.max(t.lo, u.lo)) / Math.max(t.hi - t.lo, u.hi - u.lo) < 0.95) continue;
        return [t.key, u.key];
      }
      return null;
    });
    return pairs.every(p => p !== null) ? pairs as string[][] : null;
  };
  const candidate = (a: Wall, b: Wall) => {
    if (!wallCandidate(a, b) || a.height !== b.height || a.baseElevationZ !== b.baseElevationZ) return false;
    const ao = hosted(a), bo = hosted(b);
    return ao.length === bo.length && ao.every((o, i) => compatibleOpening(o, bo[i]));
  };
  const mapping = (ids: string[], openingIds: string[], entities: Array<Wall | Opening>, ambiguous: string[], proof: CanonicalMapping["mergeEvidence"]): CanonicalMapping => ({
    sourceWallIds: [...new Set(ids)].sort(), sourceOpeningIds: openingIds.sort(),
    provenance: entities.flatMap(e => e.provenance ? [e.provenance] : []), mergeEvidence: proof,
    canonicalizationStatus: ambiguous.length ? "ambiguous" : entities.length > 1 ? "corroborated" : "unique", ambiguousWith: ambiguous.sort(),
  });
  const wallGroups = clusters(plan.walls, (a, b) => candidate(a, b) && evidence(a, b) !== null);
  const wallMap = new Map(wallGroups.flatMap(g => g.map(w => [w.id, g[0].id] as const)));
  const walls: CanonicalWall[] = wallGroups.map(g => {
    const ambiguous = plan.walls.filter(w => !g.includes(w) && g.some(other => candidate(w, other))).map(w => w.id);
    return { ...g[0], confidence: Math.min(...g.map(w => w.confidence)),
      ...(g[0].connectedWallIds ? { connectedWallIds: [...new Set(g.flatMap(w => w.connectedWallIds ?? []).map(id => wallMap.get(id) ?? id))].filter(id => id !== g[0].id) } : {}),
      canonical: mapping(g.map(w => w.id), [], g, ambiguous, g.slice(1).map(w => ({ reason: "matching bands, openings and neighbouring masonry traces on both faces", sourceIds: [g[0].id, w.id], tracePairs: evidence(g[0], w)! }))) };
  });
  const openingCandidate = (a: Opening, b: Opening) => {
    const aw = wallById.get(a.hostWallId ?? ""), bw = wallById.get(b.hostWallId ?? "");
    return aw && bw && a.hostWallId !== b.hostWallId && compatibleOpening(a, b) && sameWallLine(aw, bw);
  };
  const inspectVoid = createVoidEvidence(sources);
  const voidCache = new Map<string, ReturnType<typeof inspectVoid>>();
  const voidProof = (a: Opening, b: Opening) => {
    const [first, second] = order([a, b]), key = JSON.stringify([first.id, second.id]);
    if (!voidCache.has(key)) {
      const aw = wallById.get(first.hostWallId ?? ""), bw = wallById.get(second.hostWallId ?? "");
      voidCache.set(key, aw && bw ? inspectVoid(first, second, aw, bw) : null);
    }
    return voidCache.get(key);
  };
  const traceProof = (a: Opening, b: Opening) => openingCandidate(a, b)
    ? evidence(wallById.get(a.hostWallId!)!, wallById.get(b.hostWallId!)!, true) : null;
  const openingGroups = clusters(raw, (a, b) => Boolean(traceProof(a, b) || voidProof(a, b)?.matched));
  const openings: CanonicalOpening[] = openingGroups.map(g => {
    // Keep actual measured geometry; the qualified copy supplies its existing schedule data.
    const representative = [...g].sort((a, b) => Number(Boolean(b.joinery)) - Number(Boolean(a.joinery)) || a.id.localeCompare(b.id))[0];
    const canonicalHost = wallMap.get(representative.hostWallId ?? "") ?? representative.hostWallId;
    const bindings = [...new Set(g.map(o => wallMap.get(o.hostWallId ?? "") ?? o.hostWallId).filter((id): id is string => Boolean(id)))].sort().flatMap(id => {
      const wall = walls.find(w => w.id === id);
      if (!wall || !direction(wall)) return [];
      const original = g.find(o => o.hostWallId === id) ?? representative;
      const axis = direction(wall)!;
      return [{ hostWallId: id, position: original.position, width: original.width,
        wallLength: Math.abs(wall.end[axis] - wall.start[axis]),
        positionOnWall: original.hostWallId === id ? original.positionOnWall : (original.position[axis] - wall.start[axis]) / (wall.end[axis] - wall.start[axis]) }];
    });
    const unresolved = raw.filter(o => !g.includes(o) && g.some(other => {
      const proof = voidProof(o, other);
      return proof && !proof.matched && proof.jambs.some(j => j.connected);
    }));
    const uncertainVoid = !g.some(o => o.joinery) && unresolved.some(o => o.joinery);
    const ambiguous = uncertainVoid ? unresolved.map(o => o.id) : [];
    const primary = bindings.find(b => b.hostWallId === canonicalHost);
    return { ...representative, id: g[0].id, hostWallId: canonicalHost, ...(primary ? { position: primary.position, width: primary.width, positionOnWall: primary.positionOnWall } : {}),
      hostBindings: bindings, confidence: Math.min(uncertainVoid ? 0.5 : 1, ...g.map(o => o.confidence)),
      canonical: { ...mapping(g.flatMap(o => o.hostWallId ? [o.hostWallId] : []), g.map(o => o.id), g, ambiguous,
        g.flatMap((a, i) => g.slice(i + 1).map((b): CanonicalMapping["mergeEvidence"][number] => {
          const traces = traceProof(a, b), proof = voidProof(a, b);
          return { reason: traces ? "same physical opening signature and masonry evidence on both faces" : "both constructive jambs connected in original PDF traces; no separating masonry barrier",
            sourceIds: [a.id, b.id], ...(traces ? { tracePairs: traces } : { jambs: proof!.jambs }) };
        })).concat(uncertainVoid ? [{ reason: "overlaps a qualified opening but both constructive jambs are not corroborated; retained as evidence, excluded from wall cuts", sourceIds: [...g.map(o => o.id), ...ambiguous] }] : [])),
        physicalStatus: uncertainVoid ? "ambiguous" : representative.joinery ? "confirmed" : "strong-unlabelled",
        ...(representative.joinery ? { printedReference: representative.joinery.reference } : {}) } };
  });
  // An unused printed mark may corroborate an EXISTING void without a schedule match.
  // It never creates geometry, resolves an ambiguous void, or supplies invented dimensions.
  for (const level of levels) for (const mark of level.plan.pdfEvidence?.marks ?? []) {
    if (openings.some(o => o.levelId === level.levelId && o.canonical.printedReference === mark.reference)) continue;
    const position = { x: mark.position.x + level.offset.x, y: mark.position.y + level.offset.y };
    const nearest = openings.filter(o => o.levelId === level.levelId).map(o => ({ o, distance: distance(o.position, position) }))
      .sort((a, b) => a.distance - b.distance || a.o.id.localeCompare(b.o.id));
    const first = nearest[0];
    if (!first || first.distance > 3 || (nearest[1] && first.distance * 2 >= nearest[1].distance)
      || first.o.canonical.physicalStatus !== "strong-unlabelled") continue;
    first.o.canonical.physicalStatus = "confirmed";
    first.o.canonical.printedReference = mark.reference;
    first.o.canonical.mergeEvidence.push({ reason: `unambiguous printed plan mark ${mark.reference} beside the measured void; no schedule dimensions inferred`, sourceIds: first.o.canonical.sourceOpeningIds });
  }
  return bindDimensionedOpeningHosts({ ...plan, architecturalSources: sources, walls,
    doors: openings.filter((o): o is CanonicalOpening & { type: "door" } => o.type === "door"),
    windows: openings.filter((o): o is CanonicalOpening & { type: "window" } => o.type === "window"),
    openings: openings.filter(o => o.type === "opening") });
}
