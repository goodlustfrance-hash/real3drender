import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Opening, ProjectPlan, Wall } from "../src/types/index.ts";
import { countCutOpenings } from "../src/lib/3d/opening-cut-count.ts";
import { segmentWallWithOpenings } from "../src/lib/3d/geometry.ts";
import { canonicalizeArchitecture } from "../src/lib/architecture/canonical-architecture.ts";
import { buildSceneModel, planOpenings } from "../src/lib/3d/scene-model.ts";

const template = JSON.parse(readFileSync(new URL("./fixtures/mimoun-niveaux.json", import.meta.url), "utf8")).rdc as ProjectPlan;
const wall: Wall = { id: "host", levelId: "level-0", start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, height: 4.2, thickness: 0.2, thicknessStatus: "known", baseElevationZ: 0, confidence: 1 };
const opening = (id: string, positionOnWall: number, height?: number): Opening => ({ id, hostWallId: wall.id, levelId: wall.levelId, type: "opening", position: { x: positionOnWall * 10, y: 0 }, positionOnWall, width: 1, height, confidence: 1 });
const plan = (openings: Opening[], walls = [wall]): ProjectPlan => ({ ...template, walls, openings, doors: [], windows: [], facadeSpans: [], levels: [{ ...template.levels[0], id: "level-0" }] });

test("3D counter accepts a qualified generic void and excludes missing heights and oversized joinery", () => {
  const p = plan([opening("generic", 0.2, 2), opening("unknown", 0.5)]);
  p.windows = [{ ...opening("composed-bay", 0.8, 7), type: "window" }];
  const before = structuredClone(p);
  assert.equal(countCutOpenings(p), 1);
  assert.deepEqual(p, before, "counting never supplies missing heights or changes geometry");
  assert.equal(segmentWallWithOpenings(wall, p.windows).rejectedOpenings[0].reason, "hauteur ou elevationZ hors limites du mur");
});

test("a physical opening shared by two bands is counted once; ambiguous evidence never counts", () => {
  const twin = { ...wall, id: "twin", start: { x: 0, y: 0.01 }, end: { x: 10, y: 0.01 } };
  const o = opening("physical", 0.3, 2);
  o.hostBindings = [{ hostWallId: twin.id, wallLength: 10, position: { x: 3, y: 0.01 }, positionOnWall: 0.3, width: 1 }];
  const ambiguous = { ...opening("uncertain", 0.7, 2), canonical: { sourceWallIds: [wall.id], sourceOpeningIds: ["raw"], provenance: [], mergeEvidence: [], canonicalizationStatus: "ambiguous" as const, ambiguousWith: [], physicalStatus: "ambiguous" as const } };
  const p = plan([o, ambiguous], [wall, twin]);
  assert.equal(countCutOpenings(p), 1);
  assert.equal(countCutOpenings({ ...p, walls: [...p.walls].reverse(), openings: [...p.openings].reverse() }), 1);
  assert.equal(countCutOpenings(JSON.parse(JSON.stringify(p))), 1);
});

test("invalid host and overlapping holes are not advertised as 3D openings", () => {
  const a = opening("a", 0.3, 2), overlap = opening("overlap", 0.32, 2), orphan = { ...opening("orphan", 0.7, 2), hostWallId: "missing" };
  assert.equal(countCutOpenings(plan([a, overlap, orphan])), 1);
  assert.equal(countCutOpenings(plan([{ ...a, width: 20 }])), 0);
});

