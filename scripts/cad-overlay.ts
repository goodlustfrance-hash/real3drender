// SOURCE → MODÈLE, pour un fichier CAD réel — outil interne, jamais servi aux clients.
//
// Pose sur la planche ce que l'import en a compris, pour juger à l'œil qu'un bâtiment est « le
// bon », et pas seulement qu'il a 364 murs :
//   regions.png / regions.json : chaque région de la planche, son emprise, ses entités, ses titres,
//                                son rôle proposé (plan, façade, coupe, détail…) et la décision ;
//   <niveau>-source.png        : le dessin retenu pour ce niveau, tel qu'il est dans le fichier ;
//   <niveau>-modele.png        : la projection 2D de la reconstruction (murs, pièces, baies, escaliers) ;
//   <niveau>-superposition.png : les deux, l'un sur l'autre, dans le même repère.
//
//   DWG_LOCAL_CONVERTER=… node --experimental-strip-types scripts/cad-overlay.ts <plan.dwg|dxf> <dossier-sortie>
//
// Lecture seule : aucun projet touché, aucune IA, aucun appel réseau.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { dwgLocalAdapter } from "../src/lib/cad/adapters/dwg-local.ts";
import { readDxfDocument } from "../src/lib/cad/adapters/dxf-native.ts";
import { buildingFromCadDocument, CadReconstructionRejected, decideRegions } from "../src/lib/cad/cad-building.ts";
import { CAD_UNIT_TO_METERS, type CADBounds, type CanonicalCADDocument } from "../src/lib/cad/canonical-cad.ts";
import { layerFilterOf } from "../src/lib/cad/cad-layers.ts";
import { reconstructBuilding } from "../src/lib/building/reconstruct.ts";
import type { Coordinate } from "../src/types/index.ts";

const [file, output] = process.argv.slice(2);
if (!file || !output) { console.error("usage: cad-overlay.ts <plan.dwg|dxf> <dossier-sortie>"); process.exit(1); }
mkdirSync(output, { recursive: true });
const bytes = readFileSync(file);
const document: CanonicalCADDocument = file.toLowerCase().endsWith(".dxf")
  ? readDxfDocument(bytes.toString("utf8"), basename(file))
  : await dwgLocalAdapter.read({ bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, filename: basename(file) });
const metre = document.units === "unknown" ? 1 : CAD_UNIT_TO_METERS[document.units];

// --- Régions ------------------------------------------------------------------------------------
const decision = decideRegions(document);
const ROLE_COLOURS: Record<string, string> = { floor_plan: "#c62828", roof_plan: "#6a1b9a", site_plan: "#2e7d32", elevation: "#1565c0", section: "#00838f", foundation: "#795548", detail: "#ef6c00", unknown: "#757575" };
const regions = decision.views.map((view) => {
  const proposal = decision.proposals.find((entry) => entry.viewId === view.id);
  return {
    region: view.id, name: view.name, role: view.role, level: view.level, confidence: view.confidence,
    decision: proposal?.decision, reason: proposal?.reason ?? view.reason, duplicateOf: view.duplicateOf ?? null,
    boundingBox: { minX: view.bounds.minX, minY: view.bounds.minY, maxX: view.bounds.maxX, maxY: view.bounds.maxY },
    sizeM: { width: Math.round((view.bounds.maxX - view.bounds.minX) * metre * 10) / 10, height: Math.round((view.bounds.maxY - view.bounds.minY) * metre * 10) / 10 },
    entities: view.counts, nearbyTexts: view.titles,
  };
});
writeFileSync(join(output, "regions.json"), JSON.stringify({ file: basename(file), units: document.units, confident: decision.confident, ambiguities: decision.ambiguities, regions }, null, 2));

