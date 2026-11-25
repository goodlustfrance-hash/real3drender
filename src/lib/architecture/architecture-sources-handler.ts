// Lecture des SOURCES ARCHITECTURALES d'un projet (ticket « COUPES / FAÇADES + DAT PDF », point 4).
//
// Une seule route, en lecture seule : le Studio doit pouvoir répondre à « quel document a servi à
// quelle géométrie ? » sans recharger le projet entier ni embarquer le store dans le bundle client.
// Aucun contenu binaire n'est renvoyé — seulement les métadonnées du dossier et l'analyse croisée.
import { AuthError } from "../auth/errors.ts";
import type { AuthenticatedUser } from "../auth/users.ts";
import { DOCUMENT_TYPE_LABELS, type ProjectDocument } from "../projects/project-document.ts";
import type { SitePlan } from "../../types";
import type { ArchitectureAnalysis, DocumentContribution } from "./architecture-analysis.ts";
import type { ArchitectureInconsistency } from "./vertical-constraints.ts";

export interface ArchitectureSourcesResponse {
  documents: Array<{ id: string; filename: string; mimeType?: string; viewId?: string; type: ProjectDocument["type"]; typeLabel: string; level: ProjectDocument["level"]; analysisStatus: ProjectDocument["analysisStatus"] }>;
  contributions: DocumentContribution[];
  inconsistencies: ArchitectureInconsistency[];
  generatedAt: string | null;
  /** Résumé des hauteurs RÉELLEMENT retenues, prêt à afficher : valeur + origine lisible. */
  heights: Array<{ level: string; value: number; origin: string; documentName: string | null; confidence: number }>;
  roof: Array<{ label: string; value: string; documentName: string | null }>;
  /** CE QUE LE REPÉRAGE MENUISERIE A APPORTÉ (ticket « MENUISERIES + FAÇADES + COUPES + HSP »).
   *  `null` quand le dossier n'en contient pas : le panneau n'affiche alors rien plutôt qu'une
   *  section vide qui laisserait croire à un tableau illisible. */
  joinery: {
    read: number;
    applied: number;
    /** Fiches appartenant à un AUTRE ouvrage du dossier (loge, garage) : lues, jamais appliquées. */
    otherStructures: number;
    items: Array<{ reference: string; kind: string; level: string | null; structure: string | null; size: string; sill: string; lintel: string; material: string | null; operation: string | null; applied: boolean; method: string | null }>;
    unmatched: Array<{ reference: string; reason: string }>;
  } | null;
  /** Cotes d'altitude lues, avec l'élément que le dessin leur associe. Les cotes qui ne décrivent
   *  PAS un plancher sont ici — c'est ce qui les empêche de contraindre le bâtiment. */
  altitudes: Array<{ altitude: number; element: string; label: string | null; documentName: string }>;
  /** Hauteurs sous plafond LOCALES, jamais confondues avec la hauteur structurelle du niveau. */
  ceilings: Array<{ levelId: string; height: number; kind: string; count: number }>;
  /** CE QUE LE PLAN DE MASSE A DONNÉ (ticket « PLAN DE MASSE / AMÉNAGEMENT »). `null` quand le
   *  dossier n'en contient pas — le panneau n'affiche alors rien plutôt qu'une section vide. */
  site: {
    documentName: string;
    page: number;
    parcel: { areaM2: number; sides: number; elevationZ: number; boundaryThickness: number | null; platformElevationZ: number | null; confidence: number } | null;
    boundary: { runs: number; totalLength: number; thickness: number; height: number | null; heightStatus: string; heightSource: string | null; previewHeight: number; openings: Array<{ width: number; widthStatus: string; nature: string | null }> } | null;
    pools: Array<{ length: number; width: number; depth: number | null; depthStatus: string; depthMarks: number[] }>;
    surfaces: Array<{ kind: string; label: string | null; width: number; depth: number; elevationZ: number }>;
    trees: number;
    plantings: number;
    pergolas: number;
    scale: { metresPerPoint: number; matches: number; nominalDeviation: number | null };
    registration: { matchRatio: number; margin: number; drawn: { width: number; height: number }; built: { width: number; height: number } };
    refused: Array<{ label: string; reason: string }>;
  } | null;
  /** Constats du contrôle croisé avant extrusion, avec leurs DEUX sources. */
  extrusion: { ready: boolean; issues: Array<{ code: string; severity: string; message: string; sources: Array<{ label: string; value: string }> }>; levels: Array<{ levelId: string; levelName: string; walls: number; openings: number; qualifiedOpenings: number; height: number; heightKnown: boolean; ceilingZones: number; doubleHeights: number }> } | null;
}

