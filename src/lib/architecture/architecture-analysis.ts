// Ce qu'un projet CONSERVE de l'analyse croisée de son dossier (ticket « COUPES / FAÇADES + DAT
// PDF », points 2 à 4).
//
// Deux exigences du ticket vivent ici, et nulle part ailleurs :
//   - « Conserver confidence/source dans les données d'analyse » : chaque valeur retenue garde le
//     document dont elle vient et la confiance de sa lecture (voir ResolvedMeasure) ;
//   - « L'utilisateur doit pouvoir comprendre quel document a servi à quelle géométrie » : c'est
//     exactement le rôle de `contributions`, une ligne par document du dossier, y compris pour les
//     documents qui n'ont RIEN apporté — un document ignoré en silence est un mensonge par omission.
import type { ProjectDocument, ProjectDocumentType } from "../projects/project-document.ts";
import { DOCUMENT_TYPE_LABELS } from "../projects/project-document.ts";
import type { ElevationReading, SectionReading, VerticalConstraints } from "./vertical-constraints.ts";
import { EMPTY_CONSTRAINTS } from "./vertical-constraints.ts";
import type { AltitudeMark } from "./document-marks.ts";
import type { JoineryItem } from "./menuiserie-schedule.ts";
import type { JoineryMatch } from "./joinery-matching.ts";
import type { ExtrusionReport } from "./plan-enrichment.ts";
import type { CeilingZone } from "../../types";

export type ContributionStatus = "geometry" | "vertical" | "control" | "site" | "failed" | "unused";

export interface DocumentContribution {
  documentId: string;
  documentName: string;
  type: ProjectDocumentType;
  typeLabel: string;
  /** Le niveau visé, sous forme lisible ("RDC", "Étage 1"...) ou null. */
  levelName: string | null;
  status: ContributionStatus;
  /** Ce que CE document a réellement apporté au bâtiment, en clair. Vide si rien. */
  contributed: string[];
}

/** CE QUE LE DOSSIER A APPORTÉ AU-DELÀ DE LA GÉOMÉTRIE (ticket « MENUISERIES + FAÇADES + COUPES +
 *  HSP »). Conservé avec l'analyse pour que l'interface puisse montrer, fiche par fiche et cote par
 *  cote, d'où vient chaque valeur appliquée — et ce qui n'a pas pu être rapproché. */
export interface DossierEnrichment {
  /** TOUTES les fiches lues, y compris celles d'un autre ouvrage : elles portent leur `structure`
   *  et n'ont pas enrichi ce bâtiment, mais les cacher ferait croire à un tableau incomplet. */
  joinery: JoineryItem[];
  matches: Array<JoineryMatch & { levelId: string }>;
  unmatchedItems: Array<{ levelId: string; reference: string; reason: string }>;
  unmatchedMarks: Array<{ levelId: string; reference: string; reason: string }>;
  /** Les repères d'altitude lus, avec l'élément que le dessin leur associe. */
  altitudes: AltitudeMark[];
  ceilingZones: CeilingZone[];
  rejectedCeilings: Array<{ levelId: string; height: number; reason: string }>;
  /** Les TRAVÉES DE FAÇADE confirmées : une fiche appliquée à une baie qui ne perce aucun mur, parce
   *  que le plan n'en dessine aucun sur cette ligne (ticket « BAIES DE FAÇADE SANS MUR MAÇONNÉ »). */
  facadeSpans?: Array<{ levelId: string; reference: string; width: number; printedWidth?: number; height?: number; sillHeight?: number }>;
  extrusion: ExtrusionReport;
}

export interface ArchitectureAnalysis {
  generatedAt: string;
  sections: SectionReading[];
  elevations: ElevationReading[];
  constraints: VerticalConstraints;
  contributions: DocumentContribution[];
  enrichment?: DossierEnrichment;
}