const filter = layerFilterOf(document);
function drawSheet(target: string) {
  const boxes = decision.views.map((view) => view.bounds);
  const pad = Math.max(...boxes.map((b) => Math.max(b.maxX - b.minX, b.maxY - b.minY))) * 0.08;
  const box: CADBounds = { minX: Math.min(...boxes.map((b) => b.minX)) - pad, minY: Math.min(...boxes.map((b) => b.minY)) - pad, maxX: Math.max(...boxes.map((b) => b.maxX)) + pad, maxY: Math.max(...boxes.map((b) => b.maxY)) + pad };
  const width = 2400, scale = width / (box.maxX - box.minX), height = Math.ceil((box.maxY - box.minY) * scale);
  const canvas = createCanvas(width, height), g = canvas.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, width, height);
  const P = (p: { x: number; y: number }): [number, number] => [(p.x - box.minX) * scale, height - (p.y - box.minY) * scale];
  const within = (p: { x: number; y: number }) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
  g.lineWidth = 0.6;
  for (const line of document.lines) { if (!within(line.start)) continue; g.strokeStyle = filter.keeps(line.layer) ? "#333" : "#bbb"; g.beginPath(); g.moveTo(...P(line.start)); g.lineTo(...P(line.end)); g.stroke(); }
  for (const polyline of document.polylines) { if (!within(polyline.points[0])) continue; g.strokeStyle = filter.keeps(polyline.layer) ? "#333" : "#bbb"; g.beginPath(); polyline.points.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p)))); g.stroke(); }
  for (const view of decision.views) {
    const proposal = decision.proposals.find((entry) => entry.viewId === view.id);
    const [x1, y1] = P({ x: view.bounds.minX, y: view.bounds.maxY }), [x2, y2] = P({ x: view.bounds.maxX, y: view.bounds.minY });
    g.strokeStyle = ROLE_COLOURS[view.role] ?? "#000"; g.lineWidth = proposal?.decision === "level" ? 4 : 1.5;
    g.setLineDash(proposal?.decision === "level" ? [] : [8, 6]); g.strokeRect(x1, y1, x2 - x1, y2 - y1); g.setLineDash([]);
    g.fillStyle = g.strokeStyle; g.font = "bold 18px sans-serif";
    g.fillText(`${view.id} · ${view.role}${view.level !== null ? ` · niveau ${view.level}` : ""} · ${proposal?.decision}`, x1 + 6, y1 + 22);
    g.font = "15px sans-serif"; g.fillText(`« ${view.name.slice(0, 40)} » — ${(view.confidence * 100).toFixed(0)} %`, x1 + 6, y1 + 42);
  }
  writeFileSync(target, canvas.toBuffer("image/png"));
}
drawSheet(join(output, "regions.png"));
console.log(`${decision.views.length} région(s) — ${decision.confident ? "décision sûre" : "à confirmer"}`);
for (const region of regions) console.log(`  ${region.region.padEnd(14)} ${String(region.decision).padEnd(18)} ${region.role.padEnd(10)} niveau ${String(region.level).padEnd(5)} ${region.sizeM.width} × ${region.sizeM.height} m  « ${region.name.slice(0, 36)} »`);
if (!decision.confident) {
  for (const ambiguity of decision.ambiguities) console.log(`  ? ${ambiguity}`);
  process.exit(0);
}

// --- Niveaux : source, modèle, superposition ----------------------------------------------------
let built: ReturnType<typeof buildingFromCadDocument>;
try {
  built = buildingFromCadDocument(document, { filename: basename(file), mimeType: "application/acad" });
} catch (error) {
  if (!(error instanceof CadReconstructionRejected)) throw error;
  console.log("RECONSTRUCTION REFUSÉE PAR LE JUGE :");
  for (const reason of error.reasons) console.log(`  - ${reason}`);
  process.exit(2);
}
const plan = reconstructBuilding(built.plan);
writeFileSync(join(output, "plan.json"), JSON.stringify(plan));
const lo = (values: number[]) => values.reduce((m, v) => (v < m ? v : m), Infinity);
const hi = (values: number[]) => values.reduce((m, v) => (v > m ? v : m), -Infinity);
const flip = plan.coordinateSystem?.positiveY === "up";