const ORIGIN_LABELS: Record<string, string> = { section: "Coupe", elevation: "Façade", plan: "Plan de niveau", default: "Valeur par défaut" };
export const ELEMENT_LABELS: Record<string, string> = { ground: "Niveau de référence", slab: "Niveau dalle", guardrail: "Garde-corps", acroterium: "Acrotère", cladding: "Habillage", pergola: "Pergola", unknown: "Élément non nommé" };
export const JOINERY_KIND_LABELS: Record<string, string> = { porte: "Porte", fenetre: "Fenêtre", baie: "Baie vitrée" };
const METHOD_LABELS: Record<string, string> = { "reference-mark": "Repère écrit sur le plan", "width-unique": "Largeur (une seule ouverture possible)" };
const metres = (value: number | null | undefined): string => (typeof value === "number" ? `${value.toFixed(2)} m` : "—");

const extentOf = (polygon: Array<{ x: number; y: number }>) => {
  const xs = polygon.map((point) => point.x), ys = polygon.map((point) => point.y);
  return { width: Math.round((Math.max(...xs) - Math.min(...xs)) * 100) / 100, depth: Math.round((Math.max(...ys) - Math.min(...ys)) * 100) / 100 };
};

export function buildArchitectureSourcesResponse(documents: ProjectDocument[], architecture: ArchitectureAnalysis | null, site: SitePlan | null = null): ArchitectureSourcesResponse {
  const constraints = architecture?.constraints;
  const enrichment = architecture?.enrichment;
  const roof: ArchitectureSourcesResponse["roof"] = [];
  if (constraints?.roof.pitchDegrees) roof.push({ label: "Pente de toiture", value: `${constraints.roof.pitchDegrees.value.toFixed(0)}°`, documentName: constraints.roof.pitchDegrees.documentName ?? null });
  if (constraints?.roof.ridgeHeight) roof.push({ label: "Hauteur de faîtage", value: `${constraints.roof.ridgeHeight.value.toFixed(2)} m`, documentName: constraints.roof.ridgeHeight.documentName ?? null });
  if (constraints?.roof.acroteriumHeight) roof.push({ label: "Acrotère", value: `${constraints.roof.acroteriumHeight.value.toFixed(2)} m`, documentName: constraints.roof.acroteriumHeight.documentName ?? null });
  if (constraints?.roof.terrace !== undefined) roof.push({ label: "Toiture-terrasse", value: constraints.roof.terrace ? "Oui" : "Non", documentName: null });
  if (constraints?.terrainOffset) roof.push({ label: "Niveau du terrain", value: `${constraints.terrainOffset.value.toFixed(2)} m`, documentName: constraints.terrainOffset.documentName ?? null });
  if (constraints?.totalHeight) roof.push({ label: "Hauteur totale", value: `${constraints.totalHeight.value.toFixed(2)} m`, documentName: constraints.totalHeight.documentName ?? null });

  return {
    documents: documents.map((document) => ({ id: document.id, filename: document.filename, mimeType: document.mimeType, viewId: document.viewId, type: document.type, typeLabel: DOCUMENT_TYPE_LABELS[document.type], level: document.level, analysisStatus: document.analysisStatus })),
    contributions: architecture?.contributions ?? [],
    site: site
      ? {
        documentName: site.documentName,
        page: site.page,
        parcel: site.parcel
          ? { areaM2: site.parcel.areaM2, sides: site.parcel.polygon.length, elevationZ: site.parcel.elevationZ, boundaryThickness: site.parcel.boundaryThickness, platformElevationZ: site.parcel.platform?.elevationZ ?? null, confidence: site.parcel.confidence }
          : null,
        boundary: site.boundary
          ? { runs: site.boundary.runs.length, totalLength: site.boundary.totalLength, thickness: site.boundary.thickness, height: site.boundary.height, heightStatus: site.boundary.heightStatus, heightSource: site.boundary.heightSource, previewHeight: site.boundary.previewHeight, openings: site.boundary.openings.map((opening) => ({ width: opening.width, widthStatus: opening.widthStatus, nature: opening.nature })) }
          : null,
        pools: site.pools.map((pool) => ({ length: pool.length, width: pool.width, depth: pool.depth, depthStatus: pool.depthStatus, depthMarks: pool.depthMarks })),
        surfaces: site.surfaces.map((surface) => ({ kind: surface.kind, label: surface.label, elevationZ: surface.elevationZ, ...extentOf(surface.polygon) })),
        trees: site.landscape.filter((zone) => zone.kind === "tree").length,
        plantings: site.landscape.filter((zone) => zone.kind === "planting").length,
        pergolas: site.pergolas.length,
        scale: { metresPerPoint: site.metresPerPoint, matches: site.scaleMatches, nominalDeviation: site.nominalDeviation },
        registration: site.registration,
        refused: site.refused,
      }
      : null,
    inconsistencies: constraints?.inconsistencies ?? [],
    generatedAt: architecture?.generatedAt ?? null,
    heights: Object.entries(constraints?.levelHeights ?? {}).map(([level, measure]) => ({ level, value: measure.value, origin: ORIGIN_LABELS[measure.origin] ?? measure.origin, documentName: measure.documentName ?? null, confidence: measure.confidence })),
    roof,
    joinery: enrichment && enrichment.joinery.length > 0
      ? {
        read: enrichment.joinery.length,
        applied: enrichment.matches.length,
        otherStructures: enrichment.joinery.filter((item) => item.structure !== null).length,
        items: enrichment.joinery.map((item) => {
          const match = enrichment.matches.find((entry) => entry.reference === item.reference && item.structure === null);
          return {
            reference: item.reference,
            kind: JOINERY_KIND_LABELS[item.kind] ?? item.kind,
            level: item.level,
            structure: item.structure,
            size: `${metres(item.height)} × ${metres(item.width)}`,
            sill: metres(item.sill),
            lintel: metres(item.lintel),
            material: item.material,
            operation: item.operation,
            applied: match !== undefined,
            method: match ? METHOD_LABELS[match.method] ?? match.method : null,
          };
        }),
        unmatched: [...enrichment.unmatchedItems.map((entry) => ({ reference: entry.reference, reason: entry.reason })), ...enrichment.unmatchedMarks.map((entry) => ({ reference: entry.reference, reason: entry.reason }))],
      }
      : null,
    // Une même altitude lue sur quatre façades reste UNE cote : la dédoublonner évite un panneau
    // qui répète « +4.65 m » quatre fois sans rien apprendre de plus.
    altitudes: [...new Map((enrichment?.altitudes ?? []).map((mark) => [`${mark.altitude.toFixed(2)}|${mark.element}`, mark])).values()]
      .sort((first, second) => second.altitude - first.altitude)
      .map((mark) => ({ altitude: mark.altitude, element: ELEMENT_LABELS[mark.element] ?? mark.element, label: mark.label, documentName: mark.documentName })),
    ceilings: [...(enrichment?.ceilingZones ?? []).reduce((map, zone) => {
      const key = `${zone.levelId}|${zone.height.toFixed(2)}|${zone.kind}`;
      map.set(key, { levelId: zone.levelId, height: zone.height, kind: zone.kind, count: (map.get(key)?.count ?? 0) + 1 });
      return map;
    }, new Map<string, { levelId: string; height: number; kind: string; count: number }>()).values()].sort((first, second) => second.height - first.height),
    extrusion: enrichment?.extrusion ?? null,
  };
}

