// Adapter « dxf-native » : le DXF lu SANS aucun fournisseur externe.
//
// C'est le socle de l'indépendance demandée par le ticket — le DXF étant du texte structuré
// (contrairement au DWG, binaire et propriétaire), il se lit entièrement en local avec `dxf-parser`
// (MIT). Aucun réseau, aucune licence, aucun compte : ce chemin fonctionne toujours.
//
// Il produit un CanonicalCADDocument, pas un ProjectPlan : c'est le registre qui décide de la
// suite. Par rapport à l'ancien adapter DXF, il conserve en plus les CALQUES, les BLOCS, les
// TEXTES et les COTES — des informations réellement présentes dans le fichier, qui étaient
// jusqu'ici jetées.
import DxfParser from "dxf-parser";
import type { IEntity, IArcEntity, ILineEntity, ILwpolylineEntity } from "dxf-parser";
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import { createCanonicalDocument, type CADUnit, type CanonicalCADDocument } from "../canonical-cad.ts";

// Table $INSUNITS -> unité canonique (codes DXF standards d'un plan d'architecture). Un code absent
// ou non mappé reste "unknown" : l'échelle est alors SUPPOSÉE, et le dit (voir canonical-to-plan).
const INSUNITS: Record<number, CADUnit> = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

// TEXT et MTEXT ne nomment PAS leurs champs de la même façon (startPoint/textHeight contre
// position/height) : lire les deux est ce qui permet d'exploiter les titres de vues d'une planche,
// qui sont presque toujours des MTEXT. Sans cela leur position vaut (0,0) et un titre ne peut être
// rattaché à aucun dessin.
interface DxfTextEntity extends IEntity { text?: string; startPoint?: { x: number; y: number }; textHeight?: number; position?: { x: number; y: number }; height?: number }
interface DxfInsertEntity extends IEntity { name?: string; position?: { x: number; y: number }; rotation?: number; xScale?: number; yScale?: number }
interface DxfDimensionEntity extends IEntity { actualMeasurement?: number; text?: string; anchorPoint?: { x: number; y: number } }

export function readDxfDocument(text: string, filename: string): CanonicalCADDocument {
  let parsed;
  try { parsed = new DxfParser().parseSync(text); }
  catch { throw new CADImportError("PARSE_FAILED", "Fichier DXF invalide ou corrompu.", "dxf-native"); }
  if (!parsed || !Array.isArray(parsed.entities)) throw new CADImportError("PARSE_FAILED", "Fichier DXF invalide ou corrompu.", "dxf-native");

  const document = createCanonicalDocument({ sourceFormat: "dxf", producedBy: "dxf-native" });
  const insUnits = typeof parsed.header?.["$INSUNITS"] === "number" ? (parsed.header["$INSUNITS"] as number) : 0;
  document.units = INSUNITS[insUnits] ?? "unknown";
  document.metadata = { filename, entities: parsed.entities.length, insUnits };

  // Table des calques du fichier quand elle existe ; sinon les calques réellement rencontrés sur
  // les entités — jamais une liste inventée.
  const declared = parsed.tables?.layer?.layers;
  const seen = new Set<string>();
  const push = (id: string, layer: string | undefined) => { const name = layer ?? "0"; seen.add(name); return name; };

  parsed.entities.forEach((entity: IEntity, index: number) => {
    const layer = push(String(index), entity.layer);
    if (entity.type === "LINE") {
      const line = entity as ILineEntity;
      if (line.vertices.length >= 2) document.lines.push({ id: `line-${index}`, layer, start: line.vertices[0], end: line.vertices[1], ...(entity.inPaperSpace ? { space: "paper" as const } : {}) });
      return;
    }
    if (entity.type === "LWPOLYLINE" || entity.type === "POLYLINE") {
      const polyline = entity as ILwpolylineEntity;
      const points = (polyline.vertices ?? []).map((vertex) => ({ x: vertex.x, y: vertex.y }));
      if (points.length >= 2) document.polylines.push({ id: `polyline-${index}`, layer, points, closed: polyline.shape === true, ...(entity.inPaperSpace ? { space: "paper" as const } : {}) });
      return;
    }
    if (entity.type === "ARC") {
      const arc = entity as IArcEntity;
      document.arcs.push({ id: `arc-${index}`, layer, center: arc.center, radius: arc.radius, startAngle: arc.startAngle, endAngle: arc.endAngle, ...(entity.inPaperSpace ? { space: "paper" as const } : {}) });
      return;
    }
    if (entity.type === "TEXT" || entity.type === "MTEXT") {
      const text = entity as DxfTextEntity;
      if (typeof text.text === "string" && text.text.trim()) {
        document.texts.push({ id: `text-${index}`, layer, position: text.startPoint ?? text.position ?? { x: 0, y: 0 }, value: text.text.trim(), height: text.textHeight ?? text.height ?? 0, ...(entity.inPaperSpace ? { space: "paper" as const } : {}) });
      }
      return;
    }
    if (entity.type === "INSERT") {
      const insert = entity as DxfInsertEntity;
      document.blocks.push({ id: `block-${index}`, name: insert.name ?? "sans-nom", layer, position: insert.position ?? { x: 0, y: 0 }, rotation: insert.rotation ?? 0, scale: { x: insert.xScale ?? 1, y: insert.yScale ?? 1 }, ...(entity.inPaperSpace ? { space: "paper" as const } : {}) });
      return;
    }
    if (entity.type.startsWith("DIMENSION")) {
      const dimension = entity as DxfDimensionEntity;
      document.dimensions.push({ id: `dimension-${index}`, layer, measurement: dimension.actualMeasurement, text: dimension.text, start: dimension.anchorPoint });
    }
  });

  const names = declared ? Object.keys(declared) : [...seen];
  document.layers = names.map((name) => ({ name, visible: declared?.[name]?.visible !== false, color: undefined }));
  return document;
}

export const dxfNativeAdapter: CADImportAdapter = {
  id: "dxf-native",
  label: "DXF natif (local)",
  formats: ["dxf"],
  processing: "local",
  supports(input) {
    return input.mimeType === "application/dxf" || input.mimeType === "image/vnd.dxf" || extensionOf(input.filename) === "dxf";
  },
  async availability(): Promise<CADAdapterAvailability> {
    // Toujours disponible : le parseur est embarqué dans l'application, aucune configuration.
    return {
      id: "dxf-native", label: "DXF natif (local)", available: true, processing: "local",
      capabilities: ["Lignes, polylignes et arcs", "Calques", "Blocs insérés (nom, position)", "Textes", "Cotes", "Unités ($INSUNITS)"],
    };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    return readDxfDocument(new TextDecoder().decode(input.bytes), input.filename);
  },
};
