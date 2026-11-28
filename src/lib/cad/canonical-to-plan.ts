// CanonicalCADDocument -> ProjectPlan (ticket « IMPORT CAD INDÉPENDANT / DWG PROFESSIONNEL »).
//
// C'est le SEUL pont entre le monde CAD et le modèle métier. Il ne connaît aucun fournisseur : il
// ne reçoit que le document canonique. Réciproquement, ProjectPlan n'a aucune dépendance vers CAD.
//
// Deux chemins, choisis d'après ce que le fichier contient RÉELLEMENT :
//
//  1. SÉMANTIQUE (le document porte des murs — IFC, DWG AutoCAD Architecture lu par un moteur qui
//     sait le faire) : les murs sont repris tels quels, avec leur épaisseur et leur hauteur quand
//     elles existent, et les ouvertures sont posées sur leur mur hôte. Rien n'est deviné.
//  2. GÉOMÉTRIQUE (le document ne porte que des traits — le cas d'un DXF/DWG de dessin) : on
//     retombe EXACTEMENT sur la conversion déterministe déjà utilisée par les imports SVG/DXF
//     (segmentsToWalls), jamais une seconde logique parallèle.
//
// Le chemin retenu est toujours dit dans les avertissements : un mur « déduit d'un trait » ne doit
// jamais être confondu avec un mur lu dans un fichier BIM.
import { withWrittenMarks } from "./cad-written-marks.ts";
import type { BimSource, Coordinate, DetectedElement, Opening, ProjectPlan, Provenance, Room, Stair } from "../../types";
import { getProjectPlanValidationErrors, hasSelfIntersection, normalizeProjectPlan, polygonArea as polygonArea2D } from "../plan-analysis.ts";
import { roomsFromWalls } from "../plan-import/rooms-from-walls.ts";
import { buildImportedPlan, segmentsToWalls, type LineSegment2D } from "../plan-import/geometry-to-plan.ts";
import { CAD_UNIT_TO_METERS, canonicalBounds, canonicalSummary, inferredCadUnit, translateCanonicalDocument, type CADOpening, type CanonicalCADDocument } from "./canonical-cad.ts";
import { keepBuildingGeometry } from "./cad-layers.ts";
import { extractCadWalls } from "./cad-walls.ts";
import { cadStairs } from "./cad-stairs.ts";
import { cadFurniture } from "./cad-furniture.ts";
import { assessCadFidelity } from "./cad-fidelity.ts";
import { withSourceFidelity } from "../plan-import/source-fidelity.ts";

/** Hauteur d'aperçu d'un muret ou garde-corps dessiné sur un calque de murs bas. */
const LOW_WALL_HEIGHT = 1;

/** Libellés des calques ÉCARTÉS, pour dire à l'utilisateur ce qui n'est pas devenu un mur. */
/** Provenance d'un objet issu d'un fichier BIM : elle EMPORTE le GlobalId, le type IFC, l'étage,
 *  le matériau et les propriétés lues. C'est ce qui permet, plus tard, de relier n'importe quel
 *  objet Real3DRender à son élément d'origine — la condition posée par le ticket IFC. */
function importedProvenance(bim?: BimSource): Provenance {
  const base: Provenance = { source: "imported" };
  return bim ? { ...base, provider: "ifc", bim } : base;
}

const EXCLUDED_LABELS: Record<string, string> = { annotation: "cotations et textes", hatch: "hachures", furniture: "mobilier", axis: "axes de construction", other: "calque non reconnu" };

/** Nombre de segments par arc. Un arc n'est PAS une courbe une fois converti : on le dit. */
const ARC_SEGMENTS = 12;
const DEFAULT_WALL_HEIGHT = 2.5;
const DEFAULT_WALL_THICKNESS = 0.15;

export interface CanonicalConversionResult {
  plan: ProjectPlan; warnings: string[];
  /** Le passage du repère du document au repère du plan (mètres), et les traits vus libres des
   *  calques de murs, déjà en mètres : ce que le plan d'étage dessine au-dessus du niveau inférieur. */
  geometry?: { offset: { x: number; y: number }; scale: number; seenInk: Array<{ a: Coordinate; b: Coordinate }>; /** Les traits COUPÉS dont les murs sont tirés (mètres, repère du plan). */ cutInk?: Array<{ a: Coordinate; b: Coordinate }> };
}

