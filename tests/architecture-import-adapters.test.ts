import assert from "node:assert/strict";
import test from "node:test";
import { svgImportAdapter } from "../src/lib/plan-import/svg-import-adapter.ts";
import { dxfImportAdapter } from "../src/lib/plan-import/dxf-import-adapter.ts";
import { ArchitectureImportError } from "../src/lib/plan-import/architecture-import-adapter.ts";

function bytesOf(text: string): ArrayBuffer { return new TextEncoder().encode(text).buffer as ArrayBuffer; }

// --- SVG ---------------------------------------------------------------------------------------

const VALID_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="500mm" height="300mm" viewBox="0 0 500 300">
  <rect x="0" y="0" width="500" height="300" />
  <line x1="0" y1="150" x2="500" y2="150" />
  <polygon points="100,100 200,100 200,200" />
</svg>`;

test("svgImportAdapter.supports reconnaît le mimeType ET l'extension", () => {
  assert.equal(svgImportAdapter.supports({ mimeType: "image/svg+xml", filename: "plan.svg" }), true);
  assert.equal(svgImportAdapter.supports({ mimeType: "", filename: "plan.svg" }), true);
  assert.equal(svgImportAdapter.supports({ mimeType: "application/pdf", filename: "plan.pdf" }), false);
});

test("svgImportAdapter.convert extrait line/rect/polygon en murs avec l'échelle mm->m réelle", async () => {
  const result = await svgImportAdapter.convert({ bytes: bytesOf(VALID_SVG), filename: "plan.svg" });
  // rect (4 côtés) + line (1) + polygon (3 côtés fermé) = 8 segments -> 8 murs
  assert.equal(result.plan.walls.length, 8);
  assert.equal(result.warnings.length, 0);
  // 500mm de large sur 500 unités de viewBox -> échelle 0.001 : le mur du bas du rect (0,0)->(500,0) doit mesurer 0.5 m
  const bottomWall = result.plan.walls.find((wall) => wall.start.y === 0 && wall.end.y === 0);
  assert.ok(bottomWall);
  const length = Math.hypot(bottomWall.end.x - bottomWall.start.x, bottomWall.end.y - bottomWall.start.y);
  assert.ok(Math.abs(length - 0.5) < 1e-9);
  assert.ok(result.plan.walls.every((wall) => wall.thicknessStatus === "unknown" && wall.provenance?.source === "imported"));
});

test("svgImportAdapter.convert avertit quand aucune unité physique n'est déclarée", async () => {
  const svg = `<svg viewBox="0 0 100 100"><line x1="0" y1="0" x2="100" y2="0" /></svg>`;
  const result = await svgImportAdapter.convert({ bytes: bytesOf(svg), filename: "plan.svg" });
  assert.ok(result.warnings.some((message) => message.includes("Aucune unité physique")));
});

test("svgImportAdapter.convert rejette un SVG sans aucune géométrie exploitable", async () => {
  const svg = `<svg viewBox="0 0 10 10"><text>Salon</text></svg>`;
  await assert.rejects(svgImportAdapter.convert({ bytes: bytesOf(svg), filename: "plan.svg" }), (error: unknown) => error instanceof ArchitectureImportError && error.code === "EMPTY_GEOMETRY");
});

test("svgImportAdapter.convert rejette un fichier qui n'est pas du SVG", async () => {
  await assert.rejects(svgImportAdapter.convert({ bytes: bytesOf("ceci n'est pas du SVG"), filename: "plan.svg" }), (error: unknown) => error instanceof ArchitectureImportError && error.code === "PARSE_FAILED");
});

// --- DXF ---------------------------------------------------------------------------------------

const VALID_DXF = `0
SECTION
2
HEADER
9
$INSUNITS
70
6
0
ENDSEC
0
SECTION
2
ENTITIES
0
LINE
8
Murs
10
0
20
0
11
5
21
0
0
LINE
8
Murs
10
5
20
0
11
5
21
4
0
ENDSEC
0
EOF
`;

test("dxfImportAdapter.supports reconnaît le mimeType ET l'extension", () => {
  assert.equal(dxfImportAdapter.supports({ mimeType: "application/dxf", filename: "plan.dxf" }), true);
  assert.equal(dxfImportAdapter.supports({ mimeType: "", filename: "PLAN.DXF" }), true);
  assert.equal(dxfImportAdapter.supports({ mimeType: "image/png", filename: "plan.png" }), false);
});

test("dxfImportAdapter.convert extrait des LINE réelles avec l'unité $INSUNITS (6 = mètres)", async () => {
  const result = await dxfImportAdapter.convert({ bytes: bytesOf(VALID_DXF), filename: "plan.dxf" });
  assert.equal(result.plan.walls.length, 2);
  const first = result.plan.walls[0];
  assert.equal(first.start.x, 0);
  assert.equal(first.end.x, 5);
  assert.ok(result.warnings.some((message) => message.includes("Murs")));
});

test("dxfImportAdapter.convert rejette un DXF sans aucune entité exploitable", async () => {
  const empty = `0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n`;
  await assert.rejects(dxfImportAdapter.convert({ bytes: bytesOf(empty), filename: "plan.dxf" }), (error: unknown) => error instanceof ArchitectureImportError && error.code === "EMPTY_GEOMETRY");
});

test("dxfImportAdapter.convert rejette un fichier DXF corrompu proprement, sans exception non gérée", async () => {
  await assert.rejects(dxfImportAdapter.convert({ bytes: bytesOf("n'importe quoi\x00\x01\x02"), filename: "plan.dxf" }), (error: unknown) => error instanceof ArchitectureImportError);
});
