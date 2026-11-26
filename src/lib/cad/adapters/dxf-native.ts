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
//
// LES BLOCS SONT DÉVELOPPÉS. Dans un DWG d'agence, une porte, une fenêtre, un poteau, souvent un
// étage entier sont des INSERT : ne garder que le nom et le point d'insertion, c'était perdre la
// géométrie même qui prouve une ouverture. Chaque insertion est donc développée — blocs imbriqués
// compris — avec sa translation, sa rotation, son échelle (symétries incluses) et ses réseaux
// lignes × colonnes. Un trait posé sur le calque « 0 » d'un bloc prend le calque de l'insertion,
// comme dans AutoCAD. La définition d'un bloc n'est jamais dessinée seule : seule une insertion la
// matérialise, ce qui exclut toute géométrie dupliquée issue des définitions.
import DxfParser from "dxf-parser";
import type { IEntity, IArcEntity, ILineEntity, ILwpolylineEntity } from "dxf-parser";
import { CADImportError, extensionOf, type CADAdapterAvailability, type CADImportAdapter, type CADImportInput } from "../cad-adapter.ts";
import { contradictedCadUnit, createCanonicalDocument, type CADPoint, type CADUnit, type CanonicalCADDocument } from "../canonical-cad.ts";
import { repairDxfPairs } from "../dxf-repair.ts";
import { readDxfHatches, type DxfHatch } from "../dxf-hatch.ts";

// Table $INSUNITS -> unité canonique (codes DXF standards d'un plan d'architecture). Un code absent
// ou non mappé reste "unknown" : l'échelle est alors SUPPOSÉE, et le dit (voir canonical-to-plan).
const INSUNITS: Record<number, CADUnit> = { 1: "in", 2: "ft", 4: "mm", 5: "cm", 6: "m" };

// TEXT et MTEXT ne nomment PAS leurs champs de la même façon (startPoint/textHeight contre
// position/height) : lire les deux est ce qui permet d'exploiter les titres de vues d'une planche,
// qui sont presque toujours des MTEXT. Sans cela leur position vaut (0,0) et un titre ne peut être
// rattaché à aucun dessin.
interface DxfTextEntity extends IEntity { text?: string; startPoint?: { x: number; y: number }; textHeight?: number; position?: { x: number; y: number }; height?: number }
interface DxfInsertEntity extends IEntity { name?: string; position?: { x: number; y: number }; rotation?: number; xScale?: number; yScale?: number; columnCount?: number; rowCount?: number; columnSpacing?: number; rowSpacing?: number }
interface DxfDimensionEntity extends IEntity { actualMeasurement?: number; dimensionType?: number; angle?: number; linearOrAngularPoint1?: CADPoint; linearOrAngularPoint2?: CADPoint; text?: string; anchorPoint?: { x: number; y: number } }
interface DxfCircleEntity extends IEntity { center?: { x: number; y: number }; radius?: number }
interface DxfBlock { name?: string; position?: { x: number; y: number }; entities?: IEntity[] }

/** Transformation affine 2D : x' = a·x + c·y + e ; y' = b·x + d·y + f. */
interface Affine { a: number; b: number; c: number; d: number; e: number; f: number }
const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const apply = (m: Affine, p: { x: number; y: number }): CADPoint => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });
const compose = (outer: Affine, inner: Affine): Affine => ({
  a: outer.a * inner.a + outer.c * inner.b, b: outer.b * inner.a + outer.d * inner.b,
  c: outer.a * inner.c + outer.c * inner.d, d: outer.b * inner.c + outer.d * inner.d,
  e: outer.a * inner.e + outer.c * inner.f + outer.e, f: outer.b * inner.e + outer.d * inner.f + outer.f,
});
const isIdentity = (m: Affine) => m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0;

/** Matrice d'une insertion : point d'insertion + rotation · échelle · (p − point de base du bloc). */
function insertMatrix(insert: DxfInsertEntity, base: { x: number; y: number }, offset = { x: 0, y: 0 }): Affine {
  const sx = Number.isFinite(insert.xScale) && insert.xScale !== 0 ? (insert.xScale as number) : 1;
  const sy = Number.isFinite(insert.yScale) && insert.yScale !== 0 ? (insert.yScale as number) : 1;
  const angle = ((insert.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const a = cos * sx, b = sin * sx, c = -sin * sy, d = cos * sy;
  const px = (insert.position?.x ?? 0) + cos * offset.x - sin * offset.y;
  const py = (insert.position?.y ?? 0) + sin * offset.x + cos * offset.y;
  return { a, b, c, d, e: px - (a * base.x + c * base.y), f: py - (b * base.x + d * base.y) };
}

const ARC_STEPS = 12;
/** Points d'un arc (angles en radians), approximé par segments. */
function arcPoints(center: { x: number; y: number }, radius: number, start: number, end: number, steps = ARC_STEPS): CADPoint[] {
  const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = start + (sweep * index) / steps;
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  });
}