function arcSegments(arc: CanonicalCADDocument["arcs"][number]): LineSegment2D[] {
  const segments: LineSegment2D[] = [];
  const start = (arc.startAngle * Math.PI) / 180;
  const end = (arc.endAngle * Math.PI) / 180;
  const sweep = end >= start ? end - start : end + Math.PI * 2 - start;
  let previous = { x: arc.center.x + arc.radius * Math.cos(start), y: arc.center.y + arc.radius * Math.sin(start) };
  for (let index = 1; index <= ARC_SEGMENTS; index += 1) {
    const angle = start + (sweep * index) / ARC_SEGMENTS;
    const point = { x: arc.center.x + arc.radius * Math.cos(angle), y: arc.center.y + arc.radius * Math.sin(angle) };
    segments.push({ start: previous, end: point, layer: arc.layer });
    previous = point;
  }
  return segments;
}

/** Tous les traits du document, à plat, dans l'unité du fichier. */
export function canonicalSegments(document: CanonicalCADDocument): LineSegment2D[] {
  const segments: LineSegment2D[] = [];
  for (const line of document.lines) segments.push({ start: line.start, end: line.end, layer: line.layer });
  for (const polyline of document.polylines) {
    const points = polyline.points;
    for (let index = 0; index + 1 < points.length; index += 1) segments.push({ start: points[index], end: points[index + 1], layer: polyline.layer });
    if (polyline.closed && points.length > 2) segments.push({ start: points[points.length - 1], end: points[0], layer: polyline.layer });
  }
  for (const arc of document.arcs) segments.push(...arcSegments(arc));
  return segments;
}

function nearestWallId(opening: CADOpening, walls: ProjectPlan["walls"], scale: number): string | undefined {
  if (opening.hostWallId) return opening.hostWallId;
  const point = { x: opening.position.x * scale, y: opening.position.y * scale };
  let best: { id: string; distance: number } | null = null;
  for (const wall of walls) {
    // Distance du point au SEGMENT du mur (pas à son milieu) : une baie posée près d'une extrémité
    // appartient bien à ce mur-là.
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) / lengthSquared));
    const distance = Math.hypot(point.x - (wall.start.x + t * dx), point.y - (wall.start.y + t * dy));
    if (!best || distance < best.distance) best = { id: wall.id, distance };
  }
  // Au-delà d'un mètre, l'ouverture n'appartient visiblement à aucun mur du fichier : on préfère
  // une ouverture sans mur hôte (elle sera simplement ignorée au rendu) à un rattachement faux.
  return best && best.distance <= 1 ? best.id : undefined;
}

function positionOnWall(opening: CADOpening, wall: ProjectPlan["walls"][number] | undefined, scale: number): number | undefined {
  if (!wall) return undefined;
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return undefined;
  const t = ((opening.position.x * scale - wall.start.x) * dx + (opening.position.y * scale - wall.start.y) * dy) / lengthSquared;
  return Math.max(0, Math.min(1, t));
}

/** Convertit le document canonique en ProjectPlan. Le résultat passe par normalizeProjectPlan(),
 *  la même mise en forme finale que le pipeline d'analyse IA — une seule autorité sur la forme d'un
 *  ProjectPlan valide, jamais deux. */