function drawLevel(levelId: string, layers: { source: boolean; model: boolean }, target: string) {
  const drawing = plan.sourceDrawings?.find((entry) => entry.levelId === levelId);
  const walls = plan.walls.filter((wall) => wall.levelId === levelId);
  const points: Coordinate[] = [...(drawing?.paths.flat() ?? []), ...walls.flatMap((wall) => [wall.start, wall.end]), ...(plan.cadRoofs ?? []).filter((roof) => roof.status === "kept" && roof.levelId === levelId).flatMap((roof) => roof.outline), ...(plan.site && plan.levels.find((level) => level.id === levelId)?.elevationZ === 0 ? [...plan.site.pools.flatMap((pool) => pool.polygon), ...plan.site.surfaces.flatMap((surface) => surface.polygon)] : [])];
  if (points.length === 0) return;
  const box = { minX: lo(points.map((p) => p.x)) - 1, minY: lo(points.map((p) => p.y)) - 1, maxX: hi(points.map((p) => p.x)) + 1, maxY: hi(points.map((p) => p.y)) + 1 };
  const width = 2200, scale = width / (box.maxX - box.minX), height = Math.ceil((box.maxY - box.minY) * scale);
  const canvas = createCanvas(width, height), g = canvas.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, width, height);
  const P = (p: Coordinate): [number, number] => [(p.x - box.minX) * scale, flip ? height - (p.y - box.minY) * scale : (p.y - box.minY) * scale];
  const polygon = (poly: Coordinate[]) => { g.beginPath(); poly.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p)))); g.closePath(); };
  if (layers.source && drawing) {
    g.strokeStyle = layers.model ? "#9e9e9e" : "#222"; g.lineWidth = 0.7;
    for (const path of drawing.paths) { g.beginPath(); path.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p)))); g.stroke(); }
  }
  if (layers.model) {
    for (const room of plan.rooms.filter((entry) => entry.levelId === levelId && entry.polygon && entry.polygon.length > 2)) {
      g.fillStyle = "rgba(255,167,38,0.22)"; polygon(room.polygon!); g.fill();
      const c = room.polygon!.reduce((sum, p) => ({ x: sum.x + p.x / room.polygon!.length, y: sum.y + p.y / room.polygon!.length }), { x: 0, y: 0 });
      g.fillStyle = "#8a4b00"; g.font = "13px sans-serif"; g.fillText(room.name.slice(0, 22), ...P(c));
    }
    for (const stair of plan.stairs.filter((entry) => entry.levelId === levelId && entry.footprint)) { g.strokeStyle = "#2e7d32"; g.lineWidth = 2.5; polygon(stair.footprint!); g.stroke(); }
    g.strokeStyle = "rgba(211,47,47,0.8)"; g.lineCap = "butt";
    for (const wall of walls) { g.lineWidth = Math.max(2, (wall.thickness ?? wall.estimatedThickness ?? 0.15) * scale); g.beginPath(); g.moveTo(...P(wall.start)); g.lineTo(...P(wall.end)); g.stroke(); }
    for (const opening of [...plan.doors, ...plan.windows, ...plan.openings].filter((entry) => entry.levelId === levelId)) {
      const [x, y] = P(opening.position); g.fillStyle = opening.type === "window" ? "#00acc1" : "#1e40ff"; g.fillRect(x - 3.5, y - 3.5, 7, 7);
    }
    // LES TOITS lus sur le plan du niveau supérieur, posés sur CE niveau (retenus : pleins ; écartés : pointillés).
    const ROOF_FILL: Record<string, string> = { pitched: "rgba(183,28,28,0.28)", flat: "rgba(96,125,139,0.35)", terrace: "rgba(121,85,72,0.30)" };
    for (const roof of plan.cadRoofs ?? []) {
      const shown = roof.status === "kept" ? roof.levelId === levelId : roof.drawnOnLevelId === levelId;
      if (!shown) continue;
      g.setLineDash(roof.status === "kept" ? [] : [6, 5]);
      g.strokeStyle = roof.status === "kept" ? "#4e342e" : "#9e9e9e"; g.lineWidth = 2;
      polygon(roof.outline); if (roof.status === "kept") { g.fillStyle = ROOF_FILL[roof.kind]; g.fill(); } g.stroke();
      for (const pane of roof.panes ?? []) { g.strokeStyle = "#b71c1c"; g.lineWidth = 1.2; polygon(pane); g.stroke(); }
      const c = roof.outline.reduce((sum, p) => ({ x: sum.x + p.x / roof.outline.length, y: sum.y + p.y / roof.outline.length }), { x: 0, y: 0 });
      g.fillStyle = "#3e2723"; g.font = "bold 13px sans-serif"; g.fillText(`${roof.status === "kept" ? "" : "écarté · "}${roof.kind} ${Math.round(roof.areaM2)} m²${roof.label ? ` « ${roof.label} »` : ""}`, ...P(c));
      g.setLineDash([]);
    }
    // LE SITE : bassins, plages, terrasses, jardins, sur le niveau qui le porte (le rez-de-chaussée).
    if (plan.site && plan.levels.find((level) => level.id === levelId)?.elevationZ === 0) {
      const SITE_FILL: Record<string, string> = { pool_deck: "rgba(207,196,176,0.5)", terrace: "rgba(215,204,180,0.6)", lawn: "rgba(124,154,99,0.55)", path: "rgba(200,200,200,0.5)", other: "rgba(220,220,220,0.5)" };
      if (plan.site.parcel) { g.strokeStyle = "#33691e"; g.lineWidth = 2; g.setLineDash([10, 6]); polygon(plan.site.parcel.polygon); g.stroke(); g.setLineDash([]); }
      for (const surface of plan.site.surfaces) { g.fillStyle = SITE_FILL[surface.kind] ?? SITE_FILL.other; polygon(surface.polygon); g.fill(); g.strokeStyle = "#5d4037"; g.lineWidth = 1; g.stroke(); const c = surface.polygon.reduce((sum, p) => ({ x: sum.x + p.x / surface.polygon.length, y: sum.y + p.y / surface.polygon.length }), { x: 0, y: 0 }); g.fillStyle = "#1b5e20"; g.font = "12px sans-serif"; g.fillText(surface.label ?? surface.kind, ...P(c)); }
      for (const pool of plan.site.pools) { g.fillStyle = "rgba(47,127,146,0.6)"; polygon(pool.polygon); g.fill(); g.strokeStyle = "#01579b"; g.lineWidth = 2; g.stroke(); const c = pool.polygon.reduce((sum, p) => ({ x: sum.x + p.x / pool.polygon.length, y: sum.y + p.y / pool.polygon.length }), { x: 0, y: 0 }); g.fillStyle = "#01579b"; g.font = "bold 13px sans-serif"; g.fillText(`${pool.label ?? "bassin"} ${pool.length} × ${pool.width} m`, ...P(c)); }
    }
  }
  writeFileSync(target, canvas.toBuffer("image/png"));
}