test("Villa Mimoun: eight documented exceptions remain intact and only accepted openings count", { skip: !process.env.R3D_HEIGHT_PROJECT }, () => {
  // Real dossier and its 38 extracted schedules remain outside Git.
  const project = JSON.parse(readFileSync(process.env.R3D_HEIGHT_PROJECT!, "utf8"));
  const p = project.plan as ProjectPlan, before = structuredClone(p), all = planOpenings(p);
  assert.equal(project.architecture.enrichment.joinery.length, 38);
  assert.equal(all.length, 39); assert.equal(p.walls.length, 186); assert.equal(p.facadeSpans!.length, 3);
  const sources = p.architecturalSources!;
  assert.equal(sources.registered.walls.length, 204);
  assert.deepEqual(sources.levels.map(l => l.plan.walls.length), [160, 44]);
  const sourceIds = p.walls.flatMap(w => w.canonical!.sourceWallIds);
  assert.equal(sourceIds.length, 204);
  assert.deepEqual(sourceIds.toSorted(), sources.registered.walls.map(w => w.id).sort());
  const rebuilt = canonicalizeArchitecture({ ...p, ...sources.registered, architecturalSources: undefined }, sources.levels);
  assert.deepEqual(rebuilt.walls, p.walls);
  assert.equal(buildSceneModel(p).flatMap(l => l.walls).length, 186);
  assert.equal(all.filter(o => o.canonical?.physicalStatus !== "ambiguous").length, 38);
  assert.equal(countCutOpenings(p), 30);
  const generic = p.openings.filter(o => o.canonical?.physicalStatus !== "ambiguous");
  assert.equal(generic.length, 7);
  for (const o of generic) {
    const host = p.walls.find(w => w.id === o.hostWallId)!;
    assert.ok(host); assert.equal(host.levelId, o.levelId); assert.equal(o.height, undefined);
    assert.equal(segmentWallWithOpenings(host, [o]).validOpenings.length, 0);
  }
  const upper = generic.find(o => o.canonical?.printedReference === "B-3")!;
  assert.equal(upper.levelId, "level-1"); assert.equal(upper.width, 7.754);
  assert.equal(upper.hostWallId, "level-1:level-1-wh19");
  assert.ok(p.facadeSpans!.some(s => s.reference === "B-3" && s.levelId === "level-0"));
  const b4 = p.windows.find(o => o.joinery?.reference === "B-4")!;
  const host = p.walls.find(w => w.id === b4.hostWallId)!;
  assert.equal(b4.width, 8.249); assert.equal(b4.height, 7); assert.equal(host.height, 4.2);
  const fiche = project.architecture.enrichment.joinery.find((i: { reference: string; level: string }) => i.reference === "B-4" && i.level === "0");
  assert.equal(fiche.stacked, true); assert.deepEqual(fiche.parts.map((v: { height: number }) => v.height).sort(), [3, 4]);
  assert.equal(segmentWallWithOpenings(host, [b4]).validOpenings.length, 0);
  for (const reference of ["P-2", "P-8"]) {
    const os = all.filter(o => o.levelId === "level-0" && o.joinery?.reference === reference);
    assert.equal(os.length, 1);
    assert.equal(segmentWallWithOpenings(p.walls.find(w => w.id === os[0].hostWallId)!, os).validOpenings.length, 1);
  }
  assert.equal(countCutOpenings(JSON.parse(JSON.stringify(p))), 30);
  assert.deepEqual(p, before, "walls, registration, stairs, spans, site and all evidence stay identical");
});

test('CAD cut roundoff preserves adjacent openings and rejects a real overlap', () => {
  const cad = (o: Opening): Opening => ({ ...o, provenance: { source: 'imported', provider: 'cad-walls' } });
  const end = cad({ ...opening('end', .9500000000000001, 2), width: 1 });
  assert.equal(segmentWallWithOpenings(wall, [end]).validOpenings.length, 1);
  const a = cad(opening('a', .25, 2)), b = cad(opening('b', .35 - 1e-12, 2));
  assert.equal(segmentWallWithOpenings(wall, [a, b]).validOpenings.length, 2);
  assert.equal(segmentWallWithOpenings(wall, [a, { ...b, positionOnWall: .349 }]).validOpenings.length, 1);
  assert.equal(segmentWallWithOpenings(wall, [{ ...end, positionOnWall: .951 }]).validOpenings.length, 0);
});
