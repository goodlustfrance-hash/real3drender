import assert from "node:assert/strict";
import test from "node:test";
import { stripJoineryRuns } from "../src/lib/plan-import/raster-vectorize.ts";
import type { VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";

const line = (ax: number, ay: number, bx: number, by: number): VectorSegment => ({ ax, ay, bx, by, width: 2, colour: "#000000", paint: 20 });
const frame = () => [line(0, 0, 1000, 0), line(0, 50, 1000, 50), line(300, 20, 600, 20), line(300, 28, 600, 28)];
const jambs = () => [line(300, 0, 300, 50), line(600, 0, 600, 50)];

test("parallel lines without returns are unresolved, never certified as joinery or restored as walls", () => {
  const input = frame(), before = structuredClone(input);
  const result = stripJoineryRuns(input, 0.01);
  assert.equal(result.runs.length, 0);
  assert.equal(result.decisions.length, 1);
  assert.equal(result.decisions[0].status, "requires_user_resolution");
  assert.deepEqual(result.decisions[0].jambs, [false, false]);
  assert.deepEqual(result.decisions[0].sourceSegmentIndices, [2, 3]);
  assert.deepEqual(result.masonry, input, "an unproven pair keeps its ink");
  assert.deepEqual(input, before, "source ink remains immutable");
});

test("a fine pair cannot serve as its own enclosing wall proof", () => {
  const input = [line(0, 0, 300, 0), line(0, 8, 300, 8), line(0, 30, 300, 30), line(0, 0, 0, 30), line(300, 0, 300, 30)];
  const result = stripJoineryRuns(input, 0.01);
  assert.equal(result.runs.length, 0);
  assert.equal(result.decisions[0].independentHost, false);
  assert.deepEqual(result.decisions[0].jambs, [true, true]);
  assert.equal(result.decisions[0].status, "requires_user_resolution");
});

test("two independent host faces and both traced jambs certify a joinery interval", () => {
  const input = [...frame(), ...jambs()];
  const result = stripJoineryRuns(input, 0.01);
  assert.equal(result.runs.length, 1);
  assert.equal(result.decisions[0].status, "joinery");
  assert.deepEqual(result.masonry, [input[0], input[1], input[4], input[5]]);
  assert.equal(stripJoineryRuns(input.slice(0, -1), 0.01).decisions[0].status, "requires_user_resolution");
});

test("removal is clipped to the classified interval, preserving masonry beyond either jamb", () => {
  const input = frame();
  input[2] = line(0, 20, 1000, 20);
  const result = stripJoineryRuns([...input, ...jambs()], 0.01);
  assert.equal(result.runs.length, 1);
  assert.deepEqual(result.masonry.filter(s => s.ay === 20 && s.by === 20), [line(0, 20, 300, 20), line(600, 20, 1000, 20)]);
});

test("rotation, translation, input order and reversed endpoints preserve classification", () => {
  const input = [...frame(), ...jambs()];
  const transform = (s: VectorSegment) => line(s.by + 100, s.bx + 200, s.ay + 100, s.ax + 200);
  const result = stripJoineryRuns(input.map(transform).reverse(), 0.01);
  assert.equal(result.runs.length, 1);
  assert.equal(result.runs[0].axis, "v");
  assert.equal(result.decisions[0].status, "joinery");
  assert.equal(result.decisions[0].gapM, 0.08);
  assert.equal(result.decisions[0].lengthM, 3);
});

test("a long section axis is not a short jamb; evidence survives serialization", () => {
  const result = stripJoineryRuns([...frame(), line(300, -100, 300, 200), line(600, -100, 600, 200)], 0.01);
  assert.equal(result.runs.length, 0);
  assert.deepEqual(result.decisions[0].jambs, [false, false]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.decisions)), result.decisions);
});


test("an unproven pair removes no ink: the trace stays masonry and the doubt stays recorded", () => {
  const input = frame();
  input[2] = line(0, 20, 1000, 20);
  const result = stripJoineryRuns(input, 0.01);
  assert.equal(result.decisions[0].status, "requires_user_resolution");
  assert.equal(result.decisions[0].exclusionScope, "none");
  assert.deepEqual(result.masonry, input, "no proof of joinery is no proof against masonry either");
});