/** Sommets d'une polyligne, bulges développés en arcs. */
function polylinePoints(vertices: Array<{ x: number; y: number; bulge?: number }>, closed: boolean): CADPoint[] {
  const points: CADPoint[] = [];
  const count = vertices.length;
  for (let index = 0; index < count; index += 1) {
    const p = vertices[index];
    points.push({ x: p.x, y: p.y });
    const next = vertices[(index + 1) % count];
    if ((index === count - 1 && !closed) || !p.bulge || Math.abs(p.bulge) < 1e-9) continue;
    const chord = Math.hypot(next.x - p.x, next.y - p.y);
    if (chord === 0) continue;
    const theta = 4 * Math.atan(p.bulge);
    const radius = chord / (2 * Math.sin(Math.abs(theta) / 2));
    const mid = { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
    const sagittaDirection = { x: -(next.y - p.y) / chord, y: (next.x - p.x) / chord };
    const distance = Math.sqrt(Math.max(0, radius * radius - (chord / 2) ** 2)) * Math.sign(p.bulge) * (Math.abs(theta) > Math.PI ? -1 : 1);
    const centre = { x: mid.x - sagittaDirection.x * distance, y: mid.y - sagittaDirection.y * distance };
    const start = Math.atan2(p.y - centre.y, p.x - centre.x);
    const steps = Math.max(2, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * ARC_STEPS * 2));
    for (let step = 1; step < steps; step += 1) {
      const angle = start + (theta * step) / steps;
      points.push({ x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) });
    }
  }
  return points;
}

/** Au-delà, le développement s'arrête et le dit : un fichier ne fait pas tomber le serveur. */
const MAX_EXPANDED_ENTITIES = 400_000;
const MAX_BLOCK_DEPTH = 8;

