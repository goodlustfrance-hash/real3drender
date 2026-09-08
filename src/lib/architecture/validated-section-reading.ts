import type { ArchitectureAnalysis } from "./architecture-analysis.ts";
import { RELIABLE_READING, type ResolvedMeasure, type SectionReading } from "./vertical-constraints.ts";
import type { ProjectDocument } from "../projects/project-document.ts";

/** Reuse a previous reading, not its rejected estimates as authoritative dimensions.
 * The normal cross-check still resolves it against the other sections. Require documented,
 * resolved heights and elevations for every requested floor before avoiding a new reading. */
export function validatedSectionReading(architecture: ArchitectureAnalysis | null | undefined, documents: ProjectDocument[], document: ProjectDocument, levelKeys: string[]): SectionReading | null {
  if (!architecture || document.type !== "section") return null;
  const currentSource = (id: string | undefined, name: string | undefined) => documents.some(d =>
    d.id === id && d.filename === name && (d.type === "section" || d.type === "elevation")
    && Date.parse(d.createdAt) <= Date.parse(architecture.generatedAt));
  const reading = architecture.sections.find(s => s.documentId === document.id && s.documentName === document.filename);
  if (!reading || !Number.isFinite(reading.confidence) || reading.confidence < RELIABLE_READING
    || !currentSource(reading.documentId, reading.documentName)) return null;
  const reliable = (m: ResolvedMeasure | undefined) => m && Number.isFinite(m.value)
    && Number.isFinite(m.confidence) && m.confidence >= RELIABLE_READING
    && (m.origin === "section" || m.origin === "elevation") && currentSource(m.documentId, m.documentName);
  const floors = levelKeys.filter(k => k !== "roof" && k !== "roof_terrace");
  if (!floors.length || floors.some(key => !reading.levels.some(l => l.level === key && Number.isFinite(l.floorElevation))
    || !reliable(architecture.constraints.levelHeights[key]) || !reliable(architecture.constraints.floorElevations[key]))) return null;
  if (architecture.constraints.inconsistencies.some(i => i.resolution === "confirm")) return null;
  if (levelKeys.some(k => k === "roof" || k === "roof_terrace")
    && (!reliable(architecture.constraints.totalHeight) || !Number.isFinite(reading.totalHeight))) return null;
  return structuredClone(reading);
}
