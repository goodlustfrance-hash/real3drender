/** Local CAD evidence, without project-store writes or AI calls.
 * DWG_LOCAL_CONVERTER=... node --experimental-strip-types scripts/cad-source-audit.ts input.dwg output-directory
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { dwgLocalAdapter } from '../src/lib/cad/adapters/dwg-local.ts';
import { readDxfDocument } from '../src/lib/cad/adapters/dxf-native.ts';
import { buildingFromCadDocument, levelDocumentOf } from '../src/lib/cad/cad-building.ts';
import { canonicalToProjectPlan } from '../src/lib/cad/canonical-to-plan.ts';
import { cadPerimeter } from '../src/lib/cad/cad-perimeter.ts';
import { reconstructBuilding } from '../src/lib/building/reconstruct.ts';
import { buildingSnapshots } from '../src/lib/building/snapshot-svg.ts';
import { geometryFindings } from '../src/lib/projects/plan-plausibility.ts';
import { viewPreviewSvg } from '../src/lib/cad/cad-view-preview.ts';
import type { ProjectPlan } from '../src/types/index.ts';
const [file, output] = process.argv.slice(2);
if (!file || !output) throw new Error('Usage: cad-source-audit.ts input.dwg|input.dxf output-directory');
mkdirSync(output, { recursive: true });
const bytes = readFileSync(file);
const document = file.toLowerCase().endsWith('.dxf') ? readDxfDocument(bytes.toString('utf8'), basename(file)) : await dwgLocalAdapter.read({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), filename: basename(file) });
const source = { filename: basename(file), mimeType: 'application/acad' };
const built = buildingFromCadDocument(document, source);
const plan = reconstructBuilding(built.plan);
const write = (name: string, value: unknown) => writeFileSync(join(output, name), JSON.stringify(value, null, 2));
write('regions.json', built.decision);
write('canonical-source.json', document);
write('plan.json', plan);
const page = (body: string) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:white">${body}</body>`;
function snapshots(p: ProjectPlan, prefix: string) {
  for (const [name, markup] of Object.entries(buildingSnapshots(p, prefix))) writeFileSync(join(output, `${prefix}-${name}.html`), page(markup));
}
snapshots(plan, 'building');
const metrics = [];
for (const entry of built.decision?.chosen ?? []) {
  const d = levelDocumentOf(document, entry.view);
  const converted = canonicalToProjectPlan(d, source);
  const levelIndex = built.decision!.chosen.indexOf(entry);
  const actualLevel = plan.levels[levelIndex];
  const belongs = (e: {levelId?: string}) => !e.levelId || e.levelId === actualLevel.id;
  const p = reconstructBuilding({...plan, building: undefined, levels: [actualLevel], walls:plan.walls.filter(belongs), rooms:plan.rooms.filter(belongs), doors:plan.doors.filter(belongs), windows:plan.windows.filter(belongs), openings:plan.openings.filter(belongs), detectedElements:plan.detectedElements.filter(e=>e.id.startsWith(`${actualLevel.id}:`))});
  const prefix = `level-${entry.level}`;
  write(`${prefix}-source.json`, d);
  writeFileSync(join(output, `${prefix}-source.html`), page(viewPreviewSvg({ ...d, polylines: [...d.polylines, ...(d.fills ?? []).map(fill => ({ ...fill, closed: true }))] }, { width: 1200, height: 1000 }) ?? ''));
  snapshots(p, prefix);
  const openings = [...p.doors, ...p.windows, ...p.openings];
  metrics.push({ level: entry.level, sourceEntities: { lines: d.lines.length, polylines: d.polylines.length, arcs: d.arcs.length, inserts: d.blocks.length, texts: d.texts.length, dimensions: d.dimensions.length, fills: d.fills?.length ?? 0 }, sourceWallRepresentations: converted.plan.walls.length, wallRepresentations: p.walls.length, solidColumns: p.walls.filter(w => w.provenance?.provider === 'cad-solid').length, perimeter: cadPerimeter(p.walls), doors: p.doors.length, windows: p.windows.length, otherOpenings: p.openings.length, largeOpenings: openings.filter(o => (o.width ?? 0) >= 1.8).length, rooms: p.rooms.length, slabs: p.building?.slabs.length, warnings: geometryFindings(p, { habitable: typeof entry.level === 'number' }), conversionWarnings: converted.warnings, stages: p.building?.stages, unresolved: p.building?.unresolved });
}
write('metrics.json', metrics);
console.log(JSON.stringify({ regions: built.decision?.views.length, levels: plan.levels.length, sourceWallRepresentations: built.plan.walls.length, wallRepresentations: plan.walls.length, output }));
