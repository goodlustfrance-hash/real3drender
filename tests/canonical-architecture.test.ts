import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectPlan, Wall, Opening } from "../src/types/index.ts";
import { canonicalizeArchitecture } from "../src/lib/architecture/canonical-architecture.ts";
import { buildVectorGeometry, type VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";
import { buildSceneModel, planOpenings } from "../src/lib/3d/scene-model.ts";
import { buildSceneRegistry } from "../src/lib/3d/scene-registry.ts";
import { segmentWallWithOpenings } from "../src/lib/3d/geometry.ts";
import { wallSegmentationKey } from "../src/lib/3d/geometry-cache.ts";
import { resolveSelection } from "../src/lib/3d/selection.ts";
import { createVoidEvidence } from "../src/lib/architecture/opening-void-evidence.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { reconnectWalls } from "../src/lib/building/wall-topology.ts";
import { completeOpenings } from "../src/lib/building/opening-completion.ts";

const template = JSON.parse(readFileSync(new URL("./fixtures/mimoun-niveaux.json", import.meta.url), "utf8")).rdc as ProjectPlan;
const wall = (id: string, y: number, end = 4): Wall => ({ id, start: { x: 0, y }, end: { x: end, y }, thickness: 0.2, thicknessStatus: "known", height: 3, baseElevationZ: 0, levelId: "level-0", confidence: 1 });
const opening = (id: string, w: Wall): Opening => ({ id, hostWallId: w.id, levelId: w.levelId, type: "opening", position: { x: 2, y: w.start.y }, positionOnWall: 2 / w.end.x, width: 1, height: 2, confidence: 1 });
function source(walls: Wall[], openings = walls.map(w => opening(`o-${w.id}`, w))) {
  const segments: VectorSegment[] = walls.flatMap(w => [-1, 1].map(side => ({ ax: w.start.x, ay: w.start.y + side * w.thickness! / 2, bx: w.end.x, by: w.start.y + side * w.thickness! / 2, width: 1, colour: "#000000", paint: 20 })));
  const plan: ProjectPlan = { ...template, walls, openings, doors: [], windows: [], stairs: [], rooms: [], detectedElements: [], facadeSpans: [], levels: [{ ...template.levels[0], id: "level-0" }] };
  plan.pdfEvidence = { page: 3, metresPerPoint: 1, segments, geometry: { walls: [], openings: [], facadeSpans: [], refusedOpenings: [], extent: { width: 4, height: 1 }, totalWallLength: 0, strokeWidth: 1, layerLabel: "plume noire 1", dropped: { nonOrthogonal: 0, unpaired: 0, thinStrokes: 0 } } };
  return plan;
}
const canonical = (plan: ProjectPlan) => canonicalizeArchitecture(plan, [{ plan, levelId: "level-0", offset: { x: 0, y: 0 } }]);

test("canonical model preserves every source and publishes one measured wall and opening", () => {
  const p = source([wall("a", 0), wall("b", 0.017)]);
  const before = structuredClone(p), c = canonical(p);
  assert.deepEqual(p, before);
  assert.deepEqual(c.architecturalSources!.registered.walls, before.walls);
  assert.deepEqual(c.architecturalSources!.levels[0].plan, before);
  assert.equal(c.walls.length, 1); assert.equal(c.openings.length, 1);
  assert.deepEqual(c.walls[0].canonical!.sourceWallIds, ["a", "b"]);
  assert.deepEqual(c.openings[0].canonical!.sourceOpeningIds, ["o-a", "o-b"]);
  assert.equal(c.walls[0].canonical!.mergeEvidence[0].tracePairs!.length, 2);
  assert.equal(buildSceneModel(c)[0].walls.length, 1);
  assert.equal(resolveSelection(c, { entityId: c.walls[0].id, entityType: "wall" })!.entityId, c.walls[0].id);
  const reversed = structuredClone(p);
  reversed.walls.reverse(); reversed.openings.reverse(); reversed.pdfEvidence!.segments.reverse();
  assert.deepEqual(canonical(reversed).walls, c.walls);
  assert.deepEqual(canonical(reversed).openings, c.openings);
  assert.deepEqual(canonical(JSON.parse(JSON.stringify(p))), c);
  assert.deepEqual(canonical(c), c);
});

test("real parallel walls, different openings and absent PDF evidence never merge", () => {
  for (const thickness of [0.10, 0.17, 0.25, 0.35]) {
    const a = { ...wall("a", 0), thickness }, b = { ...wall("b", thickness), thickness };
    const c = canonical(source([a, b]));
    assert.equal(c.walls.length, 2); assert.equal(c.openings.length, 2);
    assert.deepEqual(c.walls.map(w => w.thickness), [thickness, thickness]);
  }
  const p = source([wall("a", 0), wall("b", 0.017)]);
  p.pdfEvidence!.segments = [];
  const c = canonical(p);
  assert.equal(c.walls.length, 2); assert.equal(c.openings.length, 2);
  assert.ok(c.walls.every(w => w.canonical!.canonicalizationStatus === "ambiguous"));
  const different = source([wall("a", 0), wall("b", 0.017)]);
  different.openings[1].position.x += 0.1;
  assert.equal(canonical(different).openings.length, 2);
});

test("canonical walls keep their measured extents and source coverage through building topology", async () => {
  const p = source([wall("a", 0), wall("b", 0.017), {
    ...wall("junction", 0), start: { x: 3.9, y: 0.1 }, end: { x: 3.9, y: 3 },
  }], []);
  p.pdfEvidence!.segments = [];
  const c = canonical(p), before = structuredClone(c);
  const result = reconnectWalls(c.walls, planOpenings(c), c.unit);
  assert.deepEqual(result.walls, c.walls, "topology must not override the canonical evidence decision");
  assert.deepEqual(result.openings, planOpenings(c));
  assert.equal(result.report.snapped, 0);
  assert.equal(result.report.duplicatesRemoved, 0);
  assert.equal(result.report.shortRemoved, 0);
  assert.deepEqual(result.walls.flatMap(w => w.canonical!.sourceWallIds).sort(), p.walls.map(w => w.id).sort());
  assert.deepEqual(c, before);
  const directory = mkdtempSync(join(tmpdir(), "r3d-canonical-save-"));
  try {
    const store = createFileProjectStore(directory);
    const project = await store.create({ userId: "proof", name: "Measured walls", sourceType: "plan-analysis" });
    await store.savePlanIfOwned(project.id, "proof", c);
    const saved = (await store.getForUser(project.id, "proof"))!.plan!;
    const measures = (p: ProjectPlan) => p.walls.map(w => ({ id: w.id, start: w.start, end: w.end, thickness: w.thickness, height: w.height, canonical: w.canonical }));
    assert.deepEqual(measures(saved), measures(c));
    assert.deepEqual(saved.architecturalSources, c.architecturalSources);
    assert.equal(buildSceneModel(saved).flatMap(level => level.walls).length, c.walls.length);
    const resaved = await store.savePlanIfOwned(project.id, "proof", saved);
    assert.deepEqual(resaved.plan, saved);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("canonical opening dimensions stay measured, unknown or refused without inferred cuts", () => {
  const host = wall("host", 0, 10);
  const make = (id: string, x: number, height?: number): Opening => ({
    ...opening(id, host), position: { x, y: 0 }, positionOnWall: x / 10, height,
  });
  const c = canonical(source([host], [make("known", 1, 2), make("unknown", 3), make("too-high", 5, 7), make("overlap", 1.01, 2), make("ambiguous", 7, 2)]));
  c.openings.find(o => o.id === "ambiguous")!.canonical!.physicalStatus = "ambiguous";
  const before = structuredClone(c), { plan, report } = completeOpenings(c, new Set([host.id]));
  const dimensions = (p: ProjectPlan) => planOpenings(p).map(o => ({
    id: o.id, type: o.type, width: o.width, height: o.height, elevationZ: o.elevationZ,
    position: o.position, positionOnWall: o.positionOnWall, hostWallId: o.hostWallId,
    hostBindings: o.hostBindings, canonical: o.canonical,
  }));
  assert.deepEqual(dimensions(plan), dimensions(c));
  assert.equal(report.heightsInferred, 0);
  assert.equal(report.typesInferred, 0);
  assert.equal(report.duplicatesRemoved, 0);
  assert.equal(report.cut, 1);
  assert.equal(report.retained, 1);
  assert.deepEqual(report.unresolved.map(o => o.id).sort(), ["ambiguous", "overlap", "too-high", "unknown"]);
  assert.deepEqual(completeOpenings(plan, new Set([host.id])), { plan, report }, "saving a refusal must remain idempotent");
  assert.deepEqual(c, before);
});

test("one physical opening cuts each retained host, renders one pane, and invalidates every host cache", () => {
  const p = source([wall("a", 0, 4), wall("b", 0, 5)]);
  // A common masonry trace proves the same physical void; the unequal wall extents stay separate.
  p.pdfEvidence!.segments.push(...p.pdfEvidence!.segments.slice(0, 2).map(t => ({ ...t, bx: 5 })));
  const c = canonical(p);
  assert.equal(c.walls.length, 2); assert.equal(c.openings.length, 1);
  const o = c.openings[0];
  assert.equal(o.hostBindings!.length, 2);
  const edited = { ...o, width: 0.8, positionOnWall: o.positionOnWall! + 0.025 };
  for (const w of c.walls) {
    const cut = segmentWallWithOpenings(w, [o]);
    assert.equal(cut.validOpenings.length, 1); assert.equal(cut.rejectedOpenings.length, 0);
    assert.equal(segmentWallWithOpenings(w, [edited]).validOpenings[0].width, 0.8);
    assert.notEqual(wallSegmentationKey(w, [o], "m"), wallSegmentationKey(w, [edited], "m"));
  }
  const registry = buildSceneRegistry(c);
  assert.equal(registry.nodes.filter(n => n.kind === "opening-pane").length, 1);
  assert.equal(buildSceneModel(c)[0].walls.filter(w => w.openings.length === 1).length, 2);
  const quarantined: Opening = { ...o, canonical: { ...o.canonical!, physicalStatus: "ambiguous" } };
  for (const w of c.walls) {
    assert.equal(segmentWallWithOpenings(w, [quarantined]).validOpenings.length, 0);
    assert.equal(segmentWallWithOpenings(w, [quarantined]).segments.length, 1);
    assert.notEqual(wallSegmentationKey(w, [o], "m"), wallSegmentationKey(w, [quarantined], "m"));
  }
  const q = { ...c, openings: [quarantined] };
  assert.equal(planOpenings(q).length, 1, "ambiguous evidence remains inspectable");
  assert.equal(buildSceneRegistry(q).nodes.filter(n => n.kind === "opening-pane").length, 0);
});

test("shared jamb topology joins partial bands, but not a second void or a separating wall", () => {
  const a = wall("a", 0), b = { ...wall("b", 0.15), start: { x: 1.6, y: 0.15 } };
  const oa = opening("oa", a), ob = { ...opening("ob", b), position: { x: 2.05, y: 0.15 }, width: 0.9, positionOnWall: 0.45 / 2.4 };
  const p = source([a, b], [oa, ob]);
  const stroke = (ax: number, ay: number, bx: number, by: number): VectorSegment => ({ ax, ay, bx, by, width: 1, colour: "#000000", paint: 20 });
  p.pdfEvidence!.segments = [stroke(1.5, -0.1, 1.5, 0.25), stroke(2.5, -0.1, 2.5, 0.25)];
  const inspect = (plan: ProjectPlan) => createVoidEvidence({ version: 1, registered: plan, levels: [{ plan, levelId: "level-0", offset: { x: 0, y: 0 } }] });
  const proof = inspect(p)(oa, ob, a, b)!;
  assert.ok(proof.matched); assert.ok(proof.jambs[0].clippedBandEnds[1]);
  assert.equal(canonical(p).openings.length, 1);
  assert.equal(canonical(p).walls.length, 2, "the source wall extents are not extended");
  assert.ok(inspect(p)(oa, ob, a, { ...b, start: b.end, end: b.start })!.matched, "orientation modulo pi");
  const separated = structuredClone(p);
  separated.pdfEvidence!.segments.push(stroke(0, 0.075, 4, 0.075));
  assert.equal(inspect(separated)(oa, ob, a, b)!.matched, false);
  assert.equal(canonical(separated).openings.length, 2);
  const shifted = { ...ob, position: { x: 2.2, y: 0.15 } };
  assert.equal(inspect(p)(oa, shifted, a, b)!.matched, false, "one unmatched jamb prevents a merge");
  assert.equal(inspect(p)(oa, { ...ob, levelId: "level-1" }, a, b), null);
});

test("real Villa Mimoun traces keep P-2/P-8, the diagnostic partition, registration and persisted sources", async () => {
  const f = JSON.parse(readFileSync(new URL("./fixtures/mimoun-p2-p8.json", import.meta.url), "utf8"));
  const make = (segments: VectorSegment[]) => {
    const g = buildVectorGeometry(segments, f.metresPerPoint, "level-0", { marks: f.marks })!;
    const p = source(g.walls.map(w => ({ ...wall(w.id, 0), ...w })), g.openings.map(o => ({ ...o, type: "opening", levelId: "level-0", confidence: 1 })));
    p.pdfEvidence = { page: 3, metresPerPoint: f.metresPerPoint, segments, geometry: g };
    return canonical(p);
  };
  const p = make(f.segments), reverse = make([...f.segments].reverse());
  assert.deepEqual(p.walls, reverse.walls); assert.deepEqual(p.openings, reverse.openings);
  for (const ref of ["P-2", "P-8"]) {
    const m = f.marks.find((m: { reference: string }) => m.reference === ref);
    const matches = p.openings.filter(o => Math.hypot(o.position.x - m.position.x, o.position.y - m.position.y) < 0.7);
    assert.equal(matches.length, 1, ref);
    assert.equal(matches[0].canonical!.sourceOpeningIds.length, 2, ref);
  }
  // Full dossier stays outside Git. This opt-in proof uses the local registered snapshot
  // and the prior reviewed diagnostic, without accessing credentials or writing production.
  if (!process.env.R3D_CANONICAL_EVIDENCE) return;
  const fixture = JSON.parse(readFileSync(process.env.R3D_CANONICAL_EVIDENCE, "utf8"));
  const input = fixture.input, before = structuredClone(input);
  const c = canonicalizeArchitecture(input.plan, input.inputs), os = planOpenings(c);
  assert.deepEqual(input, before);
  for (const key of ["facadeSpans", "stairs", "site", "levels", "coordinateSystem"] as const) assert.deepEqual(c[key], input.plan[key]);
  assert.deepEqual(c.walls, fixture.baseline.walls, "canonical wall geometry and provenance unchanged");
  assert.deepEqual(input.alignment[1].offset, { x: 6.889, y: 2.449 });
  assert.equal(input.alignment[1].stairControl, 0.019);
  assert.equal(c.facadeSpans!.length, 3); assert.equal(c.stairs.length, 1);
  const ids = os.flatMap(o => o.canonical!.sourceOpeningIds);
  assert.deepEqual(ids.toSorted(), planOpenings(input.plan).map(o => o.id).sort());
  assert.equal(new Set(ids).size, ids.length);
  const records = fixture.diagnostic.openings as Array<{ diagnostic_id: string; category: string; sourceOpeningIds: string[]; duplicate_of: string | null }>;
  const byDiagnostic = new Map(records.map(r => [r.diagnostic_id, r]));
  const entity = (sourceId: string) => os.find(o => o.canonical!.sourceOpeningIds.includes(sourceId))!;
  for (const r of records) {
    const target = r.duplicate_of ? byDiagnostic.get(r.duplicate_of)! : r;
    for (const id of r.sourceOpeningIds) assert.equal(entity(id), entity(target.sourceOpeningIds[0]), r.diagnostic_id);
  }
  const distinct = records.filter(r => r.category !== "C");
  assert.equal(new Set(distinct.map(r => entity(r.sourceOpeningIds[0]).id)).size, distinct.length, "no distinct opening absorbed");
  assert.equal(os.length, distinct.length);
  for (const r of distinct) assert.equal(entity(r.sourceOpeningIds[0]).canonical!.physicalStatus,
    r.category === "A" ? "confirmed" : r.category === "B" ? "strong-unlabelled" : "ambiguous", r.diagnostic_id);
  const anomaly = entity(records.find(r => r.category === "D")!.sourceOpeningIds[0]);
  assert.equal(anomaly.canonical!.physicalStatus, "ambiguous");
  // Even if a future edit supplies a height, evidence quarantine must prevent a cut.
  const suppliedHeight = { ...anomaly, height: 2, elevationZ: 0 };
  for (const w of c.walls) assert.equal(segmentWallWithOpenings(w, [suppliedHeight]).validOpenings.length, 0);
  const reversed = structuredClone(input);
  for (const key of ["walls", "doors", "windows", "openings"]) reversed.plan[key].reverse();
  for (const l of reversed.inputs) l.plan.pdfEvidence.segments.reverse();
  const other = canonicalizeArchitecture(reversed.plan, reversed.inputs);
  assert.deepEqual(other.walls, c.walls); assert.deepEqual(planOpenings(other), os);
  for (const page of fixture.pages) {
    const normal = buildVectorGeometry(page.segments, page.scale, page.levelId, { marks: page.marks, dimensions: page.dimensions });
    const reversedPdf = buildVectorGeometry([...page.segments].reverse(), page.scale, page.levelId, { marks: page.marks, dimensions: page.dimensions });
    assert.deepEqual(reversedPdf, normal, `raw PDF order, ${page.levelId}`);
    assert.deepEqual(normal, input.inputs.find((l: { levelId: string }) => l.levelId === page.levelId).plan.pdfEvidence.geometry);
  }
  const directory = mkdtempSync(join(tmpdir(), "r3d-canonical-proof-"));
  try {
    const store = createFileProjectStore(directory);
    const entry = await store.create({ userId: "local-proof", name: "Local canonical proof", sourceType: "plan-analysis" });
    await store.savePlanIfOwned(entry.id, "local-proof", c);
    const reloaded = (await store.getForUser(entry.id, "local-proof"))!.plan!;
    assert.deepEqual(reloaded, JSON.parse(JSON.stringify(c)));
    assert.equal(buildSceneModel(reloaded).flatMap(v => v.walls).length, c.walls.length);
    const registry = buildSceneRegistry(reloaded);
    assert.equal(new Set(registry.nodes.map(n => n.id)).size, registry.nodes.length);
    assert.equal(registry.nodes.some(n => n.entityId === anomaly.id && n.kind === "opening-pane"), false);
    for (const reference of ["P-2", "P-8"]) {
      const found = os.filter(o => o.levelId === "level-0" && o.joinery?.reference === reference);
      assert.equal(found.length, 1);
      const old = planOpenings(fixture.baseline).find(o => o.levelId === "level-0" && o.joinery?.reference === reference)!;
      for (const key of ["position", "width", "height", "elevationZ"] as const) assert.deepEqual(found[0][key], old[key]);
      assert.equal(registry.nodes.filter(n => n.entityId === found[0].id && n.kind === "opening-pane").length, 1);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
  if (process.env.R3D_CANONICAL_REPORT) writeFileSync(process.env.R3D_CANONICAL_REPORT, JSON.stringify({
    before: records.length, after: os.length, merged: records.filter(r => r.category === "C").length,
    status: os.reduce<Record<string, number>>((counts, o) => { const s = o.canonical!.physicalStatus!; counts[s] = (counts[s] ?? 0) + 1; return counts; }, {}),
    alignment: input.alignment, checks: { rawUnchanged: true, distinctEntitiesPreserved: true, wallsUnchanged: true, siteUnchanged: true, reversePdf: true, reload: true },
    openings: os.map(o => ({ id: o.id, level: o.levelId, centre: o.position, width: o.width, confidence: o.confidence, ...o.canonical })),
  }, null, 2));
});