export const CONTRIBUTION_LABELS: Record<ContributionStatus, string> = {
  geometry: "Géométrie (murs, pièces, ouvertures)",
  vertical: "Hauteurs et élévations",
  control: "Contrôle (façade)",
  site: "Aménagement extérieur",
  failed: "Lecture impossible",
  unused: "Non exploité pour la géométrie",
};

/** Décrit, document par document, ce qui a été RÉELLEMENT tiré de chacun. Ne devine rien : un
 *  document dont la lecture a échoué est marqué comme tel, un document de référence est dit non
 *  exploité pour la géométrie — ce qui est la vérité, pas un défaut. */
export function buildContributions(params: {
  documents: ProjectDocument[];
  levelDocumentIds: Set<string>;
  failedDocumentIds: Set<string>;
  sections: SectionReading[];
  elevations: ElevationReading[];
  constraints: VerticalConstraints;
  levelNameOf: (document: ProjectDocument) => string | null;
  /** CE QUE LE PLAN DE MASSE A RÉELLEMENT PRODUIT (ticket « PLAN DE MASSE / AMÉNAGEMENT »). Sans
   *  lui, cette page restait « non exploitée » alors qu'elle porte tout l'extérieur du projet. */
  site?: { documentId: string; contributed: string[] } | null;
}): DocumentContribution[] {
  const { documents, levelDocumentIds, failedDocumentIds, sections, elevations, constraints, levelNameOf, site } = params;
  const contributionsByDocument = new Map<string, string[]>();
  const note = (documentId: string | undefined, text: string) => {
    if (!documentId) return;
    const current = contributionsByDocument.get(documentId) ?? [];
    if (!current.includes(text)) contributionsByDocument.set(documentId, [...current, text]);
  };

  if (site) for (const line of site.contributed) note(site.documentId, line);
  for (const [level, measure] of Object.entries(constraints.levelHeights)) {
    if (measure.origin === "plan" || measure.origin === "default") continue;
    note(measure.documentId, `Hauteur du niveau ${level} : ${measure.value.toFixed(2)} m`);
  }
  for (const [level, measure] of Object.entries(constraints.slabThickness)) note(measure.documentId, `Épaisseur de dalle au-dessus du niveau ${level} : ${measure.value.toFixed(2)} m`);
  for (const [level, measure] of Object.entries(constraints.floorElevations)) note(measure.documentId, `Altitude du plancher du niveau ${level} : ${measure.value.toFixed(2)} m`);
  for (const [level, opening] of Object.entries(constraints.openings)) {
    if (opening.sillHeight) note(opening.sillHeight.documentId, `Allège des baies du niveau ${level} : ${opening.sillHeight.value.toFixed(2)} m`);
    if (opening.height) note(opening.height.documentId, `Hauteur des baies du niveau ${level} : ${opening.height.value.toFixed(2)} m`);
  }
  if (constraints.terrainOffset) note(constraints.terrainOffset.documentId, `Niveau du terrain : ${constraints.terrainOffset.value.toFixed(2)} m`);
  if (constraints.totalHeight) note(constraints.totalHeight.documentId, `Hauteur totale : ${constraints.totalHeight.value.toFixed(2)} m`);
  if (constraints.roof.ridgeHeight) note(constraints.roof.ridgeHeight.documentId, `Hauteur de faîtage : ${constraints.roof.ridgeHeight.value.toFixed(2)} m`);
  if (constraints.roof.pitchDegrees) note(constraints.roof.pitchDegrees.documentId, `Pente de toiture : ${constraints.roof.pitchDegrees.value.toFixed(0)}°`);
  if (constraints.roof.acroteriumHeight) note(constraints.roof.acroteriumHeight.documentId, `Acrotère : ${constraints.roof.acroteriumHeight.value.toFixed(2)} m`);
  for (const inconsistency of constraints.inconsistencies) note(inconsistency.documentId, `Incohérence signalée : ${inconsistency.label}`);
  for (const elevation of elevations) {
    if (typeof elevation.floorCount === "number") note(elevation.documentId, `Contrôle du nombre de niveaux : ${elevation.floorCount}`);
    if (elevation.openings.length > 0) note(elevation.documentId, `Contrôle de ${elevation.openings.length} groupe(s) d'ouvertures`);
  }

  const readIds = new Set([...sections.map((section) => section.documentId), ...elevations.map((elevation) => elevation.documentId)]);
  return documents.map((document) => {
    const contributed = contributionsByDocument.get(document.id) ?? [];
    const status: ContributionStatus = failedDocumentIds.has(document.id)
      ? "failed"
      : site?.documentId === document.id
        ? "site"
      : levelDocumentIds.has(document.id)
        ? "geometry"
        : document.type === "section" && readIds.has(document.id)
          ? "vertical"
          : document.type === "elevation" && readIds.has(document.id)
            ? "control"
            : "unused";
    return {
      documentId: document.id,
      documentName: document.filename,
      type: document.type,
      typeLabel: DOCUMENT_TYPE_LABELS[document.type],
      levelName: levelNameOf(document),
      status,
      contributed: status === "geometry" ? ["Murs, pièces et ouvertures de ce niveau", ...contributed] : contributed,
    };
  });
}