export function canonicalToProjectPlan(input: CanonicalCADDocument, source: { filename: string; mimeType: string }): CanonicalConversionResult {
  // FILTRAGE DES CALQUES, avant toute autre chose. Sur un vrai plan, les cotations, les hachures,
  // les axes de trame, les textes et le mobilier CAD sont des traits comme les autres : promus en
  // murs, ils produisent un bâtiment fait de flèches de cote et de canapés. Quand le fichier nomme
  // ses calques de murs/ouvertures, ce sont eux qui font foi (voir cad-layers.ts). Un fichier sans
  // calques nommés n'est PAS filtré : on ne retire jamais de la géométrie sur une simple intuition.
  const filtered = keepBuildingGeometry(input);
  // RECADRAGE dans le quadrant positif. Un fichier CAD réel n'a aucune raison d'être dessiné autour
  // de l'origine : un plan produit par AutoCAD porte couramment des coordonnées négatives, que le
  // ProjectPlan refuse (un plan est un repère à coordonnées positives). Sans ce recadrage, un vrai
  // .dwg/.dxf d'architecte est rejeté en bloc. On translate donc le dessin — jamais on ne le
  // redimensionne, ne le fait pivoter ni ne l'écrête : distances, angles et surfaces sont
  // identiques. Un fichier déjà entièrement positif n'est pas touché (offset nul), pour que les
  // imports actuels donnent exactement le même résultat qu'avant.
  const bounds = canonicalBounds(filtered.document);
  const offset = { x: bounds && bounds.minX < 0 ? -bounds.minX : 0, y: bounds && bounds.minY < 0 ? -bounds.minY : 0 };
  const document = translateCanonicalDocument(filtered.document, offset);
  const summary = canonicalSummary(document);
  // SANS UNITÉ DÉCLARÉE, L'ÉCHELLE SE MESURE SUR LES TEXTES du fichier (voir inferredCadUnit) :
  // la supposer « mètres » traitait un dessin millimétré comme un bâtiment de 15 000 mètres.
  const inferred = document.units === "unknown" ? inferredCadUnit(document) : null;
  const scale = document.units !== "unknown" ? CAD_UNIT_TO_METERS[document.units] : inferred ? CAD_UNIT_TO_METERS[inferred] : 1;
  const withSourceDrawing = (plan:ProjectPlan):ProjectPlan => {
    if(summary.semantic)return plan;
    const original=translateCanonicalDocument(input,offset);
    const point=(p:{x:number;y:number}):Coordinate=>({x:p.x*scale,y:p.y*scale});
    const paths=canonicalSegments(original).map(segment=>[point(segment.start),point(segment.end)]);
    for(const fill of original.fills??[])if(fill.points.length)paths.push([...fill.points,fill.points[0]].map(point));
    // OÙ CE NIVEAU ÉTAIT SUR SA PLANCHE (voir levelDocumentOf) : seulement quand c'est exact — unité
    // déclarée, dessin non pivoté. L'origine du plan est le point (origine − translation) de la planche.
    const originX=input.metadata.sheetOriginX, originY=input.metadata.sheetOriginY, extent=canonicalBounds(input);
    const sheet=typeof originX==='number'&&typeof originY==='number'&&input.metadata.sheetTurned===false&&document.units!=='unknown'&&extent
      ? {origin:{x:(originX-offset.x)*scale,y:(originY-offset.y)*scale},bounds:{minX:(originX+extent.minX)*scale,minY:(originY+extent.minY)*scale,maxX:(originX+extent.maxX)*scale,maxY:(originY+extent.maxY)*scale}}
      : undefined;
    return {...plan,sourceDrawings:[{levelId:plan.levels[0]?.id??'level-0',paths,labels:original.texts.map(text=>({text:text.value,position:point(text.position),height:Math.max(.08,(text.height??1)*scale)})),unitStatus:document.units==='unknown'?'inferred':'declared',metresPerSourceUnit:scale,unitLabel:inferred??document.units,...(sheet?{sheet}:{})}]};
  };
  const warnings = [...document.warnings];
  if (filtered.removed > 0) {
    warnings.push(`${filtered.removed} trait(s) écarté(s) : ${filtered.filter.excluded.map((entry) => `${entry.layer} (${EXCLUDED_LABELS[entry.role] ?? entry.role})`).join(", ")} — ce ne sont pas des murs. Les calques retenus sont : ${filtered.filter.kept.map((entry) => entry.layer).join(", ")}.`);
  }
  if (offset.x !== 0 || offset.y !== 0) warnings.push(`Dessin recadré dans le quadrant positif (translation de ${offset.x.toFixed(2)} ; ${offset.y.toFixed(2)} ${document.units === "unknown" ? "unités" : document.units}) : aucune dimension modifiée.`);
  if (document.units === "unknown") warnings.push(inferred
    ? `Aucune unité physique déclarée dans le fichier : estimée à partir de la hauteur médiane des textes, à vérifier sur une cote — dessin supposé en ${inferred === "m" ? "mètres" : inferred === "mm" ? "millimètres" : inferred === "cm" ? "centimètres" : inferred === "in" ? "pouces" : "pieds"}.`
    : "Aucune unité physique déclarée dans le fichier et aucun texte pour la mesurer : échelle supposée en mètres (facteur 1).");
  if (document.layers.length > 0) warnings.push(`Calques détectés : ${document.layers.map((layer) => layer.name).join(", ")}.`);
  if (summary.arcs > 0) warnings.push(`${summary.arcs} arc(s) approximé(s) par ${ARC_SEGMENTS} segments droits chacun (pas une courbe exacte).`);
  if (summary.dimensions > 0) warnings.push(`${summary.dimensions} cote(s) lue(s) dans le fichier : conservées comme information, jamais appliquées automatiquement à la géométrie.`);
  if (summary.blocks > 0) warnings.push(`${summary.blocks} bloc(s) inséré(s) détecté(s) : leurs transformations sont appliquées par le lecteur CAD ; les preuves développées sont conservées.`);

  // --- Chemin SÉMANTIQUE ------------------------------------------------------------------------
  if (summary.walls > 0) {
    const levels = document.levels.map((level, index) => ({
      id: level.id, name: level.name, index, elevationZ: level.elevation * scale,
      height: (level.height ?? DEFAULT_WALL_HEIGHT / scale) * scale,
      heightStatus: level.height !== undefined ? ("known" as const) : ("preview-default" as const),
      unit: "m" as const, provenance: importedProvenance(level.bim),
    }));
    const walls: ProjectPlan["walls"] = document.walls.map((wall) => ({
      id: wall.id,
      start: { x: wall.start.x * scale, y: wall.start.y * scale, space: "plan" } as Coordinate,
      end: { x: wall.end.x * scale, y: wall.end.y * scale, space: "plan" } as Coordinate,
      ...(wall.thickness !== undefined ? { thickness: wall.thickness * scale, thicknessStatus: "known" as const } : { estimatedThickness: DEFAULT_WALL_THICKNESS, thicknessStatus: "unknown" as const }),
      height: wall.height !== undefined ? wall.height * scale : DEFAULT_WALL_HEIGHT,
      heightStatus: wall.height !== undefined ? ("known" as const) : ("preview-default" as const),
      baseElevationZ: 0,
      ...(wall.levelId ? { levelId: wall.levelId } : {}),
      // Une géométrie LUE dans un fichier BIM est bien plus sûre qu'un trait promu en mur : la
      // confiance le dit, au lieu de faire passer les deux pour équivalents.
      confidence: 0.85,
      provenance: importedProvenance(wall.bim),
    }));
    const wallById = new Map(walls.map((wall) => [wall.id, wall] as const));
    const toOpening = (opening: CADOpening, type: "door" | "window"): Opening => {
      // Le mur hôte DÉCLARÉ par le fichier fait foi (IFC : porte -> ouverture -> mur percé). Le
      // rattachement géométrique n'est qu'un dernier recours, pour les formats qui ne disent rien.
      const hostWallId = (opening.hostWallId && wallById.has(opening.hostWallId) ? opening.hostWallId : undefined) ?? nearestWallId(opening, walls, scale);
      const host = hostWallId ? wallById.get(hostWallId) : undefined;
      const along = positionOnWall(opening, host, scale);
      // Une baie appartient à SON mur : Real3DRender la pose sur l'axe du mur, à l'abscisse lue.
      // Le point brut du fichier est celui du bâti (souvent en nu intérieur, décalé d'une demi-
      // épaisseur) — le garder tel quel produirait une porte flottant à côté de son mur. Le
      // décalage est perpendiculaire, l'abscisse le long du mur, elle, est conservée exactement, et
      // `positionStatus` dit que le point vient du mur hôte.
      const projected = host && along !== undefined
        ? { x: host.start.x + (host.end.x - host.start.x) * along, y: host.start.y + (host.end.y - host.start.y) * along, space: "plan" as const }
        : null;
      return {
        id: opening.id, type,
        ...(hostWallId ? { hostWallId } : {}),
        ...(opening.levelId ? { levelId: opening.levelId } : {}),
        position: (projected ?? { x: opening.position.x * scale, y: opening.position.y * scale, space: "plan" }) as Coordinate,
        positionStatus: projected ? ("derived-from-host-wall" as const) : ("known" as const),
        ...(along !== undefined ? { positionOnWall: along } : {}),
        ...(opening.width !== undefined ? { width: opening.width * scale } : {}),
        ...(opening.height !== undefined ? { height: opening.height * scale } : {}),
        ...(opening.sillHeight !== undefined ? { elevationZ: opening.sillHeight * scale } : {}),
        confidence: 0.85,
        provenance: importedProvenance(opening.bim),
      } as Opening;
    };
    const doors = document.doors.map((opening) => toOpening(opening, "door"));
    const windows = document.windows.map((opening) => toOpening(opening, "window"));
    // --- Pièces : les ESPACES du fichier, jamais des boucles de murs devinées -------------------
    //
    // Un IfcSpace porte ce qu'aucune déduction géométrique ne saura jamais donner : le nom de la
    // pièce (« Cuisine », « Chambre 2 »), sa surface telle que le logiciel BIM l'a calculée, et son
    // niveau. Quand le fichier en contient, ils font foi ; sinon seulement, on retombe sur les
    // boucles de murs.
    const areaConflicts: string[] = [];
    const rooms: Room[] = document.spaces.map((space, index) => {
      const polygon = space.polygon.map((point) => ({ x: point.x * scale, y: point.y * scale, space: "plan" } as Coordinate));
      const centre = space.position
        ? { x: space.position.x * scale, y: space.position.y * scale, space: "plan" as const }
        : polygon.length > 0
          ? { x: polygon.reduce((sum, point) => sum + point.x, 0) / polygon.length, y: polygon.reduce((sum, point) => sum + point.y, 0) / polygon.length, space: "plan" as const }
          : { x: 0, y: 0, space: "plan" as const };
      const keptPolygon = polygon.length >= 3 && !hasSelfIntersection(polygon) && polygonArea2D(polygon) > 0 ? polygon : null;
      // `space.area` est déjà en m² (voir CADSpace2) : la remettre à l'échelle des longueurs
      // la diviserait une seconde fois sur un fichier en millimètres.
      const declaredArea = space.area;
      const contourArea = keptPolygon ? polygonArea2D(keptPolygon) : undefined;
      // Surface DÉCLARÉE contre surface du CONTOUR : les deux viennent du fichier et mesurent
      // parfois des choses différentes — la surface utile d'un comble exclut le dessous de rampant,
      // là où son contour couvre tout le plancher. Quand elles divergent, on affiche celle du
      // contour réellement dessiné (sinon la pièce affichée et sa surface se contrediraient), la
      // valeur déclarée reste intacte dans la provenance BIM, et l'écart est SIGNALÉ.
      const inconsistent = declaredArea !== undefined && contourArea !== undefined
        && Math.abs(declaredArea - contourArea) > Math.max(1, declaredArea) * 0.25;
      if (inconsistent) areaConflicts.push(`${space.name} (déclarée ${declaredArea!.toFixed(2)} m², contour ${contourArea!.toFixed(2)} m²)`);
      const area = inconsistent ? contourArea : declaredArea ?? contourArea;
      return {
        id: space.id,
        name: space.name || `Espace ${index + 1}`,
        // Le TYPE d'usage n'est pas dans l'IFC : "unknown" est un aveu, pas un rangement au hasard.
        type: "unknown",
        ...(area !== undefined && area > 0 ? { estimatedArea: Math.round(area * 100) / 100 } : {}),
        position: centre as Coordinate,
        // Un contour auto-intersectant (fréquent quand la pièce n'est décrite que par ses faces)
        // n'est PAS un polygone de sol : on garde la pièce, sa surface et son nom — qui sont justes —
        // et on renonce au tracé plutôt que de livrer une forme fausse.
        ...(keptPolygon ? { polygon: keptPolygon } : {}),
        ...(space.levelId ? { levelId: space.levelId } : {}),
        confidence: 0.9,
        provenance: importedProvenance(space.bim),
      } as Room;
    });
    const deducedRooms = rooms.length === 0 ? roomsFromWalls(walls) : [];

    // --- Escaliers et autres objets : conservés AVEC leur provenance ----------------------------
    const stairs: Stair[] = document.elements.filter((element) => element.category === "stair" && element.position).map((element) => ({
      id: element.id,
      position: { x: (element.position as { x: number }).x * scale, y: (element.position as { y: number }).y * scale, space: "plan" } as Coordinate,
      ...(element.levelId ? { levelId: element.levelId } : {}),
      confidence: 0.9,
      provenance: importedProvenance(element.bim),
    }));
    const detectedElements: DetectedElement[] = document.elements.filter((element) => element.category !== "stair" && element.position).map((element) => ({
      id: element.id,
      type: element.category === "column" ? "column" : "other",
      name: element.name,
      position: { x: (element.position as { x: number }).x * scale, y: (element.position as { y: number }).y * scale, space: "plan" } as Coordinate,
      confidence: 0.9,
      provenance: importedProvenance(element.bim),
      metadata: {
        categorie: element.category,
        ...(element.bim?.material ? { materiau: element.bim.material } : {}),
        ...(element.levelId ? { niveau: element.levelId } : {}),
        ...(element.thickness !== undefined ? { epaisseur: Math.round(element.thickness * scale * 1000) / 1000 } : {}),
      },
    }));

    warnings.push(`Géométrie sémantique lue directement dans le fichier : ${walls.length} mur(s), ${doors.length} porte(s), ${windows.length} fenêtre(s), ${levels.length} niveau(x), ${rooms.length} pièce(s) nommée(s) — aucun mur déduit d'un trait.`);
    if (areaConflicts.length > 0) warnings.push(`${areaConflicts.length} pièce(s) dont la surface déclarée dans le fichier ne correspond pas à leur contour — surface du contour affichée, valeur déclarée conservée dans la provenance : ${areaConflicts.join(", ")}.`);
    if (rooms.length === 0 && deducedRooms.length > 0) warnings.push(`Aucun espace nommé dans le fichier : ${deducedRooms.length} pièce(s) déduite(s) des boucles de murs, sans nom ni usage.`);
    const declared = [...document.doors, ...document.windows].filter((opening) => opening.hostWallId !== undefined).length;
    const derived = [...doors, ...windows].filter((opening) => opening.hostWallId !== undefined).length - declared;
    if (declared > 0) warnings.push(`${declared} ouverture(s) sur ${doors.length + windows.length} rattachée(s) à leur mur par la relation DÉCLARÉE dans le fichier${derived > 0 ? `, ${derived} par proximité faute de relation` : ""}.`);
    if (document.elements.length > 0) {
      const byCategory = document.elements.reduce<Record<string, number>>((accumulator, element) => ({ ...accumulator, [element.category]: (accumulator[element.category] ?? 0) + 1 }), {});
      warnings.push(`Objets conservés avec leur provenance BIM : ${Object.entries(byCategory).map(([category, count]) => `${count} ${category}`).join(", ")}.`);
    }

    const raw = {
      unit: "m", levels, rooms: rooms.length > 0 ? rooms : deducedRooms, walls, doors, windows, openings: [], stairs, detectedElements,
      confidence: 0.85, provenance: { source: "imported" },
      source: { filename: source.filename, mimeType: source.mimeType, page: 1, pdfFirstPageOnly: false },
    };
    const plan = normalizeProjectPlan(raw);
    if (!plan) throw new Error("CANONICAL_TO_PLAN_FAILED");
    return { plan:withSourceDrawing(plan), warnings };
  }

  // --- Chemin GÉOMÉTRIQUE -----------------------------------------------------------------------
  // Un dessin d'architecte dessine ses murs par leurs deux faces : ils sont reconstruits par
  // appariement (cad-walls.ts), avec leur épaisseur mesurée et les ouvertures que le dessin prouve.
  // Le repli trait par trait ne sert qu'aux dessins sans aucun mur double (croquis, schéma).
  // An unnamed symbol alongside named masonry remains opening evidence. It is
  // not promoted into the fallback wall geometry merely for having an unknown layer.
  const unknownLayer = (layer: string) => filtered.filter.role(layer) === "other" && !filtered.filter.keeps(layer);
  const unknown = translateCanonicalDocument({ ...input, lines: input.lines.filter(l => unknownLayer(l.layer)), polylines: input.polylines.filter(p => unknownLayer(p.layer)), arcs: input.arcs.filter(a => unknownLayer(a.layer)) }, offset);
  const extraction = extractCadWalls({ ...document, lines: [...document.lines, ...unknown.lines], polylines: [...document.polylines, ...unknown.polylines], arcs: [...document.arcs, ...unknown.arcs] }, filtered.filter, scale);
  // UNE PAROI REPRISE HORS CALQUE DE MURS PEUT DÉBORDER DU RECADRAGE. Le dessin est calé sur ses
  // calques de bâtiment ; une façade vitrée ou une véranda tracée sur un calque de dessin général
  // peut dépasser de ce cadre, donc tomber en coordonnées négatives — que le ProjectPlan refuse. Le
  // plan entier était alors rejeté et remplacé, sans un mot, par des traits sans épaisseur (mesuré :
  // la mezzanine d'un restaurant). Le dessin est translaté d'autant et relu : aucune dimension ne
  // change, et le repère de planche suit.
  {
    const ends = extraction.walls.flatMap((wall) => [wall.start, wall.end]);
    const shift = { x: Math.max(0, -Math.min(0, ...ends.map((point) => point.x))), y: Math.max(0, -Math.min(0, ...ends.map((point) => point.y))) };
    if (shift.x > 0 || shift.y > 0) {
      const margin = 1e-6;
      const moved = translateCanonicalDocument(input, { x: shift.x + (shift.x > 0 ? margin : 0), y: shift.y + (shift.y > 0 ? margin : 0) });
      const metadata = { ...moved.metadata };
      if (typeof metadata.sheetOriginX === "number") metadata.sheetOriginX -= shift.x + (shift.x > 0 ? margin : 0);
      if (typeof metadata.sheetOriginY === "number") metadata.sheetOriginY -= shift.y + (shift.y > 0 ? margin : 0);
      const again = canonicalToProjectPlan({ ...moved, metadata }, source);
      return again.geometry
        // `geometry.offset` est ce que l'appelant RETRANCHE d'un point du dessin d'origine pour le
        // porter dans le plan (voir cadLevelPlan) : le dessin ayant avancé de `shift`, il recule d'autant.
        ? { ...again, geometry: { ...again.geometry, offset: { x: again.geometry.offset.x - shift.x - (shift.x > 0 ? margin : 0), y: again.geometry.offset.y - shift.y - (shift.y > 0 ? margin : 0) } } }
        : again;
    }
  }
  if (extraction.walls.length >= 3) {
    const toCoordinate = (point: { x: number; y: number }): Coordinate => ({ x: point.x * scale, y: point.y * scale, space: "plan" });
    const provenance: Provenance = { source: "imported", provider: "cad-walls" };
    const walls: ProjectPlan["walls"] = extraction.walls.map((wall) => ({
      id: wall.id, start: toCoordinate(wall.start), end: toCoordinate(wall.end),
      thickness: wall.thickness * scale, thicknessStatus: "known" as const,
      height: wall.low ? LOW_WALL_HEIGHT : DEFAULT_WALL_HEIGHT, heightStatus: "preview-default" as const, reconstructionStatus: "needs_confirmation" as const,
      baseElevationZ: 0, confidence: wall.glazed ? 0.7 : 0.85, provenance: wall.solidSourceId ? { ...provenance, provider: "cad-solid" } : provenance,
      ...(wall.solidSourceId ? { reconstructionNote: `poteau maçonné SOLID ; source ${wall.solidSourceId}` } : wall.low ? { reconstructionNote: "muret ou garde-corps, hauteur estimée" } : wall.glazed ? { reconstructionNote: "mur vitré : menuiserie dessinée sans maçonnerie" } : {}),
    }));
    const wallById = new Map(walls.map((wall) => [wall.id, wall] as const));
    const toOpening = (item: (typeof extraction.openings)[number]): Opening => {
      const host = wallById.get(item.hostWallId) as ProjectPlan["walls"][number];
      const position = { x: host.start.x + (host.end.x - host.start.x) * item.positionOnWall, y: host.start.y + (host.end.y - host.start.y) * item.positionOnWall, space: "plan" as const };
      return { id: item.id, type: item.kind, hostWallId: item.hostWallId, position, positionStatus: "known", positionOnWall: item.positionOnWall, width: item.width * scale, confidence: item.kind === "opening" ? 0.6 : 0.8, provenance, reconstructionConcerns: item.kind === "opening" ? ["dimensions", "type"] : ["dimensions"], reconstructionStatus: "needs_confirmation", reconstructionNote: `${item.evidence} ; hauteur et allège absentes du plan horizontal` } as Opening;
    };
    // LES ESCALIERS DESSINÉS (voir cad-stairs.ts) : cherchés hors des calques de murs et de
    // menuiseries, dans les traits que le filtre des calques écarte du bâtiment — c'est là qu'un
    // export range ses marches.
    const stairLayer = (layer: string) => filtered.filter.role(layer) === "other" || filtered.filter.role(layer) === "structure";
    const stairInk = [...document.lines, ...unknown.lines].filter((line) => stairLayer(line.layer)).map((line) => ({ ax: line.start.x * scale, ay: line.start.y * scale, bx: line.end.x * scale, by: line.end.y * scale }))
      // Une marche est souvent un CONTOUR (polyligne) : tous ses côtés comptent, fermeture comprise.
      .concat([...document.polylines, ...unknown.polylines].filter((polyline) => stairLayer(polyline.layer)).flatMap((polyline) => {
        const points = polyline.closed && polyline.points.length > 2 ? [...polyline.points, polyline.points[0]] : polyline.points;
        return points.slice(1).map((point, index) => ({ ax: points[index].x * scale, ay: points[index].y * scale, bx: point.x * scale, by: point.y * scale }));
      }));
    const report = extraction.report;
    warnings.push(`${report.walls} mur(s) reconstruit(s) par appariement des faces (${report.lowWalls} muret(s), ${report.glazedWalls} mur(s) vitré(s)) ; ${report.doors} porte(s), ${report.windows} fenêtre(s) et ${report.passages} passage(s) prouvés par le dessin ; ${report.unpairedFaces} trait(s) de mur isolé(s) non promus en murs.${report.projectedLines > 0 ? ` ${report.projectedLines} trait(s) fin(s) des calques de murs lus comme éléments VUS (muret, jardinière, pergola, toiture du niveau inférieur) et non comme murs coupés.` : ""}`);
    const raw = {
      unit: "m", rooms: [], walls,
      doors: [...extraction.openings.filter((item) => item.kind === "door").map(toOpening), ...extraction.unresolvedSymbols.map((symbol, index) => ({ id: `cad-unresolved-door-${index}`, type: "door", reconstructionConcerns: ["host"], position: toCoordinate(symbol.position), positionStatus: "known", width: symbol.width * scale, reconstructionStatus: "unresolved", confidence: 0.6, provenance, reconstructionNote: `arc et vantail reconnus ; mur hôte non résolu ; sources ${symbol.sourceIds.join(", ")}` }))],
      windows: extraction.openings.filter((item) => item.kind === "window").map(toOpening),
      openings: extraction.openings.filter((item) => item.kind === "opening").map(toOpening),
      // Sans `levelId` : le plan d'un dessin n'a pas encore ses niveaux (ils sont posés à la
      // normalisation, puis à l'assemblage du dossier), et un niveau inexistant ferait rejeter le plan.
      stairs: cadStairs(stairInk, "level-0").map((stair) => ({ ...stair, levelId: undefined })), detectedElements: extraction.unresolvedGeometry.map((item, index) => ({ id: `cad-unresolved-geometry-${index}`, type: "other", name: item.reason, position: toCoordinate(item.position), confidence: 0.4, provenance, metadata: { cadStatus: "needs_confirmation", sourceId: item.sourceId, reason: item.reason, ...(document.arcs.find(arc=>arc.id===item.sourceId) ? {sourceGeometry:JSON.stringify((()=>{const arc=document.arcs.find(arc=>arc.id===item.sourceId)!;return {kind:'arc',center:toCoordinate(arc.center),radius:arc.radius*scale,startAngle:arc.startAngle,endAngle:arc.endAngle,unit:'m'};})())}: {}) } })), confidence: 0.8, provenance: { source: "imported" },
      source: { filename: source.filename, mimeType: source.mimeType, page: 1, pdfFirstPageOnly: false },
    };
    const plan = normalizeProjectPlan(raw);
    // LE MODÈLE EST JUGÉ CONTRE SON DESSIN (voir cad-fidelity.ts) : murs posés sur les traits coupés,
    // traits coupés retrouvés, un seul bâtiment d'un seul tenant. Le verdict voyage avec le plan.
    const metres = (point: { x: number; y: number }) => ({ x: point.x * scale, y: point.y * scale });
    const fidelity = assessCadFidelity({
      walls: extraction.walls.map((wall) => ({ start: metres(wall.start), end: metres(wall.end), thickness: wall.thickness * scale, derived: wall.glazed || wall.low || wall.solidSourceId !== undefined })),
      openings: extraction.openings.map((opening) => ({ hostIndex: extraction.walls.findIndex((wall) => wall.id === opening.hostWallId), positionOnWall: opening.positionOnWall, width: opening.width * scale })),
      faces: extraction.faces.map((face) => ({ a: metres(face.a), b: metres(face.b) })),
    });
    if (fidelity.status === "mismatch") warnings.push(`Reconstruction à confirmer : ${fidelity.reasons.join(" ; ")}.`);
    // LE MOBILIER DESSINÉ (voir cad-furniture.ts) : lu sur le dessin d'avant filtrage — c'est le
    // filtre des calques qui l'écarte du bâtiment — et attaché au plan, hors de ses murs.
    const drawnFurniture = plan ? cadFurniture(translateCanonicalDocument(input, offset), filtered.filter, scale) : [];
    if (drawnFurniture.length > 0) warnings.push(`${drawnFurniture.length} meuble(s) dessiné(s) reconnu(s) sur le plan (${drawnFurniture.filter((item) => item.kind === "round-table" || item.kind === "table").length} table(s), ${drawnFurniture.filter((item) => item.kind === "chair" || item.kind === "armchair").length} siège(s), ${drawnFurniture.filter((item) => item.kind === "sofa").length} canapé(s), ${drawnFurniture.filter((item) => item.kind === "bed").length} lit(s)) : proposés dans la maquette, à confirmer.`);
    if (plan) return { plan: { ...withWrittenMarks(withSourceDrawing(withSourceFidelity(plan, fidelity, `à confirmer : ${fidelity.reasons.join(" ; ")}`)), warnings), ...(drawnFurniture.length > 0 ? { drawnFurniture } : {}) }, warnings, geometry: { offset, scale, seenInk: extraction.seenInk.map((segment) => ({ a: metres(segment.a), b: metres(segment.b) })), cutInk: extraction.faces.map((face) => ({ a: metres(face.a), b: metres(face.b) })) } };
    // La RAISON du refus est dite : sans elle, un repli silencieux sur des traits sans épaisseur ne
    // laissait aucune piste pour comprendre pourquoi un niveau sortait dégradé.
    warnings.push(`La reconstruction par appariement n'a pas produit un plan valide (${getProjectPlanValidationErrors(raw).slice(0, 3).join(" ; ") || "raison non précisée"}) : repli sur la conversion trait par trait.`);
  }
  const segments = canonicalSegments(document);
  if (segments.length === 0) return { plan: withSourceDrawing(buildImportedPlan([], source)), warnings };
  const walls = segmentsToWalls(segments, scale).map(wall => ({ ...wall, architecturalRole: "unconfirmed" as const, reconstructionStatus: "needs_confirmation" as const, provenance: { source: "imported" as const, provider: "cad-linework" }, reconstructionNote: "Trait de dessin : rôle architectural, épaisseur et hauteur à confirmer" }));
  warnings.push(`${walls.length} mur(s) déduit(s) de traits de dessin : ce fichier ne porte aucune sémantique de bâtiment (épaisseurs et hauteurs restent estimées).`);
  return { plan: withSourceDrawing(buildImportedPlan(walls, source)), warnings };
}
