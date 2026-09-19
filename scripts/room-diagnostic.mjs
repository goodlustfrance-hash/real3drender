// VUE DE DIAGNOSTIC DES PIÈCES, niveau par niveau — outil interne, jamais servi aux clients.
//
// Pose sur la planche source de chaque niveau ce que la reconstruction en a tiré : le contour de
// chaque pièce, son nom et sa surface, d'où vient ce nom (écrit sur le plan, déduit du dessin, ou
// « Pièce N »), les portes et fenêtres, les espaces à confirmer et les vides sans plancher. C'est ce
// qui permet de juger qu'une pièce est « la bonne », et pas seulement qu'il y en a vingt-neuf.
//
//   node scripts/room-diagnostic.mjs <dossier-data> <id-projet> <dossier-sortie>
//
// Lecture seule : n'écrit que les images demandées. Aucune IA, aucun appel réseau.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const [dataDir, projectId, outDir] = process.argv.slice(2);
if (!dataDir || !projectId || !outDir) { console.error("usage: room-diagnostic.mjs <dossier-data> <id-projet> <dossier-sortie>"); process.exit(1); }
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const { createCanvas } = await import("@napi-rs/canvas");
const project = JSON.parse(await readFile(join(dataDir, "projects", `${projectId}.json`), "utf8"));
const plan = project.plan;
const COLOURS = { documented: "#2e7d32", drawn: "#1565c0", inferred: "#757575", needs_confirmation: "#ef6c00", void: "#c62828" };
const isVoid = (room) => room.reconstructionStatus === "documented" && /^(vide|tr[ée]mie|double[- ]hauteur)\b/i.test(room.name.trim());
const drawn = (room) => /^nom déduit/.test(room.reconstructionNote ?? "");
await mkdir(outDir, { recursive: true });
for (const source of plan.architecturalSources?.levels ?? []) {
  const level = plan.levels.find((l) => l.id === source.levelId);
  const mpp = source.plan.pdfEvidence?.metresPerPoint;
  const sheet = project.documents.find((d) => d.type === "floor_plan" && d.level === level?.index);
  if (!level || !mpp || !sheet) continue;
  const pageNumber = Number(/(\d+)/.exec(sheet.viewId ?? "")?.[1] ?? source.plan.pdfEvidence?.page ?? 1);
  const bytes = await readFile(join(dataDir, "project-documents", project.userId, project.id, sheet.sourceDocumentId ?? sheet.id));
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const page = await pdf.getPage(pageNumber);
  const scale = 2;
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const off = source.offset ?? { x: 0, y: 0 };
  const px = (p) => [((p.x - off.x) / mpp) * scale, ((p.y - off.y) / mpp) * scale];
  const lines = [];
  for (const room of plan.rooms.filter((r) => r.levelId === level.id && r.polygon?.length >= 3)) {
    const kind = isVoid(room) ? "void" : drawn(room) ? "drawn" : room.reconstructionStatus ?? "inferred";
    const colour = COLOURS[kind] ?? COLOURS.inferred;
    const pts = room.polygon.map(px);
    ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
    ctx.fillStyle = colour + (kind === "void" ? "22" : "30"); ctx.fill();
    ctx.lineWidth = 3; ctx.setLineDash(kind === "needs_confirmation" ? [10, 6] : []); ctx.strokeStyle = colour; ctx.stroke(); ctx.setLineDash([]);
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    ctx.font = "bold 20px sans-serif"; ctx.fillStyle = "#000"; ctx.fillText(room.name, cx - 50, cy);
    ctx.font = "16px sans-serif"; ctx.fillText(`${room.estimatedArea?.toFixed(1)} m² · ${kind === "drawn" ? "dessin" : kind === "documented" ? "écrit" : kind === "void" ? "vide" : kind === "needs_confirmation" ? "à confirmer" : "déduit"}`, cx - 50, cy + 20);
    lines.push(`${room.name.padEnd(18)} ${String(room.estimatedArea?.toFixed(2)).padStart(6)} m²  ${kind}`);
  }
  for (const opening of [...plan.doors, ...plan.windows, ...plan.openings].filter((o) => !o.levelId || o.levelId === level.id)) {
    const [x, y] = px(opening.position);
    ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fillStyle = opening.type === "door" ? "#8d6e63" : "#0288d1"; ctx.fill();
  }
  const file = join(outDir, `${project.id.slice(0, 8)}-${level.id}.png`);
  await writeFile(file, canvas.toBuffer("image/png"));
  console.log(`\n${level.name} → ${file}\n  ${lines.join("\n  ")}`);
}