const metrics = plan.levels.map((level) => {
  const slug = level.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-");
  drawLevel(level.id, { source: true, model: false }, join(output, `${slug}-source.png`));
  drawLevel(level.id, { source: false, model: true }, join(output, `${slug}-modele.png`));
  drawLevel(level.id, { source: true, model: true }, join(output, `${slug}-superposition.png`));
  const of = <T extends { levelId?: string }>(list: T[]) => list.filter((entry) => entry.levelId === level.id).length;
  return { level: level.name, elevationZ: level.elevationZ, walls: of(plan.walls), rooms: of(plan.rooms), doors: of(plan.doors), windows: of(plan.windows), openings: of(plan.openings), stairs: of(plan.stairs), slabs: plan.building?.slabs.filter((slab) => slab.levelId === level.id).length ?? 0 };
});
writeFileSync(join(output, "metrics.json"), JSON.stringify({ metrics, roofs: (plan.cadRoofs ?? []).map((roof) => ({ id: roof.id, status: roof.status, kind: roof.kind, areaM2: roof.areaM2, levelId: roof.levelId ?? null, elevationZ: roof.elevationZ, label: roof.label, reason: roof.reason })), site: plan.site ? { parcel: plan.site.parcel?.areaM2 ?? null, pools: plan.site.pools.map((pool) => ({ label: pool.label, length: pool.length, width: pool.width, depth: pool.depth })), surfaces: plan.site.surfaces.map((surface) => ({ kind: surface.kind, label: surface.label })), refused: plan.site.refused } : null, reliability: plan.reliability, sourceFidelity: plan.sourceFidelity ?? null, warnings: built.warnings }, null, 2));
console.log("toits :", (plan.cadRoofs ?? []).filter((roof) => roof.status === "kept").length, "retenus /", plan.cadRoofs?.length ?? 0, "; site :", plan.site ? `${plan.site.pools.length} bassin(s), ${plan.site.surfaces.length} surface(s)` : "absent");
console.log(`fidélité au dessin : ${plan.sourceFidelity?.status ?? "non mesurée"} — ${plan.sourceFidelity?.summary ?? plan.sourceFidelity?.reasons.join(" ; ") ?? ""}`);
for (const entry of metrics) console.log(`  ${entry.level.padEnd(18)} z=${entry.elevationZ} murs ${entry.walls} pièces ${entry.rooms} portes ${entry.doors} fenêtres ${entry.windows} ouvertures ${entry.openings} escaliers ${entry.stairs} dalles ${entry.slabs}`);
console.log(`fiabilité : ${plan.reliability?.trustworthy === false ? "NON" : "oui"} ${(plan.reliability?.findings ?? []).map((finding) => `[${finding.code}] ${finding.message}`).join(" · ")}`);