export interface ArchitectureSourcesDeps {
  requireUser: () => Promise<AuthenticatedUser>;
  /** `plan` n'est lu QUE pour son aménagement extérieur : cette route reste en lecture seule et ne
   *  renvoie jamais la géométrie du bâtiment, qui voyage déjà avec le projet. */
  getProject: (id: string, userId: string) => Promise<{ documents: ProjectDocument[]; architecture: ArchitectureAnalysis | null; plan?: { site?: SitePlan } | null } | null>;
}

export function createArchitectureSourcesHandler(deps: ArchitectureSourcesDeps) {
  return async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
    try {
      const user = await deps.requireUser();
      const { id } = await context.params;
      const project = await deps.getProject(id, user.userId);
      if (!project) return Response.json({ error: "Projet introuvable.", code: "PROJECT_NOT_FOUND" }, { status: 404 });
      return Response.json(buildArchitectureSourcesResponse(project.documents, project.architecture, project.plan?.site ?? null));
    } catch (error) {
      if (error instanceof AuthError) return Response.json({ error: "Authentification requise.", code: "UNAUTHENTICATED" }, { status: 401 });
      return Response.json({ error: "Lecture impossible.", code: "ARCHITECTURE_SOURCES_FAILED" }, { status: 500 });
    }
  };
}