/** Relecture DÉFENSIVE d'une analyse persistée : un projet enregistré avant ce ticket n'en a pas,
 *  et un fichier tronqué ne doit jamais faire échouer l'ouverture d'un projet. */
export function readArchitectureAnalysis(value: unknown): ArchitectureAnalysis | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Partial<ArchitectureAnalysis>;
  if (typeof record.generatedAt !== "string") return null;
  return {
    generatedAt: record.generatedAt,
    sections: Array.isArray(record.sections) ? record.sections : [],
    elevations: Array.isArray(record.elevations) ? record.elevations : [],
    constraints: typeof record.constraints === "object" && record.constraints !== null ? { ...EMPTY_CONSTRAINTS, ...record.constraints } : EMPTY_CONSTRAINTS,
    contributions: Array.isArray(record.contributions) ? record.contributions : [],
    // L'ENRICHISSEMENT DOIT SURVIVRE À LA RELECTURE. Cette fonction reconstruit l'analyse champ par
    // champ : un champ oublié disparaît en silence au rechargement du projet, et le panneau
    // « Sources » se vidait de ses menuiseries, de ses cotes et de son contrôle avant extrusion sans
    // qu'aucune erreur ne soit levée. Chaque liste est relue défensivement — un fichier tronqué ne
    // doit jamais empêcher d'ouvrir un projet.
    ...(typeof record.enrichment === "object" && record.enrichment !== null
      ? {
        enrichment: {
          joinery: Array.isArray(record.enrichment.joinery) ? record.enrichment.joinery : [],
          matches: Array.isArray(record.enrichment.matches) ? record.enrichment.matches : [],
          unmatchedItems: Array.isArray(record.enrichment.unmatchedItems) ? record.enrichment.unmatchedItems : [],
          unmatchedMarks: Array.isArray(record.enrichment.unmatchedMarks) ? record.enrichment.unmatchedMarks : [],
          altitudes: Array.isArray(record.enrichment.altitudes) ? record.enrichment.altitudes : [],
          ceilingZones: Array.isArray(record.enrichment.ceilingZones) ? record.enrichment.ceilingZones : [],
          rejectedCeilings: Array.isArray(record.enrichment.rejectedCeilings) ? record.enrichment.rejectedCeilings : [],
          facadeSpans: Array.isArray(record.enrichment.facadeSpans) ? record.enrichment.facadeSpans : [],
          extrusion: typeof record.enrichment.extrusion === "object" && record.enrichment.extrusion !== null
            ? { levels: Array.isArray(record.enrichment.extrusion.levels) ? record.enrichment.extrusion.levels : [], issues: Array.isArray(record.enrichment.extrusion.issues) ? record.enrichment.extrusion.issues : [], ready: record.enrichment.extrusion.ready === true }
            : { levels: [], issues: [], ready: false },
        },
      }
      : {}),
  };
}