export function readDxfDocument(text: string, filename: string): CanonicalCADDocument {
  let parsed;
  // Un texte du dessin contenant un retour à la ligne décale toutes les paires qui le suivent :
  // elles sont réalignées avant lecture (voir dxf-repair.ts). Un fichier sain n'est pas touché.
  const repair = repairDxfPairs(text);
  try { parsed = new DxfParser().parseSync(repair.text); }
  catch { throw new CADImportError("PARSE_FAILED", "Fichier DXF invalide ou corrompu.", "dxf-native"); }
  if (!parsed || !Array.isArray(parsed.entities)) throw new CADImportError("PARSE_FAILED", "Fichier DXF invalide ou corrompu.", "dxf-native");

  const document = createCanonicalDocument({ sourceFormat: "dxf", producedBy: "dxf-native" });
  // dxf-parser can skip entity types before visit() is called (notably HATCH).
  // Keep a raw ledger, including block definitions, instead of reporting absence.
  const rawCounts: Record<string, number> = {};
  const rows = text.split(/\r?\n/);
  let section = "";
  let nonzeroZ = 0;
  // ÉPAISSEURS DE TRAIT DES CALQUES : dxf-parser ne lit pas le code 370 de la table LAYER, et un
  // trait « ByLayer » n'a pas d'autre épaisseur que celle de son calque.
  const layerWeights = new Map<string, number>();
  let layerRecord: { name?: string; weight?: number } | null = null;
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const code = Number(rows[i].trim());
    if (layerRecord && code === 2) layerRecord.name = rows[i + 1].trim();
    else if (layerRecord && code === 370) layerRecord.weight = Number(rows[i + 1]);
    if ((section === "ENTITIES" || section === "BLOCKS") && code >= 30 && code <= 38 && Math.abs(Number(rows[i + 1])) > 1e-9) nonzeroZ++;
    if (code !== 0) continue;
    if (layerRecord?.name !== undefined && layerRecord.weight !== undefined && Number.isFinite(layerRecord.weight)) layerWeights.set(layerRecord.name, layerRecord.weight);
    layerRecord = null;
    const type = rows[i + 1].trim();
    if (type === "SECTION" && rows[i + 2]?.trim() === "2") section = rows[i + 3]?.trim() ?? "";
    else if (type === "ENDSEC") section = "";
    else if (section === "TABLES" && type === "LAYER") layerRecord = {};
    else if ((section === "ENTITIES" || section === "BLOCKS") && !["BLOCK", "ENDBLK"].includes(type)) rawCounts[type] = (rawCounts[type] ?? 0) + 1;
  }
  /** Épaisseur résolue d'un trait, en millimètres : la sienne, sinon celle de son calque (ByLayer),
   *  sinon celle de l'insertion qui le porte (ByBlock). Rien d'inventé : « par défaut » (-3) ou une
   *  valeur absente du fichier restent absentes. */
  const weightOf = (entity: IEntity, layer: string, inherited: number | undefined): number | undefined => {
    const own = (entity as IEntity & { lineweight?: number }).lineweight;
    if (own === -2) return inherited;
    const raw = own === undefined || own === -1 ? layerWeights.get(layer) : own;
    return raw !== undefined && raw >= 0 ? raw / 100 : undefined;
  };
  // Une hachure dont aucun contour n'a pu être lu (bord en ellipse ou en spline, contour absent)
  // reste DITE : seules celles réellement lues sortent du décompte des entités non interprétées.
  const hatches = readDxfHatches(repair.text);
  const readHatches = hatches.entities.length + [...hatches.blocks.values()].reduce((total, list) => total + list.length, 0);
  if (rawCounts.HATCH !== undefined) { rawCounts.HATCH -= readHatches; if (rawCounts.HATCH <= 0) delete rawCounts.HATCH; }
  const unhandled = Object.entries(rawCounts).filter(([type]) => ["HATCH", "SPLINE", "ELLIPSE", "3DFACE", "IMAGE"].includes(type));
  if (repair.repairedLines > 0) document.warnings.push(`${repair.repairedLines} texte(s) du dessin contenai(en)t un retour à la ligne : le fichier a été réaligné avant lecture, sans perte de géométrie.`);
  if (unhandled.length) document.warnings.push(`needs_confirmation : entités CAD non interprétées ${unhandled.map(([type, count]) => `${type}=${count}`).join(", ")} (document entier, définitions incluses, sans extrusion).`);
  if (nonzeroZ) document.warnings.push(`needs_confirmation : ${nonzeroZ} coordonnée(s) Z non nulle(s) dans le document, définitions incluses ; projection XY conservée, aucune hauteur de bâtiment déduite de ces valeurs.`);

  const insUnits = typeof parsed.header?.["$INSUNITS"] === "number" ? (parsed.header["$INSUNITS"] as number) : 0;
  document.units = INSUNITS[insUnits] ?? "unknown";

  // Table des calques du fichier quand elle existe ; sinon les calques réellement rencontrés sur
  // les entités — jamais une liste inventée.
  const declared = parsed.tables?.layer?.layers;
  const seen = new Set<string>();
  const blocks = (parsed.blocks ?? {}) as Record<string, DxfBlock>;
  let expanded = 0;
  let expandedInserts = 0;
  let truncated = false;
  const missingBlocks = new Set<string>();

  const visit = (entity: IEntity, id: string, matrix: Affine, inheritedLayer: string | null, blockName: string | undefined, depth: number, topLevel: boolean, inheritedWeight?: number) => {
    if (expanded >= MAX_EXPANDED_ENTITIES) { truncated = true; return; }
    const own = entity.layer ?? "0";
    const layer = inheritedLayer !== null && own === "0" ? inheritedLayer : own;
    seen.add(layer);
    const space = entity.inPaperSpace ? { space: "paper" as const } : {};
    const origin = blockName ? { block: blockName } : {};
    const resolvedWeight = weightOf(entity, layer, inheritedWeight);
    const weight = resolvedWeight !== undefined ? { weight: resolvedWeight } : {};
    if (!topLevel) expanded += 1;
    if (entity.type === "LINE") {
      const line = entity as ILineEntity;
      if (line.vertices.length >= 2) document.lines.push({ id, layer, start: apply(matrix, line.vertices[0]), end: apply(matrix, line.vertices[1]), ...space, ...origin, ...weight });
      return;
    }
    if (entity.type === "LWPOLYLINE" || entity.type === "POLYLINE") {
      const polyline = entity as ILwpolylineEntity;
      const closed = polyline.shape === true;
      const points = polylinePoints((polyline.vertices ?? []) as Array<{ x: number; y: number; bulge?: number }>, closed).map((point) => apply(matrix, point));
      if (points.length >= 2) document.polylines.push({ id, layer, points, closed, ...space, ...origin, ...weight });
      return;
    }
    if (entity.type === "SOLID") {
      const solid = entity as IEntity & { points?: CADPoint[] };
      if (solid.points && solid.points.length >= 3) {
        // DXF stores quadrilateral vertices 0,1,2,3 in strip order.
        const order = solid.points.length === 4 ? [0, 1, 3, 2] : [0, 1, 2];
        const points = order.map(index => apply(matrix, solid.points![index]));
        (document.fills ??= []).push({ id, layer, points, sourceEntityType: "SOLID", ...space, ...origin });
      }
      return;
    }
    if (entity.type === "HATCH") {
      // Les hachures viennent de la lecture brute (dxf-hatch.ts) : chaque contour devient une
      // surface du document, transformée comme le reste de son bloc.
      const hatch = entity as IEntity & { hatch?: DxfHatch };
      hatch.hatch?.loops.forEach((loop, loopIndex) => {
        (document.fills ??= []).push({ id: `${id}:${loopIndex}`, layer, points: loop.map((point) => apply(matrix, point)), sourceEntityType: "HATCH", solid: hatch.hatch!.solid, ...space, ...origin });
      });
      return;
    }
    if (entity.type === "ARC") {
      const arc = entity as IArcEntity;
      // dxf-parser rend les angles en RADIANS ; le document canonique les porte en DEGRÉS.
      if (topLevel && isIdentity(matrix)) {
        document.arcs.push({ id, layer, center: arc.center, radius: arc.radius, startAngle: (arc.startAngle * 180) / Math.PI, endAngle: (arc.endAngle * 180) / Math.PI, ...space, ...origin, ...weight });
      } else {
        // Un arc transformé (symétrie, échelle non uniforme) n'est plus un arc exact : il est
        // développé en polyligne dans le repère du dessin.
        document.polylines.push({ id, layer, points: arcPoints(arc.center, arc.radius, arc.startAngle, arc.endAngle).map((point) => apply(matrix, point)), closed: false, ...space, ...origin, ...weight });
      }
      return;
    }
    if (entity.type === "CIRCLE") {
      const circle = entity as DxfCircleEntity;
      if (circle.center && Number.isFinite(circle.radius) && (circle.radius as number) > 0) {
        document.polylines.push({ id, layer, points: arcPoints(circle.center, circle.radius as number, 0, Math.PI * 2 - 1e-9, 16).slice(0, 16).map((point) => apply(matrix, point)), closed: true, ...space, ...origin, ...weight });
      }
      return;
    }
    if (entity.type === "TEXT" || entity.type === "MTEXT") {
      const textEntity = entity as DxfTextEntity;
      if (typeof textEntity.text === "string" && textEntity.text.trim()) {
        const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
        document.texts.push({ id, layer, position: apply(matrix, textEntity.startPoint ?? textEntity.position ?? { x: 0, y: 0 }), value: textEntity.text.trim(), height: (textEntity.textHeight ?? textEntity.height ?? 0) * scale, ...space });
      }
      return;
    }
    if (entity.type === "INSERT") {
      const insert = entity as DxfInsertEntity;
      const name = insert.name ?? "sans-nom";
      if (topLevel) document.blocks.push({ id, name, layer, position: insert.position ?? { x: 0, y: 0 }, rotation: insert.rotation ?? 0, scale: { x: insert.xScale ?? 1, y: insert.yScale ?? 1 }, ...space });
      const block = blocks[name];
      if (!block || !Array.isArray(block.entities)) { missingBlocks.add(name); return; }
      if (depth >= MAX_BLOCK_DEPTH || name.startsWith("*Model_Space") || name.startsWith("*Paper_Space")) return;
      expandedInserts += 1;
      const columns = Math.max(1, Math.min(insert.columnCount ?? 1, 100));
      const rows = Math.max(1, Math.min(insert.rowCount ?? 1, 100));
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const local = insertMatrix(insert, block.position ?? { x: 0, y: 0 }, { x: column * (insert.columnSpacing ?? 0), y: row * (insert.rowSpacing ?? 0) });
          const world = compose(matrix, local);
          block.entities.forEach((child, index) => visit(child, `${id}/${row}.${column}.${index}`, world, layer, blockName ?? name, depth + 1, false, resolvedWeight));
        }
      }
      return;
    }
    if (entity.type.startsWith("DIMENSION") && topLevel) {
      const dimension = entity as DxfDimensionEntity;
      const a=dimension.linearOrAngularPoint1,b=dimension.linearOrAngularPoint2,kind=(dimension.dimensionType??-1)&7;
      const projected=a&&b&&kind===0?Math.abs((b.x-a.x)*Math.cos((dimension.angle??0)*Math.PI/180)+(b.y-a.y)*Math.sin((dimension.angle??0)*Math.PI/180)):a&&b&&kind===1?Math.hypot(b.x-a.x,b.y-a.y):undefined;
      const measured=dimension.actualMeasurement!==undefined&&dimension.actualMeasurement>=0?dimension.actualMeasurement:projected;
      document.dimensions.push({ id, layer, measurement: measured, text: dimension.text, ...(dimension.anchorPoint ? { start: apply(matrix, dimension.anchorPoint) } : {}) });
    }
  };

  // LES HACHURES, que dxf-parser écarte avant même de les rendre : relues dans le texte et rangées là
  // où elles sont écrites — dans le dessin, ou dans la définition de leur bloc, pour suivre chacune
  // de ses insertions avec sa transformation.
  const asEntity = (hatch: DxfHatch) => ({ type: "HATCH", layer: hatch.layer, inPaperSpace: hatch.paperSpace, hatch }) as unknown as IEntity;
  for (const [name, list] of hatches.blocks) {
    const block = blocks[name];
    if (block && Array.isArray(block.entities)) block.entities.push(...list.map(asEntity));
  }
  parsed.entities.push(...hatches.entities.map(asEntity));

  parsed.entities.forEach((entity: IEntity, index: number) => {
    const prefix = entity.type === "LINE" ? "line" : entity.type === "LWPOLYLINE" || entity.type === "POLYLINE" || entity.type === "CIRCLE" ? "polyline" : entity.type === "ARC" ? "arc" : entity.type === "TEXT" || entity.type === "MTEXT" ? "text" : entity.type === "INSERT" ? "block" : entity.type === "HATCH" ? "hatch" : entity.type.startsWith("DIMENSION") ? "dimension" : "entity";
    visit(entity, `${prefix}-${index}`, IDENTITY, null, undefined, 0, true);
  });

  document.metadata = { filename, entities: parsed.entities.length, insUnits, expandedInserts, expandedEntities: expanded, rawEntityCounts: JSON.stringify(rawCounts) };
  if (expandedInserts > 0) document.warnings.push(`${expandedInserts} insertion(s) de bloc développée(s) en géométrie (${expanded} entité(s)), calque « 0 » hérité de l'insertion.`);
  if (truncated) document.warnings.push(`Développement des blocs arrêté à ${MAX_EXPANDED_ENTITIES} entités : les insertions suivantes ne sont pas développées.`);
  if (missingBlocks.size > 0) document.warnings.push(`${missingBlocks.size} bloc(s) inséré(s) sans définition dans le fichier (XREF non disponible ?) : ${[...missingBlocks].slice(0, 6).join(", ")}.`);

  const names = declared ? Object.keys(declared) : [...seen];
  document.layers = names.map((name) => ({ name, visible: declared?.[name]?.visible !== false, color: undefined }));
  // L'unité déclarée est confrontée au dessin une fois textes et cotes lus (voir contradictedCadUnit).
  const actualUnit = contradictedCadUnit(document);
  if (actualUnit) {
    document.warnings.push(`needs_confirmation : le fichier se déclare en ${document.units}, mais ses textes et ses cotes ne sont plausibles qu'en ${actualUnit} — il est lu en ${actualUnit}. Vérifiez une dimension connue.`);
    document.units = actualUnit;
  }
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
      capabilities: ["Lignes, polylignes (bulges), arcs et cercles", "Calques", "Blocs développés (imbriqués, rotation, échelle, réseaux)", "Textes", "Cotes", "Unités ($INSUNITS)"],
    };
  },
  async read(input: CADImportInput): Promise<CanonicalCADDocument> {
    return readDxfDocument(new TextDecoder().decode(input.bytes), input.filename);
  },
};
